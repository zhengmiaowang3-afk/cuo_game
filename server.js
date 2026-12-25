import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MOVES, canUse, newGame, resolveRound } from './public/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'users.json');
const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const ROUND_MS = Number(process.env.ROUND_MS) || 10000;
const RECONNECT_MS = Number(process.env.RECONNECT_MS) || 120000;
const ROOM_IDLE_MS = Number(process.env.ROOM_IDLE_MS) || 30 * 60 * 1000;
const MAX_HISTORY = 300;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};
const MAX_AVATAR_BYTES = 512 * 1024;
const AVATAR_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const extToMime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

// ===== 账号存储（账户名唯一、姓名唯一；密码加盐哈希） =====
// 有 DATABASE_URL 时持久化到 Neon/Postgres，否则回退到本地 data/users.json
const DATABASE_URL = process.env.DATABASE_URL || '';
const USE_DB = DATABASE_URL.length > 0;
let pool = null;
let accounts = [];
let saveChain = Promise.resolve();
const SCHEMA_SQL = [
  "CREATE TABLE IF NOT EXISTS cuoshou_accounts (uid TEXT PRIMARY KEY, account TEXT NOT NULL, account_lc TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, pwd TEXT NOT NULL, nickname TEXT NOT NULL, class_name TEXT NOT NULL, real_name TEXT NOT NULL, avatar_mime TEXT NOT NULL DEFAULT '', avatar_data BYTEA, ai_played INT NOT NULL DEFAULT 0, ai_wins INT NOT NULL DEFAULT 0, online_played INT NOT NULL DEFAULT 0, online_wins INT NOT NULL DEFAULT 0, tokens JSONB NOT NULL DEFAULT '[]', created_at TIMESTAMPTZ NOT NULL DEFAULT now())",
  'DROP INDEX IF EXISTS cuoshou_accounts_name_idx',
  "CREATE UNIQUE INDEX IF NOT EXISTS cuoshou_accounts_name_idx ON cuoshou_accounts (class_name, real_name) WHERE class_name <> '' AND real_name <> ''",
];
function rowToAccount(r) {
  const av = r.avatar_data && r.avatar_data.length ? r.avatar_data : null;
  return {
    uid: r.uid, account: r.account, salt: r.salt, pwd: r.pwd,
    nickname: r.nickname, className: r.class_name, realName: r.real_name,
    avatarMime: r.avatar_mime || '', avatarData: av,
    avatar: av ? '/avatars/' + r.uid + (AVATAR_MIME[r.avatar_mime] || '.png') : '',
    stats: { aiPlayed: r.ai_played || 0, aiWins: r.ai_wins || 0, onlinePlayed: r.online_played || 0, onlineWins: r.online_wins || 0 },
    tokens: Array.isArray(r.tokens) ? r.tokens : [],
  };
}
async function initStorage() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (USE_DB) {
    const pg = await import('pg');
    const Pool = pg.Pool || pg.default.Pool;
    // pg 8 会对连接串里的 sslmode=require/prefer/verify-ca 打安全警告（未来版本语义会变）。
    // 这里自己处理 SSL：去掉 sslmode / channel_binding，再显式传 ssl。
    let dbUrl = DATABASE_URL;
    try {
      const u = new URL(DATABASE_URL);
      u.searchParams.delete('sslmode');
      u.searchParams.delete('channel_binding');
      dbUrl = u.toString();
    } catch {}
    pool = new Pool({ connectionString: dbUrl, connectionTimeoutMillis: 8000, ssl: /sslmode=disable/.test(DATABASE_URL) ? false : { rejectUnauthorized: false } });
    try {
      for (const stmt of SCHEMA_SQL) await pool.query(stmt);
      const res = await pool.query('SELECT * FROM cuoshou_accounts');
      accounts = res.rows.map(rowToAccount);
    } catch (e) {
      console.error('database init failed, falling back to local file store:', e.message);
      pool = null;
    }
  }
  if (!pool) {
    try { accounts = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); if (!Array.isArray(accounts)) accounts = []; } catch { accounts = []; }
  }
}
await initStorage();
async function persistAccounts() {
  if (!pool) {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(accounts));
    fs.renameSync(tmp, DATA_FILE);
    return;
  }
  for (const a of accounts) {
    await pool.query(
      'INSERT INTO cuoshou_accounts (uid, account, account_lc, salt, pwd, nickname, class_name, real_name, avatar_mime, avatar_data, ai_played, ai_wins, online_played, online_wins, tokens) ' +
      'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ' +
      'ON CONFLICT (uid) DO UPDATE SET account=$2, account_lc=$3, salt=$4, pwd=$5, nickname=$6, class_name=$7, real_name=$8, ' +
      'avatar_mime=$9, avatar_data=$10, ai_played=$11, ai_wins=$12, online_played=$13, online_wins=$14, tokens=$15',
      [a.uid, a.account, a.account.toLowerCase(), a.salt, a.pwd, a.nickname, a.className, a.realName,
       a.avatarMime || '', a.avatarData || null,
       a.stats.aiPlayed, a.stats.aiWins, a.stats.onlinePlayed, a.stats.onlineWins,
       JSON.stringify(a.tokens || [])],
    );
  }
}
function saveAccounts() {
  saveChain = saveChain.then(persistAccounts).catch(e => { console.error('save accounts failed:', e.message); });
  return saveChain;
}
function hashPwd(pwd, salt) { return crypto.scryptSync(pwd, salt, 32).toString('hex'); }
function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}
function saveAvatar(uid, mime, b64) {
  const parsed = parseAvatar(mime, b64);
  if (!parsed) return null;
  const avDir = path.join(DATA_DIR, 'avatars');
  fs.mkdirSync(avDir, { recursive: true });
  const file = uid + parsed.ext;
  for (const e of Object.values(AVATAR_MIME)) {
    if (e !== parsed.ext) { try { fs.unlinkSync(path.join(avDir, uid + e)); } catch {} }
  }
  fs.writeFileSync(path.join(avDir, file), parsed.buf);
  return '/avatars/' + file;
}
function parseAvatar(mime, b64) {
  const ext = AVATAR_MIME[mime];
  if (!ext) return null;
  if (typeof b64 !== 'string' || b64.length > Math.ceil(MAX_AVATAR_BYTES / 3) * 4 + 8) return null;
  const comma = b64.indexOf(',');
  const data = comma >= 0 ? b64.slice(comma + 1) : b64;
  let buf;
  try { buf = Buffer.from(data, 'base64'); } catch { return null; }
  if (!buf.length || buf.length > MAX_AVATAR_BYTES) return null;
  const sig = { 'image/png': '89504e47', 'image/jpeg': 'ffd8ff', 'image/gif': '474946', 'image/webp': '524946' }[mime];
  if (buf.subarray(0, 4).toString('hex').slice(0, sig.length) !== sig) return null;
  return { buf, ext, mime };
}
function applyAvatar(account, mime, b64) {
  const parsed = parseAvatar(mime, b64);
  if (!parsed) return false;
  if (pool) {
    account.avatarMime = parsed.mime;
    account.avatarData = parsed.buf;
    account.avatar = '/avatars/' + account.uid + parsed.ext;
  } else {
    const file = saveAvatar(account.uid, mime, b64);
    if (!file) return false;
    account.avatar = file;
    account.avatarMime = parsed.mime;
  }
  return true;
}
function publicAccount(a) {
  if (!a) return null;
  return {
    uid: a.uid, account: a.account, nickname: a.nickname,
    email: a.account,
    className: a.className, realName: a.realName,
    avatar: a.avatar || '', title: titleOf(a),
    stats: { aiPlayed: a.stats.aiPlayed, aiWins: a.stats.aiWins, onlinePlayed: a.stats.onlinePlayed, onlineWins: a.stats.onlineWins },
  };
}
const TITLES = [
  { name: '菜狗', check: () => true },
  { name: '搓人', check: s => s.aiPlayed >= 1 },
  { name: '搓王', check: s => s.aiWins >= 10 },
  { name: '搓圣', check: s => s.aiWins >= 20 && s.onlinePlayed >= 10 },
  { name: '搓帝', check: s => s.aiWins >= 50 && s.onlineWins >= 3 },
  { name: '搓仙', check: s => s.aiWins >= 70 && s.onlineWins >= 10 },
  { name: '搓尊', check: s => s.aiWins >= 100 && s.onlineWins >= 20 },
  { name: '搓祖', check: s => s.aiWins >= 150 && s.onlineWins >= 30 },
  { name: '搓宗', check: s => s.aiWins >= 200 && s.onlineWins >= 50 },
];
function titleOf(a) { let t = '菜狗'; for (const x of TITLES) if (x.check(a.stats)) t = x.name; return t; }
function findAccount(account) { return accounts.find(a => a.account.toLowerCase() === String(account || '').trim().toLowerCase()); }
function findByName(className, realName) {
  if (!className || !realName) return null;
  return accounts.find(a => a.className === className && a.realName === realName);
}
function newUid() {
  for (;;) { const id = crypto.randomBytes(8).toString('hex'); if (!accounts.some(a => a.uid === id)) return id; }
}
function validateAccountInput(msg, current) {
  const email = cleanText(msg.email || msg.account, 60).toLowerCase();
  const password = typeof msg.password === 'string' ? msg.password.trim() : '';
  const nickname = cleanText(msg.nickname, 12) || email.split('@')[0].slice(0, 12) || '玩家';
  const className = cleanText(msg.className, 20);
  const realName = cleanText(msg.realName, 12);
  if (!current) {
    if (!email) return { error: '请填写邮箱。' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: '请填写正确的邮箱地址。' };
    if (email.length > 60) return { error: '邮箱地址太长了。' };
  }
  if (className && !realName) return { error: '班级和姓名要么都填，要么都不填。' };
  if (realName && !className) return { error: '班级和姓名要么都填，要么都不填。' };
  if (current ? (password && password.length < 4) : password.length < 4) return { error: '密码至少 4 个字符。' };
  const sameAccount = findAccount(email);
  if (sameAccount && (!current || sameAccount.uid !== current.uid)) return { error: '该邮箱已被注册。' };
  const sameName = findByName(className, realName);
  if (sameName && (!current || sameName.uid !== current.uid)) return { error: '该班级姓名已注册，一个姓名只能注册一次。' };
  return { account: email, email, password, nickname, className, realName };
}

function httpJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > maxBytes) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function handleApi(req, res, url) {
  if (!url.pathname.startsWith('/api/')) return false;
  const p = url.pathname;
  try {
    if (p === '/api/register' && req.method === 'POST') {
      const msg = JSON.parse(await readBody(req, 8192));
      const v = validateAccountInput(msg, null);
      if (v.error) { httpJson(res, 400, { ok: false, error: v.error }); return true; }
      const uid = newUid(), salt = crypto.randomBytes(16).toString('hex');
      const a = {
        uid, account: v.account, salt, pwd: hashPwd(v.password, salt),
        nickname: v.nickname, className: v.className, realName: v.realName,
        avatar: '', avatarMime: '', avatarData: null,
        stats: { aiPlayed: 0, aiWins: 0, onlinePlayed: 0, onlineWins: 0 }, tokens: [],
      };
      if (msg.avatar) applyAvatar(a, msg.avatarMime, msg.avatar);
      accounts.push(a); await saveAccounts();
      const token = crypto.randomBytes(24).toString('base64url');
      a.tokens = [token];
      await saveAccounts();
      httpJson(res, 200, { ok: true, token, account: publicAccount(a) });
      return true;
    }
    if (p === '/api/login' && req.method === 'POST') {
      const msg = JSON.parse(await readBody(req, 8192));
      const a = findAccount(msg.email || msg.account);
      if (!a || hashPwd(String(msg.password || ''), a.salt) !== a.pwd) {
        httpJson(res, 401, { ok: false, error: '账户或密码错误。' }); return true;
      }
      const token = crypto.randomBytes(24).toString('base64url');
      a.tokens = (a.tokens || []).slice(-7).concat(token);
      await saveAccounts();
      httpJson(res, 200, { ok: true, token, account: publicAccount(a) });
      return true;
    }
    const auth = req.headers.authorization || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const me = bearer ? accounts.find(a => (a.tokens || []).includes(bearer)) : null;
    if (p === '/api/me' && req.method === 'GET') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/account' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 1024 * 1024));
      const v = validateAccountInput({ ...msg, account: me.account }, me);
      if (v.error) { httpJson(res, 400, { ok: false, error: v.error }); return true; }
      if (v.password) { me.salt = crypto.randomBytes(16).toString('hex'); me.pwd = hashPwd(v.password, me.salt); }
      me.nickname = v.nickname; me.className = v.className; me.realName = v.realName;
      if (msg.clearAvatar) { me.avatar = ''; me.avatarMime = ''; me.avatarData = null; }
      if (msg.avatar) {
        const okAv = applyAvatar(me, msg.avatarMime, msg.avatar);
        if (!okAv) { httpJson(res, 400, { ok: false, error: '头像格式或大小不支持（PNG/JPG/WebP/GIF，≤512KB）。' }); return true; }
      }
      await saveAccounts();
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/avatar' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 1024 * 1024));
      if (msg.clear) { me.avatar = ''; me.avatarMime = ''; me.avatarData = null; await saveAccounts(); httpJson(res, 200, { ok: true, account: publicAccount(me) }); return true; }
      if (!applyAvatar(me, msg.avatarMime, msg.avatar)) { httpJson(res, 400, { ok: false, error: '头像格式或大小不支持（PNG/JPG/WebP/GIF，≤512KB）。' }); return true; }
      await saveAccounts();
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/stats/ai' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 4096));
      me.stats.aiPlayed++;
      if (msg.won) me.stats.aiWins++;
      await saveAccounts();
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    httpJson(res, 404, { ok: false, error: 'Not Found' });
  } catch (e) {
    httpJson(res, 400, { ok: false, error: '请求无效或文件过大。' });
  }
  return true;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && !req.url.startsWith('/api/')) {
    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); res.end('Bad Request'); return; }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(() => { try { httpJson(res, 400, { ok: false, error: '请求无效或文件过大。' }); } catch {} });
    return;
  }
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : 'ok');
    return;
  }
  if (url.pathname.startsWith('/avatars/')) {
    const file = path.basename(url.pathname);
    if (!/^[a-f0-9]{16}\.(png|jpg|webp|gif)$/.test(file)) { res.writeHead(404); res.end('Not Found'); return; }
    const uid = file.slice(0, 16), ext = '.' + file.slice(17);
    if (pool) {
      const acc = accounts.find(a => a.uid === uid && a.avatarData && AVATAR_MIME[a.avatarMime] === ext);
      if (!acc) { res.writeHead(404); res.end('Not Found'); return; }
      res.writeHead(200, { 'content-type': acc.avatarMime, 'cache-control': 'public, max-age=3600' });
      res.end(req.method === 'HEAD' ? undefined : acc.avatarData);
      return;
    }
    const fp = path.join(avatarDir, file);
    fs.readFile(fp, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not Found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)], 'cache-control': 'public, max-age=3600' });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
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

// 头像目录（仅图片）
const avatarDir = path.join(DATA_DIR, 'avatars');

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
function sessionAccount(msg) {
  if (typeof msg.session !== 'string' || !msg.session) return null;
  return accounts.find(a => (a.tokens || []).includes(msg.session)) || null;
}
function seatProfile(seat) {
  return {
    name: seat.nickname, nickname: seat.nickname, account: seat.account, className: seat.className,
    realName: seat.realName, avatar: seat.avatar || '', title: seat.title || '菜狗', uid: seat.uid || '',
  };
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
    t: 'room', code: room.code, seat: key, token: room.seats[key].token, name: room.seats[key].nickname,
    me: seatProfile(room.seats[key]),
    opponent: opp ? { ...seatProfile(opp), connected: !!opp.ws } : null,
    opponentConnected: opp ? !!opp.ws : false,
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
function bumpStats(room, winner) {
  for (const key of ['p', 'a']) {
    const seat = room.seats[key], a = seat && seat.accountRef;
    if (!a) continue;
    a.stats.onlinePlayed++;
    if (winner === key) a.stats.onlineWins++;
  }
  saveAccounts();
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
    bumpStats(room, res.winner);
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
  bumpStats(room, winner);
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
    bumpStats(room, oppKey);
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
  if (!seatObj || seatObj.ws !== ws) return;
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

function seatInfo(msg, fallback) {
  const a = sessionAccount(msg);
  return a ? {
    nickname: a.nickname, account: a.account, className: a.className,
    realName: a.realName, avatar: a.avatar || '', title: titleOf(a), accountRef: a, uid: a.uid,
  } : { nickname: cleanName(msg.name, fallback), account: '', className: '', realName: '', avatar: '', title: '菜狗', uid: '' };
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
  room.seats.p = { token: newToken(), ws, ...seatInfo(msg, '玩家') };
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
  const info = seatInfo(msg, '玩家');
  room.seats[seatKey] = { token: newToken(), ws, ...info };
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
  broadcast(room, { t: 'notice', message: info.nickname + ' 加入了房间', except: seatKey });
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
  const a = sessionAccount(msg);
  if (a) Object.assign(seat, seatInfo(msg, seat.nickname));
  else if (typeof msg.name === 'string' && msg.name.trim()) seat.nickname = cleanName(msg.name, seat.nickname);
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
