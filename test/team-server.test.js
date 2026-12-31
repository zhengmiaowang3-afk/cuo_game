import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

const servers = [];
async function startServer(env = {}) {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: '/root/workspace',
    env: { ...process.env, PORT: '0', TARGET_MS: '10000', SKILL_MS: '5000', ROUND_MS: '10000', RECONNECT_MS: '500', ROOM_IDLE_MS: '60000', FX_MS: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server start timeout')), 5000);
    proc.stdout.on('data', d => { const m = String(d).match(/listening on (\d+)/); if (m) { clearTimeout(t); resolve(Number(m[1])); } });
    proc.stderr.on('data', d => console.error('srv:', String(d)));
    proc.on('exit', c => reject(new Error('server exited ' + c)));
  });
  const s = { port, url: 'ws://127.0.0.1:' + port + '/ws', proc };
  servers.push(s);
  return s;
}
test.after(() => { for (const s of servers) { try { s.proc.kill(); } catch {} } });

function client(url) {
  const ws = new WebSocket(url);
  const queue = [], waiters = [];
  ws.on('message', raw => {
    const msg = JSON.parse(raw.toString());
    if (waiters.length) { const w = waiters.shift(); w.fn(msg); clearTimeout(w.timer); } else queue.push(msg);
  });
  const open = new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  return {
    ws, open,
    send(obj) { ws.send(JSON.stringify(obj)); },
    next(timeout = 3000) {
      if (queue.length) return Promise.resolve(queue.shift());
      return new Promise((resolve, reject) => {
        const w = { fn: resolve, timer: null };
        w.timer = setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); reject(new Error('timeout waiting message')); }, timeout);
        waiters.push(w);
      });
    },
    async waitFor(pred, timeout = 3000) {
      const end = Date.now() + timeout;
      while (Date.now() < end) { const m = await this.next(Math.max(1, end - Date.now())); if (pred(m)) return m; }
      throw new Error('waitFor timeout');
    },
    close() { try { ws.close(); } catch {} },
  };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function joinTeam(srv, code, side, name, session) {
  const c = client(srv.url); await c.open;
  c.send({ t: 'join', code, side, name, session: session || '' });
  const room = await c.waitFor(m => m.t === 'room' && m.kind === 'team');
  return { c, room };
}
async function createTeam(srv, name, session) {
  const c = client(srv.url); await c.open;
  c.send({ t: 'create', kind: 'team', name, session: session || '' });
  const room = await c.waitFor(m => m.t === 'room' && m.kind === 'team');
  return { c, room };
}

test('team: 建房/加入/换边/房主开始校验', async () => {
  const srv = await startServer();
  const { c: host, room } = await createTeam(srv, '房主');
  assert.equal(room.lobby, true); assert.equal(room.side, 'A'); assert.equal(room.host, room.seat);
  host.send({ t: 'start' });
  const e1 = await host.waitFor(m => m.t === 'error');
  assert.equal(e1.code, 'NEED_OPPONENT');
  const { c: b } = await joinTeam(srv, room.code, 'B', '乙');
  b.send({ t: 'start' });
  const e2 = await b.waitFor(m => m.t === 'error');
  assert.equal(e2.code, 'NOT_HOST');
  b.send({ t: 'switch_side', side: 'A' });
  const after = await b.waitFor(m => m.t === 'room' && m.kind === 'team' && m.side === 'A' && m.lobby);
  assert.ok(after);
  host.send({ t: 'start' });
  const e3 = await host.waitFor(m => m.t === 'error');
  assert.equal(e3.code, 'NEED_OPPONENT');
  b.send({ t: 'switch_side', side: 'B' });
  await b.waitFor(m => m.t === 'room' && m.side === 'B' && m.lobby);
  host.send({ t: 'start' });
  const started = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.phase === 'playing');
  assert.equal(started.stage, 'target');
  host.close(); b.close();
});

test('team: 7 人超限拒绝', async () => {
  const srv = await startServer();
  const { c: host, room } = await createTeam(srv, 'A1');
  const others = [];
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? 'B' : 'A';
    const { c } = await joinTeam(srv, room.code, side, 'P' + i);
    others.push(c);
  }
  // 现在 A=4, B=3；再加一个到 A（满 6）后 → A=5? 实际 A1+3=A4, B3；再加 3 个填满 A、B → 总第 12 个才满
  const extra = [];
  for (let i = 0; i < 8; i++) { const c = client(srv.url); await c.open; c.send({ t: 'join', code: room.code, side: i % 2 ? 'A' : 'B', name: 'X' + i }); extra.push(c); }
  let sawFull = false;
  for (const c of extra) { try { const m = await c.waitFor(x => x.t === 'error', 1200); if (m.code === 'ROOM_FULL') sawFull = true; } catch {} }
  assert.equal(sawFull, true);
  host.close(); for (const c of others) c.close(); for (const c of extra) c.close();
});

test('team: 目标阶段→技能阶段→结算全流程与校验', async () => {
  const srv = await startServer();
  const { c: host, room } = await createTeam(srv, '甲');
  const { c: a2 } = await joinTeam(srv, room.code, 'A', '乙');
  const { c: b1 } = await joinTeam(srv, room.code, 'B', '丙');
  host.send({ t: 'start' });
  const st = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.phase === 'playing' && m.stage === 'target');
  const seatHost = st.seat, seatA2 = (await a2.waitFor(m => m.t === 'room' && m.phase === 'playing')).seat, seatB1 = (await b1.waitFor(m => m.t === 'room' && m.phase === 'playing')).seat;
  assert.equal(seatHost, 'A1'); assert.equal(seatA2, 'A2'); assert.equal(seatB1, 'B1');
  // 错回合 / 非敌方目标 / 重复选目标
  host.send({ t: 'target', round: 9, target: 'B1' });
  const e1 = await host.waitFor(m => m.t === 'error');
  assert.equal(e1.code, 'WRONG_ROUND');
  host.send({ t: 'target', round: 1, target: 'A2' });
  const e2 = await host.waitFor(m => m.t === 'error');
  assert.equal(e2.code, 'BAD_TARGET');
  host.send({ t: 'target', round: 1, target: 'B1' });
  await a2.waitFor(m => m.t === 'room' && m.kind === 'team' && m.yourPending === false && m.targetCount === 1);
  // 目标阶段可以重新选择/确认目标，不再报 ALREADY_TARGETED
  host.send({ t: 'target', round: 1, target: 'B1' });
  await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.yourTarget === 'B1');
  // 选技能阶段未到
  host.send({ t: 'move', round: 1, move: 'charge' });
  const e4 = await host.waitFor(m => m.t === 'error');
  assert.equal(e4.code, 'WRONG_STAGE');
  a2.send({ t: 'target', round: 1, target: 'B1' });
  b1.send({ t: 'target', round: 1, target: 'A1' });
  // 全员提交目标 → 进入技能阶段，揭示 targets
  const skill = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.stage === 'skill');
  assert.equal(skill.targets.A1, 'B1'); assert.equal(skill.targets.A2, 'B1'); assert.equal(skill.targets.B1, 'A1');
  // 技能阶段：错招 / 重复 / 正常
  host.send({ t: 'move', round: 1, move: 'gun' });
  const e5 = await host.waitFor(m => m.t === 'error');
  assert.equal(e5.code, 'CANNOT_USE');
  host.send({ t: 'move', round: 1, move: 'charge' });
  host.send({ t: 'move', round: 1, move: 'charge' });
  const e6 = await host.waitFor(m => m.t === 'error');
  assert.equal(e6.code, 'ALREADY_MOVED');
  a2.send({ t: 'move', round: 1, move: 'charge' });
  b1.send({ t: 'move', round: 1, move: 'charge' });
  const res = await host.waitFor(m => m.t === 'roundResult');
  assert.equal(res.moves.A1.move, 'charge');
  assert.equal(res.next ? res.state.round : res.state.round, 2);
  assert.equal(res.state.units.A1.qi, 1); assert.equal(res.state.units.A2.qi, 1); assert.equal(res.state.units.B1.qi, 1);
  const after = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.stage === 'target' && m.game.round === 2);
  assert.equal(after.targets, null);
  host.close(); a2.close(); b1.close();
});

test('team: 2v2 集火同一目标攻击与全灭结束；再来一局需全员同意', async () => {
  const srv = await startServer();
  const { c: h, room } = await createTeam(srv, '甲');
  const { c: a2 } = await joinTeam(srv, room.code, 'A', '乙');
  const { c: b1 } = await joinTeam(srv, room.code, 'B', '丙');
  h.send({ t: 'start' });
  await h.waitFor(m => m.t === 'room' && m.phase === 'playing');
  // 回合1 全员攒气
  for (const c of [h, a2, b1]) { c.send({ t: 'target', round: 1, target: c === b1 ? 'A1' : 'B1' }); }
  await h.waitFor(m => m.t === 'room' && m.stage === 'skill' && m.game.round === 1);
  for (const c of [h, a2, b1]) { c.send({ t: 'move', round: 1, move: 'charge' }); }
  const r1 = await h.waitFor(m => m.t === 'roundResult');
  assert.equal(r1.state.units.A1.qi, 1); assert.equal(r1.state.units.B1.qi, 1);
  // 回合2 A 两人用大波集火 B1（3 人情况 qi 1 不够，先攒气到 2）
  // 回合2 继续攒气 → 2 气
  for (const c of [h, a2, b1]) { c.send({ t: 'target', round: 2, target: c === b1 ? 'A2' : 'B1' }); }
  await h.waitFor(m => m.t === 'room' && m.stage === 'skill' && m.game.round === 2);
  for (const c of [h, a2, b1]) { c.send({ t: 'move', round: 2, move: 'charge' }); }
  await h.waitFor(m => m.t === 'roundResult' && m.state.round === 3);
  const r2 = await h.waitFor(m => m.t === 'room' && m.stage === 'target' && m.game.round === 3);
  assert.equal(r2.game.units.A1.qi, 2);
  // 回合3：A 两人都大波打 B1（同一目标），B1 攒气/小盾
  h.send({ t: 'target', round: 3, target: 'B1' });
  a2.send({ t: 'target', round: 3, target: 'B1' });
  b1.send({ t: 'target', round: 3, target: 'A1' });
  await h.waitFor(m => m.t === 'room' && m.stage === 'skill' && m.game.round === 3);
  h.send({ t: 'move', round: 3, move: 'bigWave' });
  a2.send({ t: 'move', round: 3, move: 'bigWave' });
  b1.send({ t: 'move', round: 3, move: 'charge' });
  const r3 = await h.waitFor(m => m.t === 'roundResult');
  assert.equal(r3.over, true); assert.equal(r3.winner, 'A');
  assert.equal(r3.state.units.B1.alive, false);
  assert.ok(r3.events.some(e => e.type === 'win' && e.side === 'A'));
  const overRoom = await h.waitFor(m => m.t === 'room' && m.phase === 'over');
  assert.equal(overRoom.again.total, 3);
  // 终结回合只写入一条历史（不因 finishTeam 重复追加）
  assert.equal(overRoom.history.length, 3);
  assert.equal(overRoom.history.filter(x => x.over).length, 1);
  assert.equal(overRoom.history[overRoom.history.length - 1].round, 3);
  // 再来一局需全员：只有 2 人点 → 不重开；3 人都点 → 重开
  h.send({ t: 'again' }); a2.send({ t: 'again' });
  await wait(150);
  const notYet = await h.waitFor(m => m.t === 'room' && m.kind === 'team');
  assert.equal(notYet.phase, 'over');
  b1.send({ t: 'again' });
  await h.waitFor(m => m.t === 'rematch');
  const fresh = await h.waitFor(m => m.t === 'room' && m.phase === 'playing' && m.game.round === 1);
  assert.equal(fresh.stage, 'target'); assert.equal(fresh.game.over, false);
  h.close(); a2.close(); b1.close();
});

test('team: 对局中一人离开→对方胜；目标超时默认第一敌人并进入技能阶段；技能超时按攒气结算', async () => {
  const srv = await startServer({ TARGET_MS: '500', SKILL_MS: '500' });
  const { c: h, room } = await createTeam(srv, '甲');
  const { c: b } = await joinTeam(srv, room.code, 'B', '乙');
  h.send({ t: 'start' });
  await h.waitFor(m => m.t === 'room' && m.phase === 'playing');
  const skill = await h.waitFor(m => m.t === 'room' && m.stage === 'skill', 3000);
  assert.equal(skill.targets[skill.seat], 'B1');
  assert.equal(skill.targets.B1, 'A1');
  const res = await h.waitFor(m => m.t === 'roundResult', 3000);
  assert.equal(res.moves.A1.move, 'charge'); assert.equal(res.moves.B1.move, 'charge');
  assert.equal(res.state.units.A1.qi, 1);
  // 离开：B 立即离开 → 房间判 A 胜
  b.send({ t: 'leave' });
  const fin = await h.waitFor(m => m.t === 'roundResult' && m.reason === 'empty', 3000);
  assert.equal(fin.winner, 'A');
  h.close();
});

test('team: 重连恢复座位与阶段；大厅房主离开转移', async () => {
  const srv = await startServer();
  const { c: h, room } = await createTeam(srv, '甲');
  const { c: b, room: rb } = await joinTeam(srv, room.code, 'B', '乙');
  h.send({ t: 'start' });
  await h.waitFor(m => m.t === 'room' && m.phase === 'playing');
  const token = rb.token, seat = rb.seat;
  b.close();
  await wait(80);
  const b2 = client(srv.url); await b2.open;
  b2.send({ t: 'resume', code: room.code, token });
  const resumed = await b2.waitFor(m => m.t === 'room' && m.kind === 'team');
  assert.equal(resumed.seat, seat); assert.equal(resumed.side, 'B'); assert.equal(resumed.token, token);
  // 房主转移（大厅）
  const { c: h2, room: r2 } = await createTeam(srv, '新房主');
  const { c: j } = await joinTeam(srv, r2.code, 'B', '路人');
  h2.send({ t: 'leave' });
  const moved = await j.waitFor(m => m.t === 'room' && m.host === m.seat, 2000);
  assert.equal(moved.host, moved.seat);
  h.close(); b2.close(); j.close();
});

test('team: 技能阶段未出招可切换目标，出招后拒绝切换', async () => {
  const srv = await startServer();
  const { c: a, room } = await createTeam(srv, '甲');
  const { c: b1 } = await joinTeam(srv, room.code, 'B', '乙');
  const { c: b2 } = await joinTeam(srv, room.code, 'B', '丙');
  a.send({ t: 'start' });
  const st = await a.waitFor(m => m.t === 'room' && m.phase === 'playing' && m.stage === 'target');
  a.send({ t: 'target', round: 1, target: 'B1' });
  b1.send({ t: 'target', round: 1, target: 'A1' });
  b2.send({ t: 'target', round: 1, target: 'A1' });
  const skill = await a.waitFor(m => m.t === 'room' && m.stage === 'skill' && m.game.round === 1);
  assert.equal(skill.targets.A1, 'B1');
  // 未出招前切换目标
  a.send({ t: 'target', round: 1, target: 'B2' });
  const switched = await a.waitFor(m => m.t === 'room' && m.stage === 'skill' && m.targets && m.targets.A1 === 'B2');
  assert.equal(switched.yourTarget, 'B2');
  a.send({ t: 'move', round: 1, move: 'charge' });
  a.send({ t: 'target', round: 1, target: 'B1' });
  const err = await a.waitFor(m => m.t === 'error');
  assert.equal(err.code, 'ALREADY_MOVED');
  a.close(); b1.close(); b2.close();
});

test('team: 联机双方都出小盾时按小盾结算，不变成攒气也不加气', async () => {
  const srv = await startServer();
  const { c: a, room } = await createTeam(srv, '甲');
  const { c: b } = await joinTeam(srv, room.code, 'B', '乙');
  a.send({ t: 'start' });
  await a.waitFor(m => m.t === 'room' && m.phase === 'playing' && m.stage === 'target');
  a.send({ t: 'target', round: 1, target: 'B1' });
  b.send({ t: 'target', round: 1, target: 'A1' });
  await a.waitFor(m => m.t === 'room' && m.stage === 'skill' && m.game.round === 1);
  a.send({ t: 'move', round: 1, move: 'smallShield' });
  b.send({ t: 'move', round: 1, move: 'smallShield' });
  const res = await a.waitFor(m => m.t === 'roundResult');
  assert.equal(res.moves.A1.move, 'smallShield');
  assert.equal(res.moves.B1.move, 'smallShield');
  assert.equal(res.state.units.A1.qi, 0);
  assert.equal(res.state.units.B1.qi, 0);
  assert.equal(res.events.some(e => e.type === 'charge'), false);
  a.close(); b.close();
});
