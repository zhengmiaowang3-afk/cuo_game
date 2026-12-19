// 单机特殊事件（纯函数）：罗田、杨姐、国洪。联机对战不使用本模块。
export function emptyEventState() {
  return { yangLeft: 0, ghLeft: 0, chain: false };
}

export function applyRoundEvents(state, opts) {
  const coreOver = !!opts.coreOver;
  let over = coreOver, winner = opts.coreWinner == null ? null : opts.coreWinner;
  const rand = opts.rand || Math.random;
  const ev = state.events ? { ...state.events } : emptyEventState();
  const s = { ...state, p: { ...state.p }, a: { ...state.a }, events: ev, over, winner };
  const events = [];
  const popups = [];
  const luotianDetail = loser => '你马上就要赢了，却被罗田抓拍取证——玩家和 AI 各有 50% 判负。本局由' + (loser === 'p' ? '你' : 'AI') + '判负。';
  // 1. 旧罗田：玩家正常获胜时 5% 触发，双方各 50% 判负
  if (over && winner === 'p' && rand() < 0.05) {
    const loser = rand() < 0.5 ? 'p' : 'a';
    winner = loser === 'p' ? 'a' : 'p';
    events.push({ type: 'luotian', loser, mode: 'win' });
    popups.push({ title: '不好，被罗田拍照了', detail: luotianDetail(loser), slogan: loser === 'p' ? '再搓手打断' : '', key: 'luotian' });
  }
  if (over) {
    s.over = true; s.winner = winner;
    return { state: s, events, popups, over: true, winner };
  }
  // 2. 新罗田：玩家气比 AI 多 3 气及以上时 20%，双方各 50% 判负
  if (s.p.qi - s.a.qi >= 3 && rand() < 0.20) {
    const loser = rand() < 0.5 ? 'p' : 'a';
    winner = loser === 'p' ? 'a' : 'p';
    over = true;
    events.push({ type: 'luotian', loser, mode: 'lead' });
    popups.push({ title: '不好，被罗田拍照了', detail: '你比 AI 多 3 气及以上，罗田抓拍取证——玩家和 AI 各有 50% 判负。本局由' + (loser === 'p' ? '你' : 'AI') + '判负。', slogan: loser === 'p' ? '再搓手打断' : '', key: 'luotian' });
  }
  if (over) {
    s.over = true; s.winner = winner;
    return { state: s, events, popups, over: true, winner };
  }
  // 3. 已有计时推进：杨姐倒计时到期罚 -3；国洪窗口内每回合 5%
  if (ev.yangLeft > 0) {
    ev.yangLeft--;
    if (ev.yangLeft === 0) {
      s.p.qi = -3;
      events.push({ type: 'yangExpire' });
    }
  }
  if (ev.ghLeft > 0) {
    if (rand() < 0.05) {
      ev.ghLeft = 0;
      s.p.defBan = s.round + 1; // 接下来的 2 个回合（含下一回合）禁用防具
      events.push({ type: 'guohong' });
      popups.push({ title: '刘国洪缴获了你的杨姐', detail: '接下来 2 回合不能出小盾和栅栏。', slogan: '', key: 'guohong' });
    } else {
      ev.ghLeft--;
    }
  }
  if (ev.yangLeft === 0 && ev.ghLeft === 0) ev.chain = false;
  // 4. 新杨姐：玩家 0 气且 AI ≥ 3 气时 7%
  if (!ev.chain && s.p.qi === 0 && s.a.qi >= 3 && rand() < 0.07) {
    s.p.qi = Math.min(6, 3);
    ev.yangLeft = 3; ev.ghLeft = 5; ev.chain = true;
    events.push({ type: 'yang', gain: 3 });
    popups.push({ title: '临危之际，你用10元买了一碗火鸡面', detail: '你获得 3 气（当前 ' + s.p.qi + ' 气）。3 回合内没有胜利，气将变为 -3，需要攒气才能回到 0。', slogan: '', key: 'yang' });
  }
  s.over = over; s.winner = winner;
  return { state: s, events, popups, over, winner };
}
