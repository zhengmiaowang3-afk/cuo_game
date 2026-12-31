// 搓手对战 · 规则（纯函数，无 DOM / 网络依赖；单机与联机共用）
export const MOVES = {
  charge: { name: '攒气', cost: 0 }, steal: { name: '偷', cost: 0 }, chop: { name: '剁', cost: 0 },
  smallWave: { name: '小波', cost: 1 }, bigWave: { name: '大波', cost: 2 }, gun: { name: '枪', cost: 3 },
  smallShield: { name: '小盾', cost: 0 }, fence: { name: '栅栏', cost: 1 },
};
export const ORDER = ['charge', 'steal', 'chop', 'smallWave', 'bigWave', 'gun', 'smallShield', 'fence'];
export const CAP = 6;
export const ATTACKS = ['smallWave', 'bigWave', 'gun'];
// 搓团中不需要选目标的招式：攒气、剁（群剁所有偷气敌人）、小盾、栅栏
export const TARGETLESS_MOVES = ['charge', 'chop', 'smallShield', 'fence'];
export function teamMoveNeedsTarget(key) { return !TARGETLESS_MOVES.includes(key); }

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
  // 偷：只能在对方攒气时偷到气 —— 偷方 +2，对方本次攒气 +0；其余情况偷到 0 气；被剁时偷不到
  if (pKey === 'steal' && aKey !== 'chop') {
    if (aKey === 'charge') { s.p.qi = clamp(s.p.qi + 2); pStealGain = 2; }
  }
  if (aKey === 'steal' && pKey !== 'chop') {
    if (pKey === 'charge') { s.a.qi = clamp(s.a.qi + 2); aStealGain = 2; }
  }
  if (pKey === 'charge') {
    if (aKey === 'steal') { pChargeGain = 0; }
    else { s.p.qi = clamp(s.p.qi + 1); pChargeGain = 1; }
  }
  if (aKey === 'charge') {
    if (pKey === 'steal') { aChargeGain = 0; }
    else { s.a.qi = clamp(s.a.qi + 1); aChargeGain = 1; }
  }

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

// ===== 搓团（团队对战）规则 =====
// 每方最多 6 个角色单位；id 例如 A1..A6 / B1..B6；状态可直接 JSON 序列化。
export const TEAM_MAX = 6;
export const TARGET_MS = 10000;
export const SKILL_MS = 5000;

export function newTeamGame(sides = { A: [], B: [] }) {
  const units = {};
  for (const side of ['A', 'B']) {
    for (const id of (sides[side] || [])) units[id] = { side, qi: 0, ban: 0, defBan: 0, alive: true };
  }
  return {
    round: 1,
    sides: { A: [...(sides.A || [])], B: [...(sides.B || [])] },
    units, over: false, winner: null,
  };
}

export function canUseTeam(game, unitId, key) {
  const m = MOVES[key];
  const u = game && game.units && game.units[unitId];
  if (!m || !u || !u.alive) return false;
  if (m.cost > 0 && u.qi < m.cost) return false;
  if (key === 'smallShield' && game.round <= u.ban) return false;
  if ((key === 'smallShield' || key === 'fence') && game.round <= (u.defBan || 0)) return false;
  return true;
}

export function teamTargets(game, unitId) {
  const u = game && game.units && game.units[unitId];
  if (!u || !u.alive) return [];
  const enemy = u.side === 'A' ? 'B' : 'A';
  return (game.sides[enemy] || []).filter(id => game.units[id] && game.units[id].alive);
}

const otherSide = side => (side === 'A' ? 'B' : 'A');
const teamClamp = v => Math.max(-3, Math.min(CAP, v));

// 团队攻击对防御的判定：'hit' 命中（致死）| 'break' 破盾（不致死，禁小盾3回合）| 'blocked' 被挡
function teamOutcome(atkKey, defKey) {
  if (atkKey === 'smallWave') return (defKey === 'smallShield' || defKey === 'fence') ? 'blocked' : 'hit';
  if (atkKey === 'bigWave') {
    if (defKey === 'smallShield') return 'break';
    if (defKey === 'fence') return 'blocked';
    return 'hit';
  }
  if (atkKey === 'gun') return defKey === 'fence' ? 'blocked' : 'hit';
  return 'none';
}

// 结算搓团一回合。actions: { [unitId]: { target, move } }，缺省/非法动作按默认补齐
//（目标默认第一个存活敌人，招式默认攒气）。不修改传入 game。
export function applyTeamRound(game, actions) {
  const s = {
    round: game.round,
    sides: { A: [...game.sides.A], B: [...game.sides.B] },
    units: Object.fromEntries(Object.entries(game.units).map(([k, u]) => [k, { ...u }])),
    over: false, winner: null,
  };
  const events = [];
  const alive = id => !!(s.units[id] && s.units[id].alive);
  const sideIds = side => (s.sides[side] || []).filter(alive);
  const enemiesOf = id => sideIds(otherSide(s.units[id].side));
  const allIds = [...sideIds('A'), ...sideIds('B')];

  // 1. 标准化动作
  const act = {};
  const invalid = {};
  for (const id of allIds) {
    const raw = (actions && actions[id]) || {};
    let move = 'charge';
    if (MOVES[raw.move] && canUseTeam(game, id, raw.move)) move = raw.move;
    else if (raw.move) {
      invalid[id] = raw.move;
      events.push({ type: 'invalidMove', by: id, tried: raw.move, fallback: 'charge' });
    }
    const en = enemiesOf(id);
    let target = raw.target;
    if (TARGETLESS_MOVES.includes(move)) target = null;
    else if (!en.includes(target)) target = en[0] || null;
    act[id] = { target, move };
  }

  // 2. 扣气
  for (const id of allIds) {
    s.units[id].qi = teamClamp(s.units[id].qi - MOVES[act[id].move].cost);
  }

  const cancelled = new Set();
  const clashLosers = new Set();
  const clashZero = new Set();
  const deaths = new Map(); // id -> [{ cause, by }]
  const markDeath = (id, cause, by) => {
    if (!deaths.has(id)) deaths.set(id, []);
    deaths.get(id).push({ cause, by });
  };

  // 3. 互为目标且都出攻击：对撞
  for (let i = 0; i < allIds.length; i++) {
    for (let j = i + 1; j < allIds.length; j++) {
      const x = allIds[i], y = allIds[j];
      if (!ATTACKS.includes(act[x].move) || !ATTACKS.includes(act[y].move)) continue;
      if (act[x].target !== y || act[y].target !== x) continue;
      if (act[x].move === act[y].move) {
        cancelled.add(x + '->' + y); cancelled.add(y + '->' + x);
        clashZero.add(x); clashZero.add(y);
        events.push({ type: 'teamClash', a: x, b: y, move: act[x].move });
      } else {
        const xWins = MOVES[act[x].move].cost > MOVES[act[y].move].cost;
        const winner = xWins ? x : y, loser = xWins ? y : x;
        cancelled.add(loser + '->' + winner);
        cancelled.add(winner + '->' + loser);
        clashLosers.add(loser);
        events.push({ type: 'powerClash', by: winner, target: loser, win: act[winner].move, lose: act[loser].move });
        markDeath(loser, 'attack', winner);
      }
    }
  }

  // 4. 攻击命中/格挡/破盾，并处理偷袭：
  //    先找每个目标最早的破盾者（大波打小盾）；该目标本回合再被另一名敌人攻击（小波/大波被小盾挡、或第二发大波）则直接死亡。
  const pending = [];
  const firstBreaker = new Map(); // 目标 -> 第一个破盾者
  for (const id of allIds) {
    const a = act[id];
    if (!ATTACKS.includes(a.move) || !a.target) continue;
    if (cancelled.has(id + '->' + a.target)) continue;
    if (clashLosers.has(id)) continue; // 对撞判负者攻击作废
    const t = a.target;
    const def = act[t].move;
    const r = teamOutcome(a.move, def);
    pending.push({ id, t, def, move: a.move, r });
    if (r === 'break' && !firstBreaker.has(t)) firstBreaker.set(t, id);
  }
  for (const p of pending) {
    const { id, t, def, move, r } = p;
    const breaker = firstBreaker.get(t);
    const ambushed = r === 'break' || (r === 'blocked' && def === 'smallShield');
    if (r === 'blocked' && !(ambushed && breaker && breaker !== id)) {
      events.push({ type: 'blocked', by: id, move, target: t, def });
    } else if (r === 'break') {
      s.units[t].ban = s.round + 3;
      events.push({ type: 'shieldBreak', by: id, target: t });
      if (breaker && breaker !== id) {
        events.push({ type: 'ambush', by: id, breaker, target: t, move });
        markDeath(t, 'ambush', id);
      }
    } else if (ambushed && breaker && breaker !== id) {
      events.push({ type: 'ambush', by: id, breaker, target: t, move });
      markDeath(t, 'ambush', id);
    } else if (r === 'hit') {
      events.push({ type: 'hit', by: id, move, target: t });
      markDeath(t, 'attack', id);
    }
  }

  // 5. 剁：对群，剁死所有本回合出「偷」的敌人（防具不挡剁，无需选目标）
  const chopVictims = new Set();
  for (const id of allIds) {
    if (act[id].move !== 'chop') continue;
    for (const t of enemiesOf(id)) {
      if (act[t].move === 'steal') {
        chopVictims.add(t);
        events.push({ type: 'chopKill', by: id, target: t });
        markDeath(t, 'chop', id);
      }
    }
  }

  // 6. 偷/攒气：偷只对目标攒气生效；被剁的偷方偷不到；多个偷方各自 +2，目标本次攒气 +0
  const stolenCharge = new Set();
  for (const id of allIds) {
    if (act[id].move !== 'steal') continue;
    const t = act[id].target;
    if (!t) { events.push({ type: 'steal', by: id, target: null, gained: 0 }); continue; }
    const gained = (act[t].move === 'charge' && !chopVictims.has(id)) ? 2 : 0;
    if (gained) {
      s.units[id].qi = teamClamp(s.units[id].qi + 2);
      stolenCharge.add(t);
    }
    events.push({ type: 'steal', by: id, target: t, gained });
  }
  for (const id of allIds) {
    if (act[id].move !== 'charge') continue;
    if (stolenCharge.has(id)) {
      events.push({ type: 'chargeBlocked', by: id });
    } else {
      s.units[id].qi = teamClamp(s.units[id].qi + 1);
      events.push({ type: 'charge', by: id });
    }
  }
  for (const id of clashZero) s.units[id].qi = 0;

  // 7. 死亡结算
  for (const [id, causes] of deaths) {
    if (!s.units[id].alive) continue;
    s.units[id].alive = false;
    events.push({ type: 'death', unit: id, cause: causes[0].cause, by: causes[0].by });
  }

  // 8. 胜负：一方全灭则对方胜；双方全灭平局
  const aLeft = sideIds('A').length, bLeft = sideIds('B').length;
  if (aLeft === 0 || bLeft === 0) {
    s.over = true;
    if (aLeft === 0 && bLeft === 0) { s.winner = 'draw'; events.push({ type: 'bothEmpty' }); }
    else { s.winner = aLeft > 0 ? 'A' : 'B'; events.push({ type: 'win', side: s.winner }); }
  } else {
    s.round++;
  }
  return { next: s, events, over: s.over, winner: s.winner, actions: act, invalid };
}
