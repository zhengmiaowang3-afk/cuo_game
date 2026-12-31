import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES, ORDER, CAP, canUseTeam, newTeamGame, teamTargets, applyTeamRound, TEAM_MAX } from '../public/rules.js';

const g = (sides = { A: ['A1','A2'], B: ['B1','B2'] }, patch = {}) => {
  const game = newTeamGame(sides);
  for (const id of Object.keys(patch)) Object.assign(game.units[id], patch[id]);
  return game;
};
test('team: 开局与合法目标', () => {
  const game = g();
  assert.equal(TEAM_MAX, 6);
  assert.equal(game.round, 1);
  assert.deepEqual(teamTargets(game, 'A1'), ['B1','B2']);
  assert.deepEqual(teamTargets(game, 'B2'), ['A1','A2']);
  assert.equal(canUseTeam(game, 'A1', 'gun'), false);
  game.units.A1.qi = 3;
  assert.equal(canUseTeam(game, 'A1', 'gun'), true);
  game.units.A1.ban = 4;
  assert.equal(canUseTeam(game, 'A1', 'smallShield'), false);
});
test('team: 攒气与多人同时偷同一目标各自 +2，目标 +0', () => {
  const game = g({ A: ['A1','A2'], B: ['B1'] });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'steal' }, A2: { target: 'B1', move: 'steal' }, B1: { target: 'A1', move: 'charge' } });
  assert.equal(res.next.units.A1.qi, 2); assert.equal(res.next.units.A2.qi, 2); assert.equal(res.next.units.B1.qi, 0);
  assert.ok(res.events.some(e => e.type === 'chargeBlocked' && e.by === 'B1'));
  assert.equal(res.events.filter(e => e.type === 'steal' && e.gained === 2).length, 2);
});
test('team: 偷错目标只偷目标，目标未攒气偷到 0', () => {
  const game = g({ A: ['A1'], B: ['B1','B2'] }, { B1: { qi: 2 }, B2: { qi: 2 } });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'steal' }, B1: { target: 'A1', move: 'fence' }, B2: { target: 'A1', move: 'charge' } });
  assert.equal(res.next.units.A1.qi, 0);
  assert.equal(res.next.units.B2.qi, 3);
  assert.ok(res.events.some(e => e.type === 'steal' && e.gained === 0));
});
test('team: 多人攻击同一目标，防具挡住所有人；大波破盾不杀，小盾同回合仍挡小波', () => {
  // 只有一名敌人破盾（其余敌人没打同一个目标）→ 只破盾不杀
  const game = g({ A: ['A1','A2'], B: ['B1'] }, { A1: { qi: 2 }, A2: { qi: 2 } });
  const res = applyTeamRound(game, {
    A1: { target: 'B1', move: 'bigWave' }, A2: { target: 'B1', move: 'bigWave' },
    B1: { target: 'A1', move: 'smallShield' },
  });
  // A1 破盾、A2 也打同一目标 → 按偷袭规则 B1 死亡
  assert.equal(res.next.units.B1.alive, false);
  assert.ok(res.events.some(e => e.type === 'shieldBreak' && e.target === 'B1' && e.by === 'A1'));
  assert.equal(res.events.filter(e => e.type === 'ambush' && e.target === 'B1').length, 1);
  assert.equal(res.over, true);
  // 单独一名敌人大波破盾：只破盾不杀
  const solo = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 2 } });
  const r1 = applyTeamRound(solo, { A1: { target: 'B1', move: 'bigWave' }, B1: { target: 'A1', move: 'smallShield' } });
  assert.equal(r1.next.units.B1.alive, true);
  assert.equal(r1.next.units.B1.ban, 4);
  assert.equal(r1.events.filter(e => e.type === 'ambush').length, 0);
  assert.equal(r1.over, false);
  const shield = g({ A: ['A1','A2'], B: ['B1'] }, { A1: { qi: 1 }, A2: { qi: 1 }, B1: { qi: 1 } });
  const r2 = applyTeamRound(shield, { A1: { target: 'B1', move: 'smallWave' }, A2: { target: 'B1', move: 'smallWave' }, B1: { target: 'A1', move: 'fence' } });
  assert.equal(r2.next.units.B1.alive, true);
  assert.equal(r2.events.filter(e => e.type === 'blocked').length, 2);
});
test('team: 偷袭 —— 一人碎防、另一人攻击同一目标则目标死亡', () => {
  const game = g({ A: ['A1','A2','A3'], B: ['B1'] }, { A1: { qi: 1 }, A2: { qi: 2 }, A3: { qi: 1 } });
  const res = applyTeamRound(game, {
    A1: { target: 'B1', move: 'smallWave' }, A2: { target: 'B1', move: 'bigWave' }, A3: { target: 'B1', move: 'smallWave' },
    B1: { target: 'A1', move: 'smallShield' },
  });
  assert.equal(res.next.units.B1.alive, false);
  assert.ok(res.events.some(e => e.type === 'ambush' && e.target === 'B1' && e.by === 'A1' && e.breaker === 'A2'));
  assert.equal(res.events.filter(e => e.type === 'ambush' && e.target === 'B1').length, 2);
  assert.equal(res.events.filter(e => e.type === 'death' && e.unit === 'B1').length, 1);
  assert.equal(res.over, true);
  assert.equal(res.winner, 'A');
});
test('team: 偷袭边界 —— 同一攻击者破盾不触发；第二发大波也触发；栅栏不触发；攻击被对撞取消不触发', () => {
  const single = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 2 }, B1: { qi: 0 } });
  const r1 = applyTeamRound(single, { A1: { target: 'B1', move: 'bigWave' }, B1: { target: 'A1', move: 'smallShield' } });
  assert.equal(r1.next.units.B1.alive, true);
  assert.equal(r1.events.filter(e => e.type === 'ambush').length, 0);
  const doubleBig = g({ A: ['A1','A2'], B: ['B1'] }, { A1: { qi: 2 }, A2: { qi: 2 } });
  const r2 = applyTeamRound(doubleBig, { A1: { target: 'B1', move: 'bigWave' }, A2: { target: 'B1', move: 'bigWave' }, B1: { target: 'A1', move: 'smallShield' } });
  assert.equal(r2.next.units.B1.alive, false);
  assert.equal(r2.events.filter(e => e.type === 'ambush').length, 1);
  const fence = g({ A: ['A1','A2'], B: ['B1'] }, { A1: { qi: 1 }, A2: { qi: 2 }, B1: { qi: 1 } });
  const r3 = applyTeamRound(fence, { A1: { target: 'B1', move: 'smallWave' }, A2: { target: 'B1', move: 'bigWave' }, B1: { target: 'A1', move: 'fence' } });
  assert.equal(r3.next.units.B1.alive, true);
  assert.equal(r3.events.filter(e => e.type === 'ambush').length, 0);
  assert.equal(r3.events.filter(e => e.type === 'blocked').length, 2);
});
test('team: 无目标招式（攒气/剁/小盾/栅栏）忽略目标；剁群剁所有偷气敌人', () => {
  const game = g({ A: ['A1','A2'], B: ['B1','B2'] });
  const res = applyTeamRound(game, {
    A1: { target: 'B1', move: 'chop' }, A2: { target: null, move: 'charge' },
    B1: { target: 'A1', move: 'steal' }, B2: { target: 'A2', move: 'steal' },
  });
  assert.equal(res.next.units.B1.alive, false);
  assert.equal(res.next.units.B2.alive, false);
  assert.equal(res.events.filter(e => e.type === 'chopKill' && e.by === 'A1').length, 2);
  assert.equal(res.actions.A1.target, null);
  assert.equal(res.actions.A2.target, null);
  assert.equal(res.next.units.A2.qi, 1);
  const steal = g({ A: ['A1'], B: ['B1','B2'] });
  const r2 = applyTeamRound(steal, { A1: { target: null, move: 'steal' }, B1: { target: 'A1', move: 'charge' }, B2: { target: 'A1', move: 'charge' } });
  assert.equal(r2.actions.A1.target, 'B1');
  assert.equal(r2.next.units.A1.qi, 2);
});
test('team: 枪不被小盾挡，击杀目标；大波不与栅栏破盾', () => {
  const game = g({ A: ['A1'], B: ['B1','B2'] }, { A1: { qi: 3 }, B1: { qi: 2 } });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'gun' }, B1: { target: 'A1', move: 'smallShield' }, B2: { target: 'A1', move: 'charge' } });
  assert.equal(res.next.units.B1.alive, false);
  const fence = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 2 }, B1: { qi: 1 } });
  const r2 = applyTeamRound(fence, { A1: { target: 'B1', move: 'bigWave' }, B1: { target: 'A1', move: 'fence' } });
  assert.equal(r2.next.units.B1.alive, true);
  assert.equal(r2.next.units.A1.qi, 0); assert.equal(r2.next.units.B1.qi, 0);
});
test('team: 剁只杀以其为目标的偷；被剁的偷偷不到气', () => {
  const game = g({ A: ['A1','A2'], B: ['B1'] });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'charge' }, A2: { target: 'B1', move: 'steal' }, B1: { target: 'A1', move: 'steal' } });
  // B1 偷 A1，A1 攒气，A1 未剁 → B1 +2，A1 +0；A2 偷 B1，B1 出偷 → A2 0
  assert.equal(res.next.units.B1.qi, 2); assert.equal(res.next.units.A1.qi, 0); assert.equal(res.next.units.A2.qi, 0);
  const chop = applyTeamRound(game, { A1: { target: 'B1', move: 'chop' }, A2: { target: 'B1', move: 'charge' }, B1: { target: 'A1', move: 'steal' } });
  assert.equal(chop.next.units.B1.alive, false);
  assert.ok(chop.events.some(e => e.type === 'chopKill' && e.by === 'A1' && e.target === 'B1'));
  assert.ok(chop.events.some(e => e.type === 'steal' && e.by === 'B1' && e.gained === 0));
  assert.equal(chop.next.units.A2.qi, 1); // A2 攒气 +1
});
test('team: 互指同招对撞清双方气；互指不同招强胜弱；非互指各打各的', () => {
  const same = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 2 }, B1: { qi: 2 } });
  const r1 = applyTeamRound(same, { A1: { target: 'B1', move: 'bigWave' }, B1: { target: 'A1', move: 'bigWave' } });
  assert.equal(r1.next.units.A1.qi, 0); assert.equal(r1.next.units.B1.qi, 0);
  assert.equal(r1.next.units.A1.alive, true); assert.equal(r1.next.units.B1.alive, true);
  assert.ok(r1.events.some(e => e.type === 'teamClash'));
  const diff = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 3 }, B1: { qi: 1 } });
  const r2 = applyTeamRound(diff, { A1: { target: 'B1', move: 'gun' }, B1: { target: 'A1', move: 'smallWave' } });
  assert.equal(r2.next.units.B1.alive, false); assert.equal(r2.next.units.A1.alive, true);
  assert.ok(r2.events.some(e => e.type === 'powerClash' && e.by === 'A1'));
  // A1 打 B1，B1 打 B2 是不合法目标，改为 B1 打 A2（互不指向）
  const cross = g({ A: ['A1','A2'], B: ['B1','B2'] }, { A1: { qi: 3 }, B1: { qi: 1 } });
  const r3 = applyTeamRound(cross, { A1: { target: 'B2', move: 'gun' }, A2: { target: 'B2', move: 'charge' }, B1: { target: 'A2', move: 'smallWave' }, B2: { target: 'A1', move: 'charge' } });
  assert.equal(r3.next.units.B2.alive, false); assert.equal(r3.next.units.A2.alive, false);
  assert.equal(r3.over, false);
});
test('team: 全灭判胜/双灭平局；缺省动作按默认补齐；不改入参', () => {
  const a = g({ A: ['A1'], B: ['B1','B2'] }, { A1: { qi: 3 } });
  // B2 未提交：默认目标 A1 / 攒气；A1 枪打 B1 后 B2 仍活 → 继续
  const snap = JSON.stringify(a);
  const r1 = applyTeamRound(a, { A1: { target: 'B1', move: 'gun' }, B1: { target: 'A1', move: 'charge' } });
  assert.equal(JSON.stringify(a), snap);
  assert.equal(r1.over, false);
  const lo = g({ A: ['A1','A2'], B: ['B1'] }, { A1: { qi: 1 }, A2: { qi: 1 }, B1: { qi: 0 } });
  const r2 = applyTeamRound(lo, { A1: { target: 'B1', move: 'smallWave' }, A2: { target: 'B1', move: 'smallWave' }, B1: { target: 'A1', move: 'charge' } });
  assert.equal(r2.over, true); assert.equal(r2.winner, 'A');
  // 双方交叉击杀（不互指，避免对撞）：A1→B1、A2→B2、B1→A2、B2→A1
  const both = g({ A: ['A1','A2'], B: ['B1','B2'] }, { A1: { qi: 2 }, A2: { qi: 2 }, B1: { qi: 3 }, B2: { qi: 3 } });
  const r3 = applyTeamRound(both, {
    A1: { target: 'B1', move: 'bigWave' }, A2: { target: 'B2', move: 'bigWave' },
    B1: { target: 'A2', move: 'gun' }, B2: { target: 'A1', move: 'gun' },
  });
  assert.equal(r3.over, true); assert.equal(r3.winner, 'draw');
});
test('team: 随机推演 300 回合状态合法且阵亡者不再行动', () => {
  let game = newTeamGame({ A: ['A1','A2','A3','A4','A5','A6'], B: ['B1','B2','B3','B4','B5','B6'] });
  for (let i = 0; i < 300; i++) {
    if (game.over) game = newTeamGame({ A: ['A1','A2','A3','A4','A5','A6'], B: ['B1','B2','B3','B4','B5','B6'] });
    const actions = {};
    for (const id of Object.keys(game.units)) {
      if (!game.units[id].alive) continue;
      const lg = ORDER.filter(k => canUseTeam(game, id, k));
      const tg = teamTargets(game, id);
      actions[id] = { target: tg[Math.floor(Math.random() * tg.length)], move: lg[Math.floor(Math.random() * lg.length)] };
    }
    const res = applyTeamRound(game, actions);
    game = res.next;
    for (const u of Object.values(game.units)) assert.ok(u.qi >= -3 && u.qi <= CAP);
    assert.ok(['A', 'B', 'draw', null].includes(game.winner));
  }
});

test('team: 双方都出小盾不产生攒气，动作保留为小盾', () => {
  const game = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 1 }, B1: { qi: 1 } });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'smallShield' }, B1: { target: 'A1', move: 'smallShield' } });
  assert.equal(res.events.filter(e => e.type === 'charge').length, 0);
  assert.equal(res.events.some(e => e.type === 'invalidMove'), false);
  assert.equal(res.events.length, 0);
  assert.equal(res.next.units.A1.qi, 1);
  assert.equal(res.next.units.B1.qi, 1);
  assert.equal(res.actions.A1.move, 'smallShield');
  assert.equal(res.actions.B1.move, 'smallShield');
});

test('team: 小盾被禁时提交小盾仍按攒气结算，但会返回 invalidMove 标记', () => {
  const game = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 0, ban: 3 }, B1: { qi: 0 } });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'smallShield' }, B1: { target: 'A1', move: 'smallShield' } });
  assert.equal(res.actions.A1.move, 'charge');
  assert.equal(res.actions.B1.move, 'smallShield');
  assert.equal(res.invalid.A1, 'smallShield');
  assert.equal(res.events.filter(e => e.type === 'invalidMove' && e.by === 'A1' && e.tried === 'smallShield').length, 1);
  assert.equal(res.next.units.A1.qi, 1);
  assert.equal(res.next.units.B1.qi, 0);
});

test('team: 不同招对撞胜者只结算对撞，不再追加普通命中事件与重复死亡', () => {
  const game = g({ A: ['A1'], B: ['B1'] }, { A1: { qi: 3 }, B1: { qi: 1 } });
  const res = applyTeamRound(game, { A1: { target: 'B1', move: 'gun' }, B1: { target: 'A1', move: 'smallWave' } });
  assert.equal(res.next.units.B1.alive, false);
  assert.equal(res.next.units.A1.alive, true);
  assert.equal(res.events.filter(e => e.type === 'powerClash').length, 1);
  assert.equal(res.events.filter(e => e.type === 'hit').length, 0);
  assert.equal(res.events.filter(e => e.type === 'death' && e.unit === 'B1').length, 1);
});
