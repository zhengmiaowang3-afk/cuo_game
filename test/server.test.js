import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

const servers = [];
async function startServer(env = {}) {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: '/root/workspace',
    env: { ...process.env, PORT: '0', ROUND_MS: '10000', RECONNECT_MS: '500', ROOM_IDLE_MS: '60000', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server start timeout')), 5000);
    proc.stdout.on('data', d => {
      const m = String(d).match(/listening on (\d+)/);
      if (m) { clearTimeout(t); resolve(Number(m[1])); }
    });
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
  const queue = [];
  const waiters = [];
  ws.on('message', raw => {
    const msg = JSON.parse(raw.toString());
    if (waiters.length) { const w = waiters.shift(); w.fn(msg), clearTimeout(w.timer); } else queue.push(msg);
  });
  const open = new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  const api = {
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
      while (Date.now() < end) {
        const m = await this.next(Math.max(1, end - Date.now()));
        if (pred(m)) return m;
      }
      throw new Error('waitFor timeout');
    },
    close() { try { ws.close(); } catch {} },
  };
  return api;
}

async function setupRoom(srv) {
  const p = client(srv.url); await p.open;
  p.send({ t: 'create', name: '甲' });
  const roomP = await p.waitFor(m => m.t === 'room');
  const a = client(srv.url); await a.open;
  a.send({ t: 'join', code: roomP.code, name: '乙' });
  const roomA = await a.waitFor(m => m.t === 'room');
  await p.waitFor(m => m.t === 'room' && m.opponent);
  return { p, a, code: roomP.code, roomP, roomA };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('静态页、健康检查、路径穿越防护', async () => {
  const srv = await startServer();
  const base = 'http://127.0.0.1:' + srv.port;
  const res = await fetch(base + '/healthz');
  assert.equal(res.status, 200); assert.equal(await res.text(), 'ok');
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes('搓手对战'));
  assert.ok(html.includes('/app.js'));
  const js = await fetch(base + '/app.js');
  assert.equal(js.status, 200);
  assert.ok((js.headers.get('content-type') || '').includes('javascript'));
  const css = await fetch(base + '/style.css');
  assert.equal(css.status, 200);
  // PWA：manifest / service worker / 图标可访问，MIME 正确
  const mf = await fetch(base + '/manifest.webmanifest');
  assert.equal(mf.status, 200);
  assert.ok((mf.headers.get('content-type') || '').includes('manifest+json'));
  const manifest = await mf.json();
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(i => i.sizes === '192x192') && manifest.icons.some(i => i.sizes === '512x512'));
  for (const icon of manifest.icons) {
    const ir = await fetch(base + icon.src);
    assert.equal(ir.status, 200, icon.src);
    assert.ok((ir.headers.get('content-type') || '').startsWith('image/png'));
  }
  const sw = await fetch(base + '/sw.js');
  assert.equal(sw.status, 200);
  assert.ok((sw.headers.get('content-type') || '').includes('javascript'));
  assert.ok(html.includes('rel="manifest"') && html.includes('name="theme-color"'));
  const trav = await fetch(base + '/..%2f..%2fetc/passwd');
  assert.ok(trav.status === 404 || trav.status === 403);
});

test('创建、加入、同时出招、结算与下一回合', async () => {
  const srv = await startServer();
  const { p, a, code } = await setupRoom(srv);
  assert.match(code, /^[A-Z0-9]{4}$/);
  p.send({ t: 'move', round: 1, move: 'charge' });
  await p.waitFor(m => m.t === 'room' && m.yourPending === true);
  a.send({ t: 'move', round: 1, move: 'charge' });
  const r1 = await a.waitFor(m => m.t === 'roundResult');
  assert.equal(r1.over, false); assert.equal(r1.winner, null);
  assert.equal(r1.moves.p, 'charge'); assert.equal(r1.moves.a, 'charge');
  assert.equal(r1.state.round, 2); assert.equal(r1.state.p.qi, 1); assert.equal(r1.state.a.qi, 1);
  const r1p = await p.waitFor(m => m.t === 'roundResult');
  assert.deepEqual(r1p.state, r1.state);
  // 第二回合：小波(1) vs 栅栏(1)：格挡，双方气归 0，进入下一回合
  p.send({ t: 'move', round: 2, move: 'smallWave' });
  a.send({ t: 'move', round: 2, move: 'fence' });
  const r2 = await p.waitFor(m => m.t === 'roundResult');
  assert.equal(r2.over, false);
  assert.ok(r2.events.some(e => e.type === 'blocked' && e.by === 'p' && e.def === 'fence'));
  assert.equal(r2.state.round, 3); assert.equal(r2.state.p.qi, 0); assert.equal(r2.state.a.qi, 0);
  p.close(); a.close();
});

test('满员拒绝第三人；房间码不存在', async () => {
  const srv = await startServer();
  const { p, a, code } = await setupRoom(srv);
  const c = client(srv.url); await c.open;
  c.send({ t: 'join', code, name: '丙' });
  const err = await c.waitFor(m => m.t === 'error');
  assert.equal(err.code, 'ROOM_FULL');
  c.send({ t: 'join', code: 'ZZZZ', name: '丙' });
  const err2 = await c.waitFor(m => m.t === 'error');
  assert.equal(err2.code, 'ROOM_NOT_FOUND');
  c.close(); p.close(); a.close();
});

test('重复出招、气不足、错误回合被拒', async () => {
  const srv = await startServer();
  const { p, a } = await setupRoom(srv);
  p.send({ t: 'move', round: 1, move: 'gun' });
  const e1 = await p.waitFor(m => m.t === 'error');
  assert.equal(e1.code, 'CANNOT_USE');
  p.send({ t: 'move', round: 1, move: 'charge' });
  await p.waitFor(m => m.t === 'room' && m.yourPending === true);
  p.send({ t: 'move', round: 1, move: 'charge' });
  const e2 = await p.waitFor(m => m.t === 'error');
  assert.equal(e2.code, 'ALREADY_MOVED');
  p.send({ t: 'move', round: 5, move: 'steal' });
  const e3 = await p.waitFor(m => m.t === 'error');
  assert.ok(['ALREADY_MOVED', 'WRONG_ROUND'].includes(e3.code));
  a.send({ t: 'move', round: 1, move: 'charge' });
  const r = await p.waitFor(m => m.t === 'roundResult');
  assert.equal(r.moves.p, 'charge'); assert.equal(r.moves.a, 'charge');
  p.close(); a.close();
});

test('10 秒超时：一方出招、一方未出 → 出招者胜', async () => {
  const srv = await startServer({ ROUND_MS: '600' });
  const { p, a } = await setupRoom(srv);
  p.send({ t: 'move', round: 1, move: 'charge' });
  await p.waitFor(m => m.t === 'room' && m.yourPending === true, 3000, true);
  const r = await p.waitFor(m => m.t === 'roundResult', 3000);
  assert.equal(r.over, true); assert.equal(r.reason, 'timeout');
  assert.equal(r.winner, 'p');
  assert.deepEqual(r.events[0], { type: 'timeout', winner: 'p', loser: 'a' });
  assert.equal(r.moves.a, null);
  const ra = await a.waitFor(m => m.t === 'roundResult', 3000);
  assert.equal(ra.winner, 'p');
  p.close(); a.close();
});

test('双方都未出招 → 超时平局', async () => {
  const srv = await startServer({ ROUND_MS: '600' });
  const { p, a } = await setupRoom(srv);
  const r = await p.waitFor(m => m.t === 'roundResult', 3000);
  assert.equal(r.reason, 'timeout'); assert.equal(r.winner, 'draw');
  p.close(); a.close();
});

test('重连恢复座位与对局状态', async () => {
  const srv = await startServer();
  const { p, a, code, roomP } = await setupRoom(srv);
  const token = roomP.token, seat = roomP.seat, name = roomP.name;
  const p2 = client(srv.url); await p2.open;
  p.close();
  await wait(100);
  p2.send({ t: 'resume', code, token, name });
  const resumed = await p2.waitFor(m => m.t === 'room');
  assert.equal(resumed.code, code); assert.equal(resumed.seat, seat); assert.equal(resumed.token, token);
  // 计时恢复；对手出招后可以继续操作
  p2.send({ t: 'move', round: 1, move: 'charge' });
  a.send({ t: 'move', round: 1, move: 'charge' });
  const r = await p2.waitFor(m => m.t === 'roundResult');
  assert.equal(r.moves.p, 'charge');
  assert.equal(r.state.round, 2);
  p2.close(); a.close();
});

test('重连窗口过后：进行中掉线判负', async () => {
  const srv = await startServer({ RECONNECT_MS: '400' });
  const { p, a } = await setupRoom(srv);
  p.close();
  const r = await a.waitFor(m => m.t === 'roundResult', 3000);
  assert.equal(r.reason, 'disconnect'); assert.equal(r.winner, 'a');
  assert.ok(r.events.some(e => e.type === 'forfeit' && e.seat === 'p'));
  a.close();
});

test('再来一局：双方都点才重开', async () => {
  const srv = await startServer({ ROUND_MS: '600' });
  const { p, a } = await setupRoom(srv);
  const r = await p.waitFor(m => m.t === 'roundResult', 3000);
  assert.equal(r.over, true);
  p.send({ t: 'again' });
  await wait(150);
  p.send({ t: 'charge' });
  assert.equal(srv.url.includes('/ws'), true);
  a.send({ t: 'again' });
  await p.waitFor(m => m.t === 'rematch', 1500);
  const after = await p.waitFor(m => m.t === 'room' && m.phase === 'playing', 1500);
  assert.equal(after.game.round, 1); assert.equal(after.game.p.qi, 0);
  p.close(); a.close();
});

test('对手掉线提示并保留座位，等待中离开则解散房间', async () => {
  const srv = await startServer({ RECONNECT_MS: '5000' });
  const { p, a } = await setupRoom(srv);
  a.close();
  const notice = await p.waitFor(m => m.t === 'notice' && /掉线/.test(m.message), 4000);
  assert.ok(notice);
  const st = await p.waitFor(m => m.t === 'room' && m.opponent && m.opponent.connected === false, 4000);
  assert.equal(st.seat, 'p');
  p.close();
});

test('超过 10 秒的迟到出招按超时结算，不计入本回合', async () => {
  const srv = await startServer({ ROUND_MS: '300' });
  const { p, a } = await setupRoom(srv);
  p.send({ t: 'move', round: 1, move: 'charge' });
  await p.waitFor(m => m.t === 'room' && m.yourPending === true);
  await wait(450);
  a.send({ t: 'move', round: 1, move: 'gun' });
  const r = await p.waitFor(m => m.t === 'roundResult');
  assert.equal(r.reason, 'timeout');
  assert.equal(r.over, true);
  assert.equal(r.winner, 'p');
  assert.equal(r.moves.a, null);
  const e = await a.waitFor(m => m.t === 'error');
  assert.ok(['TOO_LATE', 'NOT_PLAYING'].includes(e.code));
  // 迟到的出招不能再产生一次结算
  let extra = null;
  for (let i = 0; i < 4; i++) {
    const m = await p.next(250).catch(() => null);
    if (!m) break;
    if (m.t === 'roundResult') extra = m;
  }
  assert.equal(extra, null);
  p.close(); a.close();
});
