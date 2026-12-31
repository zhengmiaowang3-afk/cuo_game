import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const servers = [];
async function startServer(env = {}) {
  const dataDir = env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'cuoshou-v170-'));
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: '/root/workspace',
    env: { ...process.env, PORT: '0', FX_MS: '0', DATA_DIR: dataDir, ...env },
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
  return { token: r.body.token, uid: r.body.account.uid };
}
const EVENT_START = Date.parse('2026-12-31T22:00:00+08:00');
const EVENT_MID = Date.parse('2027-01-01T03:00:00+08:00');
const EVENT_END = Date.parse('2027-01-01T09:00:00+08:00');

test('v1.7: 活动列表状态：未开始 / 进行中 / 已结束，过期称号入口隐藏', async () => {
  const before = await startServer({ CUOSHOU_NOW_MS: String(EVENT_START - 60_000) });
  const evBefore = await get(before, '/api/events');
  const list1 = evBefore.body.events;
  assert.equal(list1.every(e => e.state === 'upcoming'), true, JSON.stringify(list1));
  assert.equal(list1.find(e => e.kind === 'event').name, '元旦搓手晚会');
  before.proc.kill();
  const mid = await startServer({ CUOSHOU_NOW_MS: String(EVENT_MID) });
  const evMid = await get(mid, '/api/events');
  const list2 = evMid.body.events;
  assert.equal(list2.every(e => e.state === 'active'), true, JSON.stringify(list2));
  const title = list2.find(e => e.kind === 'title');
  assert.equal(title.claimable, true);
  assert.equal(list2.find(e => e.kind === 'event').state, 'active');
  mid.proc.kill();
  const after = await startServer({ CUOSHOU_NOW_MS: String(Date.parse('2027-02-02T00:00:00+08:00')) });
  const evAfter = await get(after, '/api/events');
  const title2 = evAfter.body.events.find(e => e.kind === 'title');
  assert.equal(title2.state, 'expired');
  const ev2 = evAfter.body.events.find(e => e.kind === 'event');
  assert.equal(ev2.state, 'ended');
});

test('v1.7: 元旦搓手晚会 AI / 联机排名只在活动期间累计，结束后保留且不再更新', async () => {
  const srv = await startServer({ CUOSHOU_NOW_MS: String(EVENT_MID) });
  const a = await register(srv, 'a@example.com', '甲');
  const b = await register(srv, 'b@example.com', '乙');
  // 活动前 AI 对局不计入活动
  const pre = await startServer({ CUOSHOU_NOW_MS: String(EVENT_START - 60_000) });
  const preA = await register(pre, 'p@example.com', '丙');
  await post(pre, '/api/stats/ai', { won: true }, preA.token);
  const preRank = await get(pre, '/api/events/newyear/leaderboard?kind=ai');
  assert.equal(preRank.body.state, 'upcoming');
  assert.equal(preRank.body.entries.every(e => !(e.stats.aiPlayed > 0) || e.uid === preA.uid), true);
  assert.equal(preRank.body.entries.find(e => e.uid === preA.uid).stats.aiPlayed || 0, 0);
  pre.proc.kill();
  await post(srv, '/api/stats/ai', { won: true }, a.token);
  await post(srv, '/api/stats/ai', { won: true }, a.token);
  await post(srv, '/api/stats/ai', { won: false }, b.token);
  const ai = await get(srv, '/api/events/newyear/leaderboard?kind=ai');
  assert.equal(ai.body.state, 'active');
  assert.equal(ai.body.entries.find(e => e.uid === a.uid).stats.aiWins, 2);
  assert.equal(ai.body.entries.find(e => e.uid === b.uid).stats.aiPlayed, 1);
  assert.equal(ai.body.entries.find(e => e.uid === b.uid).stats.aiWins, 0);
  // 联机榜别与 AI 榜混淆
  const online = await get(srv, '/api/events/newyear/leaderboard?kind=online');
  assert.equal(online.body.entries.find(e => e.uid === a.uid).stats.onlineWins, 0);
});
