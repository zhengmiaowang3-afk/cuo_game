import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES, ORDER, CAP, newGame, canUse, resolveRound } from '../public/rules.js';

const st = (p = {}, a = {}, round = 1) => ({ round, p: { qi: 0, ban: 0, ...p }, a: { qi: 0, ban: 0, ...a }, over: false, winner: null });

test('开局：双方 0 气、第 1 回合、未结束', () => {
  const g = newGame();
  assert.equal(g.round, 1); assert.equal(g.p.qi, 0); assert.equal(g.a.qi, 0);
  assert.equal(g.over, false); assert.equal(g.winner, null);
  assert.equal(ORDER.length, 8);
  assert.equal(MOVES.smallWave.cost, 1); assert.equal(MOVES.smallShield.cost, 0);
});

test('攒气 vs 攒气：双方 +1，回合 +1', () => {
  const r = resolveRound(st(), 'charge', 'charge');
  assert.equal(r.next.p.qi, 1); assert.equal(r.next.a.qi, 1); assert.equal(r.next.round, 2);
  assert.equal(r.over, false);
});

test('偷攒气方：偷方 +2，攒气方本次 +0', () => {
  const r = resolveRound(st(), 'charge', 'steal');
  assert.equal(r.next.p.qi, 0); assert.equal(r.next.a.qi, 2);
  assert.ok(r.events.some(e => e.type === 'chargeBlocked' && e.by === 'p'));
  assert.ok(r.events.some(e => e.type === 'steal' && e.by === 'a' && e.gained === 2));
  const r2 = resolveRound(st(), 'steal', 'charge');
  assert.equal(r2.next.p.qi, 2); assert.equal(r2.next.a.qi, 0);
  const r3 = resolveRound(st({ qi: 1 }, { qi: 1 }), 'charge', 'steal');
  assert.equal(r3.next.p.qi, 1); assert.equal(r3.next.a.qi, 3);
});

test('偷未攒气的对手：偷到 0 气，对方气不减少', () => {
  const r = resolveRound(st({ qi: 0 }, { qi: 2 }), 'steal', 'fence');
  // a 用栅栏花 1 气剩 1；偷只对攒气生效，所以 p 偷到 0 气
  assert.equal(r.next.p.qi, 0); assert.equal(r.next.a.qi, 1);
  assert.ok(r.events.some(e => e.type === 'steal' && e.by === 'p' && e.gained === 0));
});

test('偷无气对手：偷到 0 气', () => {
  const r = resolveRound(st(), 'steal', 'steal');
  assert.equal(r.next.p.qi, 0); assert.equal(r.next.a.qi, 0);
  assert.ok(r.events.filter(e => e.type === 'steal').every(e => e.gained === 0));
});

test('剁 杀 偷：偷方死亡', () => {
  const r = resolveRound(st({ qi: 3 }, { qi: 3 }), 'chop', 'steal');
  assert.equal(r.over, true); assert.equal(r.winner, 'p'); assert.equal(r.next.round, 1);
  assert.ok(r.events.some(e => e.type === 'chopKill' && e.by === 'p'));
  assert.equal(r.next.p.qi, 3); // 剁和偷都不耗气
  const r2 = resolveRound(st({ qi: 3 }, { qi: 3 }), 'steal', 'chop');
  assert.equal(r2.over, true); assert.equal(r2.winner, 'a');
});

test('对波：相同攻击 → 双方气清零，无胜负，回合 +1', () => {
  for (const key of ['smallWave', 'bigWave', 'gun']) {
    const r = resolveRound(st({ qi: 3 }, { qi: 2 }), key, key);
    assert.equal(r.next.p.qi, 0); assert.equal(r.next.a.qi, 0);
    assert.equal(r.over, false); assert.equal(r.winner, null); assert.equal(r.next.round, 2);
    assert.deepEqual(r.events, [{ type: 'clash' }]);
  }
});

test('小波(1)：命中即胜，被小盾/栅栏挡，耗气', () => {
  const win = resolveRound(st({ qi: 1 }), 'smallWave', 'charge');
  assert.equal(win.over, true); assert.equal(win.winner, 'p'); assert.equal(win.next.p.qi, 0);
  const blockedShield = resolveRound(st({ qi: 1 }), 'smallWave', 'smallShield');
  assert.equal(blockedShield.over, false); assert.equal(blockedShield.next.p.qi, 0);
  assert.ok(blockedShield.events.some(e => e.type === 'blocked' && e.by === 'p' && e.def === 'smallShield'));
  const blockedFence = resolveRound(st({ qi: 1 }, { qi: 1 }), 'smallWave', 'fence');
  assert.equal(blockedFence.over, false);
  assert.equal(blockedFence.next.p.qi, 0); assert.equal(blockedFence.next.a.qi, 0);
});

test('大波(2)：命中即胜，被栅栏挡', () => {
  const win = resolveRound(st({ qi: 2 }), 'bigWave', 'charge');
  assert.equal(win.over, true); assert.equal(win.winner, 'p'); assert.equal(win.next.p.qi, 0);
  const blocked = resolveRound(st({ qi: 2 }, { qi: 1 }), 'bigWave', 'fence');
  assert.equal(blocked.over, false); assert.equal(blocked.next.p.qi, 0); assert.equal(blocked.next.a.qi, 0);
  assert.ok(blocked.events.some(e => e.type === 'blocked' && e.by === 'p' && e.def === 'fence'));
});

test('大波打小盾：只破盾并禁小盾 3 回合，不击败', () => {
  const r = resolveRound(st({ qi: 2 }, { qi: 0 }, 1), 'bigWave', 'smallShield');
  assert.equal(r.over, false); assert.equal(r.next.p.qi, 0); assert.equal(r.next.a.ban, 4);
  assert.ok(r.events.some(e => e.type === 'shieldBreak' && e.by === 'p' && e.target === 'a'));
  const check = round => canUse({ ...r.next, round }, 'a', 'smallShield');
  assert.equal(check(2), false); assert.equal(check(3), false); assert.equal(check(4), false);
  assert.equal(check(5), true);
  const nextRound = resolveRound(st({ qi: 3 }, { qi: 0 }, 2), 'charge', 'smallShield');
  assert.equal(nextRound.events.some(e => e.type === 'win'), false);
});

test('小盾挡小波，不挡大波/枪', () => {
  const blocked = resolveRound(st({ qi: 1 }), 'smallWave', 'smallShield');
  assert.equal(blocked.over, false);
  const big = resolveRound(st({ qi: 2 }), 'bigWave', 'smallShield');
  assert.equal(big.over, false); assert.equal(big.next.a.ban, 4);
  const gun = resolveRound(st({ qi: 3 }), 'gun', 'smallShield');
  assert.equal(gun.over, true); assert.equal(gun.winner, 'p');
});

test('枪(3)：命中即胜，被栅栏挡', () => {
  const win = resolveRound(st({ qi: 3 }), 'gun', 'charge');
  assert.equal(win.over, true); assert.equal(win.winner, 'p'); assert.equal(win.next.p.qi, 0);
  const blocked = resolveRound(st({ qi: 3 }, { qi: 1 }), 'gun', 'fence');
  assert.equal(blocked.over, false); assert.equal(blocked.next.p.qi, 0); assert.equal(blocked.next.a.qi, 0);
});

test('不同攻击对撞：强招胜弱招，没有平局', () => {
  const r = resolveRound(st({ qi: 1 }, { qi: 3 }), 'smallWave', 'gun');
  assert.equal(r.over, true); assert.equal(r.winner, 'a');
  assert.ok(r.events.some(e => e.type === 'powerClash' && e.by === 'a'));
  const r2 = resolveRound(st({ qi: 3 }, { qi: 1 }), 'gun', 'smallWave');
  assert.equal(r2.winner, 'p');
  const r3 = resolveRound(st({ qi: 2 }, { qi: 3 }), 'bigWave', 'gun');
  assert.equal(r3.winner, 'a');
  const r4 = resolveRound(st({ qi: 2 }, { qi: 1 }), 'bigWave', 'smallWave');
  assert.equal(r4.winner, 'p');
});

test('气上限为 6', () => {
  const r = resolveRound(st({ qi: CAP }, { qi: 0 }), 'charge', 'charge');
  assert.equal(r.next.p.qi, CAP); assert.equal(r.next.a.qi, 1);
});

test('canUse：气不足、小盾封禁、非法招式', () => {
  assert.equal(canUse(st({ qi: 0 }), 'p', 'gun'), false);
  assert.equal(canUse(st({ qi: 3 }), 'p', 'gun'), true);
  assert.equal(canUse(st({ qi: 0, ban: 4 }, {}, 3), 'p', 'smallShield'), false);
  assert.equal(canUse(st({ qi: 0, ban: 4 }, {}, 4), 'p', 'smallShield'), false);
  assert.equal(canUse(st({ qi: 0, ban: 4 }, {}, 5), 'p', 'smallShield'), true);
  assert.equal(canUse(st(), 'p', 'nope'), false);
  assert.equal(canUse(st(), 'x', 'charge'), false);
});

test('resolveRound 不修改入参', () => {
  const s = st({ qi: 2 }, { qi: 1 });
  const snapshot = JSON.stringify(s);
  resolveRound(s, 'bigWave', 'fence');
  assert.equal(JSON.stringify(s), snapshot);
});

test('随机 500 回合：不抛错，状态合法', () => {
  let s = newGame();
  for (let i = 0; i < 500; i++) {
    if (s.over) s = newGame();
    const availP = ORDER.filter(k => canUse(s, 'p', k));
    const availA = ORDER.filter(k => canUse(s, 'a', k));
    const p = availP[Math.floor(Math.random() * availP.length)];
    const a = availA[Math.floor(Math.random() * availA.length)];
    const r = resolveRound(s, p, a);
    s = r.next;
    assert.ok(s.round >= 1 && s.p.qi >= -3 && s.p.qi <= CAP && s.a.qi >= -3 && s.a.qi <= CAP);
    assert.ok(['p', 'a', 'draw', null].includes(s.winner));
  }
});

test('负气：可扣到 -3，攒气/偷气逐步回到 0，且不能使用需要气的招', () => {
  const r = resolveRound(st({ qi: -2 }), 'smallWave', 'charge');
  assert.equal(r.next.p.qi, -3);
  assert.equal(canUse(r.next, 'p', 'smallWave'), false);
  const r2 = resolveRound(st({ qi: -2 }, { qi: 0 }), 'charge', 'charge');
  assert.equal(r2.next.p.qi, -1);
  const r3 = resolveRound(st({ qi: -1 }, { qi: 0 }), 'charge', 'charge');
  assert.equal(r3.next.p.qi, 0);
  const r4 = resolveRound(st({ qi: -3 }, { qi: 2 }), 'steal', 'charge');
  assert.equal(r4.next.p.qi, -1);
  assert.equal(r4.next.a.qi, 2);
  // 不能靠扣费把负气变成 0
  assert.equal(canUse(st({ qi: -1 }), 'p', 'smallWave'), false);
});

test('防具封禁：小盾与栅栏都不能出，到期恢复，且不覆盖原有小盾封禁', () => {
  assert.equal(canUse(st({ defBan: 4 }, {}, 3), 'p', 'smallShield'), false);
  assert.equal(canUse(st({ qi: 1, defBan: 4 }, {}, 3), 'p', 'fence'), false);
  assert.equal(canUse(st({ qi: 1, defBan: 4 }, {}, 4), 'p', 'fence'), false);
  assert.equal(canUse(st({ qi: 1, defBan: 4 }, {}, 5), 'p', 'fence'), true);
  assert.equal(canUse(st({ defBan: 4 }, {}, 5), 'p', 'smallShield'), true);
  assert.equal(canUse(st({ ban: 6, qi: 1 }, {}, 5), 'p', 'smallShield'), false);
  assert.equal(canUse(st({ ban: 6, qi: 1 }, {}, 5), 'p', 'fence'), true);
});
