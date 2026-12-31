import { MOVES, ORDER, CAP, ATTACKS, canUse, resolveRound, newTeamGame, canUseTeam, teamTargets, applyTeamRound, TEAM_MAX, TARGET_MS, SKILL_MS } from '/rules.js';
import { planTeamRound } from '/team-ai.js';

const $ = id => document.getElementById(id);
// 版本号规则：第三位超过 9 时进位到 X.X.10、X.X.11……（不缩写成 X.X.1）
const APP_VERSION = '1.7.0';
const UPDATE_KINDS = { major: '主要更新', feature: '功能更新', extension: '扩展更新', fix: '修复更新' };
const RATING_OPTIONS = [
  { score: 5, label: '夯', cls: 'r5' },
  { score: 4, label: '顶级', cls: 'r4' },
  { score: 3, label: '人上人', cls: 'r3' },
  { score: 2, label: 'NPC', cls: 'r2' },
  { score: 1, label: '拉完了', cls: 'r1' },
];
const UPDATES = [
  {
    version: 'v1.7.0',
    sections: [
      { kind: 'major', items: ['新增「活动」入口（通知铃铛左侧）：限时称号改为在活动页领取，以后的新活动也都放在这里。', '新增「元旦搓手晚会」活动：2027 年 1 月 1 日 00:00–08:00 的 AI 搓手与联机搓手排名；活动结束后入口保留、战绩可查但不再更新。'] },
      { kind: 'feature', items: ['活动过期后入口自动隐藏；已结束的活动仍保留战绩供查看。', '活动页内可切换 AI 搓手榜与联机搓手榜，按活动期间获胜次数排名。'] },
      { kind: 'extension', items: ['限时称号「喜气洋洋」领取移到活动页；账户页未领取时显示「到活动里领取」。'] },
      { kind: 'fix', items: ['搓团回合特效改为只播放一次：闪烁与震动各一次，不再反复连闪。'] },
    ],
  },
  {
    version: 'v1.6.0',
    sections: [
      { kind: 'major', items: ['新增「偷袭」玩法：敌方一人用大波击碎我方小盾后，另一名敌方单位再攻击同一目标，直接判定该目标阵亡（大波碎盾本身仍不直接击败）。', '搓团目标选择优化：攒气、剁、小盾、栅栏不用再选目标；剁改为群剁，一次剁死所有正在偷气的敌人；偷和三种攻击仍需指定目标。'] },
      { kind: 'feature', items: ['新增通知中心：在线人数下方左侧新增小铃铛，可查看更新公告、好友申请、对局邀请等通知，并支持未读红点与全部已读。', '更新公告支持打分：弹窗分为上下两块，上块为更新内容，下块为横向 5 档评分（夯 / 顶级 / 人上人 / NPC / 拉完了），并显示最高与最低档前三个打分者头像。'] },
      { kind: 'extension', items: ['新增 2027 羊年限时称号「喜气洋洋」：1 月 1 日至 1 月 30 日可领取，领取后永久拥有；未获得时显示灰色，点击提示「2027年羊年限时称号」。', '搓团新增回合特效与 3 秒展示：阵亡红框闪烁、攒气蓝框闪烁、碎防右上角玻璃碎裂、被攻击头像震动；自身对应屏幕边框闪烁、屏幕震动与右上角碎裂，特效与对局记录按头像从上到下依次展示。'] },
      { kind: 'fix', items: ['合并上次未发布修复（搓团联机）：双方同时出小盾不再被误判成攒气，补上防御战报；已选目标可在技能阶段出招前切换；不同招式对撞不再重复命中；终结回合的历史记录不再重复；被禁用或非法的招式按攒气结算并给出提示。'] },
    ],
  },
  ['v1.5.6', '开屏警示 —— 打开页面时显示 3 秒警示卡片（红色边框与三角感叹号）：不要在学校玩、不要对外宣传、务必用实名注册；3 秒后自动消失，不能手动关闭。'],
  ['v1.5.5', '排行榜与玩家主页 —— 标题下方新增「排行榜」，分 AI 榜和联机榜（按获胜次数排名），显示名次、昵称、真实姓名、班级、UID 与胜率，并可直接加好友；点击任意头像可查看对方主页（AI/联机游玩场次、胜利场次与胜率）。'],
  ['v1.5.4', '在线玩家 —— 标题下方显示当前在线人数，点开可查看全部在线玩家的昵称、真实姓名、班级与 UID，并一键加好友（需对方同意）；聊天页在好友昵称后显示真实姓名；访客只能看到人数，完整名单仅登录账户可见。'],
  ['v1.5.3', '好友入口与聊天整合 —— 底栏新增「好友」入口（五个按钮），移除顶栏的好友按钮；聊天不再弹出独立浮窗，点好友「聊天」直接进入好友页内的会话视图（可返回列表），聊天记录依旧不保存。'],
  ['v1.5.2', '好友独立页面 —— 好友与聊天从账户页拆出为独立「好友」页面，顶栏新增「好友」入口，账户页保留「打开好友与聊天」按钮；好友页包含我的 UID、按 UID 搜索添加、好友申请与好友列表，未登录时显示登录引导。'],
  ['v1.5.1', '搓团联机修复 —— 修复选择搓团后点「创建房间」界面仍停留在入口、看不到房间码和大厅的问题；创建房间后底部按钮与房间面板现在会正确切换；顺带修正打招呼/邀请时房间类型与实际不一致、好友搜索框刷新时被清空、重新连接状态标志未复位等问题。'],
  ['v1.5.0', '好友与邀请 —— 账户页可查看并复制自己的 UID，按 UID 搜索添加好友、同意或拒绝申请；好友之间可实时聊天（聊天记录不保存，刷新即消失）；在线好友可一键邀请对战或搓团，对方会收到邀请通知并加入房间。'],
  ['v1.4.9', '图标统一 —— 底部导航、账户、信息、联机、对战、难度选择、返回按钮与深浅色切换全部改为线条 SVG 图标，不再使用 emoji / 特殊字符，打包 APK 后各机型显示一致。'],
  ['v1.4.8', '联机修复 —— 后加入房间（a 座位）时不再把对手的气量和状态当成自己的：左侧始终显示自己、右侧显示对手，出招判定与战报也按自己的座位计算；合并重复的规则模拟、去除重复的战报行与无用代码。'],
  ['v1.4.7', '称号系统 —— 账户页可切换已解锁称号或自定义称号（最多 8 字），未解锁预设称号不可选，可随时恢复自动称号；全部称号显示改为金色。'],
  ['v1.4.6', '搓团界面调整 —— 修复搓团计时器闪烁；己方与对手卡片缩小，卡面改为左侧头像、右上名字、右下气量，单人 / 多人搓团同步；选目标点击更顺手。'],
  ['v1.4.5', '搓团体验修复 —— 搓团 AI 不再反复小波对撞清零；目标选择改为左己方、右敌方并从上到下排列；计时器改为 00:00 大字并增加行动提示；单机与联机模式切换动画与信息页一致。'],
  ['v1.4.4', '新增「搓团」团队玩法（经典 1v1 与搓团切换；AI 对战每方 1–6 人，联机每队最多 6 人、可自由换队）；每回合前 10 秒选目标、后 5 秒选技能；搓团 AI 全部使用搓区 AI 并支持集火/防具/偷剁协作；信息、账户、登录改为独立页面并加入高斯模糊过渡；每次新版本全屏显示更新公告（可确认或不再显示）。'],
  ['v1.4.3', '规则与 AI 更新 —— 「偷」改为趁对方攒气时偷到自己 +2 气、对方本次 +0 气；AI 按新规则调整偷/反偷/攒气权重。'],
  ['v1.4.2', '账号更新 —— 注册改为邮箱必填；班级和姓名改为选填（都填时才校验唯一）；新增匿名游玩（不保存数据）；登录支持邮箱；支持安装为手机 App（PWA）。'],
  ['v1.4.1', 'AI 更新 —— 难度菜单改名「菜狗 / 入门 / 搓区」；搓区 AI 新增骗招：3 气逼栅栏、对手爱小盾时大波碎盾、对手常攒气时偷气、对手常偷时剁人反偷、对波陷阱与重复惩罚，并改用混合策略出招，对手猜不到下一招（单步耗时约 25ms）。'],
  ['v1.4', '删除所有特殊事件；「偷」改为只能在对方攒气时获得 2 气，其余情况 0 气；新增账户注册登录、头像上传、称号与战绩；底部悬浮操作栏；信息与账户页面。'],
];
const DIFF_NAME = { easy: '菜狗', normal: '入门', hard: '搓区' };

const online = {
  mode: 'single', kind: 'duel', active: false, ws: null, code: null, token: null, seat: null,
  game: null, phase: 'waiting', pendingMe: false, opponent: null, msLeft: null,
  roundMs: 10000, history: [], loggedCount: 0, meName: '玩家', round: 0,
  reconnectTimer: null, reconnectDelay: 500, intentional: false, paused: false,
  startedForGame: false, fxMsLeft: 0, yourTargetSkipped: false,
};
// ===== 社交状态：好友列表由服务器持久化，聊天记录只保留在内存、不写入 localStorage =====
const social = {
  uid: '', friends: [], requests: [], search: null, searchMsg: '',
  chats: {}, openChatUid: '', invite: null, pendingInvite: null,
  onlinePeople: [], onlineTotal: 0, profileUid: '',
};
// ===== 通知中心：按账号存在 localStorage，最多保留 50 条 =====
const notices = { list: [], key: '' };
function noticeKey() { return 'cuoshou_notices_v1_' + ((user.account && user.account.uid) || (guest.active ? 'guest' : 'none')); }
function loadNotices() {
  notices.key = noticeKey();
  try { const raw = JSON.parse(localStorage.getItem(notices.key) || '[]'); notices.list = Array.isArray(raw) ? raw : []; }
  catch (e) { notices.list = []; }
  ensureUpdateNotice();
  renderNoticeBell();
  if (pageStack.includes('notice-page')) renderNoticePage();
}
function saveNotices() {
  try { localStorage.setItem(notices.key, JSON.stringify(notices.list.slice(0, 50))); } catch (e) {}
  renderNoticeBell();
}
function addNotice(item) {
  if (!item) return;
  notices.key = noticeKey();
  if (item.id && notices.list.some(n => n.id === item.id)) return;
  notices.list.unshift({ id: item.id || ('n' + Date.now() + Math.random().toString(36).slice(2, 7)), kind: item.kind || 'info', title: item.title || '', text: item.text || '', at: item.at || Date.now(), read: !!item.read, action: item.action || null });
  if (notices.list.length > 50) notices.list.length = 50;
  saveNotices();
  if (pageStack.includes('notice-page')) renderNoticePage();
}
function ensureUpdateNotice() {
  const id = 'update:' + APP_VERSION;
  if (notices.list.some(n => n.id === id)) return;
  const first = UPDATES[0];
  const text = first && first.sections ? first.sections.map(s => UPDATE_KINDS[s.kind] + '：' + s.items.join(' ')).join('；') : '';
  notices.list.unshift({ id, kind: 'update', title: '新版本 v' + APP_VERSION + ' 已发布', text: text.slice(0, 160), at: Date.now(), read: false, action: { type: 'update' } });
  if (notices.list.length > 50) notices.list.length = 50;
  saveNotices();
}
function unreadNotices() { return notices.list.filter(n => !n.read).length; }
function renderNoticeBell() {
  const dot = $('notice-dot');
  if (!dot) return;
  const n = unreadNotices();
  dot.hidden = n === 0;
  dot.textContent = n > 9 ? '9+' : (n ? String(n) : '');
  const btn = $('nav-notice');
  if (btn) btn.setAttribute('aria-label', n ? '通知，' + n + ' 条未读' : '通知');
}
function noticeTime(at) {
  const d = new Date(at || Date.now());
  const pad = n => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function openNoticePage() { renderNoticePage(); openSheet('notice-page'); }
function noticeAction(n) {
  if (!n || !n.action) return;
  const a = n.action;
  if (a.type === 'update') { showUpdateScreen(); return; }
  if (a.type === 'friends') { closeSheet('notice-page'); openSheet('friends-page'); renderFriendsPage(); return; }
  if (a.type === 'invite' && a.from && a.code) {
    social.invite = { from: a.from, kind: a.kind === 'team' ? 'team' : 'duel', code: a.code };
    closeSheet('notice-page'); renderSocial(); joinFromInvite(); return;
  }
}
function renderNoticePage() {
  const box = $('notice-body');
  if (!box) return;
  if (!notices.list.length) {
    box.innerHTML = '<div class="hint">暂时没有通知。</div>';
    return;
  }
  box.innerHTML = notices.list.map(n =>
    '<button type="button" class="notice-item' + (n.read ? '' : ' unread') + '" data-nid="' + escapeHTML(n.id) + '">' +
      '<span class="notice-kind kind-' + escapeHTML(n.kind) + '">' + (n.kind === 'update' ? '更新' : n.kind === 'friend' ? '好友' : n.kind === 'invite' ? '邀请' : '通知') + '</span>' +
      '<span class="notice-main"><b>' + escapeHTML(n.title || '') + '</b><span>' + escapeHTML(n.text || '') + '</span></span>' +
      '<span class="notice-time">' + noticeTime(n.at) + '</span>' +
      (n.read ? '' : '<span class="notice-unread"></span>') +
    '</button>'
  ).join('');
  box.querySelectorAll('.notice-item').forEach(el => {
    el.onclick = () => {
      const n = notices.list.find(x => x.id === el.dataset.nid);
      if (!n) return;
      n.read = true; saveNotices(); renderNoticePage();
      noticeAction(n);
    };
  });
}
// ===== 活动：限时称号领取与节日赛事排名 =====
const events = { list: null, loading: false, error: '', detail: null, detailKind: 'ai', detailLoading: false, detailError: '' };
async function loadEvents() {
  events.loading = true;
  try {
    const res = await api('/api/events');
    if (res.ok && Array.isArray(res.events)) { events.list = res.events; events.error = ''; }
    else events.error = res.error || '活动加载失败。';
  } catch (e) { events.error = '无法连接服务器。'; }
  events.loading = false;
  renderEventBadge();
  if (pageStack.includes('event-page')) renderEventPage();
}
function renderEventBadge() {
  const dot = $('nav-event-dot');
  if (!dot) return;
  const active = (events.list || []).some(e => e.state === 'active');
  dot.hidden = !active;
  dot.textContent = '';
  const btn = $('nav-events');
  if (btn) btn.setAttribute('aria-label', active ? '活动，有进行中的活动' : '活动');
}
const EVENT_STATE_TEXT = { upcoming: '未开始', active: '进行中', ended: '已结束', expired: '已结束' };
function eventTimeText(t) {
  const d = new Date(t);
  const pad = n => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function visibleEvents() { return (events.list || []).filter(e => e.state !== 'expired'); }
function openEventPage() { renderEventPage(); openSheet('event-page'); loadEvents(); }
function renderEventPage() {
  const box = $('event-body');
  if (!box) return;
  if (!events.list) {
    box.innerHTML = '<div class="hint">' + (events.loading ? '活动加载中…' : (events.error || '暂无活动。')) + '</div>' + (events.loading ? '' : '<button type="button" class="btn wide" id="event-retry">重试</button>');
    if ($('event-retry')) $('event-retry').onclick = () => loadEvents();
    return;
  }
  const list = visibleEvents();
  if (!list.length) { box.innerHTML = '<div class="hint">暂时没有活动。</div>'; return; }
  box.innerHTML = list.map(ev => {
    const stateText = EVENT_STATE_TEXT[ev.state] || '';
    const time = eventTimeText(ev.start) + ' – ' + eventTimeText(ev.end);
    const art = ev.id === 'title-xixiyangyang' ? 'sheep-fireworks.jpg' : (ev.id === 'newyear2027' ? 'fireworks.jpg' : '');
    const artHTML = art ? '<div class="event-art" aria-hidden="true"><img src="/events/' + art + '" alt="" loading="lazy"><span class="event-art-fade"></span></div>' : '';
    if (ev.kind === 'title') {
      const action = ev.owned ? '<span class="tag">已拥有</span>' : (ev.claimable ? '<button type="button" class="btn primary event-claim" data-claim="' + escapeHTML(ev.title) + '">领取称号</button>' : '<span class="tag">' + stateText + '</span>');
      return '<div class="event-card" data-event="' + escapeHTML(ev.id) + '">' + artHTML + '<div class="event-head"><b>' + escapeHTML(ev.name) + '</b><span class="event-state state-' + ev.state + '">' + stateText + '</span></div>' +
        '<p class="event-desc">' + escapeHTML(ev.desc) + '</p><p class="event-time">' + time + '</p>' +
        '<div class="event-actions">' + action + '</div></div>';
    }
    return '<button type="button" class="event-card event-link" data-open-event="' + escapeHTML(ev.id) + '">' + artHTML + '<div class="event-head"><b>' + escapeHTML(ev.name) + '</b><span class="event-state state-' + ev.state + '">' + stateText + '</span></div>' +
      '<p class="event-desc">' + escapeHTML(ev.desc) + '</p><p class="event-time">' + time + '</p>' +
      '<div class="event-actions"><span class="tag">查看搓手排名</span></div></button>';
  }).join('');
  box.querySelectorAll('.event-claim').forEach(b => {
    b.onclick = async () => {
      if (!user.account) { showToast('请先注册或登录后再领取。', true); return; }
      b.disabled = true;
      const res = await api('/api/title/claim', { name: b.dataset.claim });
      if (!res.ok) { b.disabled = false; showToast(res.error || '领取失败。', true); return; }
      setSession(user.token, res.account);
      showToast('已领取限时称号：' + b.dataset.claim);
      loadEvents();
    };
  });
  box.querySelectorAll('[data-open-event]').forEach(el => { el.onclick = () => openEventDetail(el.dataset.openEvent); });
}
async function loadEventLeaderboard(kind) {
  events.detailLoading = true; events.detailError = '';
  try {
    const res = await api('/api/events/newyear/leaderboard?kind=' + encodeURIComponent(kind));
    if (res.ok) events.detail = res; else events.detailError = res.error || '排名加载失败。';
  } catch (e) { events.detailError = '无法连接服务器。'; }
  events.detailLoading = false;
  if (pageStack.includes('event-detail-page')) renderEventDetail();
}
function openEventDetail(id) {
  if (id !== 'newyear2027') return;
  events.detail = null; events.detailKind = 'ai'; events.detailError = '';
  $('event-detail-title').textContent = '元旦搓手晚会';
  renderEventDetail();
  openSheet('event-detail-page');
  loadEventLeaderboard('ai');
}
function renderEventDetail() {
  const box = $('event-rank-body');
  const hint = $('event-detail-hint');
  if (!box) return;
  const tabAi = $('event-tab-ai'), tabOn = $('event-tab-online');
  if (tabAi) tabAi.setAttribute('aria-selected', String(events.detailKind === 'ai'));
  if (tabOn) tabOn.setAttribute('aria-selected', String(events.detailKind === 'online'));
  const d = events.detail;
  const stateText = d ? (d.state === 'upcoming' ? '活动未开始（' + eventTimeText(d.start) + ' 开始）' : (d.state === 'active' ? '进行中：' + eventTimeText(d.start) + ' – ' + eventTimeText(d.end) : '已结束，战绩保留且不再更新')) : '';
  if (hint) hint.textContent = stateText + (d && d.state !== 'ended' ? '　' + (events.detailKind === 'ai' ? 'AI 搓手榜' : '联机搓手榜') + '按活动期间获胜次数排名' : '');
  if (!d) {
    box.innerHTML = '<div class="hint">' + (events.detailLoading ? '排名加载中…' : (events.detailError || '暂无排名。')) + '</div>';
    return;
  }
  const rows = Array.isArray(d.entries) ? d.entries : [];
  const kind = events.detailKind;
  const html = rows.map(p => {
    const played = kind === 'ai' ? p.stats.aiPlayed : p.stats.onlinePlayed;
    const wins = kind === 'ai' ? p.stats.aiWins : p.stats.onlineWins;
    if (!played && !wins) return '';
    const rate = played > 0 ? Math.round(wins / played * 1000) / 10 : 0;
    const name = escapeHTML(p.nickname || '') + (p.realName ? ' <span class="online-real">' + escapeHTML(p.realName) + '</span>' : '');
    const meta = [p.className ? escapeHTML(p.className) : '', escapeHTML(p.uid || '')].filter(Boolean).join(' · ');
    return '<li class="friend-row rank-row" data-uid="' + escapeHTML(p.uid) + '">' +
      '<span class="rank-num">' + p.rank + '</span>' +
      '<img class="profile-link" data-profile-uid="' + escapeHTML(p.uid) + '" src="' + avatarSrc(p.avatar) + '" alt="">' +
      '<div class="friend-meta"><b>' + name + '</b><span class="online-meta">' + meta + '</span>' +
      '<span class="online-meta rank-rate">' + wins + ' 胜 · ' + played + ' 场 · 胜率 ' + rate + '%</span></div></li>';
  }).join('');
  box.innerHTML = '<ul class="friend-list" id="event-rank-list">' + (html || '<li class="friend-empty">活动期间还没有人上榜。</li>') + '</ul>';
  box.querySelectorAll('[data-profile-uid]').forEach(img => { img.onclick = () => openProfile(img.dataset.profileUid); });
}
// 排行榜缓存（AI 榜 / 联机榜），打开页面时拉取最新数据
const rank = { kind: 'ai', lists: { ai: null, online: null }, loading: false, error: '' };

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
  { name: '喜气洋洋', desc: '2027年羊年限时称号', req: ['2027年1月1日–1月30日限时领取'], limited: true },
];
const user = {
  token: (() => { try { return localStorage.getItem('cuoshou_session') || ''; } catch (e) { return ''; } })(),
  account: null,
};
const guest = { active: false, name: '匿名玩家' };
let guestIntent = null;
function setSession(token, account) {
  const changed = (token || '') !== user.token;
  user.token = token || ''; user.account = account || null;
  try {
    if (user.token) localStorage.setItem('cuoshou_session', user.token);
    else localStorage.removeItem('cuoshou_session');
  } catch (e) {}
  updateAccountUI();
  loadNotices();
  if (changed) {
    if (pageStack.includes('friends-page')) renderFriendsPage();
    syncSocial();
    loadEvents();
  }
}
// 账号变化或连接建立后，向服务器登记在线身份并拉取好友/申请
function syncSocial() {
  if (!user.token) {
    social.uid = ''; social.friends = []; social.requests = []; social.search = null; social.searchMsg = '';
    social.chats = {}; social.openChatUid = ''; social.invite = null;
    social.onlinePeople = []; social.onlineTotal = 0;
    if (online.ws && online.ws.readyState === WebSocket.OPEN) wsSend({ t: 'hello', session: '' });
    renderSocial();
    renderOnlineCount();
    if (pageStack.includes('online-page')) renderOnlinePage();
    return;
  }
  ensureSocket().then(() => { wsSend({ t: 'hello', session: user.token }); }).catch(() => {});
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
  const title = p && p.title ? '<span class="tag title-tag">' + escapeHTML(p.title) + '</span>' : '';
  const sub = p && p.className && p.realName
    ? '<div class="who-sub">' + escapeHTML(p.className + ' ' + p.realName) + '</div>' : '';
  const uidAttr = p && p.uid ? ' class="who-avatar profile-link" data-profile-uid="' + escapeHTML(p.uid) + '"' : ' class="who-avatar"';
  return '<div class="who-id"><img' + uidAttr + ' src="' + avatar + '" alt=""><div class="who-meta"><b>' + name + '</b>' + sub + '</div>' + title + '</div>';
}
function escapeHTML(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// ===== 全屏页面（信息 / 账户 / 注册登录）与高斯模糊过渡 =====
const pageStack = [];
function syncPages() {
  const open = pageStack.length > 0;
  document.body.classList.toggle('page-open', open);
  for (const el of document.querySelectorAll('.page')) {
    const on = pageStack.includes(el.id);
    el.classList.toggle('open', on);
    if (on) el.hidden = false; else el.hidden = true;
  }
}
function openPage(id) {
  const el = $(id);
  if (!el) return;
  if (!pageStack.includes(id)) pageStack.push(id);
  syncPages();
  el.scrollTop = 0;
}
function closePage(id) {
  const i = pageStack.indexOf(id);
  if (i >= 0) pageStack.splice(i, 1);
  syncPages();
}
function closeTopPage() {
  if (pageStack.length) closePage(pageStack[pageStack.length - 1]);
}
function openSheet(id) { openPage(id); }
function closeSheet(id) { closePage(id); }
document.querySelectorAll('[data-close-page]').forEach(b => {
  b.onclick = () => closePage(b.dataset.closePage);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('update-screen').hidden) return;
  if (pageStack.length) { closeTopPage(); e.preventDefault(); }
});
// 切换对战/联机玩法时的模糊过渡（与信息页一致）
function pageSwitchBlur() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const body = document.body;
  clearTimeout(pageSwitchBlur._t);
  body.classList.remove('mode-switch');
  void body.offsetWidth;
  body.classList.add('mode-switch');
  pageSwitchBlur._t = setTimeout(() => body.classList.remove('mode-switch'), 280);
}

// ===== 全屏版本更新公告 =====
function renderUpdateList() {
  const host = $('update-list');
  if (!host) return;
  const latest = UPDATES[0];
  const rest = UPDATES.slice(1);
  let html = '';
  if (latest && latest.sections) {
    html += latest.sections.map(sec =>
      '<div class="up-section"><div class="up-kind kind-' + sec.kind + '">' + escapeHTML(UPDATE_KINDS[sec.kind] || sec.kind) + '</div>' +
      sec.items.map(t => '<p class="up-item">' + escapeHTML(t) + '</p>').join('') + '</div>'
    ).join('');
  }
  html += rest.map(item => {
    if (Array.isArray(item)) {
      return '<div class="up-section"><div class="up-ver">' + escapeHTML(item[0]) + '</div><p class="up-item">' + escapeHTML(item[1]) + '</p></div>';
    }
    if (item && item.sections) {
      return '<div class="up-section"><div class="up-ver">' + escapeHTML(item.version || '') + '</div>' +
        item.sections.map(sec => '<div class="up-kind kind-' + sec.kind + '">' + escapeHTML(UPDATE_KINDS[sec.kind] || sec.kind) + '</div>' +
          (sec.items || []).map(t => '<p class="up-item">' + escapeHTML(t) + '</p>').join('')).join('') + '</div>';
    }
    return '';
  }).join('');
  host.innerHTML = html;
  const title = $('update-title');
  if (title) title.textContent = '更新公告 · v' + APP_VERSION;
  renderUpdateRating();
}
const updateRating = { loading: false, data: null, error: '' };
async function loadUpdateRating() {
  try {
    const res = await api('/api/update/rating?version=v' + APP_VERSION);
    if (res && res.ok) { updateRating.data = res; updateRating.error = ''; }
    else updateRating.error = (res && res.error) || '评分加载失败。';
  } catch (e) { updateRating.error = '无法连接服务器。'; }
  renderUpdateRating();
}
function renderUpdateRating() {
  const host = $('update-rating');
  if (!host) return;
  const d = updateRating.data;
  const counts = d && Array.isArray(d.counts) ? d.counts : [0, 0, 0, 0, 0];
  const mine = d ? d.mine : null;
  const total = d && typeof d.total === 'number' ? d.total : counts.reduce((a, b) => a + b, 0);
  const rows = RATING_OPTIONS.map(opt => {
    const idx = opt.score - 1;
    const n = counts[idx] || 0;
    const pct = total ? Math.round(n / total * 100) : 0;
    const on = mine === opt.score;
    const avatars = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 3).map(p =>
      '<img class="rate-avatar' + (p.uid ? ' profile-link' : '') + '"' + (p.uid ? ' data-profile-uid="' + escapeHTML(p.uid) + '"' : '') + ' src="' + avatarSrc(p.avatar) + '" alt="' + escapeHTML(p.nickname || '') + '" title="' + escapeHTML(p.nickname || '') + '">'
    ).join('');
    const top = opt.score === 5 ? avatars(d && d.topAvatars) : '';
    const bottom = opt.score === 1 ? avatars(d && d.bottomAvatars) : '';
    return '<div class="rate-row' + (on ? ' on' : '') + '">' +
      '<button type="button" class="rate-btn ' + opt.cls + '" data-score="' + opt.score + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + opt.label + '</button>' +
      '<span class="rate-bar"><span class="rate-fill ' + opt.cls + '" style="width:' + pct + '%"></span></span>' +
      '<span class="rate-count">' + n + '</span>' +
      (top ? '<div class="rate-avatars">' + top + '</div>' : '') +
      (bottom ? '<div class="rate-avatars">' + bottom + '</div>' : '') +
      '</div>';
  }).join('');
  host.innerHTML = '<div class="rate-head"><b>这次更新怎么样？</b><span>' + (total ? '已有 ' + total + ' 人评分' + (d && d.average ? ' · 平均 ' + d.average + ' 分' : '') : '还没有人评分') + '</span></div>' +
    rows + (updateRating.error ? '<div class="auth-error">' + escapeHTML(updateRating.error) + '</div>' : '') +
    '<div class="rate-hint">' + (user.account ? '点击档位即可评分，可随时修改。' : '登录账户后才能评分。') + '</div>';
  host.querySelectorAll('.rate-btn').forEach(b => {
    b.onclick = async () => {
      if (!user.account) { showToast('请先登录账户。', true); return; }
      const score = Number(b.dataset.score);
      const res = await api('/api/update/rating', { version: 'v' + APP_VERSION, score });
      if (!res.ok) { showToast(res.error || '评分失败。', true); return; }
      updateRating.data = res;
      renderUpdateRating();
      showToast('评分已提交');
    };
  });
}
function readUpdateHidden() {
  try { return localStorage.getItem('cuoshou_update_hidden_version') || ''; } catch (e) { return ''; }
}
function showUpdateScreen() {
  renderUpdateList();
  if (!updateRating.data) loadUpdateRating();
  $('update-screen').hidden = false;
  document.body.classList.add('update-open');
}
function hideUpdateScreen() {
  $('update-screen').hidden = true;
  document.body.classList.remove('update-open');
}
$('update-ok').onclick = () => hideUpdateScreen();
$('update-ignore').onclick = () => {
  try { localStorage.setItem('cuoshou_update_hidden_version', APP_VERSION); } catch (e) {}
  hideUpdateScreen();
};
$('update-screen').addEventListener('click', e => { if (e.target === $('update-screen')) hideUpdateScreen(); });
$('show-update-btn').onclick = () => showUpdateScreen();
if (readUpdateHidden() !== APP_VERSION) showUpdateScreen();
// ===== 开屏警示卡片：显示 3 秒后自动消失，无法手动关闭 =====
{
  const notice = $('notice-screen');
  if (notice) {
    notice.hidden = false;
    const t = setTimeout(() => { notice.hidden = true; }, 3000);
    t.unref?.();
  }
}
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
  closeSheet('auth-page');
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
    closeSheet('auth-page');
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
    $('acc-go-auth').onclick = () => { closeSheet('account-page'); openSheet('auth-page'); };
    return;
  }
  const s = a.stats || { aiPlayed: 0, aiWins: 0, onlinePlayed: 0, onlineWins: 0 };
  const unlocked = Array.isArray(a.unlockedTitles) ? a.unlockedTitles : TITLES.map(t => t.name);
  const limited = Array.isArray(a.limitedTitles) ? a.limitedTitles : [];
  const curTitle = a.title || '';
  const stars = TITLES.map(t => {
    const lim = t.limited ? limited.find(x => x.name === t.name) : null;
    const can = unlocked.includes(t.name) || !!(lim && lim.owned);
    const cur = t.name === curTitle;
    if (t.limited && !can) {
      const claimable = !!(lim && lim.claimable);
      return '<div class="title-row locked limited" data-limited="' + t.name + '"><div><b class="title-name">' + t.name + '</b><span>' + t.desc + '</span></div><em>到「活动」里领取</em></div>';
    }
    return '<div class="title-row' + (cur ? ' current' : '') + (can ? ' unlocked' : ' locked') + '"><div><b class="title-name' + (can ? ' title-tag' : '') + '">' + t.name + '</b><span>' + t.desc + '</span></div>' +
      (can ? '<button type="button" class="btn title-use' + (cur ? ' on' : '') + '" data-title="' + t.name + '"' + (cur ? ' disabled' : '') + '>' + (cur ? '当前使用' : '使用') + '</button>' : '<em>' + t.req.join(' · ') + '</em>') + '</div>';
  }).join('');
  $('acc-body').innerHTML =
    '<div class="acc-hero"><img src="' + avatarSrc(a.avatar) + '" alt=""><div><b>' + escapeHTML(a.nickname) + '</b><div class="acc-sub">' + escapeHTML(a.account) + ' · <span class="title-tag">' + escapeHTML(a.title || '菜狗') + '</span></div>' + ((a.className || a.realName) ? '<div class="acc-sub">' + escapeHTML([a.className, a.realName].filter(Boolean).join(' ')) + '</div>' : '') + '</div></div>' +
    '<div class="acc-stats"><div><b>' + s.aiPlayed + '</b><span>AI 对战</span></div><div><b>' + s.aiWins + '</b><span>AI 获胜</span></div><div><b>' + s.onlinePlayed + '</b><span>联机对战</span></div><div><b>' + s.onlineWins + '</b><span>联机获胜</span></div></div>' +
    '<button type="button" class="btn wide" id="acc-open-friends" style="margin-top:12px">打开好友与聊天</button>' +
    '<div class="subhead">称号（点击已解锁称号使用，或自定义）</div><div class="title-list">' + stars + '</div>' +
    '<div class="title-custom"><input class="field" id="acc-title-input" maxlength="8" value="' + escapeHTML(curTitle) + '" placeholder="自定义称号（最多 8 字）"><button type="button" class="btn" id="acc-title-save">设置称号</button><button type="button" class="btn" id="acc-title-auto">自动称号</button></div><div class="auth-error" id="title-error"></div>' +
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
  const setTitle = async title => {
    $('title-error').textContent = '';
    const res = await api('/api/title', { title });
    if (!res.ok) { $('title-error').textContent = res.error || '设置失败。'; return; }
    setSession(user.token, res.account);
    renderAccountPage();
    showToast(title ? '称号已更新：' + res.account.title : '已恢复自动称号');
    if (online.mode === 'online') render();
  };
  $('acc-body').querySelectorAll('.title-use').forEach(b => { b.onclick = () => setTitle(b.dataset.title); });
  $('acc-body').querySelectorAll('.title-row.limited').forEach(row => {
    row.onclick = () => { closeSheet('account-page'); openEventPage(); };
  });
  $('acc-body').querySelectorAll('.title-claim').forEach(b => {
    b.onclick = async e => {
      if (e && e.stopPropagation) e.stopPropagation();
      b.disabled = true;
      const res = await api('/api/title/claim', { name: b.dataset.claim });
      if (!res.ok) { b.disabled = false; showToast(res.error || '领取失败。', true); return; }
      setSession(user.token, res.account);
      renderAccountPage();
      showToast('已领取限时称号：' + b.dataset.claim);
    };
  });
  $('acc-title-save').onclick = () => setTitle($('acc-title-input').value.trim());
  $('acc-title-auto').onclick = () => setTitle('');
  $('acc-form').addEventListener('submit', e => { e.preventDefault(); $('acc-save').click(); });
  $('acc-clear-avatar').onclick = async () => {
    const res = await api('/api/avatar', { clear: true });
    if (res.ok) { setSession(user.token, res.account); renderAccountPage(); showToast('已恢复默认头像'); }
    else showToast(res.error || '操作失败', true);
  };
  $('acc-logout').onclick = () => { setSession('', null); renderAccountPage(); showToast('已退出登录'); if (online.mode === 'online') render(); };
  $('acc-open-friends').onclick = () => { renderFriendsPage(); openSheet('friends-page'); };
  renderSocial();
}
// ===== 好友 / 聊天 / 邀请（聊天记录只在内存，刷新后清空） =====
function friendByUid(uid) { return social.friends.find(f => f.uid === uid) || null; }
function renderFriendsPage() { renderSocial(); }
function renderSocial() {
  const box = $('friend-body');
  const bar = $('invite-bar');
  if (bar) {
    const inv = social.invite;
    bar.hidden = !inv;
    if (inv) {
      bar.innerHTML = '<span class="invite-text">' + escapeHTML(inv.from.nickname) + ' 邀请你' + (inv.kind === 'team' ? '搓团' : '对战') + '</span>' +
        '<button type="button" class="btn primary" id="invite-join">加入房间</button>' +
        '<button type="button" class="btn" id="invite-ignore">忽略</button>';
      $('invite-join').onclick = joinFromInvite;
      $('invite-ignore').onclick = () => { social.invite = null; renderSocial(); };
    } else bar.innerHTML = '';
  }
  if (!box) return;
  if (!user.account) {
    box.innerHTML = '<div class="hint">' + (guest.active ? '当前是匿名游玩：登录正式账户后才能加好友与聊天。' : '登录账户后即可查看 UID、添加好友、实时聊天并邀请好友对战。') + '</div>' +
      '<button type="button" class="btn primary wide" id="friends-go-auth">注册 / 登录</button>';
    $('friends-go-auth').onclick = () => { closeSheet('friends-page'); openSheet('auth-page'); };
    return;
  }
  const chatFriend = social.openChatUid ? friendByUid(social.openChatUid) : null;
  if (chatFriend) { renderChatView(box, chatFriend); return; }
  const keepInput = $('friend-search-input') ? $('friend-search-input').value : '';
  const uid = social.uid || user.account.uid || '';
  const reqs = social.requests.map(r =>
    '<li class="friend-row"><img class="profile-link" data-profile-uid="' + escapeHTML(r.uid) + '" src="' + avatarSrc(r.avatar) + '" alt=""><div class="friend-meta"><b>' + escapeHTML(r.nickname) + (r.realName ? ' <span class="online-real">' + escapeHTML(r.realName) + '</span>' : '') + '</b><span class="friend-sub">' + escapeHTML(r.uid) + '</span></div>' +
    '<button type="button" class="btn primary friend-accept" data-uid="' + escapeHTML(r.uid) + '">同意</button>' +
    '<button type="button" class="btn friend-decline" data-uid="' + escapeHTML(r.uid) + '">拒绝</button></li>').join('');
  const friends = social.friends.map(f =>
    '<li class="friend-row"><img class="profile-link" data-profile-uid="' + escapeHTML(f.uid) + '" src="' + avatarSrc(f.avatar) + '" alt=""><div class="friend-meta"><b>' + escapeHTML(f.nickname) + (f.realName ? ' <span class="online-real">' + escapeHTML(f.realName) + '</span>' : '') + '</b><span class="friend-sub"><i class="friend-dot' + (f.online ? ' on' : '') + '"></i>' + (f.online ? '在线' : '离线') + ' · ' + escapeHTML(f.uid) + '</span></div>' +
    '<button type="button" class="btn friend-chat" data-uid="' + escapeHTML(f.uid) + '">聊天</button>' +
    '<button type="button" class="btn friend-invite" data-uid="' + escapeHTML(f.uid) + '" data-kind="duel"' + (f.online ? '' : ' disabled') + '>对战</button>' +
    '<button type="button" class="btn friend-invite" data-uid="' + escapeHTML(f.uid) + '" data-kind="team"' + (f.online ? '' : ' disabled') + '>搓团</button>' +
    '<button type="button" class="btn friend-remove" data-uid="' + escapeHTML(f.uid) + '">删</button></li>').join('');
  let searchHTML = '';
  if (social.search) {
    const u = social.search;
    let act = '';
    if (u.isFriend) act = '<span class="tag">已是好友</span>';
    else if (u.incoming) act = '<button type="button" class="btn primary" id="friend-search-accept">同意申请</button>';
    else if (u.requested) act = '<span class="tag">已申请</span>';
    else act = '<button type="button" class="btn primary" id="friend-search-add">加好友</button>';
    searchHTML = '<li class="friend-row friend-found"><img class="profile-link" data-profile-uid="' + escapeHTML(u.uid) + '" src="' + avatarSrc(u.avatar) + '" alt=""><div class="friend-meta"><b>' + escapeHTML(u.nickname) + (u.realName ? ' <span class="online-real">' + escapeHTML(u.realName) + '</span>' : '') + '</b><span class="friend-sub">' + escapeHTML(u.uid) + '</span></div>' + act + '</li>';
  }
  box.innerHTML =
    '<div class="subhead">我的 UID</div>' +
    '<div class="uid-row"><code id="my-uid">' + escapeHTML(uid) + '</code><button type="button" class="btn" id="uid-copy">复制</button></div>' +
    '<div class="hint">把 UID 告诉朋友，对方即可搜索添加你为好友。</div>' +
    '<div class="subhead">添加好友</div>' +
    '<div class="friend-search"><input class="field" id="friend-search-input" maxlength="32" placeholder="输入好友 UID" autocomplete="off"><button type="button" class="btn primary" id="friend-search-btn">搜索</button></div>' +
    '<div class="auth-error" id="friend-msg">' + escapeHTML(social.searchMsg || '') + '</div>' +
    '<ul class="friend-list" id="friend-search-result">' + searchHTML + '</ul>' +
    '<div class="subhead">好友申请' + (social.requests.length ? '（' + social.requests.length + '）' : '') + '</div>' +
    '<ul class="friend-list" id="friend-requests">' + (reqs || '<li class="friend-empty">暂无好友申请</li>') + '</ul>' +
    '<div class="subhead">我的好友' + (social.friends.length ? '（' + social.friends.length + '）' : '') + '</div>' +
    '<ul class="friend-list" id="friend-list">' + (friends || '<li class="friend-empty">还没有好友，搜索 UID 添加吧</li>') + '</ul>';
  if (keepInput && $('friend-search-input')) $('friend-search-input').value = keepInput;
  $('uid-copy').onclick = copyUid;
  $('friend-search-btn').onclick = searchFriend;
  $('friend-search-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchFriend(); } });
  if ($('friend-search-add')) $('friend-search-add').onclick = () => addFriend(social.search.uid);
  if ($('friend-search-accept')) $('friend-search-accept').onclick = () => acceptFriendReq(social.search.uid);
  box.querySelectorAll('.friend-accept').forEach(b => { b.onclick = () => acceptFriendReq(b.dataset.uid); });
  box.querySelectorAll('.friend-decline').forEach(b => { b.onclick = () => friendAction('/api/friend/decline', b.dataset.uid, '已拒绝好友申请'); });
  box.querySelectorAll('.friend-remove').forEach(b => { b.onclick = () => { if (b.dataset.confirm === '1') friendAction('/api/friend/remove', b.dataset.uid, '已删除好友'); else { b.dataset.confirm = '1'; b.textContent = '确认删除'; setTimeout(() => { if (b.isConnected) { b.dataset.confirm = ''; b.textContent = '删'; } }, 3000); } }; });
  box.querySelectorAll('.friend-chat').forEach(b => { b.onclick = () => openChat(b.dataset.uid); });
  box.querySelectorAll('.friend-invite').forEach(b => { b.onclick = () => inviteFriend(b.dataset.uid, b.dataset.kind); });
}
async function copyUid() {
  const text = $('my-uid') ? $('my-uid').textContent : '';
  if (!text) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('no clipboard');
    showToast('UID 已复制');
  } catch (e) { showToast('你的 UID：' + text); }
}
async function searchFriend() {
  const input = $('friend-search-input');
  const uid = input.value.trim();
  social.searchMsg = '';
  if (!uid) { social.searchMsg = '请输入好友 UID。'; renderSocial(); return; }
  try {
    const res = await api('/api/friend/search', { uid });
    if (!res.ok) { social.search = null; social.searchMsg = res.error || '搜索失败。'; renderSocial(); return; }
    social.search = res.user; social.searchMsg = '';
    renderSocial();
  } catch (e) { social.searchMsg = '无法连接服务器。'; renderSocial(); }
}
async function addFriend(uid) {
  try {
    const res = await api('/api/friend/request', { uid });
    if (!res.ok) { social.searchMsg = res.error || '发送失败。'; renderSocial(); return; }
    showToast(res.accepted ? '对方也申请过，已成为好友' : '好友申请已发送');
    social.searchMsg = '';
    if (social.search) { social.search.requested = !res.accepted; social.search.isFriend = !!res.accepted; }
    const p = social.onlinePeople.find(x => x.uid === uid);
    if (p) { p.isFriend = !!res.accepted; p.requested = !res.accepted; }
    renderSocial();
    if (pageStack.includes('online-page')) renderOnlinePage();
    syncSocial();
  } catch (e) { social.searchMsg = '无法连接服务器。'; renderSocial(); }
}
async function acceptFriendReq(uid) {
  await friendAction('/api/friend/accept', uid, '已同意好友申请');
}
async function friendAction(path, uid, okText) {
  try {
    const res = await api(path, { uid });
    if (!res.ok) { showToast(res.error || '操作失败', true); return null; }
    if (res.account) setSession(user.token, res.account);
    showToast(okText);
    if (social.search && social.search.uid === uid) { social.search = null; }
    const p = social.onlinePeople.find(x => x.uid === uid);
    if (p) {
      if (path === '/api/friend/accept') { p.isFriend = true; p.incoming = false; p.requested = false; }
      else if (path === '/api/friend/decline') { p.incoming = false; }
      else if (path === '/api/friend/remove') { p.isFriend = false; }
      if (pageStack.includes('online-page')) renderOnlinePage();
    }
    // 同步排行榜里的好友状态
    for (const k of ['ai', 'online']) {
      const list = rank.lists[k];
      if (!list) continue;
      for (const r of list) {
        if (r.uid !== uid) continue;
        if (path === '/api/friend/request') { r.isFriend = !!res.accepted; r.requested = !res.accepted; r.incoming = false; }
        else if (path === '/api/friend/accept') { r.isFriend = true; r.incoming = false; r.requested = false; }
        else if (path === '/api/friend/decline') { r.incoming = false; }
        else if (path === '/api/friend/remove') { r.isFriend = false; }
      }
    }
    if (pageStack.includes('rank-page')) renderRankPage();
    if (pageStack.includes('profile-page') && social.profileUid === uid) loadProfile(uid);
    syncSocial();
    return res;
  } catch (e) { showToast('无法连接服务器。', true); return null; }
}
// ===== 在线人数 / 在线玩家列表（名单只有登录账户能看到，访客只看到人数） =====
function renderOnlineCount() {
  const btn = $('online-count');
  if (!btn) return;
  const n = social.onlineTotal || 0;
  btn.textContent = '在线 ' + n + ' 人';
  btn.setAttribute('aria-label', '查看在线玩家，当前在线 ' + n + ' 人');
}
function openOnlinePage() { renderOnlinePage(); openSheet('online-page'); }
function renderOnlinePage() {
  const box = $('online-body');
  if (!box) return;
  const n = social.onlineTotal || 0;
  if (!user.account) {
    box.innerHTML = '<div class="subhead">在线 ' + n + ' 人</div>' +
      '<div class="hint">登录账户后可以查看当前在线的昵称、真实姓名与班级，并一键添加好友。</div>' +
      '<button type="button" class="btn primary wide" id="online-go-auth">注册 / 登录</button>';
    const go = $('online-go-auth');
    if (go) go.onclick = () => { closeSheet('online-page'); openSheet('auth-page'); };
    return;
  }
  const people = social.onlinePeople || [];
  const rows = people.map(p => {
    const name = escapeHTML(p.nickname || '') + (p.realName ? ' <span class="online-real">' + escapeHTML(p.realName) + '</span>' : '');
    const meta = [p.className ? escapeHTML(p.className) : '', escapeHTML(p.uid || '')].filter(Boolean).join(' · ');
    let act = '';
    if (p.isSelf) act = '<span class="tag">我</span>';
    else if (p.isFriend) act = '<span class="tag">已是好友</span>';
    else if (p.incoming) act = '<button type="button" class="btn primary online-accept" data-uid="' + escapeHTML(p.uid) + '">同意申请</button>';
    else if (p.requested) act = '<span class="tag">已申请</span>';
    else act = '<button type="button" class="btn primary online-add" data-uid="' + escapeHTML(p.uid) + '">加好友</button>';
    return '<li class="friend-row online-row" data-uid="' + escapeHTML(p.uid) + '"><img class="profile-link" data-profile-uid="' + escapeHTML(p.uid) + '" src="' + avatarSrc(p.avatar) + '" alt=""><div class="friend-meta"><b>' + name + '</b><span class="online-meta">' + meta + '</span></div>' + act + '</li>';
  }).join('');
  box.innerHTML = '<div class="subhead">当前在线 ' + n + ' 人</div>' +
    '<ul class="friend-list" id="online-list">' + (rows || '<li class="friend-empty">除了你，暂时没有其他人在线。</li>') + '</ul>';
  box.querySelectorAll('.online-add').forEach(b => { b.onclick = () => addFriendFromOnline(b.dataset.uid); });
  box.querySelectorAll('.online-accept').forEach(b => { b.onclick = () => acceptFriendReq(b.dataset.uid); });
}
async function addFriendFromOnline(uid) {
  try {
    const res = await api('/api/friend/request', { uid });
    if (!res.ok) { showToast(res.error || '发送失败。', true); return; }
    showToast(res.accepted ? '对方也申请过，已成为好友' : '好友申请已发送');
    const p = social.onlinePeople.find(x => x.uid === uid);
    if (p) { p.isFriend = !!res.accepted; p.requested = !res.accepted; p.incoming = false; }
    const box = $('online-body');
    if (box) renderOnlinePage();
    if (pageStack.includes('friends-page')) renderSocial();
    if (res.accepted) syncSocial();
  } catch (e) { showToast('无法连接服务器。', true); }
}
// ===== 排行榜与玩家主页（对外只有公开字段：昵称、真实姓名、班级、头像、称号、UID、胜率统计） =====
function relationAction(p, addClass, acceptClass) {
  if (p.isSelf) return '<span class="tag">我</span>';
  if (p.isFriend) return '<span class="tag">已是好友</span>';
  if (p.incoming) return '<button type="button" class="btn primary ' + (acceptClass || 'rank-accept') + '" data-uid="' + escapeHTML(p.uid) + '">同意申请</button>';
  if (p.requested) return '<span class="tag">已申请</span>';
  return '<button type="button" class="btn primary ' + (addClass || 'rank-add') + '" data-uid="' + escapeHTML(p.uid) + '">加好友</button>';
}
function openRankPage(kind) {
  if (kind === 'ai' || kind === 'online') rank.kind = kind;
  renderRankPage();
  openSheet('rank-page');
  if (rank.lists[rank.kind]) renderRankPage();
  loadLeaderboard(rank.kind);
}
async function loadLeaderboard(kind) {
  rank.loading = true; rank.error = '';
  renderRankPage();
  try {
    const res = await api('/api/leaderboard?kind=' + encodeURIComponent(kind));
    if (!res.ok) { rank.error = res.error || '排行榜加载失败。'; rank.loading = false; renderRankPage(); return; }
    rank.lists[kind] = Array.isArray(res.entries) ? res.entries : [];
  } catch (e) { rank.error = '无法连接服务器。'; }
  rank.loading = false;
  if (rank.kind === kind) renderRankPage();
}
function renderRankPage() {
  const box = $('rank-body');
  if (!box) return;
  const kind = rank.kind;
  const tabAi = $('rank-tab-ai'), tabOn = $('rank-tab-online');
  if (tabAi) tabAi.setAttribute('aria-selected', String(kind === 'ai'));
  if (tabOn) tabOn.setAttribute('aria-selected', String(kind === 'online'));
  const hint = $('rank-hint');
  if (hint) hint.textContent = (kind === 'ai' ? 'AI 榜' : '联机榜') + '按获胜次数排名，同胜场按胜率、场次排序。';
  const rows = rank.lists[kind];
  if (!rows) {
    box.innerHTML = '<div class="hint">' + (rank.loading ? '排行榜加载中…' : (rank.error || '暂无数据。')) + '</div>' +
      (rank.loading ? '' : '<button type="button" class="btn wide" id="rank-retry">重试</button>');
    if ($('rank-retry')) $('rank-retry').onclick = () => loadLeaderboard(kind);
    return;
  }
  if (rank.error) rank.error = '';
  const html = rows.map(p => {
    const played = kind === 'ai' ? p.stats.aiPlayed : p.stats.onlinePlayed;
    const wins = kind === 'ai' ? p.stats.aiWins : p.stats.onlineWins;
    const rate = kind === 'ai' ? p.stats.aiWinRate : p.stats.onlineWinRate;
    const name = escapeHTML(p.nickname || '') + (p.realName ? ' <span class="online-real">' + escapeHTML(p.realName) + '</span>' : '');
    const meta = [p.className ? escapeHTML(p.className) : '', escapeHTML(p.uid || '')].filter(Boolean).join(' · ');
    return '<li class="friend-row rank-row" data-uid="' + escapeHTML(p.uid) + '">' +
      '<span class="rank-num">' + p.rank + '</span>' +
      '<img class="profile-link" data-profile-uid="' + escapeHTML(p.uid) + '" src="' + avatarSrc(p.avatar) + '" alt="">' +
      '<div class="friend-meta"><b>' + name + '</b><span class="online-meta">' + meta + '</span>' +
      '<span class="online-meta rank-rate">' + wins + ' 胜 · ' + played + ' 场 · 胜率 ' + rate + '%</span></div>' +
      relationAction(p, 'rank-add', 'rank-accept') + '</li>';
  }).join('');
  box.innerHTML = '<ul class="friend-list" id="rank-list">' + (html || '<li class="friend-empty">还没有玩家，快去注册第一个吧。</li>') + '</ul>';
  box.querySelectorAll('.rank-add').forEach(b => { b.onclick = () => friendAction('/api/friend/request', b.dataset.uid, '好友申请已发送', true); });
  box.querySelectorAll('.rank-accept').forEach(b => { b.onclick = () => acceptFriendReq(b.dataset.uid); });
}
// 对方主页：头像、昵称、真实姓名、班级、称号、UID 与 AI / 联机场次、胜场、胜率
function openProfile(uid) {
  if (!uid) return;
  social.profileUid = uid;
  renderProfileLoading(uid);
  openSheet('profile-page');
  loadProfile(uid);
}
function renderProfileLoading(uid) {
  const box = $('profile-body');
  if (!box) return;
  box.innerHTML = '<div class="hint">正在加载玩家资料…</div>';
}
async function loadProfile(uid) {
  try {
    const res = await api('/api/profile/' + encodeURIComponent(uid));
    const box = $('profile-body');
    if (!box) return;
    if (!res.ok || !res.profile) { box.innerHTML = '<div class="hint">' + escapeHTML(res.error || '找不到这个玩家。') + '</div>'; return; }
    renderProfile(res.profile);
  } catch (e) {
    const box = $('profile-body');
    if (box) box.innerHTML = '<div class="hint">无法连接服务器。</div>';
  }
}
function renderProfile(p) {
  const box = $('profile-body');
  if (!box || !p) return;
  const s = p.stats || { aiPlayed: 0, aiWins: 0, aiWinRate: 0, onlinePlayed: 0, onlineWins: 0, onlineWinRate: 0 };
  const sub = [p.className, p.realName].filter(Boolean).map(escapeHTML).join(' ');
  box.innerHTML =
    '<div class="profile-hero"><img src="' + avatarSrc(p.avatar) + '" alt="">' +
      '<div class="profile-hero-meta"><b>' + escapeHTML(p.nickname || '') + '</b>' +
        (p.title ? '<span class="tag title-tag">' + escapeHTML(p.title) + '</span>' : '') +
        (sub ? '<div class="profile-sub">' + sub + '</div>' : '') +
        '<div class="online-meta">' + (p.online ? '在线' : '离线') + ' · UID ' + escapeHTML(p.uid || '') + '</div>' +
      '</div></div>' +
    '<div class="profile-actions">' + relationAction(p, 'profile-add', 'profile-accept') + '</div>' +
    '<div class="subhead">对局数据</div>' +
    '<div class="profile-stats">' +
      '<div class="profile-stat"><b>' + s.aiPlayed + '</b><span>AI 游玩场次</span></div>' +
      '<div class="profile-stat"><b>' + s.aiWins + '</b><span>AI 胜利场次</span></div>' +
      '<div class="profile-stat"><b>' + s.aiWinRate + '%</b><span>AI 胜率</span></div>' +
      '<div class="profile-stat"><b>' + s.onlinePlayed + '</b><span>联机游玩场次</span></div>' +
      '<div class="profile-stat"><b>' + s.onlineWins + '</b><span>联机胜利场次</span></div>' +
      '<div class="profile-stat"><b>' + s.onlineWinRate + '%</b><span>联机胜率</span></div>' +
    '</div>';
  box.querySelectorAll('.profile-add').forEach(b => { b.onclick = async () => { await friendAction('/api/friend/request', b.dataset.uid, '好友申请已发送'); loadProfile(p.uid); }; });
  box.querySelectorAll('.profile-accept').forEach(b => { b.onclick = async () => { await acceptFriendReq(b.dataset.uid); loadProfile(p.uid); }; });
}
// 头像点击委托：对局双方、搓团卡面、好友/在线/排行榜头像都可打开对方主页
document.addEventListener('click', e => {
  const el = e.target && e.target.closest ? e.target.closest('[data-profile-uid]') : null;
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  openProfile(el.dataset.profileUid);
}, true);
// 聊天内嵌在好友页里：点好友的「聊天」进入会话，返回即回到好友列表
function renderChatView(box, f) {
  const draft = $('chat-input') ? $('chat-input').value : '';
  const msgs = social.chats[f.uid] || [];
  const rows = msgs.length ? msgs.map(m =>
    '<div class="chat-msg' + (m.mine ? ' mine' : '') + '"><div class="chat-bubble">' + escapeHTML(m.text) + '</div></div>').join('')
    : '<div class="chat-empty">还没有消息。聊天记录不会被保存。</div>';
  box.innerHTML = '<div class="chat-view">' +
    '<div class="chat-head"><button type="button" class="page-back" id="chat-back" aria-label="返回好友列表"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>返回列表</button><b>' + escapeHTML(f.nickname) + (f.realName ? ' <span class="chat-realname">' + escapeHTML(f.realName) + '</span>' : '') + '</b><span class="chat-note">聊天记录不保存</span></div>' +
    '<div class="chat-list" id="chat-list">' + rows + '</div>' +
    '<div class="chat-foot"><input class="field" id="chat-input" maxlength="300" placeholder="说点什么…（不保存）" autocomplete="off"><button type="button" class="btn primary" id="chat-send">发送</button></div>' +
    '</div>';
  $('chat-back').onclick = () => { social.openChatUid = ''; renderSocial(); };
  $('chat-send').onclick = sendChat;
  $('chat-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendChat(); } });
  if (draft) $('chat-input').value = draft;
  $('chat-send').disabled = !f.online;
  $('chat-input').placeholder = f.online ? '说点什么…（不保存）' : '对方不在线';
  const list = $('chat-list');
  list.scrollTop = list.scrollHeight;
}
function openChat(uid) {
  const f = friendByUid(uid);
  if (!f) return;
  social.openChatUid = uid;
  if (!social.chats[uid]) social.chats[uid] = [];
  renderSocial();
  if ($('chat-input')) $('chat-input').focus();
}
function sendChat() {
  const f = friendByUid(social.openChatUid);
  const input = $('chat-input');
  if (!f || !input) return;
  const text = input.value.trim();
  if (!text) return;
  if (!wsSend({ t: 'chat', to: f.uid, text })) { showToast('连接已断开，消息未发送。', true); return; }
  if (!social.chats[f.uid]) social.chats[f.uid] = [];
  social.chats[f.uid].push({ mine: true, text, at: Date.now() });
  input.value = '';
  renderSocial();
}
async function inviteFriend(uid, kind) {
  const f = friendByUid(uid);
  if (!f) return;
  if (!f.online) { showToast('对方当前不在线。', true); return; }
  if (!user.account) { showToast('请先登录账户。', true); return; }
  const reusable = online.active && online.code && online.kind === kind && (online.phase === 'waiting' || online.lobby);
  if (reusable) {
    if (wsSend({ t: 'invite', to: uid, kind, code: online.code })) showToast('已邀请 ' + f.nickname);
    else showToast('连接已断开，无法邀请。', true);
    return;
  }
  social.pendingInvite = { to: uid, kind };
  online.kind = kind;
  if ($('online-kind')) $('online-kind').value = kind;
  if (online.mode !== 'online') switchMode('online');
  await createRoom();
}
function flushPendingInvite() {
  const p = social.pendingInvite;
  if (!p || !online.active || !online.code || online.kind !== p.kind) return;
  social.pendingInvite = null;
  const f = friendByUid(p.to);
  if (wsSend({ t: 'invite', to: p.to, kind: p.kind, code: online.code })) showToast('已邀请 ' + (f ? f.nickname : '好友') + '，房间码 ' + online.code);
  else showToast('连接已断开，邀请未发送。', true);
}
function joinFromInvite() {
  const inv = social.invite;
  if (!inv) return;
  social.invite = null; renderSocial();
  if (online.mode !== 'online') switchMode('online');
  if ($('online-kind')) $('online-kind').value = inv.kind === 'team' ? 'team' : 'duel';
  if ($('join-code')) $('join-code').value = inv.code;
  joinRoom();
}
function handleSocialMessage(msg) {
  switch (msg.t) {
    case 'social': {
      if (!msg.ok) return true;
      social.uid = msg.uid || '';
      social.friends = Array.isArray(msg.friends) ? msg.friends : [];
      social.requests = Array.isArray(msg.requests) ? msg.requests : [];
      for (const r of social.requests) addNotice({ id: 'friendReq:' + r.uid, kind: 'friend', title: r.nickname + ' 申请加你为好友', text: '打开好友页同意或拒绝。', action: { type: 'friends' } });
      if (social.openChatUid && !friendByUid(social.openChatUid)) social.openChatUid = '';
      renderSocial();
      if (pageStack.includes('online-page')) renderOnlinePage();
      if (pageStack.includes('rank-page')) renderRankPage();
      return true;
    }
    case 'onlinePeople': {
      social.onlinePeople = Array.isArray(msg.people) ? msg.people : [];
      social.onlineTotal = typeof msg.count === 'number' ? msg.count : social.onlinePeople.length;
      renderOnlineCount();
      if (pageStack.includes('online-page')) renderOnlinePage();
      return true;
    }
    case 'friendRequest': {
      if (msg.from) {
        showToast(msg.from.nickname + ' 申请加你为好友', false);
        if (!social.requests.some(r => r.uid === msg.from.uid)) social.requests.push(msg.from);
        addNotice({ id: 'friendReq:' + msg.from.uid, kind: 'friend', title: msg.from.nickname + ' 申请加你为好友', text: '打开好友页同意或拒绝。', action: { type: 'friends' } });
        renderSocial();
      }
      return true;
    }
    case 'friendAdded': {
      if (msg.friend) showToast('你和 ' + msg.friend.nickname + ' 已成为好友');
      return true;
    }
    case 'friendStatus': {
      const f = friendByUid(msg.uid);
      if (f) { f.online = !!msg.online; renderSocial(); }
      return true;
    }
    case 'chat': {
      const uid = msg.fromUid;
      if (!uid || !msg.text) return true;
      if (!social.chats[uid]) social.chats[uid] = [];
      social.chats[uid].push({ mine: false, text: msg.text, at: msg.at || Date.now() });
      if (social.chats[uid].length > 200) social.chats[uid].splice(0, social.chats[uid].length - 200);
      if (social.openChatUid === uid) renderSocial();
      else showToast((msg.from ? msg.from.nickname : '好友') + '：' + String(msg.text).slice(0, 30), false);
      return true;
    }
    case 'chatError': {
      showToast(msg.message || '操作失败。', true);
      return true;
    }
    case 'invite': {
      if (!msg.from || !msg.code) return true;
      social.invite = { from: msg.from, kind: msg.kind === 'team' ? 'team' : 'duel', code: msg.code };
      addNotice({ id: 'invite:' + msg.from.uid + ':' + msg.code, kind: 'invite', title: msg.from.nickname + ' 邀请你' + (msg.kind === 'team' ? '搓团' : '对战'), text: '房间码 ' + msg.code + '，点击加入房间。', action: { type: 'invite', from: msg.from, kind: msg.kind, code: msg.code } });
      renderSocial();
      showToast(msg.from.nickname + ' 邀请你' + (msg.kind === 'team' ? '搓团' : '对战'));
      return true;
    }
    case 'inviteSent': {
      return true;
    }
  }
  return false;
}
$('nav-account').onclick = () => { renderAccountPage(); openSheet('account-page'); };
if ($('nav-notice')) $('nav-notice').onclick = openNoticePage;
if ($('nav-events')) $('nav-events').onclick = openEventPage;
if ($('event-tab-ai')) $('event-tab-ai').onclick = () => { events.detailKind = 'ai'; renderEventDetail(); loadEventLeaderboard('ai'); };
if ($('event-tab-online')) $('event-tab-online').onclick = () => { events.detailKind = 'online'; renderEventDetail(); loadEventLeaderboard('online'); };
if ($('notice-readall')) $('notice-readall').onclick = () => { for (const n of notices.list) n.read = true; saveNotices(); renderNoticePage(); };
loadNotices();
loadEvents();
setInterval(() => { if (!events.loading) loadEvents(); }, 60000);
if ($('online-count')) $('online-count').onclick = openOnlinePage;
if ($('rank-open')) $('rank-open').onclick = () => openRankPage('ai');
if ($('rank-tab-ai')) $('rank-tab-ai').onclick = () => { rank.kind = 'ai'; rank.error = ''; renderRankPage(); loadLeaderboard('ai'); };
if ($('rank-tab-online')) $('rank-tab-online').onclick = () => { rank.kind = 'online'; rank.error = ''; renderRankPage(); loadLeaderboard('online'); };
renderOnlineCount();
updateAccountUI();
if (user.token) api('/api/me').then(res => { if (res.ok && res.account) { setSession(user.token, res.account); syncSocial(); } else setSession('', null); }).catch(() => {});

// ===== 主题 =====
const themeBtn = $('theme-btn');
function isDark() { return document.body.dataset.theme ? document.body.dataset.theme === 'dark' : (window.matchMedia ? window.matchMedia('(prefers-color-scheme:dark)').matches : false); }
function applyTheme(t) {
  document.body.dataset.theme = t;
  // 图标切换纯 CSS（data-theme 决定显示太阳/月亮），不依赖字体 emoji，APK 内也能正常显示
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
// 搓团战报逐条显示：每条按顺序延迟入场，不改动日志内容本身
function addTeamLog(lines, round, animate) {
  const log = $('log');
  const list = Array.isArray(lines) ? lines : [lines];
  list.forEach((html, i) => {
    const d = document.createElement('div');
    d.className = 'e log-seq' + (animate ? ' log-anim' : '');
    const n = String(round != null ? round : (online.mode === 'online' ? (online.round || 0) : (S.round || 0))).padStart(2, '0');
    d.innerHTML = '<span class="n">' + n + '</span>' + html;
    if (animate) d.style.setProperty('--seq-delay', (i * 260) + 'ms');
    log.appendChild(d);
  });
  log.scrollTop = log.scrollHeight;
}

function fresh() {
  if (online.mode === 'online') return;
  if (team.singleOn) { freshTeam(); return; }
  setDuelVisible(true);
  S = { round: 1, p: { qi: 0, ban: 0, defBan: 0 }, a: { qi: 0, ban: 0, defBan: 0 }, hist: [], aiHist: [], over: false };
  $('banner').innerHTML = '';
  $('log').innerHTML = '';
  addLog('r', '对战开始，双方各 0 气。选择你的行动。');
  render();
}

function setDuelVisible(v) {
  document.body.classList.toggle('team-mode', !v);
  const db = $('duel-board'); if (db) db.hidden = !v;
  const tb = $('team-board'); if (tb) { tb.hidden = true; tb.innerHTML = ''; }
  if ($('p-who')) $('p-who').hidden = false;
  if ($('a-who')) $('a-who').hidden = false;
}

function renderDots(el, qi) {
  let h = '';
  for (let i = 0; i < CAP; i++) h += '<span class="dot' + (i < qi ? ' on' : '') + '"></span>';
  el.innerHTML = h;
}
const otherDuelSeat = s => (s === 'a' ? 'p' : 'a');
const myDuelSeat = () => (online.mode === 'online' && online.seat ? online.seat : 'p');
function statusText(g, seat) {
  const u = g[seat];
  const def = g.round <= (u.defBan || 0), ban = g.round <= (u.ban || 0);
  const parts = [];
  if (def) parts.push('防具封禁 ' + (u.defBan - g.round + 1) + ' 回合');
  if (ban) parts.push('小盾封禁 ' + (u.ban - g.round + 1) + ' 回合');
  return parts.length ? parts.join(' · ') : '状态正常';
}

function render() {
  if (isTeamMode()) {
    renderTeamMode();
    // 搓团模式下也要同步联机面板：建房/进房后隐藏入口并显示房间与底部按钮
    if (online.mode === 'online') renderOnlineChrome();
    return;
  }
  setDuelVisible(true);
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
  // 联机座位可能是 p 或 a：左侧始终显示「我」，右侧显示「对手」
  const mySeat = myDuelSeat(), opSeat = otherDuelSeat(mySeat);
  const meUnit = hasGame ? g[mySeat] : null, opUnit = hasGame ? g[opSeat] : null;
  $('p-qi').textContent = meUnit ? meUnit.qi : '0';
  $('a-qi').textContent = opUnit ? opUnit.qi : '0';
  renderDots($('p-dots'), meUnit ? meUnit.qi : 0);
  renderDots($('a-dots'), opUnit ? opUnit.qi : 0);
  const ps = hasGame && (g.round <= meUnit.ban || g.round <= (meUnit.defBan || 0));
  const as = hasGame && (g.round <= opUnit.ban || g.round <= (opUnit.defBan || 0));
  $('p-status').textContent = hasGame ? statusText(g, mySeat) : '状态正常';
  $('p-status').className = 'state' + (ps ? ' warn' : '');
  $('a-status').textContent = hasGame ? statusText(g, opSeat) : '状态正常';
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
      b.disabled = !hasGame || g.over || !canUse(g, mySeat, key) || locked;
      b.setAttribute('aria-label', m.name + (m.cost ? '，消耗 ' + m.cost + ' 气' : ''));
      const cost = key === 'charge' ? '+1气' : (key === 'steal' ? '对方攒气+2' : (m.cost === 0 ? '免气' : m.cost + '气'));
      b.innerHTML = '<span>' + m.name + '</span><span class="cost">' + cost + '</span>';
      b.onclick = () => { if (inOnline) sendMove(key); else play(key); };
      wrap.appendChild(b);
    }
  }
  if (inOnline) renderOnlineChrome();
  else $('foot-text').textContent = '选择出招';
}

// ===== AI 推演核心（预测你的习惯 + 深度搜索） =====
// AI 推演直接复用规则模块的 resolveRound（不再维护一份重复的模拟）
const aiSimulateRound = resolveRound;
const aiOther = otherDuelSeat;
function aiLegal(state, seat) {
  const u = state[seat];
  return ORDER.filter(k => { const m = MOVES[k]; if (m.cost > 0 && u.qi < m.cost) return false; if (k === 'smallShield' && state.round <= u.ban) return false; if ((k === 'smallShield' || k === 'fence') && state.round <= (u.defBan || 0)) return false; return true; });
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
    if (e.type === 'clash') lines.push('<span class="sp">对波！双方气清零。</span>');
    else if (e.type === 'powerClash') lines.push('<span class="sp">' + (e.by === seat ? '你的' + e.win + '压制了' + opp + '的' : opp + '的' + e.win + '压制了你的') + e.lose + '！</span>');
    else if (e.type === 'win') lines.push(e.by === seat ? '<span class="win">你赢了本局！</span>' : '<span class="lose">' + opp + '赢了本局。</span>');
    else if (e.type === 'bothKill') lines.push('<span class="sp">双方同时命中，同归于尽（平局）。</span>');
    else if (e.type === 'blocked') lines.push(e.by === seat
      ? '你的' + MOVES[e.move].name + '被' + (e.def === 'fence' ? '栅栏' : '小盾') + '挡下。'
      : opp + '的' + MOVES[e.move].name + '被' + (e.def === 'fence' ? '栅栏' : '小盾') + '挡下。');
    else if (e.type === 'shieldBreak') lines.push('<span class="sp">' + (e.by === seat ? '你的大波击碎了' + opp + '的小盾' : opp + '的大波击碎了你的小盾') + '，3 回合内禁小盾（未击败对方）！</span>');
    else if (e.type === 'chopKill') lines.push(e.by === seat ? '<span class="win">你一刀剁了偷气的' + opp + '！</span>' : '<span class="lose">' + opp + '一刀剁了偷气的你！</span>');
    else if (e.type === 'steal') lines.push(e.by === seat
      ? (e.gained ? '对方攒气，你偷到 +' + e.gained + ' 气，对方本次 +0 气。' : '对方未攒气，你偷到 0 气。')
      : (e.gained ? '你攒气，' + opp + '偷到 +' + e.gained + ' 气，你本次 +0 气。' : '你未攒气，' + opp + '偷到 0 气。'));
    else if (e.type === 'charge') lines.push(e.by === seat ? '你攒气 +1。' : opp + '攒气 +1。');
    // chargeBlocked 已由对应的 steal 事件说明，不再重复一行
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

// ===== 搓团（团队对战） ===== //
const team = {
  singleOn: false, size: 2,
  game: null, stage: 'target', targets: {}, aiPlan: { targets: {}, moves: {} },
  hist: {}, targetHist: {}, playerId: 'P',
  myTarget: null, myMove: null, deadline: null, stageMs: TARGET_MS, active: false,
  profiles: {},
};
// ===== 搓团回合特效状态：卡片/屏幕特效按头像从上到下依次播放 3 秒 =====
const FX_TOTAL_MS = 3000;
const teamFx = { key: '', unit: {}, screen: {}, at: 0, until: 0, timer: null };
function clearTeamFx() {
  if (teamFx.timer) { clearTimeout(teamFx.timer); teamFx.timer = null; }
  teamFx.key = ''; teamFx.unit = {}; teamFx.screen = {}; teamFx.at = 0; teamFx.until = 0;
  if (online.mode === 'online') online.fxMsLeft = 0;
  for (const c of ['fx-screen-death', 'fx-screen-charge', 'fx-screen-break', 'fx-screen-hit']) document.body.classList.remove(c);
}
function fxActive() { return teamFx.until > Date.now(); }
function startTeamFx(entry, g, mySide, myId, profiles) {
  if (!entry || !entry.events || !g) return;
  const key = String(entry.round) + ':' + (entry.events.length);
  if (teamFx.key === key && fxActive()) return;
  clearTeamFx();
  const unit = {};
  const add = (id, kind) => { if (!id) return; if (!unit[id]) unit[id] = []; if (!unit[id].includes(kind)) unit[id].push(kind); };
  for (const e of entry.events) {
    if (e.type === 'charge') add(e.by, 'charge');
    else if (e.type === 'shieldBreak') { add(e.target, 'break'); add(e.target, 'hit'); }
    else if (e.type === 'blocked') add(e.target, 'hit');
    else if (e.type === 'hit') { add(e.target, 'hit'); add(e.target, 'death'); }
    else if (e.type === 'chopKill') { add(e.target, 'hit'); add(e.target, 'death'); }
    else if (e.type === 'ambush') { add(e.target, 'hit'); add(e.target, 'death'); }
    else if (e.type === 'teamClash') { add(e.a, 'hit'); add(e.b, 'hit'); }
    else if (e.type === 'powerClash') { add(e.target, 'hit'); add(e.target, 'death'); }
    else if (e.type === 'death') add(e.unit, 'death');
  }
  // 渲染顺序：我方侧从上到下，再敌方侧从上到下
  const foe = mySide === 'A' ? 'B' : 'A';
  const order = [];
  for (const side of [mySide, foe]) for (const id of (g.sides && g.sides[side]) || []) if (!order.includes(id)) order.push(id);
  for (const id of Object.keys(unit)) if (!order.includes(id)) order.push(id);
  teamFx.key = key; teamFx.unit = unit; teamFx.at = Date.now(); teamFx.until = Date.now() + FX_TOTAL_MS;
  const delay = id => Math.max(0, order.indexOf(id)) * 260;
  teamFx.delay = delay;
  const mine = unit[myId] || [];
  if (mine.includes('death')) document.body.classList.add('fx-screen-death');
  if (mine.includes('charge')) document.body.classList.add('fx-screen-charge');
  if (mine.includes('break')) document.body.classList.add('fx-screen-break');
  if (mine.includes('hit')) document.body.classList.add('fx-screen-hit');
  if (timerBase) timerBase.at = performance.now() + FX_TOTAL_MS;
  teamFx.timer = setTimeout(() => { clearTeamFx(); render(); }, FX_TOTAL_MS + 40);
}
function isTeamMode() { return online.mode === 'online' ? online.kind === 'team' : team.singleOn; }
function teamSideIds(g, side) { return (g.sides[side] || []).filter(id => g.units[id]); }
function teamAliveIds(g, side) { return teamSideIds(g, side).filter(id => g.units[id].alive); }
function teamMySide() { return online.mode === 'online' ? online.side : 'A'; }
function teamMyId() { return online.mode === 'online' ? online.seat : team.playerId; }
function teamCurrentGame() { return online.mode === 'online' ? online.game : team.game; }
function teamProfiles(game) {
  if (online.mode === 'online') {
    const m = {};
    for (const u of online.units || []) m[u.id] = { id: u.id, side: u.side, name: u.name, profile: u.profile, connected: u.connected };
    return m;
  }
  const me = user.account ? { nickname: user.account.nickname, account: user.account.account, className: user.account.className, realName: user.account.realName, avatar: user.account.avatar, title: user.account.title } : (guest.active ? { nickname: guest.name, avatar: '', title: '' } : { nickname: '你', avatar: '', title: '' });
  const m = {};
  if (!game) return m;
  for (const id of teamSideIds(game, 'A')) {
    if (id === team.playerId) m[id] = { id, side: 'A', name: me.nickname, profile: me, connected: true };
    else m[id] = { id, side: 'A', name: '搓友 ' + id.slice(1), profile: { nickname: '搓友 ' + id.slice(1), avatar: '', title: '搓区' + id.slice(1) + '号' }, connected: true };
  }
  for (const id of teamSideIds(game, 'B')) m[id] = { id, side: 'B', name: '搓敌 ' + id.slice(1), profile: { nickname: '搓敌 ' + id.slice(1), avatar: '', title: '搓区' + id.slice(1) + '号' }, connected: true };
  return m;
}
function newSingleTeamGame() {
  const n = Math.max(1, Math.min(TEAM_MAX, team.size || 2));
  const A = ['P'];
  for (let i = 2; i <= n; i++) A.push('A' + i);
  const B = [];
  for (let i = 1; i <= n; i++) B.push('B' + i);
  return { game: newTeamGame({ A, B }), A, B };
}
function freshTeam() {
  stopTeamAuto();
  const { game } = newSingleTeamGame();
  team.game = game; team.hist = {}; team.targetHist = {};
  team.stage = 'target'; team.targets = {}; team.aiPlan = { targets: {}, moves: {} };
  team.myTarget = null; team.myMove = null; team.active = true; team.startTs = Date.now();
  team.deadline = Date.now() + TARGET_MS; team.stageMs = TARGET_MS;
  $('banner').innerHTML = ''; $('log').innerHTML = '';
  addLog('r', '搓团开始：' + team.size + 'v' + team.size + '，每回合前 10 秒选目标，后 5 秒选技能。');
  planSingleTeamAI();
  render();
}
let teamAutoTimer = null;
function stopTeamAuto() { if (teamAutoTimer) { clearTimeout(teamAutoTimer); teamAutoTimer = null; } }
function singleTeamAutoFlow() {
  stopTeamAuto();
  if (!team.game || team.game.over || team.active === false) return;
  if (team.game.units[team.playerId] && team.game.units[team.playerId].alive) return;
  teamAutoTimer = setTimeout(() => {
    teamAutoTimer = null;
    if (!team.game || team.game.over || team.active === false) return;
    if (team.game.units[team.playerId] && team.game.units[team.playerId].alive) { render(); return; }
    settleSingleTeam(null);
  }, 420);
}
function planSingleTeamAI() {
  const g = team.game; if (!g) return;
  const all = planTeamRound(g, 'A', { hist: team.hist, targetHist: team.targetHist, rng: Math.random });
  const foe = planTeamRound(g, 'B', { hist: team.hist, targetHist: team.targetHist, rng: Math.random });
  const targets = {}, moves = {};
  for (const id of teamAliveIds(g, 'A')) {
    if (id === team.playerId) continue;
    targets[id] = all.targets[id]; moves[id] = all.moves[id];
  }
  for (const id of teamAliveIds(g, 'B')) { targets[id] = foe.targets[id]; moves[id] = foe.moves[id]; }
  team.aiPlan = { targets, moves };
}
function singleTeamSubmitTarget(target) {
  if ((team.stage !== 'target' && team.stage !== 'skill') || !team.game || team.game.over || !team.active) return;
  const g = team.game;
  if (!g.units[team.playerId] || !g.units[team.playerId].alive) return;
  const myEnemies = teamTargets(g, team.playerId);
  if (target !== null && !myEnemies.includes(target)) return;
  if (team.stage === 'target' && fxActive()) return;
  if (team.stage === 'skill') {
    if (team.myMove) return;
    if (team.myTarget === target) return;
    team.myTarget = target;
    team.targets = { ...team.aiPlan.targets, [team.playerId]: target };
    addLog('r', '目标已改为：' + teamIdName(team.playerId) + ' → ' + teamIdName(target) + '。');
    render();
    return;
  }
  team.myTarget = target;
  team.targets = { ...team.aiPlan.targets, [team.playerId]: target };
  team.stage = 'skill';
  team.stageMs = SKILL_MS; team.deadline = Date.now() + SKILL_MS;
  team.myMove = null;
  addLog('r', target ? '目标已确定：' + teamIdName(team.playerId) + ' → ' + teamIdName(target) + '。5 秒内选择技能。' : '跳过选目标：5 秒内选择技能。');
  render();
}
function singleTeamTimeout() {
  if (!team.game || team.game.over) return;
  if (team.game.units[team.playerId] && !team.game.units[team.playerId].alive) { settleSingleTeam(null); return; }
  if (team.stage === 'target') {
    const en = teamTargets(team.game, team.playerId);
    singleTeamSubmitTarget(en[0] || null);
  } else {
    const mv = ORDER.filter(k => canUseTeam(team.game, team.playerId, k));
    singleTeamSubmitMove(mv.includes('charge') ? 'charge' : (mv[0] || 'charge'));
  }
}
function singleTeamSubmitMove(move) {
  if (team.stage !== 'skill' || !team.game || team.game.over) return;
  const playerAlive = team.game.units[team.playerId] && team.game.units[team.playerId].alive;
  if (playerAlive && !canUseTeam(team.game, team.playerId, move)) return;
  team.myMove = move;
  settleSingleTeam(move);
}
function settleSingleTeam(playerMove) {
  if (!team.game || team.game.over) return;
  const g = team.game;
  const actions = {};
  for (const id of teamAliveIds(g, 'A').concat(teamAliveIds(g, 'B'))) {
    if (id === team.playerId) {
      const en = teamTargets(g, id);
      const target = (team.targets[id] || team.myTarget) && en.includes(team.targets[id] || team.myTarget) ? (team.targets[id] || team.myTarget) : en[0];
      actions[id] = { target, move: playerMove || 'charge' };
    } else {
      actions[id] = { target: team.aiPlan.targets[id] || teamTargets(g, id)[0], move: team.aiPlan.moves[id] || 'charge' };
    }
  }
  const before = g;
  const res = applyTeamRound(before, actions);
  for (const id of Object.keys(actions)) {
    (team.hist[id] = team.hist[id] || []).push(actions[id].move);
    (team.targetHist[id] = team.targetHist[id] || []).push(actions[id].target);
  }
  team.game = res.next;
  const entry = { moves: res.actions || actions, targets: Object.fromEntries(Object.entries(res.actions || actions).map(([id, a]) => [id, a.target])), events: res.events, winner: res.winner, over: res.over, reason: 'play', round: before.round };
  if (res.invalid && Object.keys(res.invalid).length) entry.invalid = res.invalid;
  const lines = describeTeamRound(entry, teamMySide(), teamProfiles(before), team.playerId);
  addTeamLog(lines, before.round, FX_TOTAL_MS > 0);
  startTeamFx(entry, res.next, teamMySide(), team.playerId, teamProfiles(before));
  if (res.over) {
    team.active = false; team.deadline = null; stopTeamAuto();
    bumpAIStats(res.winner === teamMySide(), res.winner === 'draw');
    showBanner(res.winner === 'draw' ? '平局 · 双方全灭' : (res.winner === teamMySide() ? '搓团胜利！' : '搓团失败'), res.winner === teamMySide() ? 'win' : (res.winner === 'draw' ? 'draw' : 'lose'), true);
  } else {
    team.stage = 'target'; team.targets = {}; team.myTarget = null; team.myMove = null;
    team.deadline = Date.now() + TARGET_MS + FX_TOTAL_MS; team.stageMs = TARGET_MS;
    planSingleTeamAI();
    $('banner').innerHTML = '';
    singleTeamAutoFlow();
  }
  render();
}
const teamProfileOf = (id, profiles) => (profiles[id] && profiles[id].profile) || { nickname: id };
function teamIdName(id, profiles) {
  const prof = profiles || teamProfiles(teamCurrentGame());
  const p = teamProfileOf(id, prof);
  return p.nickname || p.name || id;
}
function teamStatusText(u, g) {
  if (!u) return '';
  if (!u.alive) return '已阵亡';
  const parts = [];
  if (g.round <= (u.ban || 0)) parts.push('小盾禁 ' + (u.ban - g.round + 1));
  if (g.round <= (u.defBan || 0)) parts.push('防具禁 ' + (u.defBan - g.round + 1));
  return parts.length ? parts.join(' · ') : '状态正常';
}
function renderTeamBoard(g, profiles) {
  const host = $('team-board');
  if (!host) return;
  const mySide = teamMySide(), myId = teamMyId();
  const onlineOn = online.mode === 'online';
  const lobby = onlineOn && online.lobby;
  const stage = onlineOn ? online.stage : team.stage;
  const selectedTarget = onlineOn ? (online.yourTarget || online.selectedTarget || null) : (team.myTarget || (team.stage === 'skill' ? team.myTarget : null));
  const revealed = onlineOn ? (online.targets || null) : (team.stage === 'skill' ? team.targets : null);
  const foeSide = mySide === 'A' ? 'B' : 'A';
  const sides = [mySide, foeSide];
  const parts = [];
  for (const side of sides) {
    const ids = lobby ? Object.keys(profiles).filter(k => profiles[k].side === side) : (g ? (g.sides[side] || []) : []);
    if (!ids.length) continue;
    const mine = side === mySide;
    const cards = ids.map(id => {
      const u = lobby ? { qi: 0, ban: 0, defBan: 0, alive: true } : g.units[id];
      const p = profiles[id] || { profile: { nickname: id }, name: id };
      const prof = p.profile || { nickname: p.name || id };
      const isMe = id === myId;
      const enemy = !mine;
      const alive = u ? u.alive : true;
      const qi = u ? u.qi : 0;
      const inFx = onlineOn ? (online.fxMsLeft > 0 || fxActive()) : fxActive();
      const canPick = enemy && alive && !inFx && !(g && g.over) && (onlineOn
        ? online.phase === 'playing' && canTarget(id) && (stage === 'target' || (stage === 'skill' && !online.pendingMe))
        : team.active && canTarget(id) && (team.stage === 'target' || (team.stage === 'skill' && !team.myMove)));
      const chosen = selectedTarget === id;
      const banned = !!(u && g && (g.round <= u.ban || g.round <= (u.defBan || 0)));
      const statusText = alive ? (banned ? teamStatusText(u, g || { round: 1 }) : '') : '已阵亡';
      const name = prof.nickname || p.name || id;
      const label = name + '，' + qi + ' 气' + (statusText ? '，' + statusText : '') + (canPick ? '，点击选为目标' : '');
      const fx = fxActive() && teamFx.unit[id] ? teamFx.unit[id] : [];
      const fxCls = fx.map(k => ' fx-' + k).join('');
      const fxDelay = fx.length && teamFx.delay ? ' style="--fx-delay:' + teamFx.delay(id) + 'ms"' : '';
      const cls = 'team-unit' + (alive ? '' : ' unit-dead') + (isMe ? ' unit-me' : '') + (canPick ? ' unit-targetable' : '') + (chosen ? ' unit-chosen' : '') + (banned ? ' unit-warn' : '') + fxCls;
      return '<div class="' + cls + '" data-unit="' + id + '" role="button" tabindex="0" aria-label="' + escapeHTML(label) + '" title="' + escapeHTML(label) + '"' + fxDelay + '>' +
        '<img class="team-unit-avatar' + (prof.uid ? ' profile-link' : '') + '"' + (prof.uid ? ' data-profile-uid="' + escapeHTML(prof.uid) + '"' : '') + ' src="' + avatarSrc(prof.avatar) + '" alt="">' +
        (fx.includes('break') ? '<span class="fx-crack" aria-hidden="true"></span>' : '') +
        '<div class="team-unit-body">' +
          '<div class="team-unit-name"><b>' + escapeHTML(name) + '</b>' + (isMe ? '<span class="tag">我</span>' : '') + '</div>' +
          '<div class="team-unit-qi"><span class="qi-mini">' + qi + ' 气</span><span class="dots">' + dotsHTML(qi) + '</span></div>' +
        '</div></div>';
    }).join('');
    parts.push('<div class="team-side ' + (mine ? 'side-mine' : 'side-foe') + '"><div class="team-side-head"><span>' + (mine ? '我方 · ' + side + ' 队' : '敌方 · ' + side + ' 队') + '</span><span>' + ids.length + ' 人</span></div><div class="team-units">' + cards + '</div></div>');
  }
  host.innerHTML = parts.join('');
  host.hidden = false;
  host.querySelectorAll('.unit-targetable').forEach(el => {
    const pick = () => pickTeamTarget(el.dataset.unit);
    el.onclick = pick;
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  });
}
function dotsHTML(qi) {
  let h = '';
  for (let i = 0; i < CAP; i++) h += '<span class="dot' + (i < qi ? ' on' : '') + '"></span>';
  return h;
}
function canTarget(id) {
  if (online.mode === 'online') return online.kind === 'team' && !!online.game && teamTargets(online.game, online.seat).includes(id);
  return !!team.game && teamTargets(team.game, team.playerId).includes(id);
}
function pickTeamTarget(id) {
  if (online.mode === 'online') sendTeamTarget(id); else singleTeamSubmitTarget(id);
}
function renderTeamMode() {
  if (online.mode === 'online' && !online.active) { renderDuelHiddenForTeam(); return; }
  const g = teamCurrentGame();
  const profiles = teamProfiles(g);
  const onlineOn = online.mode === 'online';
  const lobby = onlineOn && online.lobby;
  const stage = onlineOn ? online.stage : team.stage;
  const myId = teamMyId();
  document.body.classList.add('team-mode');
  $('duel-board').hidden = true;
  $('team-board').hidden = lobby;
  if (!lobby && g) renderTeamBoard(g, profiles); else $('team-board').innerHTML = '';
  $('p-who').hidden = true; $('a-who').hidden = true;
  const u = g && g.units[myId];
  const over = g ? g.over : false;
  const phase = onlineOn ? online.phase : (team.active ? 'playing' : 'over');
  const locked = onlineOn
    ? (online.phase !== 'playing' || online.paused || !online.ws || online.ws.readyState !== 1)
    : (!team.active || over);
  const inFx = onlineOn ? (online.fxMsLeft > 0) : fxActive();
  const canSkip = stage === 'target' && !inFx && (onlineOn
    ? (online.phase === 'playing' && online.active && !online.pendingMe && !!online.game && !!online.game.units[online.seat] && online.game.units[online.seat].alive)
    : (team.active && !(team.game && team.game.units[team.playerId] && !team.game.units[team.playerId].alive)));
  if ($('team-skip')) $('team-skip').hidden = !canSkip;
  if ($('team-skip') && canSkip) $('team-skip').onclick = () => { if (onlineOn) sendTeamTarget(null); else singleTeamSubmitTarget(null); };
  const groups = { 'row-econ': ['charge', 'steal', 'chop'], 'row-atk': ['smallWave', 'bigWave', 'gun'], 'row-def': ['smallShield', 'fence'] };
  for (const gid in groups) {
    const wrap = $(gid); wrap.innerHTML = '';
    for (const key of groups[gid]) {
      const m = MOVES[key];
      const b = document.createElement('button');
      b.className = 'act' + (gid === 'row-atk' ? ' atk' : '') + (gid === 'row-def' ? ' def' : '');
      const usable = g && u && canUseTeam(g, myId, key);
      b.disabled = !g || !u || !u.alive || over || !usable || locked || stage !== 'skill';
      b.setAttribute('aria-label', m.name + (m.cost ? '，消耗 ' + m.cost + ' 气' : ''));
      const cost = key === 'charge' ? '+1气' : (key === 'steal' ? '目标攒气+2' : (m.cost === 0 ? '免气' : m.cost + '气'));
      b.innerHTML = '<span>' + m.name + '</span><span class="cost">' + cost + '</span>';
      b.onclick = () => { if (onlineOn) sendTeamMove(key); else singleTeamSubmitMove(key); };
      wrap.appendChild(b);
    }
  }
  const round = g ? g.round : 0;
  $('round').textContent = lobby ? '等待开始' : (onlineOn && !online.active ? '等待开局' : '第 ' + round + ' 回合 · 搓团');
  $('foot-text').textContent = lobby ? '等待房主开始' : (over || phase === 'over' ? '本局结束' : (inFx ? '回合特效展示中…' : (stage === 'target' ? '选择目标（攒气/剁/小盾/栅栏可跳过）' : '选择技能')));
  if (onlineOn) updateTimerUI(); else updateTeamTimerUI();
}
function renderDuelHiddenForTeam() {
  document.body.classList.add('team-mode');
  $('duel-board').hidden = true; $('team-board').hidden = true; $('team-board').innerHTML = '';
  $('p-who').hidden = true; $('a-who').hidden = true;
  for (const id of ['row-econ', 'row-atk', 'row-def']) { const w = $(id); if (w) w.innerHTML = ''; }
  $('round').textContent = '等待开局'; $('foot-text').textContent = '创建或加入搓团房间';
  updateTimerUI();
}
let teamTicker = null;
function updateTeamTimerUI() {
  if (online.mode === 'online' || !team.active || !team.deadline) {
    if (teamTicker) { clearInterval(teamTicker); teamTicker = null; }
    const el = $('timer');
    if (el && online.mode !== 'online' && team.singleOn) { el.hidden = true; el.classList.remove('low'); }
    return;
  }
  if (!teamTicker) teamTicker = setInterval(() => {
    if (online.mode !== 'online' && team.active && team.deadline) {
      if (Date.now() >= team.deadline) singleTeamTimeout();
      else renderTeamTimer();
    } else if (teamTicker) { clearInterval(teamTicker); teamTicker = null; }
  }, 100);
  renderTeamTimer();
}
function fmtClock(ms) {
  const total = Math.max(0, Math.ceil((ms || 0) / 1000));
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}
function renderTeamTimer() {
  const el = $('timer');
  el.hidden = online.mode === 'online' || !team.active;
  const now = Date.now();
  let left, span;
  if (fxActive()) { left = Math.max(0, teamFx.until - now); span = FX_TOTAL_MS; }
  else { left = Math.max(0, (team.deadline || 0) - now); span = team.stageMs || TARGET_MS; }
  $('timer-num').textContent = fmtClock(left);
  $('timer-fill').style.width = Math.max(0, Math.min(100, left / (span || TARGET_MS) * 100)) + '%';
  el.classList.toggle('low', left <= 3000);
}
function describeTeamRound(entry, mySide, profiles, myId) {
  const lines = [];
  const name = id => {
    if (!id) return '无人';
    const p = teamProfileOf(id, profiles || {});
    return p.nickname || p.name || id;
  };
  const sideName = side => (side === mySide ? '我方' : '敌方');
  const moves = entry.moves || {};
  const invalid = entry.invalid || {};
  const moveNames = Object.keys(moves).map(id => name(id) + ' ' + (MOVES[moves[id] && moves[id].move] ? MOVES[moves[id].move].name : '未出招'));
  if (moveNames.length && entry.reason !== 'empty' && entry.reason !== 'disconnect') lines.push('出招：' + moveNames.join('、') + '。');
  for (const id of Object.keys(invalid)) lines.push(name(id) + ' 的' + (MOVES[invalid[id]] ? MOVES[invalid[id]].name : invalid[id]) + ' 当前不可用，已按攒气处理。');
  for (const e of entry.events || []) {
    if (e.type === 'charge') lines.push(name(e.by) + ' 攒气 +1。');
    // chargeBlocked 已由对应的 steal 事件说明
    else if (e.type === 'steal') lines.push(e.target ? (e.gained ? name(e.by) + ' 偷到 ' + name(e.target) + ' 的攒气，+' + e.gained + ' 气（' + name(e.target) + ' 本次 +0）。' : name(e.by) + ' 偷 ' + name(e.target) + ' 未得手（0 气）。') : name(e.by) + ' 未选定目标，偷气未得手（0 气）。');
    else if (e.type === 'blocked') lines.push(name(e.by) + ' 的' + MOVES[e.move].name + '被' + name(e.target) + '的' + (e.def === 'fence' ? '栅栏' : '小盾') + '挡下。');
    else if (e.type === 'shieldBreak') lines.push('<span class="sp">' + name(e.by) + ' 的大波击碎了 ' + name(e.target) + ' 的小盾，3 回合内禁小盾（未击败）！</span>');
    else if (e.type === 'hit') lines.push('<span class="' + ((profiles && profiles[e.by] && profiles[e.by].side === mySide) ? 'win' : 'lose') + '">' + name(e.by) + ' 的' + MOVES[e.move].name + '命中 ' + name(e.target) + '！</span>');
    else if (e.type === 'chopKill') lines.push(name(e.by) + ' 剁死了正在偷气的 ' + name(e.target) + '！');
    else if (e.type === 'ambush') lines.push('<span class="' + ((profiles && profiles[e.by] && profiles[e.by].side === mySide) ? 'win' : 'lose') + '">' + name(e.by) + ' 趁 ' + name(e.breaker) + ' 破盾之机偷袭 ' + name(e.target) + '，' + name(e.target) + ' 阵亡！</span>');
    else if (e.type === 'teamClash') lines.push('<span class="sp">' + name(e.a) + ' 与 ' + name(e.b) + ' 同招对撞（' + MOVES[e.move].name + '），双方气清零。</span>');
    else if (e.type === 'powerClash') lines.push('<span class="sp">' + name(e.by) + ' 的' + MOVES[e.win].name + '压过 ' + name(e.target) + ' 的' + MOVES[e.lose].name + '！</span>');
    else if (e.type === 'death') lines.push('<span class="' + ((profiles && profiles[e.unit] && profiles[e.unit].side === mySide) ? 'lose' : 'win') + '">' + name(e.unit) + ' 阵亡。</span>');
    else if (e.type === 'win') lines.push('<span class="' + (e.side === mySide ? 'win' : 'lose') + '">' + (e.side === mySide ? '敌方全员阵亡，搓团胜利！' : '我方全员阵亡，搓团失败。') + '</span>');
    else if (e.type === 'bothEmpty') lines.push('<span class="sp">双方同时全灭（平局）。</span>');
    else if (e.type === 'teamEmpty') lines.push('<span class="sp">' + (e.side === mySide ? '我方' : '敌方') + '已无人在场。</span>');
  }
  const decisive = (entry.events || []).some(e => ['charge', 'steal', 'blocked', 'shieldBreak', 'hit', 'chopKill', 'ambush', 'teamClash', 'powerClash'].includes(e.type));
  if (moves && Object.keys(moves).length && !decisive && entry.reason === 'play') lines.push('<span class="sp">本回合双方均未交战（防御/未命中）。</span>');
  return lines;
}
function sendTeamTarget(target) {
  if (online.mode !== 'online' || online.kind !== 'team') return;
  if (online.phase !== 'playing' || (online.stage !== 'target' && online.stage !== 'skill')) return;
  if (online.stage === 'skill' && online.pendingMe) return;
  if (target !== null && (!online.game || !teamTargets(online.game, online.seat).includes(target))) return;
  if (!wsSend({ t: 'target', round: online.game.round, target })) { setNote('正在重新连接，请稍候再选目标…', 'bad'); return; }
  online.selectedTarget = target; online.yourTarget = target;
  online.yourTargetSkipped = target === null;
  if (online.stage === 'target') online.pendingMe = true;
  render();
}
function sendTeamMove(key) {
  if (online.mode !== 'online' || online.kind !== 'team') return;
  if (online.phase !== 'playing' || online.stage !== 'skill' || online.pendingMe) return;
  const g = online.game; if (!g || g.over) return;
  if (!canUseTeam(g, online.seat, key)) return;
  if (!wsSend({ t: 'move', round: g.round, move: key })) { setNote('正在重新连接，请稍候再出招…', 'bad'); return; }
  online.pendingMe = true; online.selectedMove = key;
  render();
}
function applyTeamRoom(msg) {
  online.kind = 'team'; online.code = msg.code; online.token = msg.token; online.seat = msg.seat;
  online.side = msg.side; online.host = msg.host; online.stage = msg.stage; online.lobby = !!msg.lobby;
  online.units = msg.units || []; online.targets = msg.targets || null;
  online.phase = msg.phase || 'lobby'; online.game = msg.game || online.game;
  online.yourPending = !!msg.yourPending; online.yourTarget = msg.yourTarget || null;
  online.yourTargetSkipped = !!msg.yourTargetSkipped;
  online.selectedTarget = msg.yourTarget || null;
  online.pendingMe = !!msg.yourPending;
  online.fxMsLeft = msg.fxMsLeft || 0;
  online.msLeft = msg.msLeft; online.stageMs = msg.stageMs || TARGET_MS; online.roundMs = msg.stageMs || TARGET_MS;
  online.paused = !!msg.paused; online.history = Array.isArray(msg.history) ? msg.history : [];
  online.againMe = !!(msg.again && msg.again.you); online.againOpp = !!(msg.again && msg.again.count >= msg.again.total);
  online.maxTeam = msg.maxTeam || TEAM_MAX;
  online.active = true; online.meName = msg.name || online.meName; online.me = msg.me || online.me;
  rememberSession();
  if (typeof flushPendingInvite === 'function') flushPendingInvite();
  $('room-code').textContent = msg.code;
  renderLobby();
  if (online.phase === 'waiting' || online.lobby) {
    online.startedForGame = false; online.loggedCount = 0;
    if (/正在(创建|加入)房间/.test($('net-note').textContent)) setNote('', '');
    $('room-hint').textContent = '把房间码或链接发给朋友，可在大厅换队；房主点「开始对局」。';
  } else {
    $('room-hint').textContent = '';
    if (!online.startedForGame) {
      if (online.history.length === 0) { $('log').innerHTML = ''; $('banner').innerHTML = ''; online.loggedCount = 0; addLog('r', '搓团开始，每回合先 10 秒选目标、再 5 秒选技能。'); }
      else { online.loggedCount = 0; }
      online.startedForGame = true;
    }
    if (online.paused) setNote('有玩家掉线，计时已暂停…', 'bad');
    else if (!/房间已/.test($('net-note').textContent)) setNote('', '');
  }
  replayHistory();
  if (online.fxMsLeft > 0) {
    const last = online.history[online.history.length - 1];
    if (last) startTeamFx(last, online.game, online.side, online.seat, teamProfiles(online.game));
  }
  resetTimer(online.phase === 'playing' && !online.paused ? online.msLeft : null);
  render();
}
function renderLobby() {
  const host = $('team-lobby');
  if (!host) return;
  const teamOn = online.mode === 'online' && online.kind === 'team' && online.active && online.lobby;
  host.hidden = !teamOn;
  if (!teamOn) { host.innerHTML = ''; return; }
  const profs = teamProfiles(online.game);
  const cols = ['A', 'B'].map(side => {
    const ids = online.units.filter(u => u.side === side);
    const mine = side === online.side;
    const rows = ids.map(u => {
      const p = u.profile || { nickname: u.name };
      return '<li><img' + (p.uid ? ' class="profile-link" data-profile-uid="' + escapeHTML(p.uid) + '"' : '') + ' src="' + avatarSrc(p.avatar) + '" alt=""><span>' + escapeHTML(p.nickname || u.name || u.id) + (u.connected ? '' : '（掉线）') + '</span>' + (u.id === online.host ? '<span class="tag">房主</span>' : '') + '</li>';
    }).join('') || '<li style="opacity:.6">空位</li>';
    return '<div class="team-lobby-col' + (mine ? ' mine' : '') + '"><h3>' + (side === 'A' ? 'A 队' : 'B 队') + ' · ' + ids.length + '/6</h3><ul>' + rows + '</ul></div>';
  }).join('');
  const other = online.side === 'A' ? 'B' : 'A';
  host.innerHTML = '<div class="team-lobby-list">' + cols + '</div>' +
    '<div class="team-lobby-actions"><button type="button" class="btn" id="team-join-other">换到 ' + other + ' 队</button>' +
    (online.host === online.seat ? '<button type="button" class="btn primary" id="team-start-btn">开始对局</button>' : '') + '</div>' +
    '<div class="team-lobby-hint">每队最多 6 人，对方至少 1 人才能开始；双方都准备好后房主开始。</div>';
  $('team-join-other').onclick = () => wsSend({ t: 'switch_side', side: other });
  if ($('team-start-btn')) $('team-start-btn').onclick = () => wsSend({ t: 'start' });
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
      online.intentional = false;
      wsSend({ t: 'hello', session: user.token || '' });
      if (online.token && online.code) wsSend({ t: 'resume', code: online.code, token: online.token, session: user.token });
      if (!settled) { settled = true; resolve(ws); }
    };
    ws.onmessage = e => { try { handleServer(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => {
      clearTimeout(timer);
      if (online.ws !== ws) return;
      online.ws = null;
      if (!settled) { settled = true; reject(new Error('connect failed')); }
      if (user.token && !online.intentional && !online.socialReconnectTimer) {
        online.socialReconnectTimer = setTimeout(() => { online.socialReconnectTimer = null; if (user.token && !(online.ws && online.ws.readyState === WebSocket.OPEN)) syncSocial(); }, 3000);
      }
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
  if (msg.kind === 'team') { applyTeamRoom(msg); return; }
  online.kind = 'duel';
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
  if (typeof flushPendingInvite === 'function') flushPendingInvite();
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
    const lines = online.kind === 'team'
      ? describeTeamRound(h, online.side, teamProfiles(online.game), online.seat)
      : describeRound(h.moves, h.events, online.seat, online.opponent ? (online.opponent.nickname || online.opponent.account) : '对手');
    if (online.kind === 'team') addTeamLog(lines, h.round, online.fxMsLeft > 0 && i === online.history.length - 1);
    else addLog('', lines.join('<br>'));
  }
  if (online.history.length > online.loggedCount) online.loggedCount = online.history.length;
  const last = online.history[online.history.length - 1];
  if (online.kind === 'team') {
    if (online.phase === 'over' && last && last.over) {
      const win = last.winner;
      const text = win === null ? '平局' : (win === 'draw' ? '平局 · 双方全灭' : (win === online.side ? '搓团胜利！' : '搓团失败'));
      const cls = win === null || win === 'draw' ? 'draw' : (win === online.side ? 'win' : 'lose');
      if (!$('again')) showBanner(text, cls, true);
      $('again').onclick = () => { $('again').disabled = true; $('again').textContent = '等待队友…'; wsSend({ t: 'again' }); };
    } else if (online.phase === 'playing') { $('banner').innerHTML = ''; }
    return;
  }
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
  if (handleSocialMessage(msg)) return;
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
      if (online.kind === 'team') {
        online.stage = 'target'; online.targets = null; online.selectedTarget = null;
        online.selectedMove = null;
        online.fxMsLeft = msg.fxMsLeft || 0;
      }
      online.msLeft = msg.msLeft;
      online.round = msg.state ? msg.state.round : online.round;
      if (msg.over) refreshAccount();
      if (online.kind === 'team') {
        replayHistory();
        if (online.fxMsLeft > 0) startTeamFx(msg, msg.state || online.game, online.side, online.seat, teamProfiles(online.game));
      }
      resetTimer(msg.over ? null : msg.msLeft);
      render();
      return;
    }
    case 'rematch': {
      if (online.kind === 'team') {
        online.history = []; online.loggedCount = 0; online.pendingMe = false; online.stage = 'target';
        online.phase = 'playing'; online.startedForGame = true; online.targets = null; online.selectedTarget = null;
        $('log').innerHTML = ''; $('banner').innerHTML = '';
        addLog('r', '新一局搓团开始，前 10 秒选目标，后 5 秒选技能。');
        render();
        return;
      }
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
  // 特效展示期间计时先走特效倒计时，展示结束后再给完整的选目标时间
  const fxRest = fxActive() ? Math.max(0, teamFx.until - Date.now()) : 0;
  timerBase = ms == null ? null : { ms: Math.max(0, ms), at: performance.now() + fxRest };
  updateTimerUI();
}
function updateTimerUI() {
  // 单机搓团的读秒由 updateTeamTimerUI 独立管理，避免两个计时器互相隐藏/显示导致闪烁
  if (online.mode !== 'online' && team.singleOn) return;
  const el = $('timer');
  const show = online.mode === 'online' && online.active && online.phase === 'playing' && (online.kind === 'team' || (!!online.opponent && online.opponent.connected)) && !online.paused;
  el.hidden = !show;
  if (!show) {
    el.classList.remove('low');
    $('timer-num').textContent = '00:10';
    $('timer-fill').style.width = '0%';
    return;
  }
  if (!timerBase) timerBase = { ms: online.msLeft != null ? online.msLeft : online.roundMs, at: performance.now() };
  const now = performance.now();
  const inFxNow = online.kind === 'team' && fxActive();
  const fxLeft = inFxNow ? Math.max(0, teamFx.until - Date.now()) : 0;
  const left = inFxNow ? fxLeft : Math.max(0, timerBase.ms - Math.max(0, now - timerBase.at));
  const denom = inFxNow ? FX_TOTAL_MS : ((online.kind === 'team' ? online.stageMs : online.roundMs) || 10000);
  $('timer-num').textContent = fmtClock(left);
  $('timer-fill').style.width = Math.max(0, Math.min(100, left / denom * 100)) + '%';
  el.classList.toggle('low', left <= 3000);
  el.setAttribute('aria-label', '剩余 ' + fmtClock(left));
}
setInterval(updateTimerUI, 100);

function renderOnlineChrome() {
  const inOnline = online.mode === 'online';
  document.body.classList.toggle('mode-online', inOnline);
  $('online-panel').hidden = !inOnline;
  $('online-entry').hidden = online.active;
  $('online-room').hidden = !online.active;
  if (inOnline && online.kind === 'team') {
    $('bottom-info').hidden = true;
    $('bottom-online').hidden = online.active;
    $('bottom-room').hidden = !online.active;
    setDock('bottom-online-tab');
    if (online.active) renderLobby();
    return;
  }
  if ($('team-lobby') && !$('team-lobby').hidden) { $('team-lobby').hidden = true; $('team-lobby').innerHTML = ''; }
  if (inOnline && online.active && online.phase === 'over' && online.againMe && !online.againOpp && online.opponent && online.opponentConnected) {
    setNote('已请求再来一局，等待对方确认…', '');
  }
  if (!inOnline) {
    $('foot-text').textContent = '选择出招';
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
    else foot = '选择出招';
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
  if (!canUse(g, myDuelSeat(), key)) return;
  if (!wsSend({ t: 'move', round: g.round, move: key })) {
    setNote('正在重新连接，请稍候再出招…', 'bad');
    ensureSocket().then(() => { wsSend({ t: 'resume', code: online.code, token: online.token, session: user.token }); }).catch(() => {});
    return;
  }
  online.pendingMe = true;
  render();
}

function resetRoom() {
  online.active = false;
  online.kind = ($('online-kind') && $('online-kind').value === 'team') ? 'team' : 'duel';
  online.code = null; online.token = null; online.seat = null;
  online.game = null; online.phase = 'waiting'; online.pendingMe = false; online.opponent = null;
  online.units = []; online.targets = null; online.yourTarget = null; online.yourPending = false;
  online.lobby = false; online.host = null; online.side = null; online.stage = 'target'; online.selectedTarget = null;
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

function syncModeTabs() {
  const teamOn = !!team.singleOn;
  const duelTab = $('single-duel-tab'), teamTab = $('single-team-tab'), sizeLabel = $('team-size-label');
  if (duelTab) duelTab.setAttribute('aria-selected', String(!teamOn));
  if (teamTab) teamTab.setAttribute('aria-selected', String(teamOn));
  if (sizeLabel) sizeLabel.hidden = !teamOn;
}

async function createRoom() {
  if (!user.account && !guest.active) { guestIntent = 'online'; showToast('请先注册、登录或选择匿名游玩', true); openSheet('auth-page'); return; }
  online.intentional = false;
  online.meName = user.account ? user.account.nickname : guest.name;
  try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  if (online.token && online.code) { // 正在恢复或已在房间：先离开
    leaveRoom(); online.intentional = false;
    try { await ensureSocket(); } catch (e) { setNote('无法连接服务器，请稍后再试。', 'bad'); return; }
  }
  setNote('正在创建房间…', '');
  const kind = $('online-kind').value === 'team' ? 'team' : 'duel';
  online.kind = kind;
  wsSend({ t: 'create', kind, name: online.meName, session: guest.active ? '' : user.token });
}
async function joinRoom() {
  if (!user.account && !guest.active) { guestIntent = 'online'; showToast('请先注册、登录或选择匿名游玩', true); openSheet('auth-page'); return; }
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
  syncSocial();
}
function switchMode(mode) {
  if (online.mode === mode) return;
  if (online.mode === 'online' && (online.active || online.token)) leaveRoom();
  pageSwitchBlur();
  online.mode = mode;
  closeDiff();
  if (mode === 'online') {
    online.kind = $('online-kind') && $('online-kind').value === 'team' ? 'team' : 'duel';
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
$('single-duel-tab').onclick = () => {
  if (online.mode !== 'single') switchMode('single');
  const wasTeam = team.singleOn;
  team.singleOn = false; team.active = false; team.deadline = null; stopTeamAuto();
  updateTeamTimerUI(); updateTimerUI();
  syncModeTabs();
  if (wasTeam) pageSwitchBlur();
  fresh();
};
$('single-team-tab').onclick = () => {
  if (online.mode !== 'single') switchMode('single');
  team.singleOn = true;
  syncModeTabs();
  pageSwitchBlur();
  freshTeam();
};
$('team-size').onchange = () => { team.size = Number($('team-size').value) || 2; if (team.singleOn) freshTeam(); };
try { const st = Number(localStorage.getItem('cuoshou_team_size')); if (st >= 1 && st <= 6) { team.size = st; $('team-size').value = String(st); } } catch (e) {}
$('team-size').addEventListener('change', () => { try { localStorage.setItem('cuoshou_team_size', String(team.size)); } catch (e) {} });
syncModeTabs();
$('bottom-online-tab').onclick = () => { if (!user.account && !guest.active) { guestIntent = 'online'; showToast('请先注册、登录或选择匿名游玩', true); openSheet('auth-page'); return; } switchMode('online'); };
$('bottom-info-tab').onclick = () => openSheet('info-page');
$('bottom-info-tab-dock').onclick = () => openSheet('info-page');
$('bottom-friends-tab').onclick = () => { renderFriendsPage(); openSheet('friends-page'); };
$('bottom-account-tab').onclick = () => { renderAccountPage(); openSheet('account-page'); };
$('nav-info').onclick = () => openSheet('info-page');
$('online-kind').onchange = () => { if (online.mode === 'online' && !online.active) { online.kind = $('online-kind').value === 'team' ? 'team' : 'duel'; renderOnlineChrome(); render(); } };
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
