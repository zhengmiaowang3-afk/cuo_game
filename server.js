import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MOVES, canUse, newGame, resolveRound, TEAM_MAX, newTeamGame, canUseTeam, teamTargets, applyTeamRound, teamMoveNeedsTarget } from './public/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'users.json');
const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const ROUND_MS = Number(process.env.ROUND_MS) || 10000;
const TARGET_MS = Number(process.env.TARGET_MS) || 10000;
const SKILL_MS = Number(process.env.SKILL_MS) || 5000;
const FX_MS = process.env.FX_MS !== undefined ? Math.max(0, Number(process.env.FX_MS) || 0) : 3000;
const APP_VERSION = '1.7.1';
const RATING_LABELS = ['拉完了', 'NPC', '人上人', '顶级', '夯'];
function nowMs() {
  const v = Number(process.env.CUOSHOU_NOW_MS);
  return Number.isFinite(v) && v > 0 ? v : Date.now();
}
const LIMITED_TITLES = [
  { name: '喜气洋洋', desc: '2027年羊年限时称号', start: Date.parse('2026-12-31T22:00:00+08:00'), end: Date.parse('2027-01-31T00:00:00+08:00') },
];
function limitedTitleClaimable(t, at = nowMs()) { return at >= t.start && at < t.end; }
// ===== 活动：限时称号领取 + 节日赛事排名 =====
const NEWYEAR_EVENT = {
  id: 'newyear2027', kind: 'event', name: '元旦搓手晚会', desc: '2026年12月31日 22:00–1月1日 08:00 的 AI 搓手与联机搓手排名',
  start: Date.parse('2026-12-31T22:00:00+08:00'), end: Date.parse('2027-01-01T08:00:00+08:00'),
};
const EVENTS = [
  { id: 'title-xixiyangyang', kind: 'title', name: '喜气洋洋 · 限时称号', desc: '2027年羊年限时称号', title: '喜气洋洋', start: Date.parse('2026-12-31T22:00:00+08:00'), end: Date.parse('2027-01-31T00:00:00+08:00') },
  NEWYEAR_EVENT,
];
function eventState(ev, at = nowMs()) {
  if (at < ev.start) return 'upcoming';
  if (at < ev.end) return 'active';
  return ev.kind === 'event' ? 'ended' : 'expired';
}
function publicEvent(ev, me, at = nowMs()) {
  const state = eventState(ev, at);
  const out = { id: ev.id, kind: ev.kind, name: ev.name, desc: ev.desc, state, start: ev.start, end: ev.end };
  if (ev.kind === 'title') {
    out.title = ev.title;
    out.owned = !!(me && (me.limitedTitles || []).includes(ev.title));
    out.claimable = state === 'active' && !out.owned;
  }
  return out;
}
function eventStats(a) {
  if (!a.eventStats || typeof a.eventStats !== 'object') a.eventStats = {};
  const st = a.eventStats[NEWYEAR_EVENT.id];
  return { aiPlayed: (st && st.aiPlayed) || 0, aiWins: (st && st.aiWins) || 0, onlinePlayed: (st && st.onlinePlayed) || 0, onlineWins: (st && st.onlineWins) || 0 };
}
function bumpEventStats(a, key, won) {
  if (!a) return;
  const at = nowMs();
  if (!(at >= NEWYEAR_EVENT.start && at < NEWYEAR_EVENT.end)) return;
  if (!a.eventStats || typeof a.eventStats !== 'object') a.eventStats = {};
  const st = a.eventStats[NEWYEAR_EVENT.id] || { aiPlayed: 0, aiWins: 0, onlinePlayed: 0, onlineWins: 0 };
  if (key === 'ai') { st.aiPlayed++; if (won) st.aiWins++; } else { st.onlinePlayed++; if (won) st.onlineWins++; }
  a.eventStats[NEWYEAR_EVENT.id] = st;
}
function eventLeaderboard(kind, viewer) {
  const key = kind === 'online' ? 'onlineWins' : 'aiWins';
  const list = accounts.slice().sort((a, b) => {
    const sa = eventStats(a), sb = eventStats(b);
    return (sb[key] - sa[key]) || (sb.onlineWins + sb.aiWins - sa.onlineWins - sa.aiWins)
      || (sb.onlinePlayed + sb.aiPlayed - sa.onlinePlayed - sa.aiPlayed)
      || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'zh');
  });
  return list.map((a, i) => ({
    rank: i + 1, uid: a.uid, nickname: a.nickname, realName: a.realName || '', className: a.className || '', avatar: a.avatar || '', title: currentTitle(a),
    online: isOnlineUid(a.uid), stats: eventStats(a), relation: relationTo(a, viewer),
  }));
}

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
  "ALTER TABLE cuoshou_accounts ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE cuoshou_accounts ADD COLUMN IF NOT EXISTS friends JSONB NOT NULL DEFAULT '[]'",
  "ALTER TABLE cuoshou_accounts ADD COLUMN IF NOT EXISTS friend_reqs JSONB NOT NULL DEFAULT '[]'",
  "ALTER TABLE cuoshou_accounts ADD COLUMN IF NOT EXISTS limited_titles JSONB NOT NULL DEFAULT '[]'",
  "ALTER TABLE cuoshou_accounts ADD COLUMN IF NOT EXISTS update_ratings JSONB NOT NULL DEFAULT '{}'",
  "ALTER TABLE cuoshou_accounts ADD COLUMN IF NOT EXISTS event_stats JSONB NOT NULL DEFAULT '{}'",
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
    title: r.title || '',
    friends: Array.isArray(r.friends) ? r.friends : [],
    friendReqs: Array.isArray(r.friend_reqs) ? r.friend_reqs : [],
    limitedTitles: Array.isArray(r.limited_titles) ? r.limited_titles : [],
    updateRatings: (r.update_ratings && typeof r.update_ratings === 'object') ? r.update_ratings : {},
    eventStats: (r.event_stats && typeof r.event_stats === 'object') ? r.event_stats : {},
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
  for (const a of accounts) { if (!Array.isArray(a.friends)) a.friends = []; if (!Array.isArray(a.friendReqs)) a.friendReqs = []; if (!Array.isArray(a.limitedTitles)) a.limitedTitles = []; if (!a.updateRatings || typeof a.updateRatings !== 'object') a.updateRatings = {}; if (!a.eventStats || typeof a.eventStats !== 'object') a.eventStats = {}; }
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
      'INSERT INTO cuoshou_accounts (uid, account, account_lc, salt, pwd, nickname, class_name, real_name, avatar_mime, avatar_data, ai_played, ai_wins, online_played, online_wins, tokens, title, friends, friend_reqs, limited_titles, update_ratings, event_stats) ' +
      'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) ' +
      'ON CONFLICT (uid) DO UPDATE SET account=$2, account_lc=$3, salt=$4, pwd=$5, nickname=$6, class_name=$7, real_name=$8, ' +
      'avatar_mime=$9, avatar_data=$10, ai_played=$11, ai_wins=$12, online_played=$13, online_wins=$14, tokens=$15, title=$16, friends=$17, friend_reqs=$18, limited_titles=$19, update_ratings=$20, event_stats=$21',
      [a.uid, a.account, a.account.toLowerCase(), a.salt, a.pwd, a.nickname, a.className, a.realName,
       a.avatarMime || '', a.avatarData || null,
       a.stats.aiPlayed, a.stats.aiWins, a.stats.onlinePlayed, a.stats.onlineWins,
       JSON.stringify(a.tokens || []), a.title || '', JSON.stringify(a.friends || []), JSON.stringify(a.friendReqs || []), JSON.stringify(a.limitedTitles || []), JSON.stringify(a.updateRatings || {}), JSON.stringify(a.eventStats || {})],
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
    avatar: a.avatar || '', title: currentTitle(a),
    autoTitle: titleOf(a), customTitle: a.title || '',
    unlockedTitles: unlockedTitles(a),
    limitedTitles: LIMITED_TITLES.map(t => ({ name: t.name, desc: t.desc, owned: (a.limitedTitles || []).includes(t.name), claimable: limitedTitleClaimable(t) })),
    events: EVENTS.map(ev => publicEvent(ev, a)),
    stats: { aiPlayed: a.stats.aiPlayed, aiWins: a.stats.aiWins, onlinePlayed: a.stats.onlinePlayed, onlineWins: a.stats.onlineWins },
    friends: Array.isArray(a.friends) ? a.friends : [],
    friendReqs: Array.isArray(a.friendReqs) ? a.friendReqs : [],
  };
}
// 好友的对外信息（不含邮箱、密码、令牌等隐私字段）
function friendCard(acc, online = false) {
  if (!acc) return null;
  return {
    uid: acc.uid, nickname: acc.nickname, realName: acc.realName || '', className: acc.className || '',
    avatar: acc.avatar || '', title: currentTitle(acc), online: !!online,
  };
}
// ===== 排行榜与玩家主页（对外只给公开字段，不含邮箱、密码、令牌） =====
function winRate(played, wins) {
  return played > 0 ? Math.round((wins / played) * 1000) / 10 : 0;
}
function profileStats(a) {
  const s = a.stats || { aiPlayed: 0, aiWins: 0, onlinePlayed: 0, onlineWins: 0 };
  return {
    aiPlayed: s.aiPlayed || 0, aiWins: s.aiWins || 0, aiWinRate: winRate(s.aiPlayed || 0, s.aiWins || 0),
    onlinePlayed: s.onlinePlayed || 0, onlineWins: s.onlineWins || 0, onlineWinRate: winRate(s.onlinePlayed || 0, s.onlineWins || 0),
  };
}
function relationTo(acc, viewer) {
  return {
    isSelf: !!(viewer && viewer.uid === acc.uid),
    isFriend: !!(viewer && (viewer.friends || []).includes(acc.uid)),
    requested: !!(viewer && (acc.friendReqs || []).includes(viewer.uid)),
    incoming: !!(viewer && (viewer.friendReqs || []).includes(acc.uid)),
  };
}
function publicProfile(acc, viewer) {
  if (!acc) return null;
  return {
    uid: acc.uid, nickname: acc.nickname, realName: acc.realName || '', className: acc.className || '',
    avatar: acc.avatar || '', title: currentTitle(acc), online: isOnlineUid(acc.uid),
    stats: profileStats(acc), ...relationTo(acc, viewer),
  };
}
function leaderboard(kind, viewer) {
  const key = kind === 'online' ? 'onlineWins' : 'aiWins';
  const list = accounts.slice().sort((a, b) => {
    const sa = profileStats(a), sb = profileStats(b);
    return (sb[key] - sa[key]) || (sb.onlineWins + sb.aiWins - sa.onlineWins - sa.aiWins)
      || (sb.onlinePlayed + sb.aiPlayed - sa.onlinePlayed - sa.aiPlayed)
      || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'zh');
  });
  return list.map((a, i) => ({ rank: i + 1, ...publicProfile(a, viewer) }));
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
const LIMITED_TITLE_NAMES = LIMITED_TITLES.map(t => t.name);
function unlockedTitles(a) {
  const out = TITLES.filter(x => x.check(a.stats)).map(x => x.name);
  for (const name of (a.limitedTitles || [])) if (LIMITED_TITLE_NAMES.includes(name) && !out.includes(name)) out.push(name);
  return out;
}
function titleOf(a) { let t = '菜狗'; for (const x of TITLES) if (x.check(a.stats)) t = x.name; return t; }
function isPresetTitle(name) { return TITLES.some(x => x.name === name) || LIMITED_TITLE_NAMES.includes(name); }
function currentTitle(a) {
  const custom = a.title || '';
  if (!custom) return titleOf(a);
  return isPresetTitle(custom) && !unlockedTitles(a).includes(custom) ? titleOf(a) : custom;
}
function updateRatingStats(version) {
  const list = accounts
    .map(a => ({ a, r: a.updateRatings && a.updateRatings[version] }))
    .filter(x => x.r && Number.isInteger(x.r.score) && x.r.score >= 1 && x.r.score <= 5);
  list.sort((x, y) => (x.r.at || 0) - (y.r.at || 0) || String(x.a.uid).localeCompare(String(y.a.uid)));
  const counts = [0, 0, 0, 0, 0];
  for (const x of list) counts[x.r.score - 1]++;
  const total = list.length;
  const sum = list.reduce((n, x) => n + x.r.score, 0);
  const card = x => ({ uid: x.a.uid, nickname: x.a.nickname, avatar: x.a.avatar || '', title: currentTitle(x.a) });
  return {
    version, total, counts, labels: RATING_LABELS,
    average: total ? Math.round((sum / total) * 10) / 10 : 0,
    topAvatars: list.filter(x => x.r.score === 5).slice(0, 3).map(card),
    bottomAvatars: list.filter(x => x.r.score === 1).slice(0, 3).map(card),
  };
}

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
        avatar: '', avatarMime: '', avatarData: null, title: '', friends: [], friendReqs: [], limitedTitles: [], updateRatings: {}, eventStats: {},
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
      broadcastPresence();
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/title' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 1024));
      const unlocked = unlockedTitles(me);
      const want = cleanText(msg.title, 8);
      if (want && isPresetTitle(want) && !unlocked.includes(want)) { httpJson(res, 400, { ok: false, error: '该称号尚未解锁。' }); return true; }
      me.title = want;
      await saveAccounts();
      broadcastPresence();
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/title/claim' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 1024));
      const want = cleanText(msg.name, 8);
      const def = LIMITED_TITLES.find(t => t.name === want);
      if (!def) { httpJson(res, 400, { ok: false, error: '没有这个限时称号。' }); return true; }
      if (!Array.isArray(me.limitedTitles)) me.limitedTitles = [];
      if (!me.limitedTitles.includes(def.name)) {
        if (!limitedTitleClaimable(def)) { httpJson(res, 400, { ok: false, error: def.desc + '当前不可领取。' }); return true; }
        me.limitedTitles.push(def.name);
        await saveAccounts();
        broadcastPresence();
      }
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/update/rating' && req.method === 'GET') {
      const version = cleanText(url.searchParams.get('version'), 16) || APP_VERSION;
      const stats = updateRatingStats(version);
      stats.mine = me && me.updateRatings && me.updateRatings[version] ? me.updateRatings[version].score : null;
      httpJson(res, 200, { ok: true, ...stats });
      return true;
    }
    if (p === '/api/update/rating' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 1024));
      const version = cleanText(msg.version, 16) || APP_VERSION;
      const score = Number(msg.score);
      if (!Number.isInteger(score) || score < 1 || score > 5) { httpJson(res, 400, { ok: false, error: '评分必须是 1 到 5 的整数。' }); return true; }
      if (!me.updateRatings || typeof me.updateRatings !== 'object') me.updateRatings = {};
      const prevRating = me.updateRatings[version];
      me.updateRatings[version] = { score, at: (prevRating && prevRating.at) || Date.now() };
      await saveAccounts();
      const stats = updateRatingStats(version);
      stats.mine = score;
      httpJson(res, 200, { ok: true, ...stats });
      return true;
    }
    if (p === '/api/events' && req.method === 'GET') {
      const at = nowMs();
      httpJson(res, 200, { ok: true, now: at, events: EVENTS.map(ev => publicEvent(ev, me, at)) });
      return true;
    }
    if (p === '/api/events/newyear/leaderboard' && req.method === 'GET') {
      const kind = url.searchParams.get('kind') === 'online' ? 'online' : 'ai';
      const at = nowMs();
      const state = eventState(NEWYEAR_EVENT, at);
      httpJson(res, 200, { ok: true, kind, state, start: NEWYEAR_EVENT.start, end: NEWYEAR_EVENT.end, now: at, entries: eventLeaderboard(kind, me) });
      return true;
    }
    if (p === '/api/leaderboard' && req.method === 'GET') {
      const kind = url.searchParams.get('kind') === 'online' ? 'online' : 'ai';
      httpJson(res, 200, { ok: true, kind, entries: leaderboard(kind, me) });
      return true;
    }
    if (p.startsWith('/api/profile/') && req.method === 'GET') {
      const uid = decodeURIComponent(p.slice('/api/profile/'.length));
      const acc = accounts.find(a => a.uid === uid);
      if (!acc) { httpJson(res, 404, { ok: false, error: '找不到这个玩家。' }); return true; }
      httpJson(res, 200, { ok: true, profile: publicProfile(acc, me) });
      return true;
    }
    if (p === '/api/friend/search' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 4096));
      const q = cleanText(msg.uid, 32);
      if (!q) { httpJson(res, 400, { ok: false, error: '请输入好友 UID。' }); return true; }
      const target = accounts.find(a => a.uid === q);
      if (!target) { httpJson(res, 404, { ok: false, error: '找不到这个 UID。' }); return true; }
      if (target.uid === me.uid) { httpJson(res, 400, { ok: false, error: '这是你自己的 UID。' }); return true; }
      const isFriend = (me.friends || []).includes(target.uid);
      const requested = (target.friendReqs || []).includes(me.uid);
      httpJson(res, 200, { ok: true, user: { ...friendCard(target), isFriend, requested, incoming: (me.friendReqs || []).includes(target.uid) } });
      return true;
    }
    if (p === '/api/friend/request' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 4096));
      const q = cleanText(msg.uid, 32);
      const target = accounts.find(a => a.uid === q);
      if (!target) { httpJson(res, 404, { ok: false, error: '找不到这个 UID。' }); return true; }
      if (target.uid === me.uid) { httpJson(res, 400, { ok: false, error: '不能添加自己。' }); return true; }
      if (!Array.isArray(me.friends)) me.friends = []; if (!Array.isArray(target.friendReqs)) target.friendReqs = [];
      if (me.friends.includes(target.uid)) { httpJson(res, 400, { ok: false, error: '你们已经是好友了。' }); return true; }
      if (target.friendReqs.includes(me.uid)) { httpJson(res, 400, { ok: false, error: '已发送过好友申请，等待对方同意。' }); return true; }
      if ((me.friendReqs || []).includes(target.uid)) {
        // 对方也申请过：互相申请视为直接成为好友
        acceptFriend(me, target);
        httpJson(res, 200, { ok: true, accepted: true });
        return true;
      }
      target.friendReqs.push(me.uid);
      saveAccounts();
      pushToAccount(target.uid, { t: 'friendRequest', from: friendCard(me) });
      sendSocial(target.uid);
      broadcastPresence();
      httpJson(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/friend/accept' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 4096));
      const from = accounts.find(a => a.uid === cleanText(msg.uid, 32));
      if (!from || !(me.friendReqs || []).includes(from.uid)) { httpJson(res, 400, { ok: false, error: '没有待同意的好友申请。' }); return true; }
      acceptFriend(me, from);
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/friend/decline' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 4096));
      const uid = cleanText(msg.uid, 32);
      me.friendReqs = (me.friendReqs || []).filter(id => id !== uid);
      saveAccounts();
      sendSocial(me.uid);
      broadcastPresence();
      httpJson(res, 200, { ok: true, account: publicAccount(me) });
      return true;
    }
    if (p === '/api/friend/remove' && req.method === 'POST') {
      if (!me) { httpJson(res, 401, { ok: false, error: '请先登录。' }); return true; }
      const msg = JSON.parse(await readBody(req, 4096));
      const uid = cleanText(msg.uid, 32);
      me.friends = (me.friends || []).filter(id => id !== uid);
      const otherAcc = accounts.find(a => a.uid === uid);
      if (otherAcc) { otherAcc.friends = (otherAcc.friends || []).filter(id => id !== me.uid); otherAcc.friendReqs = (otherAcc.friendReqs || []).filter(id => id !== me.uid); }
      me.friendReqs = (me.friendReqs || []).filter(id => id !== uid);
      saveAccounts();
      sendSocial(me.uid);
      if (otherAcc) sendSocial(otherAcc.uid);
      broadcastPresence();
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
      bumpEventStats(me, 'ai', !!msg.won);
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
// ===== 好友 / 聊天 / 邀请（聊天记录只在内存转发，不保存） =====
const socketsByUid = new Map();
function acceptFriend(me, other) {
  if (!Array.isArray(me.friends)) me.friends = []; if (!Array.isArray(other.friends)) other.friends = [];
  if (!me.friends.includes(other.uid)) me.friends.push(other.uid);
  if (!other.friends.includes(me.uid)) other.friends.push(me.uid);
  me.friendReqs = (me.friendReqs || []).filter(id => id !== other.uid);
  other.friendReqs = (other.friendReqs || []).filter(id => id !== me.uid);
  saveAccounts();
  pushToAccount(me.uid, { t: 'friendAdded', friend: friendCard(other) });
  pushToAccount(other.uid, { t: 'friendAdded', friend: friendCard(me) });
  sendSocial(me.uid);
  sendSocial(other.uid);
  broadcastPresence();
}
function accountBySession(session) {
  if (typeof session !== 'string' || !session) return null;
  return accounts.find(a => (a.tokens || []).includes(session)) || null;
}
function bindSocial(ws, session) {
  unbindSocial(ws);
  const acc = accountBySession(session);
  socialSockets.add(ws);
  if (!acc) {
    send(ws, { t: 'social', ok: true, uid: '', friends: [], requests: [] });
    send(ws, presenceViewFor(ws));
    broadcastPresence();
    return;
  }
  ws.socialUid = acc.uid; ws.sessionToken = session;
  let set = socketsByUid.get(acc.uid);
  if (!set) { set = new Set(); socketsByUid.set(acc.uid, set); }
  set.add(ws);
  send(ws, socialView(acc));
  send(ws, presenceViewFor(ws));
  broadcastFriendStatus(acc.uid, true);
  broadcastPresence();
}
function unbindSocial(ws) {
  const uid = ws.socialUid;
  if (!uid) return;
  const set = socketsByUid.get(uid);
  if (set) { set.delete(ws); if (!set.size) socketsByUid.delete(uid); }
  ws.socialUid = null; ws.sessionToken = '';
  if (!socketsByUid.has(uid)) broadcastFriendStatus(uid, false);
}
function pushToAccount(uid, obj) {
  const set = socketsByUid.get(uid); if (!set) return;
  for (const ws of set) send(ws, obj);
}
function isOnlineUid(uid) { return socketsByUid.has(uid); }
function friendCardsFor(acc) {
  const out = [];
  for (const uid of (acc.friends || [])) {
    const f = accounts.find(a => a.uid === uid);
    if (f) out.push(friendCard(f, isOnlineUid(uid)));
  }
  return out;
}
function requestCardsFor(acc) {
  const out = [];
  for (const uid of (acc.friendReqs || [])) {
    const f = accounts.find(a => a.uid === uid);
    if (f) out.push(friendCard(f, isOnlineUid(uid)));
  }
  return out;
}
function socialView(acc) {
  const outgoing = accounts.filter(x => (x.friendReqs || []).includes(acc.uid)).map(x => x.uid);
  return { t: 'social', ok: true, uid: acc.uid, friends: friendCardsFor(acc), requests: requestCardsFor(acc), outgoing };
}
// ===== 在线人数与在线玩家列表 =====
// 规则：访客只拿得到在线人数（people 恒为空数组），完整名单只发给已登录账户。
const socialSockets = new Set();
function onlineAccounts() {
  const out = [];
  for (const uid of socketsByUid.keys()) {
    const acc = accounts.find(a => a.uid === uid);
    if (!acc) continue;
    out.push(acc);
  }
  out.sort((a, b) => String(a.nickname || '').localeCompare(String(b.nickname || ''), 'zh'));
  return out;
}
function presenceViewFor(ws) {
  const acc = ws && ws.socialUid ? accounts.find(a => a.uid === ws.socialUid) : null;
  const count = socketsByUid.size;
  if (!acc) return { t: 'onlinePeople', count, people: [], needLogin: true };
  const people = onlineAccounts().map(a => ({
    ...friendCard(a, true),
    isSelf: a.uid === acc.uid,
    isFriend: (acc.friends || []).includes(a.uid),
    requested: (a.friendReqs || []).includes(acc.uid),
    incoming: (acc.friendReqs || []).includes(a.uid),
  }));
  return { t: 'onlinePeople', count, people };
}
function broadcastPresence() {
  for (const ws of socialSockets) send(ws, presenceViewFor(ws));
}
function sendSocial(uid) {
  const acc = accounts.find(a => a.uid === uid); if (!acc) return;
  pushToAccount(uid, socialView(acc));
}
function broadcastFriendStatus(uid, online) {
  const acc = accounts.find(a => a.uid === uid); if (!acc) return;
  for (const fid of (acc.friends || [])) pushToAccount(fid, { t: 'friendStatus', uid, online: !!online });
}
function areFriends(uidA, uidB) {
  const a = accounts.find(x => x.uid === uidA), b = accounts.find(x => x.uid === uidB);
  return !!(a && b && (a.friends || []).includes(uidB) && (b.friends || []).includes(uidA));
}
function handleChat(ws, msg) {
  const from = accounts.find(a => a.uid === ws.socialUid);
  if (!from) { send(ws, { t: 'error', code: 'NOT_LOGGED_IN', message: '登录后才能聊天。' }); return; }
  const toUid = cleanText(msg.to, 32);
  const text = cleanText(msg.text, 300);
  if (!toUid || !text) return;
  if (!areFriends(from.uid, toUid)) { send(ws, { t: 'chatError', code: 'NOT_FRIEND', message: '只能和好友聊天。' }); return; }
  const target = accounts.find(a => a.uid === toUid);
  const payload = { t: 'chat', from: friendCard(from), fromUid: from.uid, to: toUid, text, at: Date.now() };
  // 只实时转发给收件人，不落库、不缓存历史；发送方本地追加显示
  pushToAccount(toUid, payload);
}
function handleInvite(ws, msg) {
  const from = accounts.find(a => a.uid === ws.socialUid);
  if (!from) { send(ws, { t: 'error', code: 'NOT_LOGGED_IN', message: '登录后才能邀请好友。' }); return; }
  const toUid = cleanText(msg.to, 32);
  if (!toUid || !areFriends(from.uid, toUid)) { send(ws, { t: 'chatError', code: 'NOT_FRIEND', message: '只能邀请好友。' }); return; }
  const kind = msg.kind === 'team' ? 'team' : 'duel';
  const code = String(msg.code || '').trim().toUpperCase();
  const room = code ? rooms.get(code) : null;
  if (!room || room.kind !== kind) { send(ws, { t: 'chatError', code: 'ROOM_NOT_FOUND', message: '房间不存在或已关闭，无法邀请。' }); return; }
  if (!isOnlineUid(toUid)) { send(ws, { t: 'chatError', code: 'OFFLINE', message: '对方当前不在线。' }); return; }
  pushToAccount(toUid, { t: 'invite', from: friendCard(from), kind, code, fromUid: from.uid });
  send(ws, { t: 'inviteSent', to: toUid });
}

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
const allConnected = room => {
  if (room.kind !== 'team') return bothConnected(room);
  const seats = Object.values(room.seats).filter(Boolean);
  return seats.length > 0 && seats.every(s => !!s.ws);
};

function remainingMs(room) {
  if (room.deadline != null) return Math.max(0, room.deadline - Date.now());
  return room.remaining != null ? room.remaining : null;
}
// 回合结算后的 3 秒特效展示期（展示期间不接受目标选择，展示结束后仍有完整选目标时间）
function fxMsLeft(room) { return room.fxUntil ? Math.max(0, room.fxUntil - Date.now()) : 0; }
function clearFxTimer(room) { if (room.fxTimer) { clearTimeout(room.fxTimer); room.fxTimer = null; } }
function armTeamFx(room) {
  clearFxTimer(room);
  room.fxUntil = null;
  if (!(FX_MS > 0) || room.phase !== 'playing') return;
  room.fxUntil = Date.now() + FX_MS;
  const round = room.game?.round;
  room.fxTimer = setTimeout(() => {
    room.fxTimer = null;
    if (room.phase !== 'playing' || !(FX_MS > 0)) return;
    if (room.game?.round !== round) return;
    broadcastView(room);
  }, FX_MS + 5);
}
function send(ws, obj) {
  if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch {} }
}
function view(room, key) {
  if (room.kind === 'team') return teamView(room, key);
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
  for (const key of Object.keys(room.seats)) {
    const ws = room.seats[key]?.ws;
    if (ws) send(ws, view(room, key));
  }
}
function broadcast(room, msg) {
  for (const key of Object.keys(room.seats)) {
    if (msg && msg.except && msg.except === key) continue;
    const ws = room.seats[key]?.ws;
    if (ws) send(ws, msg.except ? { ...msg, except: undefined } : msg);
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
  if (room.phase !== 'playing' || !allConnected(room) || room.timer) return;
  if (room.deadline != null) return;
  const base = room.kind === 'team' ? (room.stage === 'skill' ? SKILL_MS : TARGET_MS) : ROUND_MS;
  const ms = room.remaining != null ? room.remaining : base;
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
  clearFxTimer(room);
  room.fxUntil = null;
  for (const key of Object.keys(room.seats)) {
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
    bumpEventStats(a, 'online', winner === key);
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
  if (room.kind === 'team') { onTeamTimeout(room); return; }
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
  if (ws.meta && ws.meta.room && ws.meta.room.kind === 'team') { handleTeamGone(ws, { immediate }); return; }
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
    realName: a.realName, avatar: a.avatar || '', title: currentTitle(a), accountRef: a, uid: a.uid,
  } : { nickname: cleanName(msg.name, fallback), account: '', className: '', realName: '', avatar: '', title: '菜狗', uid: '' };
}

function handleCreate(ws, msg) {
  if (msg.kind === 'team') { handleTeamCreate(ws, msg); return; }
  handleGone(ws, { immediate: true });
  const code = newCode();
  const room = {
    kind: 'duel',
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
  if (room.kind === 'team') { handleTeamResume(ws, msg, room); return; }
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

// ===== 搓团（团队对战）房间 =====

const TEAM_SEAT_IDS = ['A1','A2','A3','A4','A5','A6','B1','B2','B3','B4','B5','B6'];
const teamSideOf = seat => seat[0];
const teamEnemySide = side => (side === 'A' ? 'B' : 'A');
const teamAliveSeats = room => Object.keys(room.seats).filter(k => room.seats[k] && room.game?.units?.[k]?.alive);
const teamSeatsOfSide = (room, side) => Object.keys(room.seats).filter(k => room.seats[k] && teamSideOf(k) === side);

function teamView(room, key) {
  const seat = room.seats[key];
  const lobby = room.phase === 'lobby';
  const units = [];
  if (lobby) {
    for (const id of TEAM_SEAT_IDS) {
      const s = room.seats[id];
      if (s) units.push({ id, side: teamSideOf(id), alive: true, qi: 0, ban: 0, defBan: 0, connected: !!s.ws, name: s.nickname, profile: seatProfile(s) });
    }
  } else {
    for (const id of TEAM_SEAT_IDS) {
      const s = room.seats[id], u = room.game.units[id];
      if (s && u) units.push({ id, side: u.side, alive: u.alive, qi: u.qi, ban: u.ban, defBan: u.defBan, connected: !!s.ws, name: s.nickname, profile: seatProfile(s) });
    }
  }
  const reveal = room.phase === 'over' || room.stage === 'skill';
  return {
    t: 'room', kind: 'team', code: room.code, seat: key, token: seat.token, name: seat.nickname,
    me: seatProfile(seat), side: teamSideOf(key), host: room.host,
    game: room.game,
    phase: room.phase, stage: room.stage, lobby,
    units,
    targets: reveal ? { ...room.targets } : null,
    yourTarget: (room.pendingTargets && room.pendingTargets[key]) || null,
    yourTargetSkipped: !!(room.pendingTargets && Object.prototype.hasOwnProperty.call(room.pendingTargets, key) && room.pendingTargets[key] === null),
    yourPending: room.stage === 'target' || lobby ? !!(room.pendingTargets && Object.prototype.hasOwnProperty.call(room.pendingTargets, key)) : !!(room.pendingMoves && room.pendingMoves[key]),
    targetCount: Object.keys(room.pendingTargets || {}).length, moveCount: Object.keys(room.pendingMoves || {}).length,
    msLeft: Math.max(0, (remainingMs(room) || 0) - fxMsLeft(room)), roundMs: room.stage === 'skill' ? SKILL_MS : TARGET_MS, stageMs: room.stage === 'skill' ? SKILL_MS : TARGET_MS,
    fxMsLeft: fxMsLeft(room),
    history: room.history,
    again: { you: !!room.again[key], count: Object.keys(room.again).length, total: Object.keys(room.seats).length },
    paused: room.phase === 'playing' && !allConnected(room),
    maxTeam: TEAM_MAX,
  };
}

function handleTeamCreate(ws, msg) {
  handleGone(ws, { immediate: true });
  const code = newCode();
  const seat = 'A1';
  const room = {
    kind: 'team', code, seats: {}, game: null, history: [],
    pendingTargets: {}, pendingMoves: {}, targets: {}, again: {},
    phase: 'lobby', stage: 'target', host: seat,
    timer: null, deadline: null, remaining: null, disconnectTimers: {},
    lastActivity: Date.now(),
  };
  room.seats[seat] = { token: newToken(), ws, ...seatInfo(msg, '玩家') };
  ws.meta = { room, seat };
  rooms.set(code, room);
  send(ws, teamView(room, seat));
}

function handleTeamJoin(ws, msg, room) {
  handleGone(ws, { immediate: true });
  if (room.phase !== 'lobby') { send(ws, { t: 'error', code: 'ROOM_STARTED', message: '房间已开始对局，无法加入。' }); return; }
  const counts = { A: teamSeatsOfSide(room, 'A').length, B: teamSeatsOfSide(room, 'B').length };
  let side = (msg.side === 'A' || msg.side === 'B') ? msg.side : (counts.A <= counts.B ? 'A' : 'B');
  const freeSeat = side => TEAM_SEAT_IDS.find(id => teamSideOf(id) === side && !room.seats[id]);
  if (!freeSeat(side)) side = teamEnemySide(side);
  const seat = freeSeat(side);
  if (!seat) { send(ws, { t: 'error', code: 'ROOM_FULL', message: '房间已满（每队最多 6 人）。' }); return; }
  const info = seatInfo(msg, '玩家');
  room.seats[seat] = { token: newToken(), ws, ...info };
  ws.meta = { room, seat };
  touch(room);
  broadcast(room, { t: 'notice', message: info.nickname + ' 加入 ' + side + ' 队', except: seat });
  broadcastView(room);
}

function handleTeamSwitch(ws, msg) {
  const meta = ws.meta; if (!meta || meta.room.kind !== 'team') return;
  const { room, seat } = meta;
  const fail = (code, message) => { send(ws, { t: 'error', code, message }); send(ws, teamView(room, seat)); };
  if (room.seats[seat]?.ws !== ws) { fail('NOT_IN_ROOM', '你不在房间中。'); return; }
  if (room.phase !== 'lobby') { fail('NOT_LOBBY', '对局已开始，不能换队。'); return; }
  const side = msg.side;
  if (side !== 'A' && side !== 'B') { fail('BAD_SIDE', '无效的队伍。'); return; }
  if (teamSideOf(seat) === side) { send(ws, teamView(room, seat)); return; }
  const target = TEAM_SEAT_IDS.find(id => teamSideOf(id) === side && !room.seats[id]);
  if (!target) { fail('SIDE_FULL', '该队已满（6 人）。'); return; }
  const s = room.seats[seat];
  if (room.disconnectTimers[seat]) { clearTimeout(room.disconnectTimers[seat]); room.disconnectTimers[seat] = null; }
  delete room.seats[seat]; room.seats[target] = s;
  if (room.host === seat) room.host = target;
  ws.meta = { room, seat: target };
  touch(room);
  broadcastView(room);
}

function handleTeamStart(ws, msg) {
  const meta = ws.meta; if (!meta || meta.room.kind !== 'team') return;
  const { room, seat } = meta;
  const fail = (code, message) => send(ws, { t: 'error', code, message });
  if (room.seats[seat]?.ws !== ws) { fail('NOT_IN_ROOM', '你不在房间中。'); return; }
  if (room.phase !== 'lobby') { fail('NOT_LOBBY', '对局已经开始。'); return; }
  if (room.host !== seat) { fail('NOT_HOST', '只有房主可以开始对局。'); return; }
  const a = teamSeatsOfSide(room, 'A'), b = teamSeatsOfSide(room, 'B');
  if (!a.length || !b.length) { fail('NEED_OPPONENT', '对方至少需要 1 人才能开始。'); return; }
  if (!allConnected(room)) { fail('NOT_CONNECTED', '有玩家掉线，等待重连后再开始。'); return; }
  startTeamGame(room);
}

function startTeamGame(room) {
  const a = teamSeatsOfSide(room, 'A').sort(), b = teamSeatsOfSide(room, 'B').sort();
  room.game = newTeamGame({ A: a, B: b });
  room.history = [];
  room.pendingTargets = {}; room.pendingMoves = {}; room.targets = {}; room.again = {};
  room.phase = 'playing'; room.stage = 'target';
  room.remaining = TARGET_MS; room.deadline = null;
  stopRoundTimer(room);
  room.remaining = TARGET_MS;
  startRoundTimer(room);
  touch(room);
  broadcast(room, { t: 'rematch' });
  broadcastView(room);
}

function handleTeamResume(ws, msg, room) {
  const token = String(msg.token || '');
  const seatKey = Object.keys(room.seats).find(k => room.seats[k] && room.seats[k].token === token);
  if (!seatKey) { send(ws, { t: 'error', code: 'SEAT_GONE', message: '座位已失效，请重新加入房间。' }); return; }
  handleGone(ws, { immediate: false });
  const seat = room.seats[seatKey];
  if (seat.ws && seat.ws !== ws) { const old = seat.ws; seat.ws = null; try { old.close(4000, 'replaced'); } catch {} }
  seat.ws = ws;
  const a = sessionAccount(msg);
  if (a) Object.assign(seat, seatInfo(msg, seat.nickname));
  else if (typeof msg.name === 'string' && msg.name.trim()) seat.nickname = cleanName(msg.name, seat.nickname);
  ws.meta = { room, seat: seatKey };
  if (room.disconnectTimers[seatKey]) { clearTimeout(room.disconnectTimers[seatKey]); room.disconnectTimers[seatKey] = null; }
  touch(room);
  if (room.phase === 'playing' && allConnected(room) && room.deadline == null && room.timer == null) startRoundTimer(room);
  send(ws, teamView(room, seatKey));
  broadcastView(room);
}

function handleTeamGone(ws, { immediate = false } = {}) {
  const meta = ws.meta; if (!meta) return;
  ws.meta = null;
  const { room, seat } = meta;
  const seatObj = room.seats[seat];
  if (!seatObj || seatObj.ws !== ws) return;
  seatObj.ws = null;
  touch(room);
  if (room.phase === 'lobby') {
    if (room.disconnectTimers[seat]) { clearTimeout(room.disconnectTimers[seat]); room.disconnectTimers[seat] = null; }
    delete room.seats[seat];
    if (!Object.keys(room.seats).length) { deleteRoom(room); return; }
    if (room.host === seat) room.host = TEAM_SEAT_IDS.find(id => room.seats[id]);
    broadcast(room, { t: 'notice', message: (seatObj.nickname || '玩家') + ' 离开了房间。' });
    broadcastView(room);
    return;
  }
  if (room.phase === 'playing') pauseRoundTimer(room);
  if (immediate) { onTeamDisconnectTimeout(room, seat); return; }
  if (room.disconnectTimers[seat]) clearTimeout(room.disconnectTimers[seat]);
  room.disconnectTimers[seat] = setTimeout(() => onTeamDisconnectTimeout(room, seat), RECONNECT_MS);
  broadcast(room, { t: 'notice', message: (seatObj.nickname || '玩家') + ' 掉线了，等待重连…', except: seat });
  broadcastView(room);
}

function onTeamDisconnectTimeout(room, seat) {
  room.disconnectTimers[seat] = null;
  const seatObj = room.seats[seat];
  if (!seatObj || seatObj.ws) return;
  if (room.phase !== 'playing') {
    // 对局结束后掉线：直接移除
    delete room.seats[seat];
    if (!Object.keys(room.seats).length) { deleteRoom(room); return; }
    if (room.host === seat) room.host = TEAM_SEAT_IDS.find(id => room.seats[id]);
    broadcastView(room);
    return;
  }
  const side = teamSideOf(seat);
  const enemy = teamEnemySide(side);
  // 移出座位并让其单位阵亡
  delete room.seats[seat];
  if (room.game.units[seat]) room.game.units[seat].alive = false;
  delete room.pendingTargets[seat]; delete room.pendingMoves[seat]; delete room.again[seat];
  if (room.host === seat) room.host = TEAM_SEAT_IDS.find(id => room.seats[id]);
  const left = teamSeatsOfSide(room, side);
  const enemyLeft = teamSeatsOfSide(room, enemy);
  if (!left.length || !enemyLeft.length) {
    let winner = null;
    if (!left.length && !enemyLeft.length) winner = 'draw';
    else winner = left.length ? side : enemy;
    finishTeam(room, { winner, reason: 'empty', events: [{ type: 'teamEmpty', side: left.length ? enemy : side }] });
    return;
  }
  // 继续当前阶段：若剩余存活单位已提交齐，则推进
  if (room.phase === 'playing') {
    maybeAdvanceTeam(room);
    if (room.phase === 'playing' && room.deadline == null) startRoundTimer(room);
    broadcastView(room);
  }
}

function maybeAdvanceTeam(room) {
  if (room.phase !== 'playing') return;
  const alive = teamAliveSeats(room);
  if (!alive.length) return;
  if (room.stage === 'target') {
    if (alive.every(id => Object.prototype.hasOwnProperty.call(room.pendingTargets, id))) beginTeamSkillStage(room);
  } else if (room.stage === 'skill') {
    if (alive.every(id => room.pendingMoves[id])) settleTeamRound(room);
  }
}

function beginTeamSkillStage(room) {
  const alive = teamAliveSeats(room);
  const targets = {};
  for (const id of alive) {
    if (!Object.prototype.hasOwnProperty.call(room.pendingTargets, id)) {
      const en = teamTargets(room.game, id);
      room.pendingTargets[id] = en[0] || null;
    }
    targets[id] = room.pendingTargets[id] || null;
  }
  room.targets = targets;
  clearFxTimer(room);
  room.fxUntil = null;
  room.stage = 'skill';
  room.pendingMoves = {};
  stopRoundTimer(room);
  room.remaining = SKILL_MS;
  startRoundTimer(room);
  touch(room);
  broadcastView(room);
}

function settleTeamRound(room) {
  const alive = teamAliveSeats(room);
  const actions = {};
  for (const id of alive) {
    actions[id] = { target: room.targets[id] || null, move: room.pendingMoves[id] || 'charge' };
  }
  const before = room.game;
  const res = applyTeamRound(before, actions);
  room.game = res.next;
  const entry = {
    round: before.round,
    moves: res.actions || actions,
    targets: Object.fromEntries(Object.entries(res.actions || actions).map(([id, a]) => [id, a.target])),
    events: res.events, state: res.next, over: res.over, winner: res.winner, reason: 'play',
  };
  if (res.invalid && Object.keys(res.invalid).length) entry.invalid = res.invalid;
  pushHistory(room, entry);
  stopRoundTimer(room);
  room.pendingTargets = {}; room.pendingMoves = {}; room.targets = {};
  room.again = {};
  if (res.over) { finishTeam(room, entry, { recorded: true }); return; }
  room.stage = 'target';
  room.phase = 'playing';
  armTeamFx(room);
  room.remaining = TARGET_MS + FX_MS;
  startRoundTimer(room);
  touch(room);
  broadcast(room, { t: 'roundResult', ...entry, msLeft: Math.max(0, (remainingMs(room) || 0) - fxMsLeft(room)), fxMsLeft: fxMsLeft(room) });
  broadcastView(room);
}

function finishTeam(room, entry, { recorded = false } = {}) {
  stopRoundTimer(room);
  clearFxTimer(room);
  room.fxUntil = FX_MS > 0 ? Date.now() + FX_MS : null;
  room.pendingTargets = {}; room.pendingMoves = {}; room.targets = {}; room.again = {};
  room.phase = 'over';
  room.game = { ...room.game, over: true, winner: entry.winner };
  const last = recorded ? entry : { round: room.game.round, moves: entry.moves || null, events: entry.events, state: room.game, over: true, winner: entry.winner, reason: entry.reason };
  if (!recorded) pushHistory(room, last);
  touch(room);
  bumpTeamStats(room, entry.winner);
  broadcast(room, { t: 'roundResult', ...last, msLeft: null, fxMsLeft: fxMsLeft(room) });
  broadcastView(room);
}

function bumpTeamStats(room, winner) {
  for (const key of Object.keys(room.seats)) {
    const seat = room.seats[key], a = seat && seat.accountRef;
    if (!a) continue;
    a.stats.onlinePlayed++;
    if (winner === teamSideOf(key)) a.stats.onlineWins++;
    bumpEventStats(a, 'online', winner === teamSideOf(key));
  }
  saveAccounts();
}

function onTeamTimeout(room) {
  room.timer = null; room.deadline = null; room.remaining = null;
  clearFxTimer(room);
  room.fxUntil = null;
  if (room.phase !== 'playing') return;
  if (room.stage === 'target') { beginTeamSkillStage(room); return; }
  // 技能阶段超时：未提交的按 charge 补齐结算
  const alive = teamAliveSeats(room);
  for (const id of alive) if (!room.pendingMoves[id]) room.pendingMoves[id] = 'charge';
  settleTeamRound(room);
}

function handleTeamTarget(ws, msg) {
  const meta = ws.meta; if (!meta || meta.room.kind !== 'team') return;
  const { room, seat } = meta;
  const fail = (code, message) => { send(ws, { t: 'error', code, message }); send(ws, teamView(room, seat)); };
  if (room.seats[seat]?.ws !== ws) { fail('NOT_IN_ROOM', '你不在房间中。'); return; }
  if (room.phase !== 'playing') { fail('NOT_PLAYING', '对局未在进行中。'); return; }
  if (room.stage !== 'target' && room.stage !== 'skill') { fail('WRONG_STAGE', '现在不是选择目标阶段。'); return; }
  if (room.stage === 'target' && fxMsLeft(room) > 0) { fail('FX_ACTIVE', '回合特效展示中，请稍候。'); return; }
  if (!room.game.units[seat]?.alive) { fail('DEAD', '你的角色已阵亡。'); return; }
  if (msg.round !== room.game.round) { fail('WRONG_ROUND', '回合已变化，请重试。'); return; }
  const target = msg.target == null ? null : msg.target;
  if (target !== null && !teamTargets(room.game, seat).includes(target)) { fail('BAD_TARGET', '目标必须是存活的敌人。'); return; }
  if (room.stage === 'skill') {
    if (room.pendingMoves[seat]) { fail('ALREADY_MOVED', '本回合已出招，不能更换目标。'); return; }
    room.targets[seat] = target;
    room.pendingTargets[seat] = target;
    touch(room);
    broadcastView(room);
    return;
  }
  room.pendingTargets[seat] = target;
  touch(room);
  maybeAdvanceTeam(room);
  if (room.phase === 'playing') broadcastView(room);
}

function handleTeamMove(ws, msg) {
  const meta = ws.meta; if (!meta || meta.room.kind !== 'team') return;
  const { room, seat } = meta;
  const fail = (code, message) => { send(ws, { t: 'error', code, message }); send(ws, teamView(room, seat)); };
  if (room.seats[seat]?.ws !== ws) { fail('NOT_IN_ROOM', '你不在房间中。'); return; }
  if (room.phase !== 'playing') { fail('NOT_PLAYING', '对局未在进行中。'); return; }
  if (room.stage !== 'skill') { fail('WRONG_STAGE', '现在不是选择技能阶段。'); return; }
  if (!room.game.units[seat]?.alive) { fail('DEAD', '你的角色已阵亡。'); return; }
  if (msg.round !== room.game.round) { fail('WRONG_ROUND', '回合已变化，请重试。'); return; }
  const move = msg.move;
  if (!MOVES[move]) { fail('BAD_MOVE', '无效的招式。'); return; }
  if (room.pendingMoves[seat]) { fail('ALREADY_MOVED', '本回合已出招。'); return; }
  if (!canUseTeam(room.game, seat, move)) { fail('CANNOT_USE', '气不足或防具被禁用。'); return; }
  if (teamMoveNeedsTarget(move) && !room.targets[seat]) {
    const en = teamTargets(room.game, seat);
    if (!en.length) { fail('BAD_TARGET', '没有可选的目标。'); return; }
    room.targets[seat] = en[0];
    room.pendingTargets[seat] = en[0];
  }
  room.pendingMoves[seat] = move;
  touch(room);
  maybeAdvanceTeam(room);
  if (room.phase === 'playing') broadcastView(room);
}

function handleTeamAgain(ws) {
  const meta = ws.meta; if (!meta || meta.room.kind !== 'team') return;
  const { room, seat } = meta;
  if (room.seats[seat]?.ws !== ws) return;
  if (room.phase !== 'over') return;
  room.again[seat] = true;
  touch(room);
  // 已掉线座位在对局结束时移除后再判断
  const connected = Object.keys(room.seats).filter(k => room.seats[k] && room.seats[k].ws);
  const disconnected = Object.keys(room.seats).filter(k => room.seats[k] && !room.seats[k].ws);
  for (const k of disconnected) { delete room.seats[k]; if (room.host === k) room.host = TEAM_SEAT_IDS.find(id => room.seats[id]); }
  const sides = { A: teamSeatsOfSide(room, 'A'), B: teamSeatsOfSide(room, 'B') };
  if (!sides.A.length || !sides.B.length) { broadcastView(room); return; }
  if (connected.every(k => room.again[k])) startTeamGame(room);
  else broadcastView(room);
}

wss.on('connection', ws => {
  ws.meta = null;
  ws.socialUid = null; ws.sessionToken = '';
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'create': handleCreate(ws, msg); break;
      case 'join': {
        const c = String(msg.code || '').trim().toUpperCase();
        const r = rooms.get(c);
        if (r && r.kind === 'team') handleTeamJoin(ws, msg, r); else handleJoin(ws, msg);
        break;
      }
      case 'resume': handleResume(ws, msg); break;
      case 'switch_side': handleTeamSwitch(ws, msg); break;
      case 'start': handleTeamStart(ws, msg); break;
      case 'target': handleTeamTarget(ws, msg); break;
      case 'move': if (ws.meta?.room?.kind === 'team') handleTeamMove(ws, msg); else handleMove(ws, msg); break;
      case 'again': if (ws.meta?.room?.kind === 'team') handleTeamAgain(ws); else handleAgain(ws); break;
      case 'leave': handleGone(ws, { immediate: true }); break;
      case 'hello': bindSocial(ws, msg.session); break;
      case 'chat': handleChat(ws, msg); break;
      case 'invite': handleInvite(ws, msg); break;
      default: send(ws, { t: 'error', code: 'UNKNOWN', message: '未知消息。' });
    }
  });
  ws.on('close', () => {
    const wasSocial = socialSockets.delete(ws);
    unbindSocial(ws);
    if (wasSocial) broadcastPresence();
    handleGone(ws, { immediate: false });
  });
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
