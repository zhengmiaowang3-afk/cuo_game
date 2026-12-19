import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MOVES, canUse, newGame, resolveRound } from './public/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const ROUND_MS = Number(process.env.ROUND_MS) || 10000;
const RECONNECT_MS = Number(process.env.RECONNECT_MS) || 120000;
const ROOM_IDLE_MS = Number(process.env.ROOM_IDLE_MS) || 30 * 60 * 1000;
const MAX_HISTORY = 300;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); res.end('Bad Request'); return; }
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : 'ok');
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end('Bad Request'); return; }
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(pathname));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : 'Not Found');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const rooms = new Map();

function newCode() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const bytes = crypto.randomBytes(4);
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    if (!rooms.has(code)) return code;
  }
  throw new Error('could not allocate room code');
}
const newToken = () => crypto.randomBytes(18).toString('base64url');
function cleanName(name, fallback = '玩家') {
  if (typeof name !== 'string') return fallback;
  const s = name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 12);
  return s || fallback;
}
const touch = room => { room.lastActivity = Date.now(); };
const other = key => (key === 'p' ? 'a' : 'p');
const bothConnected = room => !!(room.seats.p?.ws && room.seats.a?.ws);

function remainingMs(room) {
  if (room.deadline != null) return Math.max(0, room.deadline - Date.now());
  return room.remaining != null ? room.remaining : null;
}
function send(ws, obj) {
  if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch {} }
}
function view(room, key) {
  const opp = room.seats[other(key)];
  return {
    t: 'room', code: room.code, seat: key, token: room.seats[key].token, name: room.seats[key].name,
    opponent: opp ? { name: opp.name, connected: !!opp.ws } : null,
    game: room.game, phase: room.phase,
    yourPending: !!room.pending[key], oppPending: !!room.pending[other(key)],
    again: { you: !!room.again[key], opp: !!room.again[other(key)] },
    msLeft: remainingMs(room), roundMs: ROUND_MS, history: room.history,
    paused: room.phase === 'playing' && !bothConnected(room),
  };
}
function broadcastView(room) {
  for (const key of ['p', 'a']) {
    const ws = room.seats[key]?.ws;
    if (ws) send(ws, view(room, key));
  }
}
function broadcast(room, msg) {
  for (const key of ['p', 'a']) {
    const ws = room.seats[key]?.ws;
    if (ws) send(ws, msg);
  }
}
function clearRoundTimer(room) {
  if (room.timer) { clearTimeout(room.timer); room.timer = null; }
}
function pauseRoundTimer(room) {
  clearRoundTimer(room);
  if (room.deadline != null) { room.remaining = Math.max(0, room.deadline - Date.now()); room.deadline = null; }
}
function stopRoundTimer(room) {
  clearRoundTimer(room);
  room.deadline = null;
  room.remaining = null;
}
function startRoundTimer(room) {
  if (room.phase !== 'playing' || !bothConnected(room) || room.timer) return;
  if (room.deadline != null) return;
  const ms = room.remaining != null ? room.remaining : ROUND_MS;
  room.remaining = null;
  const delay = Math.max(0, ms);
  room.deadline = Date.now() + delay;
  room.timer = setTimeout(() => onRoundTimeout(room), delay);
}
function pushHistory(room, entry) {
  room.history.push(entry);
  if (room.history.length > MAX_HISTORY) room.history.splice(0, room.history.length - MAX_HISTORY);
}
function deleteRoom(room) {
  stopRoundTimer(room);
  for (const key of ['p', 'a']) {
    if (room.disconnectTimers[key]) { clearTimeout(room.disconnectTimers[key]); room.disconnectTimers[key] = null; }
    const ws = room.seats[key]?.ws;
    if (ws) { ws.meta = null; send(ws, { t: 'closed', message: '房间已关闭。' }); }
  }
  rooms.delete(room.code);
}
function resetToWaiting(room) {
  room.game = newGame();
  room.history = [];
  room.pending = { p: null, a: null };
  room.again = { p: false, a: false };
  room.phase = 'waiting';
  stopRoundTimer(room);
  touch(room);
}

function applyMoves(room) {
  const p = room.pending.p, a = room.pending.a;
  if (!p || !a) return;
  const before = room.game;
  const res = resolveRound(before, p, a);
  room.game = res.next;
  const entry = {
    round: before.round, moves: { p, a }, events: res.events, state: res.next,
    over: res.over, winner: res.winner, reason: 'play',
  };
  pushHistory(room, entry);
  stopRoundTimer(room);
  room.pending = { p: null, a: null };
  if (res.over) {
    room.phase = 'over';
    room.again = { p: false, a: false };
  } else {
    room.phase = 'playing';
    room.remaining = ROUND_MS;
    startRoundTimer(room);
  }
  touch(room);
  broadcast(room, { t: 'roundResult', ...entry, msLeft: remainingMs(room) });
  broadcastView(room);
}

function onRoundTimeout(room) {
  room.timer = null;
  room.deadline = null;
  room.remaining = null;
  if (room.phase !== 'playing') return;
  const pMoved = !!room.pending.p, aMoved = !!room.pending.a;
  if (pMoved && aMoved) { applyMoves(room); return; }
  let winner = null;
  if (pMoved && !aMoved) winner = 'p';
  else if (aMoved && !pMoved) winner = 'a';
  else winner = 'draw';
  const loser = winner === 'draw' ? 'both' : other(winner);
  const moves = { p: room.pending.p || null, a: room.pending.a || null };
  room.pending = { p: null, a: null };
  room.game = { ...room.game, over: true, winner };
  room.phase = 'over';
  room.again = { p: false, a: false };
  const entry = {
    round: room.game.round, moves, events: [{ type: 'timeout', winner, loser }],
    state: room.game, over: true, winner, reason: 'timeout',
  };
  pushHistory(room, entry);
  stopRoundTimer(room);
  touch(room);
  broadcast(room, { t: 'roundResult', ...entry, msLeft: null });
  broadcastView(room);
}

function evictSeat(room, key) {
  const seat = room.seats[key];
  if (!seat) return;
  if (room.disconnectTimers[key]) { clearTimeout(room.disconnectTimers[key]); room.disconnectTimers[key] = null; }
  room.seats[key] = null;
  const oppKey = other(key);
  if (!room.seats[oppKey]) { deleteRoom(room); return; }
  resetToWaiting(room);
  broadcast(room, { t: 'notice', message: '对手已离开，等待新对手加入…' });
  broadcastView(room);
}

function onDisconnectTimeout(room, key) {
  room.disconnectTimers[key] = null;
  const seat = room.seats[key];
  if (!seat || seat.ws) return;
  if (room.phase === 'playing') {
    const oppKey = other(key);
    if (!room.seats[oppKey]?.ws) { evictSeat(room, key); return; }
    stopRoundTimer(room);
    room.pending = { p: null, a: null };
    room.game = { ...room.game, over: true, winner: oppKey };
    room.phase = 'over';
    room.again = { p: false, a: false };
    const entry = {
      round: room.game.round, moves: null,
      events: [{ type: 'forfeit', seat: key, winner: oppKey }],
      state: room.game, over: true, winner: oppKey, reason: 'disconnect',
    };
    pushHistory(room, entry);
    touch(room);
    broadcast(room, { t: 'roundResult', ...entry, msLeft: null });
    broadcastView(room);
    return;
  }
  evictSeat(room, key);
}

function handleGone(ws, { immediate = false } = {}) {
  const meta = ws.meta;
  if (!meta) return;
  ws.meta = null;
  const { room, seat } = meta;
  const seatObj = room.seats[seat];
  if (!seatObj || seatObj.ws !== ws) return; // replaced by a newer connection
  seatObj.ws = null;
  touch(room);
  if (room.phase === 'waiting') { deleteRoom(room); return; }
  if (room.phase === 'playing') pauseRoundTimer(room);
  if (room.disconnectTimers[seat]) { clearTimeout(room.disconnectTimers[seat]); room.disconnectTimers[seat] = null; }
  if (immediate) {
    if (room.phase === 'playing') onDisconnectTimeout(room, seat);
    else evictSeat(room, seat);
    return;
  }
  room.disconnectTimers[seat] = setTimeout(() => onDisconnectTimeout(room, seat), RECONNECT_MS);
  if (room.phase === 'playing') {
    const opp = room.seats[other(seat)];
    if (opp && opp.ws) send(opp.ws, { t: 'notice', message: '对手掉线，等待重连…（2 分钟内回来有效）' });
  }
  broadcastView(room);
}

function handleCreate(ws, msg) {
  handleGone(ws, { immediate: true });
  const code = newCode();
  const room = {
    code, seats: { p: null, a: null }, game: newGame(), history: [],
    pending: { p: null, a: null }, again: { p: false, a: false },
    phase: 'waiting', timer: null, deadline: null, remaining: null,
    disconnectTimers: { p: null, a: null }, lastActivity: Date.now(),
  };
  room.seats.p = { token: newToken(), ws, name: cleanName(msg.name) };
  ws.meta = { room, seat: 'p' };
  rooms.set(code, room);
  send(ws, view(room, 'p'));
}

function handleJoin(ws, msg) {
  const code = String(msg.code || '').trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) { send(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: '没有这个房间，可能房间码输错了。' }); return; }
  handleGone(ws, { immediate: true });
  const seatKey = !room.seats.p ? 'p' : (!room.seats.a ? 'a' : null);
  if (!seatKey) { send(ws, { t: 'error', code: 'ROOM_FULL', message: '房间已满（两位玩家已就位）。' }); return; }
  room.seats[seatKey] = { token: newToken(), ws, name: cleanName(msg.name) };
  ws.meta = { room, seat: seatKey };
  touch(room);
  if (room.seats.p && room.seats.a && room.phase === 'waiting') {
    room.game = newGame();
    room.history = [];
    room.pending = { p: null, a: null };
    room.again = { p: false, a: false };
    room.phase = 'playing';
    room.remaining = ROUND_MS;
    startRoundTimer(room);
  }
  if (room.phase === 'playing' && bothConnected(room) && room.deadline == null && room.timer == null) {
    startRoundTimer(room);
  }
  broadcastView(room);
  broadcast(room, { t: 'notice', message: cleanName(msg.name) + ' 加入了房间', except: seatKey });
}

function handleResume(ws, msg) {
  const code = String(msg.code || '').trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) { send(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: '房间已过期或不存在，请重新创建。' }); return; }
  const token = String(msg.token || '');
  const seatKey = ['p', 'a'].find(k => room.seats[k] && room.seats[k].token === token);
  if (!seatKey) { send(ws, { t: 'error', code: 'SEAT_GONE', message: '座位已失效，请重新加入房间。' }); return; }
  handleGone(ws, { immediate: false });
  const seat = room.seats[seatKey];
  if (seat.ws && seat.ws !== ws) {
    const old = seat.ws;
    seat.ws = null;
    try { old.close(4000, 'replaced'); } catch {}
  }
  seat.ws = ws;
  if (typeof msg.name === 'string' && msg.name.trim()) seat.name = cleanName(msg.name, seat.name);
  ws.meta = { room, seat: seatKey };
  if (room.disconnectTimers[seatKey]) { clearTimeout(room.disconnectTimers[seatKey]); room.disconnectTimers[seatKey] = null; }
  touch(room);
  if (room.phase === 'playing' && bothConnected(room) && room.deadline == null && room.timer == null) {
    startRoundTimer(room);
  }
  send(ws, view(room, seatKey));
  broadcastView(room);
}

function handleMove(ws, msg) {
  const meta = ws.meta;
  if (!meta) { send(ws, { t: 'error', code: 'NOT_IN_ROOM', message: '你不在房间中。' }); return; }
  const { room, seat } = meta;
  const fail = (code, message) => {
    send(ws, { t: 'error', code, message });
    send(ws, view(room, seat));
  };
  if (room.seats[seat]?.ws !== ws) { fail('NOT_IN_ROOM', '你不在房间中。'); return; }
  if (room.phase !== 'playing') { fail('NOT_PLAYING', '对局未在进行中。'); return; }
  if (!room.seats.p || !room.seats.a) { fail('NOT_PLAYING', '对手尚未就位。'); return; }
  // 严格 10 秒：即使计时器回调还没执行，超过截止时间的出招也先按超时结算
  if (room.deadline != null && Date.now() >= room.deadline) {
    onRoundTimeout(room);
    send(ws, { t: 'error', code: 'TOO_LATE', message: '已超过 10 秒，本回合按超时结算。' });
    return;
  }
  const move = msg.move;
  if (!MOVES[move]) { fail('BAD_MOVE', '无效的招式。'); return; }
  if (room.pending[seat]) { fail('ALREADY_MOVED', '本回合已出招。'); return; }
  if (msg.round !== room.game.round) { fail('WRONG_ROUND', '回合已变化，请重试。'); return; }
  if (!canUse(room.game, seat, move)) { fail('CANNOT_USE', '气不足或小盾被禁用。'); return; }
  room.pending[seat] = move;
  touch(room);
  if (room.pending.p && room.pending.a) applyMoves(room);
  else broadcastView(room);
}

function handleAgain(ws) {
  const meta = ws.meta;
  if (!meta) return;
  const { room, seat } = meta;
  if (room.seats[seat]?.ws !== ws) return;
  if (room.phase !== 'over') return;
  const oppKey = other(seat);
  const opp = room.seats[oppKey];
  if (!opp || !opp.ws) {
    if (opp) { evictSeat(room, oppKey); }
    else { resetToWaiting(room); broadcastView(room); }
    return;
  }
  room.again[seat] = true;
  touch(room);
  if (room.again.p && room.again.a) {
    room.game = newGame();
    room.history = [];
    room.pending = { p: null, a: null };
    room.again = { p: false, a: false };
    room.phase = 'playing';
    room.remaining = ROUND_MS;
    stopRoundTimer(room);
    startRoundTimer(room);
    broadcast(room, { t: 'rematch' });
    broadcastView(room);
  } else {
    broadcastView(room);
  }
}

wss.on('connection', ws => {
  ws.meta = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'create': handleCreate(ws, msg); break;
      case 'join': handleJoin(ws, msg); break;
      case 'resume': handleResume(ws, msg); break;
      case 'move': handleMove(ws, msg); break;
      case 'again': handleAgain(ws); break;
      case 'leave': handleGone(ws, { immediate: true }); break;
      default: send(ws, { t: 'error', code: 'UNKNOWN', message: '未知消息。' });
    }
  });
  ws.on('close', () => handleGone(ws, { immediate: false }));
  ws.on('error', () => {});
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { try { ws.terminate(); } catch {} continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    if (now - room.lastActivity > ROOM_IDLE_MS) deleteRoom(room);
  }
}, 30000);
heartbeat.unref?.();

server.listen(PORT, '0.0.0.0', () => {
  console.log('cuoshou server listening on ' + server.address().port);
});

process.on('SIGTERM', () => {
  for (const room of [...rooms.values()]) deleteRoom(room);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
});
