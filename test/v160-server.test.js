import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const servers = [];
async function startServer(env = {}) {
  const dataDir = env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'cuoshou-v160-'));
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: '/root/workspace',
    env: { ...process.env, PORT: '0', TARGET_MS: '10000', SKILL_MS: '5000', FX_MS: '0', DATA_DIR: dataDir, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server start timeout')), 8000);
    proc.stdout.on('data', d => { const m = String(d).match(/listening on (\d+)/); if (m) { clearTimeout(t); resolve(Number(m[1])); } });
    proc.stderr.on('data', d => console.error('srv:', String(d)));
    proc.on('exit', c => reject(new Error('server exited ' + c)));
  });
  const s = { port, base: 'http://127.0.0.1:' + port, url: 'ws://127.0.0.1:' + port + '/ws', proc, dataDir };
  servers.push(s);
  return s;
}
test.after(() => { for (const s of servers) { try { s.proc.kill(); } catch {} } });
async function post(srv, p, body, token) {
  const res = await fetch(srv.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function get(srv, p, token) {
  const res = await fetch(srv.base + p, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function register(srv, email, nickname) {
  const r = await post(srv, '/api/register', { email, password: 'pass1234', nickname });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  return { token: r.body.token, account: r.body.account, uid: r.body.account.uid };
}

const IN_WINDOW = Date.parse('2027-01-10T12:00:00+08:00');
const BEFORE_WINDOW = Date.parse('2026-12-31T12:00:00+08:00');
const AFTER_WINDOW = Date.parse('2027-02-01T12:00:00+08:00');

test('v1.6: 限时称号「喜气洋洋」窗口外不可领、窗口内领取、过期后仍拥有且可设置', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuoshou-title-'));
  const s0 = await startServer({ CUOSHOU_NOW_MS: String(BEFORE_WINDOW), DATA_DIR: dataDir });
  const u = await register(s0, 'lim@example.com', '限时');
  assert.equal(u.account.limitedTitles.find(x => x.name === '喜气洋洋').claimable, false);
  const early = await post(s0, '/api/title/claim', { name: '喜气洋洋' }, u.token);
  assert.equal(early.status, 400);
  const useEarly = await post(s0, '/api/title', { title: '喜气洋洋' }, u.token);
  assert.equal(useEarly.status, 400);
  const anon = await post(s0, '/api/title/claim', { name: '喜气洋洋' });
  assert.equal(anon.status, 401);
  s0.proc.kill();

  const s1 = await startServer({ CUOSHOU_NOW_MS: String(IN_WINDOW), DATA_DIR: dataDir });
  const login = await post(s1, '/api/login', { account: 'lim@example.com', password: 'pass1234' });
  assert.equal(login.body.ok, true, JSON.stringify(login.body));
  const token = login.body.token;
  const me1 = await get(s1, '/api/me', token);
  const lim1 = me1.body.account.limitedTitles.find(x => x.name === '喜气洋洋');
  assert.equal(lim1.claimable, true); assert.equal(lim1.owned, false);
  const claim = await post(s1, '/api/title/claim', { name: '喜气洋洋' }, token);
  assert.equal(claim.body.ok, true, JSON.stringify(claim.body));
  const lim2 = claim.body.account.limitedTitles.find(x => x.name === '喜气洋洋');
  assert.equal(lim2.owned, true);
  assert.ok(claim.body.account.unlockedTitles.includes('喜气洋洋'));
  const again = await post(s1, '/api/title/claim', { name: '喜气洋洋' }, token);
  assert.equal(again.status, 200); assert.equal(again.body.ok, true);
  const badName = await post(s1, '/api/title/claim', { name: '不存在' }, token);
  assert.equal(badName.status, 400);
  const setTitle = await post(s1, '/api/title', { title: '喜气洋洋' }, token);
  assert.equal(setTitle.body.ok, true); assert.equal(setTitle.body.account.title, '喜气洋洋');
  s1.proc.kill();

  const s2 = await startServer({ CUOSHOU_NOW_MS: String(AFTER_WINDOW), DATA_DIR: dataDir });
  const login2 = await post(s2, '/api/login', { account: 'lim@example.com', password: 'pass1234' });
  const lim3 = login2.body.account.limitedTitles.find(x => x.name === '喜气洋洋');
  assert.equal(lim3.claimable, false); assert.equal(lim3.owned, true);
  assert.equal(login2.body.account.title, '喜气洋洋');
});

test('v1.6: 更新公告评分 GET/POST、登录校验、统计与前 3 头像', async () => {
  const srv = await startServer();
  const empty = await get(srv, '/api/update/rating?version=v1.6.0');
  assert.equal(empty.status, 200); assert.equal(empty.body.total, 0);
  assert.deepEqual(empty.body.labels, ['拉完了', 'NPC', '人上人', '顶级', '夯']);
  assert.deepEqual(empty.body.counts, [0, 0, 0, 0, 0]);
  assert.equal(empty.body.mine, null);
  const noAuth = await post(srv, '/api/update/rating', { version: 'v1.6.0', score: 5 });
  assert.equal(noAuth.status, 401);
  const users = [];
  for (let i = 0; i < 5; i++) users.push(await register(srv, 'rate' + i + '@example.com', '评' + i));
  for (const bad of [0, 6, 2.5, 'abc', null]) {
    const r = await post(srv, '/api/update/rating', { version: 'v1.6.0', score: bad }, users[1].token);
    assert.equal(r.status, 400, 'score=' + bad);
  }
  const scores = [5, 1, 5, 5, 1];
  for (let i = 0; i < users.length; i++) await post(srv, '/api/update/rating', { version: 'v1.6.0', score: scores[i] }, users[i].token);
  await post(srv, '/api/update/rating', { version: 'v1.6.0', score: 5 }, users[1].token);
  const st = await get(srv, '/api/update/rating?version=v1.6.0', users[2].token);
  assert.equal(st.body.total, 5);
  assert.deepEqual(st.body.counts, [1, 0, 0, 0, 4]);
  assert.equal(st.body.average, 4.2);
  assert.equal(st.body.topAvatars.length, 3); assert.equal(st.body.bottomAvatars.length, 1);
  assert.equal(st.body.bottomAvatars[0].uid, users[4].uid);
  assert.ok(st.body.topAvatars.some(x => x.uid === users[1].uid));
  assert.equal('email' in st.body.topAvatars[0], false);
  assert.equal(st.body.mine, 5);
  const other = await get(srv, '/api/update/rating?version=v1.5.6');
  assert.equal(other.body.total, 0);
});

function client(url) {
  const ws = new WebSocket(url);
  const queue = [], waiters = [];
  ws.on('message', raw => { const msg = JSON.parse(raw.toString()); if (waiters.length) { const w = waiters.shift(); w.fn(msg); clearTimeout(w.timer); } else queue.push(msg); });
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
async function joinTeam(srv, code, side, name) {
  const c = client(srv.url); await c.open;
  c.send({ t: 'join', code, side, name });
  const room = await c.waitFor(m => m.t === 'room' && m.kind === 'team');
  return { c, room };
}
async function createTeam(srv, name) {
  const c = client(srv.url); await c.open;
  c.send({ t: 'create', kind: 'team', name });
  const room = await c.waitFor(m => m.t === 'room' && m.kind === 'team');
  return { c, room };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('v1.6: 搓团跳过目标、无目标出招自动补目标、特效期间 FX_ACTIVE、fxMsLeft 与减时', async () => {
  const srv = await startServer({ FX_MS: '400' });
  const { c: host, room } = await createTeam(srv, '甲');
  const { c: b1 } = await joinTeam(srv, room.code, 'B', '乙');
  host.send({ t: 'start' });
  await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.phase === 'playing' && m.stage === 'target');
  await b1.waitFor(m => m.t === 'room' && m.phase === 'playing');
  host.send({ t: 'target', round: 1, target: null });
  b1.send({ t: 'target', round: 1, target: 'A1' });
  const skill = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.stage === 'skill' && m.game.round === 1);
  assert.equal('A1' in (skill.targets || {}), true);
  assert.equal(skill.targets.A1, null);
  // 无目标出招（攒气）在未选目标时应可直接结算，不报 BAD_TARGET
  host.send({ t: 'move', round: 1, move: 'charge' });
  b1.send({ t: 'move', round: 1, move: 'charge' });
  const res = await host.waitFor(m => m.t === 'roundResult');
  assert.ok(res.fxMsLeft > 0, 'roundResult 应包含特效剩余时间');
  assert.ok(res.msLeft <= 10000, 'msLeft 应减去特效时间');
  assert.ok(res.msLeft <= 10000 && res.msLeft >= 9900, 'msLeft 为特效结束后完整选目标时间');
  // 特效期间选目标被拒绝
  host.send({ t: 'target', round: 2, target: 'B1' });
  const fxErr = await host.waitFor(m => m.t === 'error');
  assert.equal(fxErr.code, 'FX_ACTIVE');
  await wait(450);
  const roomView = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.fxMsLeft === 0 && m.stage === 'target' && m.game.round === 2);
  assert.ok(roomView);
  host.send({ t: 'target', round: 2, target: null });
  const skippedView = await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.yourTargetSkipped === true);
  assert.equal(skippedView.yourTargetSkipped, true);
  b1.send({ t: 'target', round: 2, target: null });
  await host.waitFor(m => m.t === 'room' && m.kind === 'team' && m.stage === 'skill' && m.game.round === 2);
  // 无目标状态下出需要目标的招式（小波）会自动补第一个存活敌人
  host.send({ t: 'move', round: 2, move: 'smallWave' });
  b1.send({ t: 'move', round: 2, move: 'smallWave' });
  const res2 = await host.waitFor(m => m.t === 'roundResult');
  assert.equal(res2.moves.A1.move, 'smallWave');
  assert.equal(res2.moves.A1.target, 'B1');
  assert.equal(res2.moves.B1.target, 'A1');
  host.close(); b1.close();
});
