import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const servers = [];
async function startServer(env = {}) {
  const dataDir = env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'cuoshou-social-'));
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
  const s = { port, url: 'ws://127.0.0.1:' + port + '/ws', base: 'http://127.0.0.1:' + port, proc, dataDir };
  servers.push(s);
  return s;
}
test.after(() => { for (const s of servers) { try { s.proc.kill(); } catch {} } });

function client(url) {
  const ws = new WebSocket(url);
  const queue = [], waiters = [];
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    const i = waiters.findIndex(w => w.pred(msg));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(msg); }
    else queue.push(msg);
  });
  const open = new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  return {
    ws, open,
    send(obj) { ws.send(JSON.stringify(obj)); },
    waitFor(pred, timeout = 3000) {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const w = { pred, resolve, timer: null };
        w.timer = setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) waiters.splice(k, 1); reject(new Error('timeout waiting message')); }, timeout);
        waiters.push(w);
      });
    },
    close() { try { ws.close(); } catch {} },
  };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function post(srv, p, body, token) {
  const res = await fetch(srv.base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body || {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function register(srv, email, nickname) {
  const r = await post(srv, '/api/register', { email, password: 'pass1234', nickname });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  return { token: r.body.token, account: r.body.account, uid: r.body.account.uid };
}
async function hello(srv, token) {
  const c = client(srv.url); await c.open;
  c.send({ t: 'hello', session: token });
  const view = await c.waitFor(m => m.t === 'social');
  return { c, view };
}

test('social: 搜索 UID、申请、同意、双向好友并持久化', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuoshou-social-'));
  const srv = await startServer({ DATA_DIR: dataDir });
  const a = await register(srv, 'a@example.com', '阿甲');
  const b = await register(srv, 'b@example.com', '阿乙');
  assert.ok(a.uid && b.uid && a.uid !== b.uid);
  // 搜索自己 / 不存在 / 正常命中
  const self = await post(srv, '/api/friend/search', { uid: a.uid }, a.token);
  assert.equal(self.status, 400);
  const miss = await post(srv, '/api/friend/search', { uid: 'NOTEXIST' }, a.token);
  assert.equal(miss.status, 404);
  const found = await post(srv, '/api/friend/search', { uid: b.uid }, a.token);
  assert.equal(found.status, 200); assert.equal(found.body.user.nickname, '阿乙');
  assert.equal(found.body.user.isFriend, false);
  // 未登录拒绝
  const noAuth = await post(srv, '/api/friend/search', { uid: b.uid });
  assert.equal(noAuth.status, 401);
  // B 先上线，收到申请推送
  const bws = await hello(srv, b.token);
  const req = await post(srv, '/api/friend/request', { uid: b.uid }, a.token);
  assert.equal(req.body.ok, true);
  const push = await bws.c.waitFor(m => m.t === 'friendRequest');
  assert.equal(push.from.uid, a.uid);
  const bView = await bws.c.waitFor(m => m.t === 'social' && m.requests.length === 1);
  assert.equal(bView.requests[0].uid, a.uid);
  // 重复申请提示
  const dup = await post(srv, '/api/friend/request', { uid: b.uid }, a.token);
  assert.equal(dup.status, 400);
  // 同意
  const acc = await post(srv, '/api/friend/accept', { uid: a.uid }, b.token);
  assert.equal(acc.body.ok, true); assert.ok(acc.body.account.friends.includes(a.uid));
  // 双方 social 视图都更新
  const bAfter = await bws.c.waitFor(m => m.t === 'social' && m.friends.length === 1);
  assert.equal(bAfter.friends[0].uid, a.uid);
  const as = await hello(srv, a.token);
  assert.equal(as.view.friends.length, 1); assert.equal(as.view.friends[0].uid, b.uid); assert.equal(as.view.friends[0].online, true);
  // 重启后仍是好友
  srv.proc.kill(); await wait(200);
  const srv2 = await startServer({ DATA_DIR: dataDir });
  const as2 = await hello(srv2, a.token);
  assert.equal(as2.view.friends.length, 1); assert.equal(as2.view.friends[0].uid, b.uid);
  as.c.close(); bws.c.close(); as2.c.close();
});

test('social: 双向申请直接成为好友；拒绝与删除', async () => {
  const srv = await startServer();
  const a = await register(srv, 'a2@example.com', '甲2');
  const b = await register(srv, 'b2@example.com', '乙2');
  await post(srv, '/api/friend/request', { uid: b.uid }, a.token);
  const cross = await post(srv, '/api/friend/request', { uid: a.uid }, b.token);
  assert.equal(cross.body.ok, true); assert.equal(cross.body.accepted, true);
  const c = await register(srv, 'c2@example.com', '丙2');
  await post(srv, '/api/friend/request', { uid: a.uid }, c.token);
  const dec = await post(srv, '/api/friend/decline', { uid: c.uid }, a.token);
  assert.equal(dec.body.ok, true); assert.ok(!dec.body.account.friends.includes(c.uid));
  const rm = await post(srv, '/api/friend/remove', { uid: a.uid }, b.token);
  assert.equal(rm.body.ok, true); assert.ok(!rm.body.account.friends.includes(a.uid));
  const as = await hello(srv, a.token);
  assert.ok(!as.view.friends.some(f => f.uid === b.uid));
  as.c.close();
});

test('social: 实时聊天仅转发给好友、不保存历史；邀请校验在线与房间', async () => {
  const srv = await startServer();
  const a = await register(srv, 'a3@example.com', '甲3');
  const b = await register(srv, 'b3@example.com', '乙3');
  const c = await register(srv, 'c3@example.com', '丙3');
  const aws = await hello(srv, a.token);
  const bws = await hello(srv, b.token);
  // 非好友不能聊天
  aws.c.send({ t: 'chat', to: b.uid, text: 'hi' });
  const err = await aws.c.waitFor(m => m.t === 'chatError');
  // step1 ok
  assert.equal(err.code, 'NOT_FRIEND');
  await post(srv, '/api/friend/request', { uid: b.uid }, a.token);
  await post(srv, '/api/friend/accept', { uid: a.uid }, b.token);
  await bws.c.waitFor(m => m.t === 'social' && m.friends.length === 1);
  // 聊天转发
  aws.c.send({ t: 'chat', to: b.uid, text: '  第一句话  ' });
  const got = await bws.c.waitFor(m => m.t === 'chat');
  assert.equal(got.text, '第一句话'); assert.equal(got.fromUid, a.uid);
  // 发送方收到 social 刷新但不会收到自己的 chat 回显；本地追加显示
  // 未绑定身份的连接不能聊天
  const anon = client(srv.url); await anon.open;
  anon.send({ t: 'chat', to: b.uid, text: 'spoof' });
  const e2 = await anon.waitFor(m => m.t === 'error');
  assert.equal(e2.code, 'NOT_LOGGED_IN');
  // 邀请：先建房，再邀请
  aws.c.send({ t: 'create', kind: 'duel', name: '甲3', session: a.token });
  const room = await aws.c.waitFor(m => m.t === 'room' && m.seat === 'p');
  aws.c.send({ t: 'invite', to: b.uid, kind: 'duel', code: room.code });
  const inv = await bws.c.waitFor(m => m.t === 'invite');
  assert.equal(inv.code, room.code); assert.equal(inv.kind, 'duel');
  assert.equal(inv.from.uid, a.uid);
  await aws.c.waitFor(m => m.t === 'inviteSent');
  // 无效房间码被拒
  aws.c.send({ t: 'invite', to: b.uid, kind: 'duel', code: 'ZZZZ' });
  const bad = await aws.c.waitFor(m => m.t === 'chatError');
  assert.equal(bad.code, 'ROOM_NOT_FOUND');
  // 非好友不能邀请
  aws.c.send({ t: 'invite', to: c.uid, kind: 'duel', code: room.code });
  const nf = await aws.c.waitFor(m => m.t === 'chatError');
  assert.equal(nf.code, 'NOT_FRIEND');
  // 对方下线后邀请被拒
  bws.c.close(); await wait(200);
  aws.c.send({ t: 'invite', to: b.uid, kind: 'duel', code: room.code });
  const off = await aws.c.waitFor(m => m.t === 'chatError');
  assert.equal(off.code, 'OFFLINE');
  assert.equal(fs.existsSync(path.join(srv.dataDir, 'chat.json')), false);
  await wait(120);
  const raw = fs.readFileSync(path.join(srv.dataDir, 'users.json'), 'utf8');
  assert.ok(!raw.includes('第一句话'), 'chat text must not be persisted');
  aws.c.close(); anon.close();
});

test('online: 在线人数与在线玩家列表（真实姓名/班级/UID），访客只看到人数', async () => {
  const srv = await startServer();
  const a = await register(srv, 'oa@example.com', '甲5');
  const b = await register(srv, 'ob@example.com', '乙5');
  const upd = await post(srv, '/api/account', { nickname: '乙5', realName: '李四', className: '高二3班' }, b.token);
  assert.equal(upd.body.ok, true, JSON.stringify(upd.body));
  const aws = await hello(srv, a.token);
  const bws = await hello(srv, b.token);
  // A 收到在线名单：含 B 的真实姓名、班级与 UID，自己标记 isSelf
  const list = await aws.c.waitFor(m => m.t === 'onlinePeople' && m.people.some(p => p.uid === b.uid));
  assert.equal(list.count, 2);
  const pb = list.people.find(p => p.uid === b.uid);
  assert.equal(pb.nickname, '乙5');
  assert.equal(pb.realName, '李四');
  assert.equal(pb.className, '高二3班');
  assert.equal(pb.isSelf, false);
  assert.equal(pb.isFriend, false);
  const pa = list.people.find(p => p.uid === a.uid);
  assert.equal(pa.isSelf, true);
  // 访客：只拿到人数，名单为空
  const anon = client(srv.url); await anon.open;
  anon.send({ t: 'hello', session: '' });
  await anon.waitFor(m => m.t === 'social');
  const guest = await anon.waitFor(m => m.t === 'onlinePeople');
  assert.equal(guest.count, 2);
  assert.deepEqual(guest.people, []);
  assert.equal(guest.needLogin, true);
  // 成为好友后在线列表的 isFriend 同步为 true
  await post(srv, '/api/friend/request', { uid: b.uid }, a.token);
  await post(srv, '/api/friend/accept', { uid: a.uid }, b.token);
  const fr = await aws.c.waitFor(m => m.t === 'onlinePeople' && m.people.some(p => p.uid === b.uid && p.isFriend));
  assert.equal(fr.people.find(p => p.uid === b.uid).isFriend, true);
  // B 下线：人数减少且 B 不在名单
  bws.c.close();
  const after = await aws.c.waitFor(m => m.t === 'onlinePeople' && m.count === 1 && !m.people.some(p => p.uid === b.uid));
  assert.equal(after.count, 1);
  assert.deepEqual(after.people.map(p => p.uid), [a.uid]);
  // 好友卡片带真实姓名与班级（供聊天标题与列表显示）
  const search = await post(srv, '/api/friend/search', { uid: b.uid }, a.token);
  assert.equal(search.body.user.realName, '李四');
  assert.equal(search.body.user.className, '高二3班');
  assert.equal(search.body.user.isFriend, true);
  aws.c.close(); anon.close();
});

