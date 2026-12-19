import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyRoundEvents, emptyEventState } from '../public/events.js';

const st = (p = {}, a = {}, round = 1, events = emptyEventState()) => ({ round, p: { qi: 0, ban: 0, defBan: 0, ...p }, a: { qi: 0, ban: 0, defBan: 0, ...a }, over: false, winner: null, events });
const seqRand = vals => { let i = 0; return () => vals[Math.min(i++, vals.length - 1)]; };

test('旧罗田：玩家正常获胜 5% 触发，双方各 50% 判负', () => {
  // 不触发
  const miss = applyRoundEvents(st({ qi: 3 }), { coreOver: true, coreWinner: 'p', rand: () => 0.99 });
  assert.equal(miss.winner, 'p'); assert.equal(miss.events.length, 0); assert.equal(miss.popups.length, 0);
  // 触发，玩家判负
  const lose = applyRoundEvents(st({ qi: 3 }), { coreOver: true, coreWinner: 'p', rand: seqRand([0.01, 0.1]) });
  assert.equal(lose.over, true); assert.equal(lose.winner, 'a');
  assert.equal(lose.events[0].type, 'luotian'); assert.equal(lose.events[0].loser, 'p');
  assert.equal(lose.popups[0].title, '不好，被罗田拍照了'); assert.equal(lose.popups[0].slogan, '再搓手打断');
  // 触发，AI 判负
  const aiLose = applyRoundEvents(st({ qi: 3 }), { coreOver: true, coreWinner: 'p', rand: seqRand([0.01, 0.9]) });
  assert.equal(aiLose.winner, 'p'); assert.equal(aiLose.events[0].loser, 'a');
  assert.equal(aiLose.popups[0].slogan, '');
  // 正常平局或玩家失败不触发旧罗田
  const draw = applyRoundEvents(st({ qi: 3 }), { coreOver: true, coreWinner: 'draw', rand: () => 0 });
  assert.equal(draw.winner, 'draw'); assert.equal(draw.events.length, 0);
  const loseCore = applyRoundEvents(st({ qi: 3 }), { coreOver: true, coreWinner: 'a', rand: () => 0 });
  assert.equal(loseCore.winner, 'a'); assert.equal(loseCore.events.length, 0);
});

test('新罗田：气差 >= 3 才判定，20% 触发，双方各 50% 判负', () => {
  const missDiff = applyRoundEvents(st({ qi: 2 }, { qi: 0 }), { coreOver: false, coreWinner: null, rand: () => 0 });
  assert.equal(missDiff.over, false); assert.equal(missDiff.events.length, 0);
  const missRoll = applyRoundEvents(st({ qi: 3 }, { qi: 0 }), { coreOver: false, coreWinner: null, rand: () => 0.99 });
  assert.equal(missRoll.over, false);
  const lose = applyRoundEvents(st({ qi: 4 }, { qi: 1 }), { coreOver: false, coreWinner: null, rand: seqRand([0.1, 0.2]) });
  assert.equal(lose.over, true); assert.equal(lose.winner, 'a');
  assert.equal(lose.events[0].type, 'luotian'); assert.equal(lose.events[0].mode, 'lead'); assert.equal(lose.events[0].loser, 'p');
  assert.equal(lose.popups[0].slogan, '再搓手打断');
  const aiLose = applyRoundEvents(st({ qi: 4 }, { qi: 1 }), { coreOver: false, coreWinner: null, rand: seqRand([0.1, 0.8]) });
  assert.equal(aiLose.winner, 'p'); assert.equal(aiLose.events[0].loser, 'a'); assert.equal(aiLose.popups[0].slogan, '');
});

test('杨姐：0 气且 AI>=3 气 7% 触发，+3 气，3 回合未胜变 -3', () => {
  const noCond = applyRoundEvents(st({ qi: 0 }, { qi: 2 }), { coreOver: false, coreWinner: null, rand: () => 0 });
  assert.equal(noCond.events.length, 0);
  const noCond2 = applyRoundEvents(st({ qi: 1 }, { qi: 3 }), { coreOver: false, coreWinner: null, rand: () => 0 });
  assert.equal(noCond2.events.length, 0);
  const missRoll = applyRoundEvents(st({ qi: 0 }, { qi: 3 }), { coreOver: false, coreWinner: null, rand: () => 0.99 });
  assert.equal(missRoll.events.length, 0);
  const hit = applyRoundEvents(st({ qi: 0 }, { qi: 3 }), { coreOver: false, coreWinner: null, rand: () => 0 });
  assert.equal(hit.events[0].type, 'yang'); assert.equal(hit.state.p.qi, 3);
  assert.equal(hit.state.events.yangLeft, 3); assert.equal(hit.state.events.ghLeft, 5); assert.equal(hit.state.events.chain, true);
  assert.equal(hit.popups[0].title, '临危之际，你用10元买了一碗火鸡面');
  // 3 个完成回合后到期
  let r = hit;
  r = applyRoundEvents(r.state, { coreOver: false, coreWinner: null, rand: () => 0.99 });
  assert.equal(r.state.events.yangLeft, 2); assert.equal(r.state.p.qi, 3);
  r = applyRoundEvents(r.state, { coreOver: false, coreWinner: null, rand: () => 0.99 });
  assert.equal(r.state.events.yangLeft, 1); assert.equal(r.state.p.qi, 3);
  r = applyRoundEvents(r.state, { coreOver: false, coreWinner: null, rand: () => 0.99 });
  assert.equal(r.state.events.yangLeft, 0); assert.equal(r.state.p.qi, -3); assert.equal(r.events[0].type, 'yangExpire');
});

test('国洪：杨姐后 5 回合内每回合 5%，触发后接下来 2 回合禁用防具', () => {
  // 先进入杨姐事件，下一回合为 gh 第 1 次判定
  const yang = applyRoundEvents(st({ qi: 0 }, { qi: 3 }), { coreOver: false, coreWinner: null, rand: () => 0 });
  // 第 1 回合不中
  let r = applyRoundEvents(yang.state, { coreOver: false, coreWinner: null, rand: () => 0.5 });
  assert.equal(r.state.events.ghLeft, 4); assert.equal(r.state.events.yangLeft, 2);
  // 第 2 回合命中（避开 lead 判定，p 现有 3、a 现有 3 差 0）
  r = applyRoundEvents(r.state, { coreOver: false, coreWinner: null, rand: seqRand([0.01]) });
  assert.equal(r.events[0].type, 'guohong'); assert.equal(r.state.events.ghLeft, 0); assert.equal(r.state.events.chain, true);
  assert.equal(r.state.p.defBan, r.state.round + 1);
  assert.equal(r.popups[0].title, '刘国洪缴获了你的杨姐');
  // 5 回合窗口：连续不中，第 5 次后窗口结束且链释放
  const yang2 = applyRoundEvents(st({ qi: 0 }, { qi: 3 }), { coreOver: false, coreWinner: null, rand: () => 0 });
  let q = yang2.state;
  for (let i = 0; i < 5; i++) q = applyRoundEvents(q, { coreOver: false, coreWinner: null, rand: () => 0.5 }).state;
  assert.equal(q.events.ghLeft, 0); assert.equal(q.events.chain, false);
  // 第 6 次不再触发国洪：即使随机 0 也不再消耗该事件（可能触发新杨姐，条件不满足则无事件）
  const after = applyRoundEvents(q, { coreOver: false, coreWinner: null, rand: () => 0 });
  assert.equal(after.events.some(e => e.type === 'guohong'), false);
});

test('独立随机：罗田 20%、杨姐 7% 概率（大样本容差）', () => {
  let lead = 0, yang = 0; const N = 20000;
  for (let i = 0; i < N; i++) {
    if (applyRoundEvents(st({ qi: 3 }, { qi: 0 }), { coreOver: false, coreWinner: null, rand: Math.random }).over) lead++;
    if (applyRoundEvents(st({ qi: 0 }, { qi: 3 }), { coreOver: false, coreWinner: null, rand: Math.random }).events.some(e => e.type === 'yang')) yang++;
  }
  assert.ok(lead / N > 0.17 && lead / N < 0.23, 'lead rate ' + lead / N);
  assert.ok(yang / N > 0.05 && yang / N < 0.09, 'yang rate ' + yang / N);
});