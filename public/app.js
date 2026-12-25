import { MOVES, ORDER, CAP, ATTACKS, canUse, resolveRound } from '/rules.js';

const $ = id => document.getElementById(id);
const SKILL = { easy: 0.35, normal: 0.62, hard: 0.78 };
const DIFF_NAME = { easy: '菜狗', normal: '入门', hard: '搓区' };

const online = {
  mode: 'single', active: false, ws: null, code: null, token: null, seat: null,
  game: null, phase: 'waiting', pendingMe: false, opponent: null, msLeft: null,
  roundMs: 10000, history: [], loggedCount: 0, meName: '玩家', round: 0,
  reconnectTimer: null, reconnectDelay: 500, intentional: false, paused: false,
  startedForGame: false,
};

// ===== 账号系统 =====
const DEFAULT_AVATAR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#dbe5e3"/><circle cx="32" cy="24" r="11" fill="#0f7f78"/><path d="M12 58c2-12 10-18 20-18s18 6 20 18z" fill="#0f7f78"/></svg>';
const DEFAULT_AVATAR_URL = 'data:image/svg+xml;utf8,' + encodeURIComponent(DEFAULT_AVATAR);
const TITLES = [
  { name: '菜狗', desc: '默认称号', req: [] },
  { name: '搓人', desc: '游玩 AI 对战 1 次', req: ['游玩 AI 对战 1 次'] },
  { name: '搓王', desc: '获胜 AI 对战 10 次', req: ['获胜 AI 对战 10 次'] },
  { name: '搓圣', desc: '获胜 AI 对战 20 次，游玩联机对战 10 次', req: ['获胜 AI 对战 20 次', '游玩联机对战 10 次'] },
  { name: '搓帝', desc: '获胜 AI 对战 50 次，获胜联机对战 3 次', req: ['获胜 AI 对战 50 次', '获胜联机对战 3 次'] },
  { name: '搓仙', desc: '获胜 AI 对战 70 次，获胜联机对战 10 次', req: ['获胜 AI 对战 70 次', '获胜联机对战 10 次'] },
  { name: '搓尊', desc: '获胜 AI 对战 100 次，获胜联机对战 20 次', req: ['获胜 AI 对战 100 次', '获胜联机对战 20 次'] },
  { name: '搓祖', desc: '获胜 AI 对战 150 次，获胜联机对战 30 次', req: ['获胜 AI 对战 150 次', '获胜联机对战 30 次'] },
  { name: '搓宗', desc: '获胜 AI 对战 200 次，获胜联机对战 50 次', req: ['获胜 AI 对战 200 次', '获胜联机对战 50 次'] },
];
const user = {
  token: (() => { try { return localStorage.getItem('cuoshou_session') || ''; } catch (e) { return ''; } })(),
  account: null,
};
const guest = { active: false, name: '匿名玩家' };
let guestIntent = null;
function setSession(token, account) {
  user.token = token || ''; user.account = account || null;
  try {
    if (user.token) localStorage.setItem('cuoshou_session', user.token);
    else localStorage.removeItem('cuoshou_session');
  } catch (e) {}
  updateAccountUI();
}
async function api(path, body) {
  const opts = { method: body ? 'POST' : 'GET', headers: {} };
  if (user.token) opts.headers.Authorization = 'Bearer ' + user.token;
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(path, opts);
  let data = {}; try { data = await res.json(); } catch (e) {}
  return data;
}
function avatarSrc(url) { return url || DEFAULT_AVATAR_URL; }
function updateAccountUI() {
  const a = user.account;
  $('nav-account').textContent = a ? (a.nickname || a.account) : (guest.active ? '匿名中' : '注册 / 登录');
  const label = $('dock-account-label');
  if (label) label.textContent = a ? '账户' : (guest.active ? '匿名' : '账户');
  const gb = $('auth-guest');
  if (gb) gb.style.display = a ? 'none' : '';
}
function profileHTML(p, isMe) {
  const avatar = avatarSrc(p && p.avatar);
  const name = escapeHTML((p && (p.nickname || p.account)) || (isMe ? '你' : '等待对手'));
  const title = p && p.title ? '<span class="tag">' + escapeHTML(p.title) + '</span>' : '';
  const sub = p && p.className && p.realName
    ? '<div class="who-sub">' + escapeHTML(p.className + ' ' + p.realName) + '</div>' : '';
  return '<div class="who-id"><img class="who-avatar" src="' + avatar + '" alt=""><div class="who-meta"><b>' + name + '</b>' + sub + '</div>' + title + '</div>';
}
function escapeHTML(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function openSheet(id) { $(id).classList.add('open'); }
function closeSheet(id) { $(id).classList.remove('open'); }
document.querySelectorAll('[data-close-sheet]').forEach(b => {
  b.onclick = () => closeSheet(b.dataset.closeSheet);
});
document.querySelectorAll('.sheet-mask').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m) closeSheet(m.id); });
});
function showToast(text, bad) {
  const el = $('toast');
  el.textContent = text || '';
  el.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2600);
}
function readAvatarFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) { resolve(null); return; }
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { reject(new Error('仅支持 PNG / JPG / WebP / GIF 图片。')); return; }
    if (file.size > 512 * 1024) { reject(new Error('头像不能超过 512KB。')); return; }
    const fr = new FileReader();
    fr.onload = () => resolve({ mime: file.type, data: String(fr.result) });
    fr.onerror = () => reject(new Error('读取图片失败。'));
    fr.readAsDataURL(file);
  });
}
function formAccount() {
  return {
    email: $('auth-email').value.trim(),
    password: $('auth-password').value,
    nickname: $('auth-nickname').value.trim(),
    className: $('auth-class').value.trim(),
    realName: $('auth-realname').value.trim(),
  };
}
function setAuthMode(reg) {
  $('auth-title').textContent = reg ? '注册账户' : '登录账户';
  $('auth-submit').textContent = reg ? '注册并登录' : '登录';
  $('auth-nickname-row').hidden = !reg;
  $('auth-class-row').hidden = !reg;
  $('auth-realname-row').hidden = !reg;
  $('auth-switch').textContent = reg ? '已有账户？去登录' : '还没有账户？去注册';
  $('auth-switch').onclick = () => setAuthMode(!reg);
  $('auth-error').textContent = '';
}
setAuthMode(false);
$('auth-guest').onclick = () => {
  setSession('', null);
  guest.active = true;
  guest.name = '匿名玩家';
  const intent = guestIntent; guestIntent = null;
  closeSheet('auth-sheet');
  showToast('匿名游玩中：数据不会保存');
  updateAccountUI();
  if (intent === 'online' && online.mode !== 'online') switchMode('online');
  else render();
};
$('auth-form').addEventListener('submit', async e => {
  e.preventDefault();
  const reg = $('auth-nickname-row').hidden === false;
  const body = formAccount();
  if (!reg) { delete body.nickname; delete body.className; delete body.realName; }
  $('auth-submit').disabled = true;
  try {
    const res = await api(reg ? '/api/register' : '/api/login', body);
    if (!res.ok) { $('auth-error').textContent = res.error || '操作失败。'; return; }
    setSession(res.token, res.account);
    guest.active = false; guest.name = '';
    closeSheet('auth-sheet');
    $('auth-password').value = '';
    const intent = guestIntent; guestIntent = null;
    showToast(reg ? '注册成功，欢迎 ' + res.account.nickname : '欢迎回来，' + res.account.nickname);
    if (intent === 'online' && online.mode !== 'online') switchMode('online');
    if (online.mode === 'online') render();
  } catch (err) { $('auth-error').textContent = '无法连接服务器。'; }
  finally { $('auth-submit').disabled = false; }
});
function renderAccountPage() {
  const a = user.account;
  if (!a) {
    $('acc-body').innerHTML = '<div class="hint">' + (guest.active ? '当前是匿名游玩：数据不会保存，退回到正式账户即可保存资料与战绩。' : '请先注册或登录账户，即可修改资料、查看称号与战绩。') + '</div><button type="button" class="btn primary wide" id="acc-go-auth">注册 / 登录</button>';
    $('acc-go-auth').onclick = () => { closeSheet('account-sheet'); openSheet('auth-sheet'); };
    return;
  }
  const s = a.stats || { aiPlayed: 0, aiWins: 0, onlinePlayed: 0, onlineWins: 0 };
  const stars = TITLES.map(t => {
    const cur = t.name === a.title;
    return '<div class="title-row' + (cur ? ' current' : '') + '"><div><b>' + t.name + '</b><span>' + t.desc + '</span></div><em>' + (cur ? '当前' : (t.req.join(' · '))) + '</em></div>';
  }).join('');
  $('acc-body').innerHTML =
    '<div class="acc-hero"><img src="' + avatarSrc(a.avatar) + '" alt=""><div><b>' + escapeHTML(a.nickname) + '</b><div class="acc-sub">' + escapeHTML(a.account) + ' · ' + escapeHTML(a.title) + '</div>' + ((a.className || a.realName) ? '<div class="acc-sub">' + escapeHTML([a.className, a.realName].filter(Boolean).join(' ')) + '</div>' : '') + '</div></div>' +
    '<div class="acc-stats"><div><b>' + s.aiPlayed + '</b><span>AI 对战</span></div><div><b>' + s.aiWins + '</b><span>AI 获胜</span></div><div><b>' + s.onlinePlayed + '</b><span>联机对战</span></div><div><b>' + s.onlineWins + '</b><span>联机获胜</span></div></div>' +
    '<div class="subhead">称号</div><div class="title-list">' + stars + '</div>' +
    '<div class="subhead">修改账户信息</div>' +
    '<form id="acc-form" class="auth-form">' +
    '<label>昵称<input class="field" id="acc-nickname" maxlength="12" value="' + escapeHTML(a.nickname) + '"></label>' +
    '<label>班级（选填）<input class="field" id="acc-class" maxlength="20" value="' + escapeHTML(a.className) + '" placeholder="可留空"></label>' +
    '<label>姓名（选填）<input class="field" id="acc-realname" maxlength="12" value="' + escapeHTML(a.realName) + '" placeholder="可留空"></label>' +
    '<label>新密码（留空不修改）<input class="field" id="acc-password" type="password" autocomplete="new-password" placeholder="至少 4 个字符"></label>' +
    '<label>头像（PNG/JPG/WebP/GIF，≤512KB）<input class="field" id="acc-avatar" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>' +
    '<div class="acc-actions"><button type="submit" class="btn primary" id="acc-save">保存修改</button><button type="button" class="btn" id="acc-clear-avatar">恢复默认头像</button></div>' +
    '<div class="auth-error" id="acc-error"></div></form>' +
    '<button type="button" class="btn wide" id="acc-logout" style="margin-top:14px">退出登录</button>';
  $('acc-save').onclick = async () => {
    $('acc-error').textContent = '';
    const body = {
      nickname: $('acc-nickname').value.trim(),
      className: $('acc-class').value.trim(),
      realName: $('acc-realname').value.trim(),
    };
    if ($('acc-password').value) body.password = $('acc-password').value;
    try {
      const av = await readAvatarFile($('acc-avatar').files && $('acc-avatar').files[0]);
      if (av) { body.avatar = av.data; body.avatarMime = av.mime; }
    } catch (err) { $('acc-error').textContent = err.message; return; }
    $('acc-save').disabled = true;
    try {
      const res = await api('/api/account', body);
      if (!res.ok) { $('acc-error').textContent = res.error || '保存失败。'; return; }
      setSession(user.token, res.account);
      $('acc-password').value = '';
      renderAccountPage();
      showToast('账户信息已更新');
      if (online.mode === 'online') render();
    } catch (err) { $('acc-error').textContent = '无法连接服务器。'; }
    finally { $('acc-save').disabled = false; }
  };
  $('acc-form').addEventListener('submit', e => { e.preventDefault(); $('acc-save').click(); });
  $('acc-clear-avatar').onclick = async () => {
    const res = await api('/api/avatar', { clear: true });
    if (res.ok) { setSession(user.token, res.account); renderAccountPage(); showToast('已恢复默认头像'); }
    else showToast(res.error || '操作失败', true);
  };
  $('acc-logout').onclick = () => { setSession('', null); renderAccountPage(); showToast('已退出登录'); if (online.mode === 'online') render(); };
}
$('nav-account').onclick = () => { renderAccountPage(); openSheet('account-sheet'); };
updateAccountUI();
if (user.token) api('/api/me').then(res => { if (res.ok && res.account) setSession(user.token, res.account); else setSession('', null); }).catch(() => {});

// ===== 主题 =====
const themeBtn = $('theme-btn');
function isDark() { return document.body.dataset.theme ? document.body.dataset.theme === 'dark' : (window.matchMedia ? window.matchMedia('(prefers-color-scheme:dark)').matches : false); }
function applyTheme(t) {
  document.body.dataset.theme = t;
  themeBtn.textContent = t === 'dark' ? '☀' : '☾';
  themeBtn.setAttribute('aria-pressed', String(t === 'dark'));
  themeBtn.setAttribute('aria-label', t === 'dark' ? '切换到浅色' : '切换到深色');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0e1117' : '#eceef2');
  try { localStorage.setItem('cuoshou_theme', t); } catch (e) {}
}
let savedTheme = null; try { savedTheme = localStorage.getItem('cuoshou_theme'); } catch (e) {}
applyTheme(savedTheme || (isDark() ? 'dark' : 'light'));
themeBtn.onclick = () => applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');
if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme:dark)');
  if (mq.addEventListener) mq.addEventListener('change', () => { if (!localStorage.getItem('cuoshou_theme')) applyTheme(mq.matches ? 'dark' : 'light'); });
}

// ===== 难度弹窗 =====
const diffPop = $('diff-pop'), diffBtn = $('diff-btn'), diffMenu = $('diff-menu'), diffLabel = $('diff-label');
function setDiff(d) {
  if (!DIFF_NAME[d]) return;
  $('diff').value = d;
  diffLabel.textContent = DIFF_NAME[d];
  if (online.mode !== 'online') { try { render(); } catch (e) {} }
  diffMenu.querySelectorAll('.diff-opt').forEach(o => o.setAttribute('aria-selected', String(o.dataset.diff === d)));
  try { localStorage.setItem('cuoshou_diff', d); } catch (e) {}
}
function closeDiff() { diffPop.classList.remove('open'); diffBtn.setAttribute('aria-expanded', 'false'); }
diffBtn.onclick = e => {
  e.stopPropagation();
  const open = diffPop.classList.toggle('open');
  diffBtn.setAttribute('aria-expanded', String(open));
  if (open) { const cur = diffMenu.querySelector('.diff-opt[aria-selected="true"]') || diffMenu.firstElementChild; cur && cur.focus(); }
};
diffMenu.querySelectorAll('.diff-opt').forEach(o => {
  o.onclick = e => { e.stopPropagation(); setDiff(o.dataset.diff); closeDiff(); diffBtn.focus(); };
  o.addEventListener('keydown', e => {
    const opts = [...diffMenu.querySelectorAll('.diff-opt')];
    const i = opts.indexOf(o); let j = i;
    if (e.key === 'ArrowDown') j = (i + 1) % opts.length;
    else if (e.key === 'ArrowUp') j = (i + opts.length - 1) % opts.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = opts.length - 1;
    else if (e.key === 'Escape') { closeDiff(); diffBtn.focus(); e.preventDefault(); return; }
    else if (e.key === 'Enter' || e.key === ' ') { setDiff(o.dataset.diff); closeDiff(); diffBtn.focus(); e.preventDefault(); return; }
    else return;
    e.preventDefault(); opts[j].focus();
  });
});
document.addEventListener('click', e => { if (!diffPop.contains(e.target)) closeDiff(); });
let savedDiff = null; try { savedDiff = localStorage.getItem('cuoshou_diff'); } catch (e) {}
setDiff(savedDiff && DIFF_NAME[savedDiff] ? savedDiff : 'normal');

// ===== 状态 =====
let S = { round: 1, p: { qi: 0, ban: 0, defBan: 0 }, a: { qi: 0, ban: 0, defBan: 0 }, hist: [], aiHist: [], over: false };

function addLog(cls, text, round) {
  const d = document.createElement('div');
  d.className = 'e ' + cls;
  const n = cls === 'r' ? '—' : String(round != null ? round : (online.mode === 'online' ? (online.round || 0) : (S.round || 0))).padStart(2, '0');
  d.innerHTML = '<span class="n">' + n + '</span>' + text;
  const log = $('log');
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
}

function fresh() {
  if (online.mode === 'online') return;
  S = { round: 1, p: { qi: 0, ban: 0, defBan: 0 }, a: { qi: 0, ban: 0, defBan: 0 }, hist: [], aiHist: [], over: false };
  $('banner').innerHTML = '';
  $('log').innerHTML = '';
  addLog('r', '对战开始，双方各 0 气。选择你的行动。');
  render();
}

function renderDots(el, qi) {
  let h = '';
  for (let i = 0; i < CAP; i++) h += '<span class="dot' + (i < qi ? ' on' : '') + '"></span>';
  el.innerHTML = h;
}
function statusText(g, seat) {
  const u = g[seat];
  const def = g.round <= (u.defBan || 0), ban = g.round <= (u.ban || 0);
  const parts = [];
  if (def) parts.push('防具封禁 ' + (u.defBan - g.round + 1) + ' 回合');
  if (ban) parts.push('小盾封禁 ' + (u.ban - g.round + 1) + ' 回合');
  return parts.length ? parts.join(' · ') : '状态正常';
}

function render() {
  const inOnline = online.mode === 'online';
  const hasGame = !inOnline || !!online.game;
  const g = inOnline
    ? (online.game || { round: 0, p: { qi: 0, ban: 0 }, a: { qi: 0, ban: 0 }, over: false, winner: null })
    : S;
  online.round = inOnline && hasGame ? g.round : online.round;
  const meProfile = inOnline && online.me ? online.me : (user.account ? {
    nickname: user.account.nickname, account: user.account.account,
    className: user.account.className, realName: user.account.realName,
    avatar: user.account.avatar, title: user.account.title,
  } : (guest.active ? { nickname: guest.name, account: '', className: '', realName: '', avatar: '', title: '' } : null));
  $('p-who').innerHTML = profileHTML(meProfile, true);
  $('a-who').innerHTML = inOnline
    ? profileHTML(online.opponent, false)
    : '<div class="who-id"><img class="who-avatar" src="' + DEFAULT_AVATAR_URL + '" alt=""><div class="who-meta"><b>AI</b></div><span class="tag">' + escapeHTML(DIFF_NAME[$('diff').value] || '入门') + '</span></div>';
  $('p-qi').textContent = hasGame ? g.p.qi : '0';
  $('a-qi').textContent = hasGame ? g.a.qi : '0';
  renderDots($('p-dots'), hasGame ? g.p.qi : 0);
  renderDots($('a-dots'), hasGame ? g.a.qi : 0);
  const ps = hasGame && (g.round <= g.p.ban || g.round <= (g.p.defBan || 0));
  const as = hasGame && (g.round <= g.a.ban || g.round <= (g.a.defBan || 0));
  $('p-status').textContent = hasGame ? statusText(g, 'p') : '状态正常';
  $('p-status').className = 'state' + (ps ? ' warn' : '');
  $('a-status').textContent = hasGame ? statusText(g, 'a') : '状态正常';
  $('a-status').className = 'state' + (as ? ' warn' : '');
  $('round').textContent = hasGame ? '第 ' + g.round + ' 回合' : '等待开局';

  const offline = inOnline && (!online.ws || online.ws.readyState !== 1);
  const locked = inOnline && (online.phase !== 'playing' || online.pendingMe || !online.opponent || online.paused || offline);
  const groups = {
    'row-econ': ['charge', 'steal', 'chop'],
    'row-atk': ['smallWave', 'bigWave', 'gun'],
    'row-def': ['smallShield', 'fence'],
  };
  for (const id in groups) {
    const wrap = $(id); wrap.innerHTML = '';
    for (const key of groups[id]) {
      const m = MOVES[key];
      const b = document.createElement('button');
      b.className = 'act' + (id === 'row-atk' ? ' atk' : '') + (id === 'row-def' ? ' def' : '');
      b.disabled = !hasGame || g.over || !canUse(g, 'p', key) || locked;
      b.setAttribute('aria-label', m.name + (m.cost ? '，消耗 ' + m.cost + ' 气' : ''));
      const cost = key === 'charge' ? '+1气' : (key === 'steal' ? '对方攒气+2' : (m.cost === 0 ? '免气' : m.cost + '气'));
      b.innerHTML = '<span>' + m.name + '</span><span class="cost">' + cost + '</span>';
      b.onclick = () => { if (inOnline) sendMove(key); else play(key); };
      wrap.appendChild(b);
    }
  }
  if (inOnline) renderOnlineChrome();
}

// ===== 纯规则模拟（与联机规则一致，仅供 AI 推演，不改 S） =====
function simulateRound(state, pKey, aKey) {
  const s = { round: state.round, p: { ...state.p }, a: { ...state.a }, over: false, winner: null };
  const clamp = v => Math.max(-3, Math.min(CAP, v));
  if (ATTACKS.includes(pKey) && pKey === aKey) {
    s.p.qi = 0; s.a.qi = 0; s.round++;
    return { next: s, over: false, winner: null };
  }
  s.p.qi = clamp(s.p.qi - MOVES[pKey].cost);
  s.a.qi = clamp(s.a.qi - MOVES[aKey].cost);
  let pg = 0, ag = 0, pcg = 0, acg = 0;
  if (pKey === 'steal' && aKey !== 'chop') {
    if (aKey === 'charge') { s.p.qi = clamp(s.p.qi + 2); pg = 2; }
  }
  if (aKey === 'steal' && pKey !== 'chop') {
    if (pKey === 'charge') { s.a.qi = clamp(s.a.qi + 2); ag = 2; }
  }
  if (pKey === 'charge') { if (aKey !== 'steal') { s.p.qi = clamp(s.p.qi + 1); pcg = 1; } }
  if (aKey === 'charge') { if (pKey !== 'steal') { s.a.qi = clamp(s.a.qi + 1); acg = 1; } }
  function outcome(atk, def, target) {
    if (atk === 'smallWave') return (def === 'smallShield' || def === 'fence') ? 'blocked' : true;
    if (atk === 'bigWave') {
      if (def === 'smallShield') { s[target].ban = s.round + 3; return 'break'; }
      if (def === 'fence') return 'blocked';
      return true;
    }
    if (atk === 'gun') return def === 'fence' ? 'blocked' : true;
    return false;
  }
  let pr = outcome(pKey, aKey, 'a');
  let ar = outcome(aKey, pKey, 'p');
  let clashWinner = null;
  if (ATTACKS.includes(pKey) && ATTACKS.includes(aKey) && pKey !== aKey) {
    clashWinner = MOVES[pKey].cost > MOVES[aKey].cost ? 'p' : 'a';
    if (clashWinner === 'p') { pr = true; ar = false; } else { pr = false; ar = true; }
  }
  const pKill = pr === true || (pKey === 'chop' && aKey === 'steal');
  const aKill = ar === true || (aKey === 'chop' && pKey === 'steal');
  if (pKill && aKill) { s.over = true; s.winner = 'draw'; }
  else if (pKill) { s.over = true; s.winner = 'p'; }
  else if (aKill) { s.over = true; s.winner = 'a'; }
  if (!s.over) s.round++;
  return { next: s, over: s.over, winner: s.winner };
}

// ===== AI 推演核心（预测你的习惯 + 深度搜索） =====
const aiOtherSeat = s => (s === 'p' ? 'a' : 'p');
const aiOther = s => (s === 'p' ? 'a' : 'p');
function aiLegal(state, seat) {
  const u = state[seat];
  return ORDER.filter(k => { const m = MOVES[k]; if (m.cost > 0 && u.qi < m.cost) return false; if (k === 'smallShield' && state.round <= u.ban) return false; if ((k === 'smallShield' || k === 'fence') && state.round <= (u.defBan || 0)) return false; return true; });
}
function aiSimulateRound(state, pKey, aKey) { return simulateRound(state, pKey, aKey); }

function aiEvalState(st, me) {
  if (st.over) return st.winner === me ? 1 : (st.winner === 'draw' ? 0 : -1);
  const op = aiOther(me);
  const myQ = st[me].qi, opQ = st[op].qi;
  let v = 0;
  // 资源价值：气的边际价值随阈值递减，但同时看对手资源差
  const qv = [0, 0.12, 0.30, 0.52, 0.58, 0.64, 0.70];
  v += qv[Math.max(0, Math.min(6, myQ))] - qv[Math.max(0, Math.min(6, opQ))];
  // 资源领先时的进攻/落后时的防守
  v += (myQ - opQ) * 0.02;
  if (st[me].ban >= st.round) v -= 0.16;
  if (st[op].ban >= st.round) v += 0.16;
  return v;
}

// 搓区专用：威胁感知。我 3 气 → 对手怕枪堆栅栏；我 2 气 → 怕大波碎盾出小盾。
function aiThreatWeights(st, me, op, legal) {
  const w = {}; for (const k of ORDER) w[k] = 0;
  const myQ = st[me].qi, opQ = st[op].qi;
  const has = k => legal.includes(k);
  if (myQ >= 3 && has('gun')) {
    if (has('fence')) w.fence += 0.30;
    if (has('smallShield')) w.smallShield += 0.08;
    if (has('steal')) w.steal += 0.04;
    if (has('charge')) w.charge += 0.03;
  } else if (myQ === 2 && has('bigWave')) {
    if (has('fence')) w.fence += 0.14;
    if (has('smallShield')) w.smallShield += 0.20;
    if (has('smallWave')) w.smallWave += 0.05;
    if (has('charge')) w.charge += 0.04;
  } else if (myQ === 1 && has('smallWave')) {
    w.smallWave += 0.06;
  }
  if (myQ <= 1 && has('steal')) w.steal += 0.10; // 我气少可能攒气，对手更想偷
  if (opQ === 0) { w.charge += 0.16; w.steal += 0.06; if (has('smallShield')) w.smallShield += 0.05; }
  if (opQ === 1) { w.charge += 0.10; if (has('bigWave')) w.bigWave += 0.05; }
  if (opQ === 2) { w.charge += 0.08; if (has('bigWave')) w.bigWave += 0.06; if (has('fence')) w.fence += 0.05; }
  if (opQ >= 3) { if (has('gun')) w.gun += 0.08; if (has('fence')) w.fence += 0.04; }
  return w;
}

function aiOppDist(st, opSeat, histOpp, histSelf, model, rng, schemes) {
  const lg = aiLegal(st, opSeat);
  const d = {}; for (const k of ORDER) d[k] = 0;
  if (!lg.length) return d;
  const uni = 1 / lg.length;
  for (const k of lg) d[k] += (1 - model) * uni;
  if (model > 0) {
    const n = histOpp.length;
    if (n === 0) { for (const k of lg) d[k] += uni; }
    else {
      const q = {}; for (const k of ORDER) q[k] = 0;
      let totW = 0;
      for (let i = 0; i < n; i++) { const w = Math.pow(0.78, n - 1 - i); q[histOpp[i]] += w; totW += w; }
      for (const k of lg) q[k] = q[k] / totW;
      const last = histOpp[n - 1]; let t1 = {}, w1 = 0;
      for (let i = 0; i + 1 < n; i++) if (histOpp[i] === last) { t1[histOpp[i + 1]] = (t1[histOpp[i + 1]] || 0) + 1; w1++; }
      for (const k of lg) if (w1) q[k] += 0.25 * ((t1[k] || 0) / w1);
      if (n >= 2) { const a1 = histOpp[n - 2], a2 = histOpp[n - 1]; let t2 = {}, w2 = 0;
        for (let i = 0; i + 2 < n; i++) if (histOpp[i] === a1 && histOpp[i + 1] === a2) { t2[histOpp[i + 2]] = (t2[histOpp[i + 2]] || 0) + 1; w2++; }
        for (const k of lg) if (w2) q[k] += 0.35 * ((t2[k] || 0) / w2);
      }
      if (histSelf.length >= 1) { const ls = histSelf[histSelf.length - 1]; let r = {}, wr = 0;
        for (let i = 1; i < n; i++) if (histSelf[i - 1] === ls) { r[histOpp[i]] = (r[histOpp[i]] || 0) + 1; wr++; }
        for (const k of lg) if (wr) q[k] += 0.20 * ((r[k] || 0) / wr);
      }
      // resource-aware tendencies
      const opQ = st[opSeat].qi;
      if (opQ === 0) { q.charge += 0.10; q.steal += 0.05; }
      if (opQ === 1) { q.smallWave += 0.08; }
      if (opQ >= 2) { q.bigWave += 0.08; }
      if (opQ >= 3) { q.gun += 0.10; }
      if (opQ === 0) { q.smallShield += 0.04; }
      if (schemes) {
        const tw = aiThreatWeights(st, aiOther(opSeat), opSeat, lg);
        for (const k of lg) q[k] += tw[k];
      }
      let qs = 0; for (const k of lg) qs += q[k];
      if (qs > 0) for (const k of lg) d[k] += model * (q[k] / qs);
    }
  }
  let s = 0; for (const k of ORDER) s += d[k];
  if (s > 0) for (const k of ORDER) d[k] /= s;
  return d;
}

// 对手候选剪枝：只保留概率最高的几个，显著降低搜索开销。
function aiPruneOpp(q, th, k) {
  const arr = th.slice().sort((a, b) => (q[b] || 0) - (q[a] || 0)).slice(0, k);
  if (!arr.length) return { moves: th, q };
  let s = 0; for (const m of arr) s += q[m] || 0;
  const nq = {};
  for (const m of arr) nq[m] = s > 0 ? (q[m] || 0) / s : 1 / arr.length;
  return { moves: arr, q: nq };
}

function aiBestValue(st, me, depth, cfg, histOpp, histSelf) {
  if (st.over || depth <= 0) return aiEvalState(st, me);
  const op = aiOther(me);
  const my = aiLegal(st, me), th = aiLegal(st, op);
  if (!my.length || !th.length) return aiEvalState(st, me);
  let q = aiOppDist(st, op, histOpp, histSelf, cfg.modelForSearch, null, cfg.schemes);
  let oppMoves = th;
  if (cfg.schemes) { const pr = aiPruneOpp(q, th, cfg.beamOpp || 4); oppMoves = pr.moves; q = pr.q; }
  let best = -Infinity;
  // 搜索内用资源自适应：me 出招对对手分布求期望
  for (const am of my) {
    let ev = 0;
    for (const om of oppMoves) {
      if (q[om] <= 0) continue;
      const res = me === 'p' ? aiSimulateRound(st, am, om) : aiSimulateRound(st, om, am);
      const v = res.over ? (cfg.schemes ? aiTerminalValue(res.next, me, depth) : aiEvalState(res.next, me)) : aiBestValue(res.next, me, depth - 1, cfg, histOpp.concat([]), histSelf.concat([]));
      ev += q[om] * v;
    }
    if (ev > best) best = ev;
  }
  return best;
}

// 终局评分加「越早赢越好 / 越早输越糟」的细小修正，避免所有必胜招并列
function aiTerminalValue(st, me, depth) {
  const v = aiEvalState(st, me);
  if (v > 0) return v + depth * 0.006;
  if (v < 0) return v - depth * 0.006;
  return 0;
}

const AI_CFG = {
    easy: { random: true },
    normal: { model: 0.55, searchOppModel: 0.35, depth: 2, explore: 0.05 },
    hard: { model: 0.86, searchOppModel: 0.50, depth: 3, explore: 0.06, schemes: true, temp: 0.05, beamOpp: 4 },
    master: { model: 0.88, searchOppModel: 0.45, depth: 3, explore: 0.10 },
};

function aiChooseRaw(st, seat, histOpp, histSelf, diff = 'hard', rng = Math.random) {
  const cfg = AI_CFG[diff] || AI_CFG.hard;
  const my = aiLegal(st, seat);
  if (!my.length) return 'charge';
  if (cfg.random) return my[Math.floor(rng() * my.length)];
  const op = aiOther(seat);
  const oppLegal = aiLegal(st, op);
  const effModel = cfg.model * Math.min(1, histOpp.length / 5);
  const q = aiOppDist(st, op, histOpp, histSelf, effModel, rng, cfg.schemes);
  // 资源自适应混合：对手资源高时更重视防守；自身资源高时更重视进攻
  const myQ = st[seat].qi, opQ = st[op].qi;
  const scored = [];
  for (const am of my) {
    let ev = 0;
    for (const om of oppLegal) {
      if (q[om] <= 0) continue;
      const res = seat === 'p' ? aiSimulateRound(st, am, om) : aiSimulateRound(st, om, am);
      let v;
      if (res.over) v = cfg.schemes ? aiTerminalValue(res.next, seat, cfg.depth + 1) : aiEvalState(res.next, seat);
      else {
        let innerCfg = { ...cfg, modelForSearch: cfg.searchOppModel };
        v = aiBestValue(res.next, seat, cfg.depth - 1, innerCfg, histOpp.concat([om]), histSelf.concat([am]));
      }
      ev += q[om] * v;
    }
    if (cfg.schemes) {
      // 搓区专属招数（其余难度维持原有简单启发式）
      // 3 气逼栅栏：我方 3 气时用枪施压；若对手并不常防，则继续攒气骗他出栅栏
      const fenceFear = q.fence || 0;
      if (am === 'gun' && myQ >= 3) ev += 0.006 + fenceFear * 0.05;
      // 大波碎盾：对手爱小盾时，大波把盾打碎+禁 3 回合，比直接攻击更值
      if (am === 'bigWave' && myQ >= 2) ev += 0.004 + (q.smallShield || 0) * 0.06;
      // 3 气逼栅栏：对手在防（总出栅栏）→ 攒气憋他，逼他每回合规 1 气直到没气可防
      if (am === 'charge' && fenceFear >= 0.25) ev += 0.012;
      // 骗招：对手不防也顺带攒一口气垫高下一回合的重招
      if (am === 'charge' && myQ >= 2 && myQ < CAP) ev += 0.004;
      // 偷只对攒气生效：偷到 +2、对方本次攒气 +0，对手攒气概率高时才偷
      if (am === 'steal') ev += (q.charge || 0) * 0.11 - 0.010;
      // 反偷：对手爱偷就出剁（剁只花 0 气，杀偷不亏）
      if (am === 'chop') ev += (q.steal || 0) * 0.11 - 0.004;
      // 攒气可能被偷成 0 气还送对手 +2，对手爱偷时别硬攒
      if (am === 'charge') ev -= (q.steal || 0) * 0.05;
      // 对手有枪/大波时才值得栅栏和小盾
      if (am === 'fence') ev += ((q.gun || 0) + (q.bigWave || 0) + (q.smallWave || 0)) * 0.045 - 0.006;
      if (am === 'smallShield' && !(st[seat].ban >= st.round)) ev += (q.smallWave || 0) * 0.06 - 0.004;
      // 对波陷阱：对手爱出大牌时同费对撞，双方气清零，拖慢对手到 3 气
      if (ATTACKS.includes(am)) ev += (q[am] || 0) * 0.02;
      // 惩罚重复：上一回合刚出过的招降权，避免被摸清套路
      if (histSelf.length && histSelf[histSelf.length - 1] === am) ev -= 0.02;
    } else {
      // 资源自适应偏好：有枪优先枪（若能赢）；对手3气时稍偏好栅栏；无气时偏好攒/偷
      if (am === 'gun' && myQ >= 3) ev += 0.012;
      if (am === 'bigWave' && myQ >= 2) ev += 0.005;
      if (am === 'fence' && opQ >= 2) ev += 0.010;
      if (am === 'smallShield' && opQ >= 1 && !(st[seat].ban >= st.round)) ev += 0.004;
      if (am === 'charge' && myQ < 1) ev += 0.006;
      // 新偷规则：对手攒气概率越高越值得偷；自身攒气怕被偷
      if (am === 'steal') ev += (q.charge || 0) * 0.05 - 0.006;
      if (am === 'charge') ev -= (q.steal || 0) * 0.03;
    }
    scored.push({ k: am, ev });
  }
  scored.sort((x, y) => y.ev - x.ev);
  if (cfg.schemes) {
    // 混合策略：按温度对相近期望的候选加权抽样，对手猜不到下一招
    const best = scored[0].ev;
    const weights = scored.map(s => Math.exp((s.ev - best) / (cfg.temp || 0.05)));
    let tot = weights.reduce((a, b) => a + b, 0);
    let roll = rng() * tot;
    for (let i = 0; i < scored.length; i++) { roll -= weights[i]; if (roll <= 0) return scored[i].k; }
    return scored[0].k;
  }
  if (rng() < cfg.explore) return scored[Math.floor(rng() * Math.min(scored.length, 3))].k;
  return scored[0].k;
}

function chooseAI() {
  const diff = $('diff').value;
  const seat = 'a';
  const cfg = AI_CFG[diff] || AI_CFG.normal;
  const my = aiLegal(S, seat);
  if (!my.length) return 'charge';
  if (cfg.random) return my[Math.floor(Math.random() * my.length)];
  return aiChooseRaw(S, seat, S.hist, S.aiHist, diff);
}

// ===== 战报翻译：seat 是「你」的座位，oppName 是对手称呼 =====
function describeRound(moves, events, seat, oppName) {
  const opp = oppName || '对手';
  const other = seat === 'p' ? 'a' : 'p';
  const lines = [];
  const moveName = k => (k && MOVES[k] ? MOVES[k].name : '未出招');
  if (moves && (moves[seat] || moves[other])) {
    lines.push('你：<b>' + moveName(moves[seat]) + '</b>　' + opp + '：<b>' + moveName(moves[other]) + '</b>');
  }
  for (const e of events || []) {
    const me = e.by === seat || e.seat === seat || e.loser === seat;
    const targetMe = e.target === seat;
    if (e.type === 'clash') lines.push('<span class="sp">对波！双方气清零。</span>');
    else if (e.type === 'powerClash') lines.push('<span class="sp">' + (e.by === seat ? '你的' + e.win + '压制了' + opp + '的' : opp + '的' + e.win + '压制了你的') + e.lose + '！</span>');
    else if (e.type === 'win') lines.push(e.by === seat ? '<span class="win">你赢了本局！</span>' : '<span class="lose">' + opp + '赢了本局。</span>');
    else if (e.type === 'bothKill') lines.push('<span class="sp">双方同时命中，同归于尽（平局）。</span>');
    else if (e.type === 'blocked') lines.push(e.by === seat
      ? '你的' + MOVES[e.move].name + '被' + (e.def === 'fence' ? '栅栏' : '小盾') + '挡下。'
      : opp + '的' + MOVES[e.move].name + '被' + (e.def === 'fence' ? '栅栏' : '小盾') + '挡下。');
    else if (e.type === 'shieldBreak') lines.push('<span class="sp">' + (e.by === seat ? '你的大波击碎了' + (targetMe ? '你的' : opp + '的') : opp + '的大波击碎了' + (targetMe ? '你的' : '对手的')) + '小盾，3 回合内禁小盾（未击败对方）！</span>');
    else if (e.type === 'chopKill') lines.push(e.by === seat ? '<span class="win">你一刀剁了偷气的' + opp + '！</span>' : '<span class="lose">' + opp + '一刀剁了偷气的你！</span>');
    else if (e.type === 'steal') lines.push(e.by === seat
      ? (e.gained ? '对方攒气，你偷到 +' + e.gained + ' 气，对方本次 +0 气。' : '对方未攒气，你偷到 0 气。')
      : (e.gained ? '你攒气，' + opp + '偷到 +' + e.gained + ' 气，你本次 +0 气。' : '你未攒气，' + opp + '偷到 0 气。'));
    else if (e.type === 'charge') lines.push(e.by === seat ? '你攒气 +1。' : opp + '攒气 +1。');
    else if (e.type === 'chargeBlocked') lines.push(e.by === seat ? '你攒气被偷，本次 +0 气。' : opp + '攒气被偷，本次 +0 气。');
    else if (e.type === 'timeout') {
      if (e.winner === 'draw') lines.push('<span class="sp">10 秒内双方都未出招，本回合无效（平局）。</span>');
      else lines.push('<span class="sp">10 秒内' + (e.loser === seat ? '你' : opp) + '未出招，本回合判负！</span>');
    }
    else if (e.type === 'forfeit') lines.push('<span class="sp">' + (e.seat === seat ? '你' : opp) + '掉线超时，判负。</span>');
  }
  return lines;
}

function showBanner(text, cls, retry) {
  if (retry) {
    $('banner').innerHTML = '<div class="banner ' + cls + '">' + text + ' <button type="button" id="again">再来一局</button></div><button type="button" class="banner-close" aria-label="关闭">×</button>';
    const closeBtn = $('banner').querySelector('.banner-close');
    if (closeBtn) closeBtn.onclick = () => { $('banner').innerHTML = ''; };
    $('again').onclick = () => (online.mode === 'online' ? wsSend({ t: 'again' }) : fresh());
  } else {
    $('banner').innerHTML = '<div class="banner ' + cls + '">' + text + '</div><button type="button" class="banner-close" aria-label="关闭">×</button>';
    const closeBtn = $('banner').querySelector('.banner-close');
    if (closeBtn) closeBtn.onclick = () => { $('banner').innerHTML = ''; };
  }
}

function play(pKey) {
  if (online.mode === 'online' || S.over) return;
  if (!canUse(S, 'p', pKey)) return;
  const logRound = S.round;
  const aKey = chooseAI();
  const res = resolveRound(S, pKey, aKey);
  S.hist.push(pKey); S.aiHist.push(aKey);
  const lines = describeRound({ p: pKey, a: aKey }, res.events, 'p', 'AI');
  S = { ...res.next, hist: S.hist, aiHist: S.aiHist };
  addLog('', lines.join('<br>'), logRound);
  if (S.over) {
    bumpAIStats(S.winner === 'p', S.winner === 'draw');
    showBanner(S.winner === 'p' ? '不跟菜狗玩' : (S.winner === 'a' ? '你没入门' : '平局 · 同归于尽'),
      S.winner === 'p' ? 'win' : (S.winner === 'a' ? 'lose' : 'draw'), true);
  } else $('banner').innerHTML = '';
  render();
}

function refreshAccount() {
  if (!user.token) return;
  api('/api/me').then(res => { if (res.ok && res.account) setSession(user.token, res.account); }).catch(() => {});
}

function bumpAIStats(won, draw) {
  if (!user.account) return;
  const before = user.account.title;
  api('/api/stats/ai', { won, draw }).then(res => {
    if (res.ok && res.account) {
      setSession(user.token, res.account);
      if (res.account.title !== before) showToast('解锁新称号：' + res.account.title);
    }
  }).catch(() => {});
}

// ===== 联机传输 =====
function setNote(text, cls) {
  const el = $('net-note');
  el.textContent = text || '';
  el.className = 'note' + (cls ? ' ' + cls : '');
}
function wsSend(obj) {
  if (online.ws && online.ws.readyState === WebSocket.OPEN) { online.ws.send(JSON.stringify(obj)); return true; }
  return false;
}
function ensureSocket() {
  if (online.ws && (online.ws.readyState === WebSocket.OPEN || online.ws.readyState === WebSocket.CONNECTING)) return Promise.resolve(online.ws);
  return new Promise((resolve, reject) => {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try { ws = new WebSocket(scheme + '//' + location.host + '/ws'); } catch (e) { reject(e); return; }
    online.ws = ws;
    let settled = false;
    const timer = setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) { try { ws.close(); } catch (e) {} }
      if (!settled) { settled = true; reject(new Error('connect timeout')); }
    }, 8000);
    ws.onopen = () => {
      clearTimeout(timer);
      online.reconnectDelay = 500;
      if (online.token && online.code) wsSend({ t: 'resume', code: online.code, token: online.token, session: user.token });
      if (!settled) { settled = true; resolve(ws); }
    };
    ws.onmessage = e => { try { handleServer(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => {
      clearTimeout(timer);
      if (online.ws !== ws) return;
      online.ws = null;
      if (!settled) { settled = true; reject(new Error('connect failed')); }
      if (online.mode !== 'online' || online.intentional) return;
      setNote('连接已断开，正在重连…', 'bad');
      scheduleReconnect();
      render();
    };
    ws.onerror = () => { if (online.mode === 'online') setNote('无法连接服务器，请检查网络。', 'bad'); };
  });
}
function scheduleReconnect() {
  if (online.reconnectTimer) return;
  const delay = online.reconnectDelay;
  online.reconnectDelay = Math.min(5000, online.reconnectDelay * 2);
  online.reconnectTimer = setTimeout(() => {
    online.reconnectTimer = null;
    if (online.mode !== 'online' || !online.code || online.intentional) return;
    ensureSocket().then(() => {
      if (online.token) wsSend({ t: 'resume', code: online.code, token: online.token, session: user.token });
      setNote(online.active ? '已重新连接。' : '连接已恢复。', 'ok');
    }).catch(() => scheduleReconnect());
  }, delay);
}

// ===== 联机状态同步 =====
function applyRoom(msg) {
  online.code = msg.code; online.token = msg.token; online.seat = msg.seat;
  online.meName = msg.name || online.meName || '玩家';
  online.opponent = msg.opponent;
  online.me = msg.me || null;
  online.opponentConnected = !!msg.opponentConnected;
  online.phase = msg.phase || 'waiting';
  online.game = msg.game || online.game;
  online.pendingMe = !!msg.yourPending;
  online.msLeft = msg.msLeft;
  online.roundMs = msg.roundMs || online.roundMs;
  online.paused = !!msg.paused;
  online.history = Array.isArray(msg.history) ? msg.history : [];
  online.againMe = !!(msg.again && msg.again.you);
  online.againOpp = !!(msg.again && msg.again.opp);
  online.active = true;
  rememberSession();
  $('room-code').textContent = msg.code;
  if (online.phase === 'waiting') {
    online.startedForGame = false;
    online.loggedCount = 0;
    if (!$('log').textContent.includes('等待朋友加入')) {
      $('log').innerHTML = '';
      $('banner').innerHTML = '';
      addLog('r', '等待朋友加入房间…');
    }
    $('room-hint').textContent = '把房间码或链接发给朋友，等对方加入。';
    setNote('', '');
  } else {
    $('room-hint').textContent = '';
    if (!online.startedForGame) {
      // 新对局开始（或刷新后恢复）：按历史重放
      if (online.history.length === 0) {
        $('log').innerHTML = '';
        $('banner').innerHTML = '';
        online.loggedCount = 0;
        addLog('r', '双方就位，各 0 气。10 秒内选择出招。');
      } else {
        online.loggedCount = 0;
      }
      online.startedForGame = true;
    }
    if (msg.opponent && !online.opponentConnected) setNote('对手掉线，等待重连…（2 分钟内回来有效）', 'bad');
    else if (online.paused) setNote('对手离开，计时已暂停…', 'bad');
    else if (!/房间已/.test($('net-note').textContent)) setNote('', '');
  }
  replayHistory();
  resetTimer(online.phase === 'playing' && !online.paused ? online.msLeft : null);
  render();
}

function replayHistory() {
  if (online.loggedCount === 0 && online.history.length > 0) {
    // 恢复了已有对局的房间视图：清空欢迎语再按历史补齐
    $('log').innerHTML = '';
  }
  for (let i = online.loggedCount; i < online.history.length; i++) {
    const h = online.history[i];
    online.round = h.round;
    const lines = describeRound(h.moves, h.events, online.seat, online.opponent ? (online.opponent.nickname || online.opponent.account) : '对手');
    addLog('', lines.join('<br>'));
  }
  if (online.history.length > online.loggedCount) online.loggedCount = online.history.length;
  const last = online.history[online.history.length - 1];
  if (online.phase === 'over' && last && last.over) {
    let text, cls;
    const me = online.seat, opp = online.opponent ? (online.opponent.nickname || online.opponent.account) : '对手';
    if (last.reason === 'timeout') {
      if (last.winner === 'draw') { text = '双方超时 · 平局'; cls = 'draw'; }
      else if (last.winner === me) { text = '对手超时，你赢了！'; cls = 'win'; }
      else { text = '你超时未出招，判负'; cls = 'lose'; }
    } else if (last.reason === 'disconnect') {
      if (last.winner === me) { text = '对手掉线超时，你赢了！'; cls = 'win'; }
      else { text = '你掉线超时，判负'; cls = 'lose'; }
    } else if (last.winner === 'draw') { text = '平局 · 同归于尽'; cls = 'draw'; }
    else if (last.winner === me) { text = '不跟菜狗玩'; cls = 'win'; }
    else { text = '你没入门'; cls = 'lose'; }
    if (!$('again')) showBanner(text, cls, true);
    $('again').onclick = () => { $('again').disabled = true; $('again').textContent = '等待对方…'; wsSend({ t: 'again' }); };
  } else if (online.phase === 'playing' || online.phase === 'waiting') {
    $('banner').innerHTML = '';
  }
}

function handleServer(msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.t) {
    case 'room': {
      applyRoom(msg);
      return;
    }
    case 'roundResult': {
      if (!online.active) return;
      if (msg.state) online.game = msg.state;
      online.phase = msg.over ? 'over' : 'playing';
      online.pendingMe = false;
      online.msLeft = msg.msLeft;
      online.round = msg.state ? msg.state.round : online.round;
      if (msg.over) refreshAccount();
      resetTimer(msg.over ? null : msg.msLeft);
      render();
      return;
    }
    case 'rematch': {
      online.history = []; online.loggedCount = 0; online.pendingMe = false;
      online.phase = 'playing'; online.startedForGame = true;
      $('log').innerHTML = ''; $('banner').innerHTML = '';
      addLog('r', '新一局开始，双方各 0 气。10 秒内出招。');
      render();
      return;
    }
    case 'notice': {
      if (msg.message) addLog('r', msg.message);
      return;
    }
    case 'error': {
      setNote(msg.message || '操作失败。', 'bad');
      if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'SEAT_GONE') {
        if (online.seat || online.token) { resetRoom(); }
      }
      renderOnlineChrome();
      return;
    }
    case 'closed': {
      setNote(msg.message || '房间已关闭。', 'bad');
      resetRoom();
      return;
    }
  }
}

function rememberSession() { if (!user.account || guest.active) return; try { localStorage.setItem('cuoshou_room', JSON.stringify({ code: online.code, token: online.token })); } catch (e) {} }
function forgetSession() { try { localStorage.removeItem('cuoshou_room'); } catch (e) {} }

// ===== 计时 =====
let timerBase = null;
function resetTimer(ms) {
  timerBase = ms == null ? null : { ms: Math.max(0, ms), at: performance.now() };
  updateTimerUI();
}
function updateTimerUI() {
  const el = $('timer');
  const show = online.mode === 'online' && online.active && online.phase === 'playing' && !!online.opponent && online.opponent.connected && !online.paused;
  el.hidden = !show;
  if (!show) {
    el.classList.remove('low');
    $('timer-num').textContent = '';
    $('timer-fill').style.width = '0%';
    return;
  }
  if (!timerBase) timerBase = { ms: online.msLeft != null ? online.msLeft : online.roundMs, at: performance.now() };
  const left = Math.max(0, timerBase.ms - (performance.now() - timerBase.at));
  const secs = left / 1000;
  $('timer-num').textContent = secs.toFixed(1);
  $('timer-fill').style.width = Math.max(0, Math.min(100, left / (online.roundMs || 10000) * 100)) + '%';
  el.classList.toggle('low', secs <= 3);
  el.setAttribute('aria-label', '剩余 ' + secs.toFixed(1) + ' 秒');
}
setInterval(updateTimerUI, 100);

function renderOnlineChrome() {
  const inOnline = online.mode === 'online';
  document.body.classList.toggle('mode-online', inOnline);
  $('online-panel').hidden = !inOnline;
  $('online-entry').hidden = online.active;
  $('online-room').hidden = !online.active;
  if (inOnline && online.active && online.phase === 'over' && online.againMe && !online.againOpp && online.opponent && online.opponentConnected) {
    setNote('已请求再来一局，等待对方确认…', '');
  }
  if (!inOnline) {
    $('foot-text').textContent = '回合结算 · 双方同时出招';
    $('bottom-info').hidden = false;
    $('bottom-online').hidden = true;
    $('bottom-room').hidden = true;
    setDock('bottom-play');
    updateTimerUI();
    return;
  }
  let foot = '等待对手加入';
  if (online.active) {
    if (online.phase === 'waiting') foot = '等待对手加入';
    else if (online.phase === 'over') foot = '本局结束';
    else if (online.paused || (online.opponent && !online.opponentConnected)) foot = '对手掉线 · 计时暂停';
    else if (online.pendingMe) foot = '已出招 · 等对方选择';
    else foot = '10 秒内出招 · 同时揭晓';
  } else foot = '创建或加入房间开始联机';
  $('foot-text').textContent = foot;
  $('bottom-info').hidden = true;
  $('bottom-online').hidden = online.active;
  $('bottom-room').hidden = !online.active;
  setDock('bottom-online-tab');
  updateTimerUI();
}

function setDock(id) {
  for (const b of document.querySelectorAll('.dock button')) b.setAttribute('aria-selected', String(b.id === id));
}

function sendMove(key) {
  if (!online.active || !online.opponent) return;
  const g = online.game;
  if (!g || g.over || online.phase !== 'playing' || online.pendingMe) return;
  if (!canUse(g, 'p', key)) return;
  if (!wsSend({ t: 'move', round: g.round, move: key })) {
    setNote('正在重新连接，请稍候再出招…', 'bad');
    ensureSocket().then(() => { wsSend({ t: 'resume', code: online.code, token: online.token, session: user.token }); }).catch(() => {});
    return;
  }
  online.pendingMe = true;
  render();
}

function resetRoom() {
  online.active = false; online.code = null; online.token = null; online.seat = null;
  online.game = null; online.phase = 'waiting'; online.pendingMe = false; online.opponent = null;
  online.me = null; online.opponentConnected = false;
  online.history = []; online.loggedCount = 0; online.msLeft = null; online.paused = false;
  online.round = 0; online.againMe = false; online.againOpp = false; online.startedForGame = false;
  forgetSession(); resetTimer(null);
  $('room-hint').textContent = '';
  $('banner').innerHTML = '';
  $('online-entry').hidden = false;
  $('online-room').hidden = true;
  renderOnlineChrome();
  render();
}

async function createRoom() {
  if (!user.account && !guest.active) { guestIntent = 'online'; showToast('请先注册、登录或选择匿名游玩', true); openSheet('auth-sheet'); return; }
  online.intentional = false;
  online.meName = user.account ? user.account.nickname : guest.name;
  try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  if (online.token && online.code) { // 正在恢复或已在房间：先离开
    leaveRoom(); online.intentional = false;
    try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  }
  setNote('正在创建房间…', '');
  wsSend({ t: 'create', name: online.meName, session: guest.active ? '' : user.token });
}
async function joinRoom() {
  if (!user.account && !guest.active) { guestIntent = 'online'; showToast('请先注册、登录或选择匿名游玩', true); openSheet('auth-sheet'); return; }
  const code = $('join-code').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,6}$/.test(code)) { setNote('请输入 4 位房间码。', 'bad'); return; }
  online.intentional = false;
  online.meName = user.account ? user.account.nickname : guest.name;
  try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  setNote('正在加入房间…', '');
  wsSend({ t: 'join', code, name: online.meName, session: guest.active ? '' : user.token });
}
function leaveRoom() {
  online.intentional = true;
  wsSend({ t: 'leave' });
  if (online.reconnectTimer) { clearTimeout(online.reconnectTimer); online.reconnectTimer = null; }
  if (online.ws) { try { online.ws.close(); } catch (e) {} }
  online.ws = null;
  resetRoom();
  setNote('已离开房间。', 'ok');
}
function switchMode(mode) {
  if (online.mode === mode) return;
  if (online.mode === 'online' && (online.active || online.token)) leaveRoom();
  online.mode = mode;
  closeDiff();
  if (mode === 'online') {
    try {
      const q = new URLSearchParams(location.search).get('room');
      if (q) $('join-code').value = q.toUpperCase().slice(0, 6);
    } catch (e) {}
    const raw = (!guest.active && user.account) ? (() => { try { return localStorage.getItem('cuoshou_room'); } catch (e) { return null; } })() : null;
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (s && s.code && s.token) {
          online.code = s.code; online.token = s.token; online.active = true; online.intentional = false;
          online.phase = 'waiting'; online.startedForGame = false;
          ensureSocket().then(() => {
            wsSend({ t: 'resume', code: s.code, token: s.token, session: user.token });
          }).catch(() => { online.active = false; forgetSession(); setNote('恢复房间失败，请重新创建或加入。', 'bad'); renderOnlineChrome(); });
        }
      } catch (e) {}
    } else {
      $('log').innerHTML = ''; $('banner').innerHTML = '';
      addLog('r', '创建或加入房间，和朋友实时对战。');
    }
    renderOnlineChrome();
    render();
  } else {
    resetTimer(null);
    renderOnlineChrome();
    fresh();
  }
}

$('bottom-play').onclick = () => switchMode('single');
$('bottom-online-tab').onclick = () => { if (!user.account && !guest.active) { guestIntent = 'online'; showToast('请先注册、登录或选择匿名游玩', true); openSheet('auth-sheet'); return; } switchMode('online'); };
$('bottom-info-tab').onclick = () => openSheet('info-sheet');
$('bottom-info-tab-dock').onclick = () => openSheet('info-sheet');
$('bottom-account-tab').onclick = () => { renderAccountPage(); openSheet('account-sheet'); };
$('nav-info').onclick = () => openSheet('info-sheet');
$('create-room').onclick = createRoom;
$('join-room').onclick = joinRoom;
$('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
$('copy-link').onclick = async () => {
  const link = location.origin + '/?room=' + online.code;
  try { await navigator.clipboard.writeText(link); setNote('邀请链接已复制：' + link, 'ok'); }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = link; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (err) {}
    ta.remove();
    setNote(ok ? '邀请链接已复制：' + link : '复制失败，请手动复制：' + link, ok ? 'ok' : 'bad');
  }
};
$('copy-link-bottom').onclick = () => $('copy-link').click();
$('leave-room-bottom').onclick = leaveRoom;
$('leave-room').onclick = leaveRoom;
$('bottom-restart').onclick = () => { if (online.mode === 'online') { leaveRoom(); } else fresh(); };

(function initFromQuery() {
  let q = null;
  try { q = new URLSearchParams(location.search).get('room'); } catch (e) {}
  if (q) {
    forgetSession();
    switchMode('online');
    $('join-code').value = q.toUpperCase().slice(0, 6);
    return;
  }
  try {
    const raw = localStorage.getItem('cuoshou_room');
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.code && s.token) switchMode('online');
    }
  } catch (e) {}
})();
renderOnlineChrome();
fresh();

// PWA：注册 Service Worker（离线壳缓存；不支持或被禁用时静默跳过）
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}

// PWA：浏览器支持安装时，在信息页显示「安装到桌面」
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  const btn = $('install-app');
  if (btn) btn.hidden = false;
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  const btn = $('install-app');
  if (btn) btn.hidden = true;
});
$('install-app').onclick = async () => {
  if (!installPrompt) { showToast('浏览器暂未提供安装入口，可在浏览器菜单选「添加到主屏幕」'); return; }
  installPrompt.prompt();
  try { await installPrompt.userChoice; } catch (e) {}
  installPrompt = null;
  $('install-app').hidden = true;
};
