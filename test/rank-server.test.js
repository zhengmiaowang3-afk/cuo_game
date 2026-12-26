import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const servers = [];
async function startServer(env = {}) {
  const dataDir = env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'cuoshou-rank-'));
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: '/root/workspace',
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server start timeout')), 8000);
    proc.stdout.on('data', d => { const m = String(d).match(/listening on (\d+)/); if (m) { clearTimeout(t); resolve(Number(m[1])); } });
    proc.on('exit', c => reject(new Error('server exited ' + c)));
  });
  const s = { port, base: 'http://127.0.0.1:' + port, proc, dataDir };
  servers.push(s);
  return s;
}
test.after(() => { for (const s of servers) { try { s.proc.kill(); } catch {} } });
async function post(srv, p, body, token) {
  const res = await fetch(srv.base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body || {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function get(srv, p, token) {
  const res = await fetch(srv.base + p, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function register(srv, email, nickname, realName, className) {
  const body = { email, password: 'pass1234', nickname };
  if (realName && className) { body.realName = realName; body.className = className; }
  const r = await post(srv, '/api/register', body);
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  return { token: r.body.token, account: r.body.account, uid: r.body.account.uid };
}

test('rank: 排行榜按 AI / 联机获胜次数排序，含昵称/姓名/班级/UID/胜率，且不泄露隐私', async () => {
  const srv = await startServer();
  const a = await register(srv, 'ra@example.com', '甲', '张三', '高二1班');
  const b = await register(srv, 'rb@example.com', '乙', '李四', '高二2班');
  const c = await register(srv, 'rc@example.com', '丙', '王五', '高三3班');
  // AI 战绩：b 3 胜 4 场，a 1 胜 2 场，c 2 胜 2 场（胜率互不相同）
  for (let i = 0; i < 4; i++) await post(srv, '/api/stats/ai', { won: i < 3 }, b.token);
  for (let i = 0; i < 2; i++) await post(srv, '/api/stats/ai', { won: i < 1 }, a.token);
  for (let i = 0; i < 2; i++) await post(srv, '/api/stats/ai', { won: i < 2 }, c.token);
  const ai = await get(srv, '/api/leaderboard?kind=ai');
  assert.equal(ai.status, 200);
  assert.equal(ai.body.ok, true);
  assert.equal(ai.body.kind, 'ai');
  assert.equal(ai.body.entries.length, 3);
  assert.equal(ai.body.entries[0].uid, b.uid);
  assert.equal(ai.body.entries[0].rank, 1);
  assert.equal(ai.body.entries[0].nickname, '乙');
  assert.equal(ai.body.entries[0].realName, '李四');
  assert.equal(ai.body.entries[0].className, '高二2班');
  assert.equal(ai.body.entries[0].stats.aiWins, 3);
  assert.equal(ai.body.entries[0].stats.aiPlayed, 4);
  assert.equal(ai.body.entries[0].stats.aiWinRate, 75);
  assert.equal(ai.body.entries[1].uid, c.uid);
  assert.equal(ai.body.entries[1].stats.aiWinRate, 100);
  assert.equal(ai.body.entries[2].uid, a.uid);
  for (const e of ai.body.entries) {
    assert.equal(e.account, undefined);
    assert.equal(e.email, undefined);
    assert.equal(e.pwd, undefined);
    assert.equal(e.tokens, undefined);
    assert.equal(e.salt, undefined);
  }
  // 联机榜：按 onlineWins 排序（无联机记录时为 0）
  const online = await get(srv, '/api/leaderboard?kind=online');
  assert.equal(online.status, 200);
  assert.equal(online.body.kind, 'online');
  assert.equal(online.body.entries.length, 3);
  for (const e of online.body.entries) assert.equal(e.stats.onlineWins, 0);
});

test('rank: 玩家主页返回 AI / 联机场次、胜场与胜率；关系与好友流程同步；未知 UID 404', async () => {
  const srv = await startServer();
  const a = await register(srv, 'pa@example.com', '甲', '张三', '高二1班');
  const b = await register(srv, 'pb@example.com', '乙', '李四', '高二2班');
  for (let i = 0; i < 3; i++) await post(srv, '/api/stats/ai', { won: i < 2 }, b.token);
  const prof = await get(srv, '/api/profile/' + b.uid, a.token);
  assert.equal(prof.status, 200);
  assert.equal(prof.body.ok, true);
  const p = prof.body.profile;
  assert.equal(p.uid, b.uid);
  assert.equal(p.nickname, '乙');
  assert.equal(p.realName, '李四');
  assert.equal(p.className, '高二2班');
  assert.equal(p.stats.aiPlayed, 3);
  assert.equal(p.stats.aiWins, 2);
  assert.equal(p.stats.aiWinRate, 66.7);
  assert.equal(p.stats.onlinePlayed, 0);
  assert.equal(p.stats.onlineWins, 0);
  assert.equal(p.stats.onlineWinRate, 0);
  assert.equal(p.isSelf, false);
  assert.equal(p.isFriend, false);
  assert.equal(p.requested, false);
  assert.equal(p.incoming, false);
  assert.equal(p.account, undefined);
  assert.equal(p.email, undefined);
  assert.equal(p.tokens, undefined);
  // 自己看自己
  const self = await get(srv, '/api/profile/' + a.uid, a.token);
  assert.equal(self.body.profile.isSelf, true);
  // 申请后：我请求对方时，对方主页显示 requested，自己主页显示 incoming
  const req = await post(srv, '/api/friend/request', { uid: b.uid }, a.token);
  assert.equal(req.body.ok, true);
  const afterReq = await get(srv, '/api/profile/' + b.uid, a.token);
  assert.equal(afterReq.body.profile.requested, true);
  assert.equal(afterReq.body.profile.isFriend, false);
  // 同意后成为好友
  await post(srv, '/api/friend/accept', { uid: a.uid }, b.token);
  const afterAcc = await get(srv, '/api/profile/' + b.uid, a.token);
  assert.equal(afterAcc.body.profile.isFriend, true);
  assert.equal(afterAcc.body.profile.requested, false);
  const list = await get(srv, '/api/leaderboard?kind=ai', a.token);
  const entry = list.body.entries.find(e => e.uid === b.uid);
  assert.equal(entry.isFriend, true);
  // 未登录也能看排行榜与主页，但无关系状态
  const guest = await get(srv, '/api/leaderboard?kind=ai');
  assert.equal(guest.body.entries.find(e => e.uid === b.uid).isFriend, false);
  const guestProf = await get(srv, '/api/profile/' + b.uid);
  assert.equal(guestProf.body.profile.isFriend, false);
  // 未知 UID
  const miss = await get(srv, '/api/profile/nope-nope');
  assert.equal(miss.status, 404);
  assert.equal(miss.body.ok, false);
});
test('rank: 联机榜按 onlineWins 排序（真实打完一局后胜者排前）', async () => {
  const srv = await startServer();
  const a = await register(srv, 'oa1@example.com', '甲胜', '张三', '高二1班');
  const b = await register(srv, 'ob1@example.com', '乙负', '李四', '高二2班');
  const { WebSocket } = await import('ws');
  function client() {
    const ws = new WebSocket('ws://127.0.0.1:' + srv.port + '/ws');
    const queue = [], waiters = [];
    ws.on('message', raw => { let m; try { m = JSON.parse(raw.toString()); } catch { return; } const i = waiters.findIndex(w => w.pred(m)); if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(m); } else queue.push(m); });
    const open = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
    return {
      ws, open, send(o) { ws.send(JSON.stringify(o)); },
      waitFor(pred, timeout = 3000) {
        const i = queue.findIndex(pred); if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
        return new Promise((resolve, reject) => { const w = { pred, resolve, timer: null }; w.timer = setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) waiters.splice(k, 1); reject(new Error('timeout')); }, timeout); waiters.push(w); });
      },
      close() { try { ws.close(); } catch {} },
    };
  }
  const p = client(); await p.open;
  p.send({ t: 'create', kind: 'duel', name: '甲胜', session: a.token });
  const roomP = await p.waitFor(m => m.t === 'room');
  const q = client(); await q.open;
  q.send({ t: 'join', code: roomP.code, name: '乙负', session: b.token });
  await q.waitFor(m => m.t === 'room');
  await p.waitFor(m => m.t === 'room' && m.opponent);
  // 第 1 回合都攒气
  p.send({ t: 'move', round: 1, move: 'charge' }); q.send({ t: 'move', round: 1, move: 'charge' });
  await p.waitFor(m => m.t === 'roundResult' && m.state.round === 2);
  // 第 2 回合：p 小波(1)，q 攒气 → 小波命中，p 胜
  p.send({ t: 'move', round: 2, move: 'smallWave' }); q.send({ t: 'move', round: 2, move: 'charge' });
  const over = await q.waitFor(m => m.t === 'roundResult' && m.over);
  assert.equal(over.winner, 'p');
  const on = await get(srv, '/api/leaderboard?kind=online');
  assert.equal(on.body.entries[0].uid, a.uid);
  assert.equal(on.body.entries[0].stats.onlineWins, 1);
  assert.equal(on.body.entries[0].stats.onlinePlayed, 1);
  assert.equal(on.body.entries[0].stats.onlineWinRate, 100);
  assert.equal(on.body.entries[1].uid, b.uid);
  assert.equal(on.body.entries[1].stats.onlineWins, 0);
  assert.equal(on.body.entries[1].stats.onlinePlayed, 1);
  assert.equal(on.body.entries[1].stats.onlineWinRate, 0);
  p.close(); q.close();
});

test('rank: 在线时间榜按今日在线时长排名，在线中实时累计、下线后落盘，主页也返回时长', async () => {
  const srv = await startServer();
  const a = await register(srv, 'ta1@example.com', '甲时', '张三', '高二1班');
  const b = await register(srv, 'tb1@example.com', '乙时', '李四', '高二2班');
  const { WebSocket } = await import('ws');
  function connect(token) {
    const ws = new WebSocket('ws://127.0.0.1:' + srv.port + '/ws');
    const queue = [], waiters = [];
    ws.on('message', raw => { let m; try { m = JSON.parse(raw.toString()); } catch { return; } const i = waiters.findIndex(w => w.pred(m)); if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(m); } else queue.push(m); });
    const open = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
    return {
      ws, open, send(o) { ws.send(JSON.stringify(o)); },
      waitFor(pred, timeout = 3000) {
        const i = queue.findIndex(pred); if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
        return new Promise((resolve, reject) => { const w = { pred, resolve, timer: null }; w.timer = setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) waiters.splice(k, 1); reject(new Error('timeout')); }, timeout); waiters.push(w); });
      },
      close() { try { ws.close(); } catch {} },
    };
  }
  const ca = connect(a.token); await ca.open; ca.send({ t: 'hello', session: a.token }); await ca.waitFor(m => m.t === 'social');
  const cb = connect(b.token); await cb.open; cb.send({ t: 'hello', session: b.token }); await cb.waitFor(m => m.t === 'social');
  await wait(1250);
  const live = await get(srv, '/api/leaderboard?kind=time');
  assert.equal(live.status, 200);
  assert.equal(live.body.kind, 'time');
  const la = live.body.entries.find(e => e.uid === a.uid);
  const lb = live.body.entries.find(e => e.uid === b.uid);
  assert.ok(la.stats.onlineSeconds >= 1, 'online seconds should accumulate live: ' + la.stats.onlineSeconds);
  assert.ok(lb.stats.onlineSeconds >= 1);
  // 关掉 A 的连接，时长应落盘（断线后仍保留）
  ca.close();
  await wait(400);
  const after = await get(srv, '/api/leaderboard?kind=time');
  const aa = after.body.entries.find(e => e.uid === a.uid);
  assert.ok(aa.stats.onlineSeconds >= 1, 'persisted seconds: ' + aa.stats.onlineSeconds);
  assert.equal(aa.online, false);
  // 主页也显示今日在线时间
  const prof = await get(srv, '/api/profile/' + a.uid);
  assert.ok(prof.body.profile.stats.onlineSeconds >= 1);
  // 用户数据里应写入 onlineSeconds
  const users = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'users.json'), 'utf8'));
  const ua = users.find(u => u.uid === a.uid);
  assert.ok(ua.stats.onlineSeconds >= 1);
  // A 比 B 在线时间不短，A 应排前；B 保持在线
  assert.ok(after.body.entries.indexOf(aa) <= after.body.entries.findIndex(e => e.uid === b.uid));
  cb.close();
});
const wait = ms => new Promise(r => setTimeout(r, ms));
test('rank: 在线时间榜每天清零 —— 跨天后昨日在线时长归零（启动时归一化并落盘）', async () => {
  const srv = await startServer();
  const a = await register(srv, 'td1@example.com', '丁日', '王五', '高二3班');
  // 把 A 的在线时长改成"昨天"的旧数据（99999 秒），然后同一个 DATA_DIR 重启服务
  await new Promise(res => { srv.proc.once('exit', res); srv.proc.kill(); });
  const file = path.join(srv.dataDir, 'users.json');
  const users = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ua = users.find(u => u.uid === a.uid);
  ua.stats.onlineSeconds = 99999;
  ua.stats.onlineDay = '2000-01-01';
  fs.writeFileSync(file, JSON.stringify(users));
  const srv2 = await startServer({ DATA_DIR: srv.dataDir });
  const lb = await get(srv2, '/api/leaderboard?kind=time');
  assert.equal(lb.status, 200);
  const row = lb.body.entries.find(e => e.uid === a.uid);
  assert.equal(row.stats.onlineSeconds, 0, '昨日在线时长应清零，实际 ' + row.stats.onlineSeconds);
  // 启动后已把清零结果落盘
  const after = JSON.parse(fs.readFileSync(file, 'utf8')).find(u => u.uid === a.uid);
  assert.equal(after.stats.onlineSeconds, 0);
  const today = new Date();
  const p = n => String(n).padStart(2, '0');
  assert.equal(after.stats.onlineDay, today.getFullYear() + '-' + p(today.getMonth() + 1) + '-' + p(today.getDate()));
});
