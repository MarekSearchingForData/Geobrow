import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../scripts/simulate.mjs';
import { createWorld, tick, act, check, decide, save, load, opinion, allied, atWar, ranking } from '../src/engine/index.js';

const data = await loadData();
const run = (world, months) => {
  for (let i = 0; i < months; i++) {
    while (world.pending.length) decide(world, 0, 0);
    if (!tick(world)) break;
  }
  return world;
};

test('the starting world reflects the seed', () => {
  const w = createWorld(data, { seed: 1 });
  assert.ok(w.ids.length > 150);
  assert.ok(allied(w, 'USA', 'POL'), 'NATO members are allied');
  assert.ok(atWar(w, 'RUS', 'UKR'));
  assert.ok(opinion(w, 'USA', 'CAN') > 30);
  assert.ok(opinion(w, 'CHN', 'TWN') < -40);
  assert.equal(ranking(w)[0].id, 'USA');
});

test('same seed gives the same history; different seeds diverge', () => {
  const a = run(createWorld(data, { seed: 7 }), 36);
  const b = run(createWorld(data, { seed: 7 }), 36);
  const c = run(createWorld(data, { seed: 8 }), 36);
  assert.equal(save(a), save(b));
  assert.notEqual(save(a), save(c));
});

test('twenty years stay finite and bounded', () => {
  const w = run(createWorld(data, { seed: 3 }), 240);
  for (const id of w.ids) {
    const c = w.C[id];
    for (const k of ['gdp', 'pop', 'growth', 'stability', 'debt', 'inflation', 'forces', 'tech', 'influence']) assert.ok(Number.isFinite(c[k]), `${id}.${k} = ${c[k]}`);
    assert.ok(c.stability >= 0 && c.stability <= 100);
    assert.ok(c.gdp > 0 && c.pop > 0);
  }
  const world = w.ids.reduce((s, id) => s + w.C[id].gdp, 0) / w.ids.reduce((s, id) => s + w.C[id].gdp0, 0);
  assert.ok(world > 1.2 && world < 3.5, `world GDP multiple after 20 years: ${world.toFixed(2)}`);
});

test('a save resumes exactly where it left off', () => {
  const a = run(createWorld(data, { seed: 5, player: 'BRA' }), 12);
  const b = load(save(a), data.geo);
  run(a, 12);
  run(b, 12);
  assert.equal(save(a), save(b));
});

test('player actions change the world and cost influence', () => {
  const w = createWorld(data, { seed: 2, player: 'FRA' });
  w.C.FRA.influence = 200;
  const before = opinion(w, 'FRA', 'IND');
  assert.ok(act(w, 'FRA', { type: 'improve', target: 'IND' }).ok);
  assert.ok(opinion(w, 'FRA', 'IND') > before);
  assert.ok(w.C.FRA.influence < 200);
  assert.equal(check(w, 'FRA', { type: 'war', target: 'DEU' }).ok, false, 'cannot attack an ally');
  assert.ok(act(w, 'FRA', { type: 'sanction', target: 'PRK', sev: 3 }).ok);
  assert.equal(w.sanctions['FRA>PRK'].sev, 3);
  assert.ok(act(w, 'FRA', { type: 'war', target: 'LBY', goal: 'regime' }).ok);
  assert.ok(atWar(w, 'FRA', 'LBY'));
  w.C.FRA.influence = 0;
  assert.equal(act(w, 'FRA', { type: 'denounce', target: 'CHN' }).ok, false);
});

test('attacking a treaty ally calls the player to arms', () => {
  const w = createWorld(data, { seed: 2, player: 'POL' });
  w.C.RUS.influence = 100;
  w.wars = w.wars.filter((x) => !x.attackers.includes('RUS'));
  act(w, 'RUS', { type: 'war', target: 'EST', goal: 'subjugate' });
  const i = w.pending.findIndex((p) => p.type === 'call_to_arms');
  assert.ok(i >= 0);
  decide(w, i, 0);
  assert.ok(atWar(w, 'POL', 'RUS'));
});

test('a language-model plan is applied through the normal rules and bad input is ignored', async () => {
  const { applyDeskReply, deskRoster, deskPrompt } = await import('../src/engine/index.js');
  const w = createWorld(data, { seed: 4, player: 'FRA' });
  const desks = deskRoster(w);
  assert.ok(desks.every((d) => !d.ids.includes('FRA')), 'the player is never on a desk');
  const desk = desks.find((d) => d.ids.includes('CHN'));
  assert.ok(deskPrompt(w, desk).includes('"id":"CHN"'));
  w.C.CHN.influence = 100;
  const before = opinion(w, 'CHN', 'BRA');
  const mil = w.C.CHN.budget.mil;
  const n = applyDeskReply(w, desk, {
    plans: [
      { id: 'CHN', stance: '  We seek   partners, not blocs. <b>x</b> '.padEnd(400, '!'), posture: 'hawkish', budget: { mil: 9, social: 'x' }, court: ['BRA', 'NOPE', 42], pressure: ['JPN'],
        moves: [{ type: 'improve', target: 'BRA' }, { type: 'war', target: 'USA' }, { type: 'nuke_everyone', target: 'USA' }, { type: 'aid', target: 'ZZZ' }] },
      { id: 'USA', posture: 'hawkish', moves: [{ type: 'war', target: 'CHN' }] },
      'garbage',
    ],
  });
  assert.equal(n, 1, 'only governments on this desk are accepted');
  assert.ok(opinion(w, 'CHN', 'BRA') > before);
  assert.ok(Math.abs(w.C.CHN.budget.mil - (mil + 1)) < 1e-9, 'budget changes are clamped to one point');
  assert.deepEqual(w.C.CHN.focus.court, ['BRA']);
  assert.ok(w.C.CHN.aggression > w.C.CHN.aggr0);
  assert.ok(w.log.at(-1).text.length < 230);
  for (const id of w.ids) assert.ok(Number.isFinite(w.C[id].budget.social));
});
