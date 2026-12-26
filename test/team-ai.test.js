import test from 'node:test';
import assert from 'node:assert/strict';
import { newTeamGame, canUseTeam, teamTargets, applyTeamRound, ORDER } from '../public/rules.js';
import { planTeamRound } from '../public/team-ai.js';

const seeded = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
test('team-ai: 6v6 规划全部合法，耗时可控', () => {
  const ids = n => Array.from({ length: n }, (_, i) => 'X' + (i + 1));
  const game = newTeamGame({ A: ids(6), B: ids(6) });
  for (const id of Object.keys(game.units)) game.units[id].qi = 2;
  const t0 = performance.now();
  const plan = planTeamRound(game, 'A', { rng: seeded(7) });
  const dt = performance.now() - t0;
  assert.ok(dt < 200, 'plan took ' + dt + 'ms');
  assert.equal(Object.keys(plan.moves).length, 6);
  for (const id of game.sides.A) {
    assert.ok(canUseTeam(game, id, plan.moves[id]), id + ' ' + plan.moves[id]);
    assert.ok(teamTargets(game, id).includes(plan.targets[id]));
  }
});
test('team-ai: 敌方爱攒气 → 有人偷；敌方常偷 → 有人剁', () => {
  const game = newTeamGame({ A: ['A1','A2'], B: ['B1','B2'] });
  // 低气无法攻击时也能协同：一个偷攒气者，一个剁偷气者
  for (const id of Object.keys(game.units)) game.units[id].qi = 0;
  const hist = { B1: ['charge','charge','charge','charge'], B2: ['steal','steal','steal','steal'] };
  const plan = planTeamRound(game, 'A', { hist, rng: seeded(3) });
  assert.ok(Object.values(plan.moves).includes('steal'), JSON.stringify(plan.moves));
  assert.ok(Object.values(plan.moves).includes('chop'), JSON.stringify(plan.moves));
});
test('team-ai: 集火时不会浪费超过需要的攻击（最多 2 人打同一目标）', () => {
  const game = newTeamGame({ A: ['A1','A2','A3','A4'], B: ['B1','B2'] });
  for (const id of ['A1','A2','A3','A4']) game.units[id].qi = 2;
  game.units.B1.qi = 0; game.units.B2.qi = 2;
  const plan = planTeamRound(game, 'A', { hist: { B1: ['charge'], B2: ['charge'] }, rng: seeded(11) });
  const counts = {};
  for (const id of game.sides.A) if (['smallWave','bigWave','gun'].includes(plan.moves[id])) counts[plan.targets[id]] = (counts[plan.targets[id]] || 0) + 1;
  assert.ok(Object.values(counts).every(n => n <= 2), JSON.stringify(counts));
  assert.ok(Object.values(plan.moves).some(m => ['smallWave','bigWave','gun'].includes(m)));
});
test('team-ai: 预判敌方小波并集火时，无气队友会用小盾防具', () => {
  const game = newTeamGame({ A: ['A1','A2'], B: ['B1'] });
  game.units.A1.qi = 0; game.units.A2.qi = 0; game.units.B1.qi = 1;
  const plan = planTeamRound(game, 'A', {
    hist: { B1: ['smallWave','smallWave','smallWave','smallWave'] },
    targetHist: { B1: ['A1','A1','A1','A1'] },
    rng: seeded(5),
  });
  assert.ok(Object.values(plan.moves).some(m => m === 'smallShield' || m === 'fence'), JSON.stringify(plan.moves));
  assert.equal(plan.targets.A1, 'B1');
});
test('team-ai vs 随机：搓团 AI 明显更强且全程不抛错', () => {
  let wins = 0, draws = 0, games = 0;
  const rng = seeded(99);
  for (let n = 0; n < 6; n++) {
    let game = newTeamGame({ A: ['A1','A2','A3'], B: ['B1','B2','B3'] });
    while (!game.over) {
      const pa = planTeamRound(game, 'A', { rng, hist: {}, targetHist: {} });
      const actions = {};
      for (const id of ['A1','A2','A3']) {
        if (!game.units[id].alive) continue;
        actions[id] = { target: pa.targets[id] || teamTargets(game, id)[0], move: pa.moves[id] || 'charge' };
      }
      for (const id of ['B1','B2','B3']) {
        if (!game.units[id].alive) continue;
        const lg = ORDER.filter(k => canUseTeam(game, id, k));
        const tg = teamTargets(game, id);
        actions[id] = { target: tg[Math.floor(rng() * tg.length)], move: lg[Math.floor(rng() * lg.length)] };
      }
      const res = applyTeamRound(game, actions);
      assert.ok(res.next.round <= 400);
      game = res.next;
      if (res.winner === 'A') wins++;
      else if (res.winner === 'draw') draws++;
      if (game.over) games++;
    }
  }
  assert.ok(wins >= 4, 'AI wins ' + wins + '/6');
  assert.equal(games, 6);
  console.log('team AI vs random: wins=' + wins + ' draws=' + draws);
});
test('team-ai 镜像：不会反复同招小波对撞清零，对局正常结束', () => {
  let clashes = 0, unfinished = 0;
  for (let n = 0; n < 30; n++) {
    const rng = seeded(700 + n);
    let game = newTeamGame({ A: ['A1','A2','A3'], B: ['B1','B2','B3'] });
    let hist = {}, targetHist = {}, guard = 0;
    while (!game.over && guard < 400) {
      const pa = planTeamRound(game, 'A', { rng, hist, targetHist });
      const pb = planTeamRound(game, 'B', { rng, hist, targetHist });
      const actions = {};
      for (const id of ['A1','A2','A3']) if (game.units[id].alive) actions[id] = { target: pa.targets[id] || teamTargets(game, id)[0], move: pa.moves[id] || 'charge' };
      for (const id of ['B1','B2','B3']) if (game.units[id].alive) actions[id] = { target: pb.targets[id] || teamTargets(game, id)[0], move: pb.moves[id] || 'charge' };
      for (const id of Object.keys(actions)) { (hist[id] = hist[id] || []).push(actions[id].move); (targetHist[id] = targetHist[id] || []).push(actions[id].target); }
      const res = applyTeamRound(game, actions);
      for (const e of res.events) if (e.type === 'teamClash') clashes++;
      game = res.next; guard++;
    }
    if (!game.over) unfinished++;
  }
  console.log('mirror: clashes=' + clashes + ' unfinished=' + unfinished);
  assert.equal(unfinished, 0, '有镜像对局在 400 回合内未结束');
  assert.ok(clashes <= 24, '同招对撞过多: ' + clashes);
});