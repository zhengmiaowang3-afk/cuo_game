// 搓手对战 · 搓团 AI（搓区水平 + 团队协同；纯函数，无 DOM）
// 团队协同：集火分配（每个目标最多 2 名攻击者）、防具预测、偷/剁分工、反撞招与混合策略。
import { MOVES, ORDER, ATTACKS, canUseTeam, teamTargets } from './rules.js';

const clamp01 = v => Math.max(0, Math.min(1, v));
const unitValue = u => 0.5 + 0.18 * (u && u.qi ? u.qi : 0);
const costValue = (qi, move) => unitValue({ qi }) - unitValue({ qi: Math.max(0, qi - (MOVES[move] ? MOVES[move].cost : 0)) });

function baseIntent(qi) {
  const b = {}; for (const k of ORDER) b[k] = 0;
  if (qi <= 0) { b.charge = 0.42; b.steal = 0.12; b.chop = 0.08; b.smallShield = 0.10; b.fence = 0.10; }
  else if (qi === 1) { b.charge = 0.26; b.smallWave = 0.18; b.fence = 0.10; b.smallShield = 0.08; b.steal = 0.14; b.chop = 0.10; b.bigWave = 0.05; }
  else if (qi === 2) { b.charge = 0.16; b.bigWave = 0.26; b.smallWave = 0.12; b.fence = 0.10; b.smallShield = 0.09; b.gun = 0.10; b.steal = 0.10; b.chop = 0.07; }
  else { b.gun = 0.30; b.bigWave = 0.16; b.charge = 0.12; b.fence = 0.12; b.steal = 0.10; b.chop = 0.08; b.smallShield = 0.05; b.smallWave = 0.07; }
  return b;
}

export function aiIntentDist(game, unitId, hist) {
  const u = game.units[unitId];
  const d = {}; for (const k of ORDER) d[k] = 0;
  if (!u) return d;
  const legal = ORDER.filter(k => canUseTeam(game, unitId, k));
  if (!legal.length) return d;
  const base = baseIntent(u.qi);
  const h = Array.isArray(hist) ? hist : [];
  const obs = {}; for (const k of ORDER) obs[k] = 0; let obsW = 0;
  for (let i = 0; i < h.length; i++) { const w = Math.pow(0.72, h.length - 1 - i); if (base[h[i]] !== undefined) { obs[h[i]] += w; obsW += w; } }
  let tot = 0;
  for (const k of legal) {
    const b = base[k] || 0;
    const o = (obsW > 0 && h.length >= 2) ? (obs[k] / obsW) : 0;
    d[k] = (obsW > 0 && h.length >= 2) ? (0.5 * b + 0.5 * o + 0.01) : (b + 0.02);
    tot += d[k];
  }
  if (tot > 0) for (const k of ORDER) d[k] = d[k] / tot;
  return d;
}

export function aiTargetDist(game, unitId, targetHist) {
  const en = teamTargets(game, unitId);
  const d = {}; for (const id of en) d[id] = 0;
  if (!en.length) return d;
  const h = Array.isArray(targetHist) ? targetHist : [];
  const cnt = {}; let tot = 0;
  for (let i = 0; i < h.length; i++) { const w = Math.pow(0.75, h.length - 1 - i); if (d[h[i]] !== undefined) { cnt[h[i]] = (cnt[h[i]] || 0) + w; tot += w; } }
  for (const id of en) {
    const u = game.units[id];
    let w = 1 / en.length;
    if (tot > 0) w = 0.35 / en.length + 0.65 * ((cnt[id] || 0) / tot);
    if (u.qi <= 0) w *= 1.2;
    d[id] = w;
  }
  let s = 0; for (const id of en) s += d[id];
  if (s > 0) for (const id of en) d[id] /= s;
  return d;
}

// 攻击对目标防御的击杀概率（把攻击招也视为无防具）
function killBase(move, defDist) {
  const p = k => defDist[k] || 0;
  if (move === 'smallWave') return clamp01(1 - p('smallShield') - p('fence'));
  if (move === 'bigWave') return clamp01(1 - p('smallShield') - p('fence'));
  if (move === 'gun') return clamp01(1 - p('fence'));
  return 0;
}

// Gumbel 噪声：混合策略采样，避免双方 AI 同步出同一招无限对撞清零
const gumbel = rng => -Math.log(-Math.log(Math.max(1e-9, Math.min(1 - 1e-9, rng()))));

// 规划一整回合：返回 { targets: {id: 目标}, moves: {id: 招式} }（只含我方存活单位）
// ctx: { hist:{unit:[moves]}, targetHist:{unit:[targets]}, rng, onlyIds }
export function planTeamRound(game, side, ctx = {}) {
  const rng = typeof ctx.rng === 'function' ? ctx.rng : Math.random;
  const hist = ctx.hist || {};
  const targetHist = ctx.targetHist || {};
  const allMine = (game.sides[side] || []).filter(id => game.units[id] && game.units[id].alive);
  const enemySide = side === 'A' ? 'B' : 'A';
  const enemyIds = (game.sides[enemySide] || []).filter(id => game.units[id] && game.units[id].alive);
  const onlySet = Array.isArray(ctx.onlyIds) ? new Set(ctx.onlyIds) : null;
  const myIds = onlySet ? allMine.filter(id => onlySet.has(id)) : allMine;
  const targets = {}, moves = {};
  if (!myIds.length || !enemyIds.length) return { targets, moves };

  const eIntent = {}, eTarget = {};
  for (const e of enemyIds) {
    eIntent[e] = aiIntentDist(game, e, hist[e] || []);
    eTarget[e] = aiTargetDist(game, e, targetHist[e] || []);
  }
  // 敌方针对我方每个单位的招式概率（targeting id + move）
  const incoming = {};
  for (const id of myIds) incoming[id] = { smallWave: 0, bigWave: 0, gun: 0, chop: 0, steal: 0, charge: 0, total: 0 };
  for (const e of enemyIds) {
    const di = eIntent[e];
    for (const id of myIds) {
      const share = eTarget[e][id] || 0;
      if (share <= 0) continue;
      const inc = incoming[id];
      inc.smallWave += (di.smallWave || 0) * share;
      inc.bigWave += (di.bigWave || 0) * share;
      inc.gun += (di.gun || 0) * share;
      inc.steal += (di.steal || 0) * share;
      inc.charge += (di.charge || 0) * share;
    }
    // 剁是群攻，命中所有敌方偷气者，不按目标分摊
    for (const id of myIds) incoming[id].chop += (di.chop || 0);
  }
  for (const id of myIds) incoming[id].total = Math.min(1, incoming[id].smallWave + incoming[id].bigWave + incoming[id].gun);

  const val = id => unitValue(game.units[id]);
  const cand = []; // {unit, kind, target, move, value, kc}
  for (const id of myIds) {
    const u = game.units[id], q = u.qi || 0, own = val(id);
    const L = ORDER.filter(k => canUseTeam(game, id, k));
    const hOwn = Array.isArray(hist[id]) ? hist[id] : [];
    const lastMove = hOwn.length ? hOwn[hOwn.length - 1] : null;
    const inc = incoming[id];
    const chopOnMe = clamp01(inc.chop);
    const stealOnMe = clamp01(inc.steal);
    const deathIfOpen = inc.total;

    for (const t of enemyIds) {
      const di = eIntent[t], tv = val(t);
      const pTargetMe = landTarget(eTarget[t], id);
      for (const m of L) {
        if (!ATTACKS.includes(m)) continue;
        const base = killBase(m, di);
        const pSame = pTargetMe * (di[m] || 0);
        let pHigher = 0;
        for (const x of ATTACKS) if (MOVES[x].cost > MOVES[m].cost) pHigher += pTargetMe * (di[x] || 0);
        // 互打时：同招对撞双方清零；对方以更高招反打则我方攻击作废且阵亡
        const kc = clamp01(base - pSame - pHigher);
        let v = kc * tv;
        if (m === 'bigWave') v += (di.smallShield || 0) * tv * 0.16;
        v -= pHigher * own * 0.9;
        v -= costValue(q, m) * 0.55;
        v -= pSame * 0.12;
        if (lastMove === m) v -= 0.06; // 重复出招惩罚，减少单调与对撞
        if (v > 0.02) cand.push({ unit: id, kind: 'atk', target: t, move: m, value: v, kc });
      }
      if (L.includes('steal')) {
        const gain = unitValue({ qi: Math.min(6, q + 2) }) - own;
        let v = clamp01(di.charge || 0) * (gain + 0.08) * (1 - chopOnMe) * 0.7 - chopOnMe * own * 0.6;
        if (lastMove === 'steal') v -= 0.07;
        if (v > 0.03) cand.push({ unit: id, kind: 'steal', target: t, move: 'steal', value: v });
      }
    }
    // 剁是群攻：评估所有敌方出偷的概率之和，不需要选目标
    if (L.includes('chop')) {
      let pSteal = 0;
      for (const t of enemyIds) pSteal += clamp01((eIntent[t] || {}).steal || 0) * val(t);
      const v = pSteal * 1.0;
      if (v > 0.03) cand.push({ unit: id, kind: 'chop', target: enemyIds[0], move: 'chop', value: v });
    }
    if (L.includes('smallShield') && inc.smallWave > 0) {
      // 小盾免费挡小波：挡住还能让对手白费 1 气
      let v = inc.smallWave * own * 1.2 + inc.smallWave * 0.08;
      if (lastMove === 'smallShield') v -= 0.1;
      if (v > 0.03) cand.push({ unit: id, kind: 'def', target: enemyIds[0], move: 'smallShield', value: v });
    }
    if (L.includes('fence') && inc.total > 0) {
      const denied = (inc.smallWave * 1 + inc.bigWave * 2 + inc.gun * 3) * 0.06;
      let v = inc.total * own * 1.4 + denied - costValue(q, 'fence') * 0.8;
      if (lastMove === 'fence') v -= 0.1;
      if (v > 0.03) cand.push({ unit: id, kind: 'def', target: enemyIds[0], move: 'fence', value: v });
    }
    if (L.includes('charge')) {
      const gain = unitValue({ qi: Math.min(6, q + 1) }) - own;
      let v = gain * (1 - stealOnMe) - stealOnMe * 0.12 - deathIfOpen * own * 0.6 + 0.045;
      if (lastMove === 'charge') v -= 0.05;
      cand.push({ unit: id, kind: 'charge', target: enemyIds[0], move: 'charge', value: v, fallback: true });
    }
  }

  // 混合策略：价值 + 温度噪声，双方不会总出同一招
  const TEMP = ctx.temp != null ? ctx.temp : 0.075;
  for (const c of cand) c.rank = c.value + TEMP * gumbel(rng);
  cand.sort((a, b) => b.rank - a.rank);

  const assigned = new Set();
  const atkOn = {}; // target -> { count, maxKc }
  const chopOn = new Set();
  const stealOn = {};
  let defCnt = 0;
  const defMax = Math.max(1, Math.ceil(myIds.length / 2));
  for (const c of cand) {
    if (assigned.has(c.unit)) continue;
    if (c.value <= 0.05) continue;
    if (c.kind === 'atk') {
      const a = atkOn[c.target] || { count: 0, maxKc: 0 };
      if (a.count >= 2) continue;
      if (a.count >= 1 && a.maxKc >= 0.8) continue;
      if (a.count >= 1 && c.kc < 0.55) continue;
      atkOn[c.target] = { count: a.count + 1, maxKc: Math.max(a.maxKc, c.kc) };
    } else if (c.kind === 'chop') {
      // 群剁全队只出一人，避免多个单位同时浪费气
      if (chopOn.size) continue;
      chopOn.add(c.unit);
    } else if (c.kind === 'steal') {
      if ((stealOn[c.target] || 0) >= 2) continue;
      stealOn[c.target] = (stealOn[c.target] || 0) + 1;
    } else if (c.kind === 'def') {
      if (defCnt >= defMax) continue;
      defCnt++;
    }
    assigned.add(c.unit);
    targets[c.unit] = c.target;
    moves[c.unit] = c.move;
  }
  // 兜底：未分配单位按目标分布选目标并攒气
  for (const id of myIds) {
    if (assigned.has(id)) continue;
    const dist = aiTargetDist(game, id, targetHist[id] || []);
    const t = pickWeighted(dist, rng) || enemyIds[0];
    targets[id] = t; moves[id] = 'charge';
  }
  return { targets, moves };
}

function landTarget(dist, id) { return (dist && dist[id]) || 0; }
function pickWeighted(weights, rng) {
  const keys = Object.keys(weights);
  if (!keys.length) return null;
  let tot = 0; for (const k of keys) tot += weights[k];
  if (tot <= 0) return keys[Math.floor(rng() * keys.length)];
  let roll = rng() * tot;
  for (const k of keys) { roll -= weights[k]; if (roll <= 0) return k; }
  return keys[keys.length - 1];
}
