// 搓手对战 · 规则（纯函数，无 DOM / 网络依赖；单机与联机共用）
export const MOVES = {
  charge: { name: '攒气', cost: 0 }, steal: { name: '偷', cost: 0 }, chop: { name: '剁', cost: 0 },
  smallWave: { name: '小波', cost: 1 }, bigWave: { name: '大波', cost: 2 }, gun: { name: '枪', cost: 3 },
  smallShield: { name: '小盾', cost: 0 }, fence: { name: '栅栏', cost: 1 },
};
export const ORDER = ['charge', 'steal', 'chop', 'smallWave', 'bigWave', 'gun', 'smallShield', 'fence'];
export const CAP = 6;
export const ATTACKS = ['smallWave', 'bigWave', 'gun'];

export function newGame() {
  return { round: 1, p: { qi: 0, ban: 0 }, a: { qi: 0, ban: 0 }, over: false, winner: null };
}

export function canUse(state, seat, key) {
  const m = MOVES[key];
  const u = state && state[seat];
  if (!m || !u) return false;
  if (m.cost > 0 && u.qi < m.cost) return false;
  if (key === 'smallShield' && state.round <= u.ban) return false;
  if ((key === 'smallShield' || key === 'fence') && state.round <= (u.defBan || 0)) return false;
  return true;
}

// 结算一回合。返回 { next, events, over, winner }，不修改传入的 state。
// 座位固定为 p / a；单机时 p=玩家、a=AI，联机时 p/a 为房内两个座位。
export function resolveRound(state, pKey, aKey) {
  const s = { round: state.round, p: { ...state.p }, a: { ...state.a }, over: false, winner: null };
  const events = [];
  const clamp = v => Math.max(-3, Math.min(CAP, v));

  // 对波：相同攻击招（小波/大波/枪）→ 双方气清零，无胜负，优先于普通结算
  if (ATTACKS.includes(pKey) && pKey === aKey) {
    s.p.qi = 0; s.a.qi = 0;
    events.push({ type: 'clash' });
    s.round++;
    return { next: s, events, over: false, winner: null };
  }

  s.p.qi = clamp(s.p.qi - MOVES[pKey].cost);
  s.a.qi = clamp(s.a.qi - MOVES[aKey].cost);

  let pStealGain = 0, aStealGain = 0, pChargeGain = 0, aChargeGain = 0;
  // 偷：对方减 1、自己加 1；对方无气偷 0；对方攒气则对方加 0，自己 +1；被剁时偷不到
  if (pKey === 'steal' && aKey !== 'chop') {
    if (aKey === 'charge') { s.p.qi = clamp(s.p.qi + 1); pStealGain = 1; }
    else if (s.a.qi >= 1) { s.a.qi -= 1; s.p.qi = clamp(s.p.qi + 1); pStealGain = 1; }
  }
  if (aKey === 'steal' && pKey !== 'chop') {
    if (pKey === 'charge') { s.a.qi = clamp(s.a.qi + 1); aStealGain = 1; }
    else if (s.p.qi >= 1) { s.p.qi -= 1; s.a.qi = clamp(s.a.qi + 1); aStealGain = 1; }
  }
  if (pKey === 'charge' && aKey !== 'steal') { s.p.qi = clamp(s.p.qi + 1); pChargeGain = 1; }
  if (aKey === 'charge' && pKey !== 'steal') { s.a.qi = clamp(s.a.qi + 1); aChargeGain = 1; }

  if (pKey === 'steal') events.push({ type: 'steal', by: 'p', gained: pStealGain });
  if (aKey === 'steal') events.push({ type: 'steal', by: 'a', gained: aStealGain });
  if (pKey === 'charge') events.push(pChargeGain ? { type: 'charge', by: 'p' } : { type: 'chargeBlocked', by: 'p' });
  if (aKey === 'charge') events.push(aChargeGain ? { type: 'charge', by: 'a' } : { type: 'chargeBlocked', by: 'a' });

  function outcome(atkKey, defKey, target) {
    if (atkKey === 'smallWave') {
      if (defKey === 'smallShield' || defKey === 'fence') return 'blocked';
      return true;
    }
    if (atkKey === 'bigWave') {
      if (defKey === 'smallShield') {
        s[target].ban = s.round + 3; // 含本回合起 3 个后续回合不能再用小盾
        return 'break';
      }
      if (defKey === 'fence') return 'blocked';
      return true;
    }
    if (atkKey === 'gun') {
      if (defKey === 'fence') return 'blocked';
      return true;
    }
    return false;
  }
  let pr = outcome(pKey, aKey, 'a');
  let ar = outcome(aKey, pKey, 'p');
  // 攻击对撞：不同攻击以费用定强弱，强招击败弱招（枪 > 大波 > 小波），不再同归于尽
  let clashWinner = null;
  if (ATTACKS.includes(pKey) && ATTACKS.includes(aKey) && pKey !== aKey) {
    clashWinner = MOVES[pKey].cost > MOVES[aKey].cost ? 'p' : 'a';
    if (clashWinner === 'p') { pr = true; ar = false; } else { pr = false; ar = true; }
  }
  if (clashWinner) {
    const winKey = clashWinner === 'p' ? pKey : aKey;
    const loseKey = clashWinner === 'p' ? aKey : pKey;
    events.push({ type: 'powerClash', by: clashWinner, win: MOVES[winKey].name, lose: MOVES[loseKey].name });
  }
  if (pr === 'break') events.push({ type: 'shieldBreak', by: 'p', target: 'a' });
  if (ar === 'break') events.push({ type: 'shieldBreak', by: 'a', target: 'p' });

  // 剁：对方偷气时直接将其杀死
  const pChop = pKey === 'chop' && aKey === 'steal';
  const aChop = aKey === 'chop' && pKey === 'steal';
  if (pChop) events.push({ type: 'chopKill', by: 'p', target: 'a' });
  if (aChop) events.push({ type: 'chopKill', by: 'a', target: 'p' });
  if (pr === 'blocked') events.push({ type: 'blocked', by: 'p', move: pKey, def: aKey });
  if (ar === 'blocked') events.push({ type: 'blocked', by: 'a', move: aKey, def: pKey });

  const pKill = pr === true || pChop;
  const aKill = ar === true || aChop;
  if (pKill && aKill) { events.push({ type: 'bothKill' }); s.over = true; s.winner = 'draw'; }
  else if (pKill) { events.push({ type: 'win', by: 'p' }); s.over = true; s.winner = 'p'; }
  else if (aKill) { events.push({ type: 'win', by: 'a' }); s.over = true; s.winner = 'a'; }

  if (!s.over) s.round++;
  return { next: s, events, over: s.over, winner: s.winner };
}
