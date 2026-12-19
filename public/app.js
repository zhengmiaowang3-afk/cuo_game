import { MOVES, ORDER, CAP, canUse, resolveRound } from '/rules.js';
import { emptyEventState, applyRoundEvents } from '/events.js';

const $ = id => document.getElementById(id);
const SKILL = { easy: 0.35, normal: 0.62, hard: 0.78 };
const DIFF_NAME = { easy: '简单', normal: '普通', hard: '困难' };

const online = {
  mode: 'single', active: false, ws: null, code: null, token: null, seat: null,
  game: null, phase: 'waiting', pendingMe: false, opponent: null, msLeft: null,
  roundMs: 10000, history: [], loggedCount: 0, meName: '玩家', round: 0,
  reconnectTimer: null, reconnectDelay: 500, intentional: false, paused: false,
  startedForGame: false,
};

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
  if (online.mode !== 'online') $('ai-tag').textContent = DIFF_NAME[d];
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
let S = { round: 1, p: { qi: 0, ban: 0, defBan: 0 }, a: { qi: 0, ban: 0, defBan: 0 }, hist: [], aiHist: [], over: false, events: emptyEventState() };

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
  S = { round: 1, p: { qi: 0, ban: 0, defBan: 0 }, a: { qi: 0, ban: 0, defBan: 0 }, hist: [], aiHist: [], over: false, events: emptyEventState() };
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
  $('p-name').textContent = inOnline ? (online.meName || '你') : '你';
  $('a-name').textContent = inOnline ? (online.opponent ? online.opponent.name : '等待对手') : 'AI';
  $('ai-tag').textContent = inOnline ? (online.opponent ? '好友' : '空位') : (DIFF_NAME[$('diff').value] || '普通');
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
      const cost = key === 'charge' ? '+1气' : (key === 'steal' ? '取1气' : (m.cost === 0 ? '免气' : m.cost + '气'));
      b.innerHTML = '<span>' + m.name + '</span><span class="cost">' + cost + '</span>';
      b.onclick = () => { if (inOnline) sendMove(key); else play(key); };
      wrap.appendChild(b);
    }
  }
  if (inOnline) renderOnlineChrome();
}

// ===== AI（单机）=====
const aiOther = s => (s === 'p' ? 'a' : 'p');
function aiLegal(state, seat) {
  const u = state[seat];
    return ORDER.filter(k => { const m = MOVES[k]; if (m.cost > 0 && u.qi < m.cost) return false; if (k === 'smallShield' && state.round <= u.ban) return false; if ((k === 'smallShield' || k === 'fence') && state.round <= (u.defBan || 0)) return false; return true; });
}
function aiSimulateRound(state, pKey, aKey) {
  const res = resolveRound(state, pKey, aKey);
  return { next: res.next, over: res.over, winner: res.winner };
}
function chooseAI() {
  const diff = $('diff').value;
  const cfg = AI_CFG[diff] || AI_CFG.normal;
  const my = aiLegal(S, 'a');
  if (!my.length) return 'charge';
  if (cfg.random) return my[Math.floor(Math.random() * my.length)];
  return aiChooseRaw(S, 'a', S.hist, S.aiHist, diff);
}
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

function aiOppDist(st, opSeat, histOpp, histSelf, model, rng) {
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
      let qs = 0; for (const k of lg) qs += q[k];
      if (qs > 0) for (const k of lg) d[k] += model * (q[k] / qs);
    }
  }
  let s = 0; for (const k of ORDER) s += d[k];
  if (s > 0) for (const k of ORDER) d[k] /= s;
  return d;
}

function aiBestValue(st, me, depth, cfg, histOpp, histSelf) {
  if (st.over || depth <= 0) return aiEvalState(st, me);
  const op = aiOther(me);
  const my = aiLegal(st, me), th = aiLegal(st, op);
  if (!my.length || !th.length) return aiEvalState(st, me);
  const q = aiOppDist(st, op, histOpp, histSelf, cfg.modelForSearch, null);
  let best = -Infinity;
  // 搜索内用资源自适应：me 出招对对手分布求期望
  for (const am of my) {
    let ev = 0;
    for (const om of th) {
      if (q[om] <= 0) continue;
      const res = me === 'p' ? aiSimulateRound(st, am, om) : aiSimulateRound(st, om, am);
      const v = res.over ? aiEvalState(res.next, me) : aiBestValue(res.next, me, depth - 1, cfg, histOpp.concat([]), histSelf.concat([]));
      ev += q[om] * v;
    }
    if (ev > best) best = ev;
  }
  return best;
}

const AI_CFG = {
    easy: { random: true },
    normal: { model: 0.55, searchOppModel: 0.35, depth: 2, explore: 0.05 },
    hard: { model: 0.80, searchOppModel: 0.40, depth: 3, explore: 0.12 },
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
  const q = aiOppDist(st, op, histOpp, histSelf, effModel, rng);
  // 资源自适应混合：对手资源高时更重视防守；自身资源高时更重视进攻
  const myQ = st[seat].qi, opQ = st[op].qi;
  const scored = [];
  for (const am of my) {
    let ev = 0;
    for (const om of oppLegal) {
      if (q[om] <= 0) continue;
      const res = seat === 'p' ? aiSimulateRound(st, am, om) : aiSimulateRound(st, om, am);
      let v;
      if (res.over) v = aiEvalState(res.next, seat);
      else {
        let innerCfg = { ...cfg, modelForSearch: cfg.searchOppModel };
        v = aiBestValue(res.next, seat, cfg.depth - 1, innerCfg, histOpp.concat([om]), histSelf.concat([am]));
      }
      ev += q[om] * v;
    }
    // 资源自适应偏好：有枪优先枪（若能赢）；对手3气时稍偏好栅栏；无气时偏好攒/偷
    if (am === 'gun' && myQ >= 3) ev += 0.012;
    if (am === 'bigWave' && myQ >= 2) ev += 0.005;
    if (am === 'fence' && opQ >= 2) ev += 0.010;
    if (am === 'smallShield' && opQ >= 1 && !(st[seat].ban >= st.round)) ev += 0.004;
    if (am === 'charge' && myQ < 1) ev += 0.006;
    if (am === 'steal' && opQ === 0) ev -= 0.01;
    scored.push({ k: am, ev });
  }
  scored.sort((x, y) => y.ev - x.ev);
  if (rng() < cfg.explore) return scored[Math.floor(rng() * Math.min(scored.length, 3))].k;
  return scored[0].k;
}


// ===== 战报翻译：seat 是「你」的座位，oppName 是对手称呼 =====
function describeRound(moves, events, seat, oppName) {
  const opp = oppName || '对手';
  const other = seat === 'p' ? 'a' : 'p';
  const lines = [];
  if (moves) lines.push('你：<b>' + MOVES[moves[seat]].name + '</b>　' + opp + '：<b>' + MOVES[moves[other]].name + '</b>');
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
      ? (e.gained ? '你偷气成功，+' + e.gained + ' 气。' : '对方无气，你偷到 0 气。')
      : (e.gained ? opp + '偷气成功，+' + e.gained + ' 气。' : '你无气，' + opp + '偷到 0 气。'));
    else if (e.type === 'charge') lines.push(e.by === seat ? '你攒气 +1。' : opp + '攒气 +1。');
    else if (e.type === 'chargeBlocked') lines.push(e.by === seat ? '你攒气被偷，本回合加 0 气。' : opp + '攒气被偷，本回合加 0 气。');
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
    $('banner').innerHTML = '<div class="banner ' + cls + '">' + text + ' <button type="button" id="again">再来一局</button></div>';
    $('again').onclick = () => (online.mode === 'online' ? wsSend({ t: 'again' }) : fresh());
  } else {
    $('banner').innerHTML = '<div class="banner ' + cls + '">' + text + '</div>';
  }
}

function showEventPopup(title, detail, slogan, onClose) {
  let mask = document.getElementById('event-pop');
  if (!mask) {
    mask = document.createElement('div');
    mask.id = 'event-pop';
    mask.className = 'event-mask';
    document.body.appendChild(mask);
  }
  mask.innerHTML = '<div class="event-card" role="dialog" aria-modal="true" aria-label="特殊事件"><h2>' + title + '</h2><p>' + detail + '</p>' + (slogan ? '<div class="slogan">' + slogan + '</div>' : '') + '<div><button type="button" class="event-ok">知道了</button></div></div>';
  mask.classList.add('open');
  const ok = mask.querySelector('.event-ok');
  if (ok) { ok.focus(); ok.onclick = () => { mask.classList.remove('open'); if (onClose) onClose(); }; }
}

function showEventQueue(list) {
  if (!list || !list.length) return;
  let i = 0;
  const next = () => {
    if (i >= list.length) return;
    const p = list[i++];
    showEventPopup(p.title, p.detail, p.slogan || '', next);
  };
  next();
}

function play(pKey) {
  if (online.mode === 'online' || S.over) return;
  if (!canUse(S, 'p', pKey)) return;
  const logRound = S.round;
  const aKey = chooseAI();
  const res = resolveRound(S, pKey, aKey);
  S.hist.push(pKey); S.aiHist.push(aKey);
  const evRes = applyRoundEvents({ ...res.next, events: S.events }, { coreOver: res.over, coreWinner: res.winner, rand: Math.random });
  const changedOutcome = evRes.events.some(e => e.type === 'luotian');
  const lines = describeRound({ p: pKey, a: aKey }, changedOutcome ? res.events.filter(e => e.type !== 'win') : res.events, 'p', 'AI');
  let luotianLose = false;
  for (const e of evRes.events) {
    if (e.type === 'luotian') {
      luotianLose = e.loser === 'p';
      lines.push('<span class="sp">不好，被罗田拍照了！本局' + (e.loser === 'p' ? '你' : 'AI') + '判负。</span>');
    } else if (e.type === 'yang') lines.push('<span class="sp">临危之际，你用10元买了一碗火鸡面，获得 3 气！</span>');
    else if (e.type === 'yangExpire') lines.push('<span class="sp">杨姐期限已到，你的气变为 -3。</span>');
    else if (e.type === 'guohong') lines.push('<span class="sp">刘国洪缴获了你的杨姐！接下来 2 回合不能出防具。</span>');
  }
  S = { ...evRes.state, hist: S.hist, aiHist: S.aiHist };
  addLog('', lines.join('<br>'), logRound);
  if (S.over) {
    showBanner(S.winner === 'p' ? '不跟菜狗玩' : (S.winner === 'a' ? (luotianLose ? '再搓手打断' : '你没入门') : '平局 · 同归于尽'),
      S.winner === 'p' ? 'win' : (S.winner === 'a' ? 'lose' : 'draw'), true);
  } else $('banner').innerHTML = '';
  showEventQueue(evRes.popups);
  render();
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
      if (online.token && online.code) wsSend({ t: 'resume', code: online.code, token: online.token });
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
      if (online.token) wsSend({ t: 'resume', code: online.code, token: online.token });
      setNote(online.active ? '已重新连接。' : '连接已恢复。', 'ok');
    }).catch(() => scheduleReconnect());
  }, delay);
}

// ===== 联机状态同步 =====
function applyRoom(msg) {
  online.code = msg.code; online.token = msg.token; online.seat = msg.seat;
  online.meName = msg.name || online.meName || '玩家';
  online.opponent = msg.opponent;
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
  $('p-name').textContent = online.meName;
  $('a-name').textContent = msg.opponent ? msg.opponent.name : '等待对手';
  $('ai-tag').textContent = msg.opponent ? '好友' : '空位';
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
    if (msg.opponent && !msg.opponent.connected) setNote('对手掉线，等待重连…（2 分钟内回来有效）', 'bad');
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
    const lines = describeRound(h.moves, h.events, online.seat, online.opponent ? online.opponent.name : '对手');
    addLog('', lines.join('<br>'));
  }
  if (online.history.length > online.loggedCount) online.loggedCount = online.history.length;
  const last = online.history[online.history.length - 1];
  if (online.phase === 'over' && last && last.over) {
    let text, cls;
    const me = online.seat, opp = online.opponent ? online.opponent.name : '对手';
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

function rememberSession() { try { localStorage.setItem('cuoshou_room', JSON.stringify({ code: online.code, token: online.token })); } catch (e) {} }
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
  $('tab-single').setAttribute('aria-selected', String(!inOnline));
  $('tab-online').setAttribute('aria-selected', String(inOnline));
  $('online-panel').hidden = !inOnline;
  $('online-entry').hidden = online.active;
  $('online-room').hidden = !online.active;
  if (inOnline && online.active && online.phase === 'over' && online.againMe && !online.againOpp && online.opponent && online.opponent.connected) {
    setNote('已请求再来一局，等待对方确认…', '');
  }
  if (!inOnline) {
    $('a-name').textContent = 'AI';
    $('p-name').textContent = '你';
    $('ai-tag').textContent = DIFF_NAME[$('diff').value] || '普通';
    $('foot-text').textContent = '回合结算 · 双方同时出招';
    updateTimerUI();
    return;
  }
  $('p-name').textContent = online.meName || '你';
  $('a-name').textContent = online.opponent ? online.opponent.name : '等待对手';
  $('ai-tag').textContent = online.opponent ? '好友' : '空位';
  let foot = '等待对手加入';
  if (online.active) {
    if (online.phase === 'waiting') foot = '等待对手加入';
    else if (online.phase === 'over') foot = '本局结束';
    else if (online.paused || (online.opponent && !online.opponent.connected)) foot = '对手掉线 · 计时暂停';
    else if (online.pendingMe) foot = '已出招 · 等对方选择';
    else foot = '10 秒内出招 · 同时揭晓';
  } else foot = '创建或加入房间开始联机';
  $('foot-text').textContent = foot;
  updateTimerUI();
}

function sendMove(key) {
  if (!online.active || !online.opponent) return;
  const g = online.game;
  if (!g || g.over || online.phase !== 'playing' || online.pendingMe) return;
  if (!canUse(g, 'p', key)) return;
  if (!wsSend({ t: 'move', round: g.round, move: key })) {
    setNote('正在重新连接，请稍候再出招…', 'bad');
    ensureSocket().then(() => { wsSend({ t: 'resume', code: online.code, token: online.token }); }).catch(() => {});
    return;
  }
  online.pendingMe = true;
  render();
}

function resetRoom() {
  online.active = false; online.code = null; online.token = null; online.seat = null;
  online.game = null; online.phase = 'waiting'; online.pendingMe = false; online.opponent = null;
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
  online.intentional = false;
  const nick = $('nick').value.trim();
  online.meName = nick || '玩家';
  try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  if (online.token && online.code) { // 正在恢复或已在房间：先离开
    leaveRoom(); online.intentional = false;
    try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  }
  setNote('正在创建房间…', '');
  wsSend({ t: 'create', name: online.meName });
}
async function joinRoom() {
  const code = $('join-code').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,6}$/.test(code)) { setNote('请输入 4 位房间码。', 'bad'); return; }
  online.intentional = false;
  const nick = $('nick').value.trim();
  online.meName = nick || '玩家';
  try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  setNote('正在加入房间…', '');
  wsSend({ t: 'join', code, name: online.meName });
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
    const raw = (() => { try { return localStorage.getItem('cuoshou_room'); } catch (e) { return null; } })();
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (s && s.code && s.token) {
          online.code = s.code; online.token = s.token; online.active = true; online.intentional = false;
          online.phase = 'waiting'; online.startedForGame = false;
          ensureSocket().then(() => {
            wsSend({ t: 'resume', code: s.code, token: s.token });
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

$('tab-single').onclick = () => switchMode('single');
$('tab-online').onclick = () => switchMode('online');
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
$('leave-room').onclick = leaveRoom;
$('restart').onclick = () => { if (online.mode === 'online') { leaveRoom(); } else fresh(); };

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
