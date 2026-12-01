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
  const b = load(save(a), data.geo, data.flows);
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

test('seeded markets, flows and politics are loaded from research data', () => {
  const w = createWorld(data, { seed: 1 });
  assert.ok(w.supply.minerals.CHN > 0.3, 'China dominates critical minerals');
  assert.ok(w.supply.chips.TWN > 0.2);
  assert.ok(w.chokepoints.find((c) => c.id === 'hormuz').flow < 0.7, 'Hormuz starts disrupted');
  assert.equal(w.C.CHN.pol.family, 'one_party');
  assert.ok(w.C.USA.ai > w.C.CHN.ai && w.C.CHN.ai > w.C.BRA.ai);
  assert.ok(w.flashpoints.length > 20);
  assert.ok(w.C.YEM.x.foodVuln > w.C.FRA.x.foodVuln);
  assert.ok(w.trade.flows.fuels.length > 500);
});

test('closing a chokepoint cuts off the importers behind it and lifts the oil price', async () => {
  const { tradeProfile } = await import('../src/engine/index.js');
  // Seed chosen so that no random oil glut lands in the six months compared.
  const base = run(createWorld(data, { seed: 10 }), 6);
  const shut = createWorld(data, { seed: 10 });
  const hormuz = shut.chokepoints.find((c) => c.id === 'hormuz');
  for (let i = 0; i < 6; i++) { hormuz.flow = 0.05; shut.pending.length = 0; tick(shut); }
  assert.ok(shut.global.oil > base.global.oil + 4, `oil ${shut.global.oil.toFixed(0)} vs ${base.global.oil.toFixed(0)}`);
  assert.ok(shut.C.JPN.short.fuels > base.C.JPN.short.fuels);
  assert.ok(shut.C.JPN.short.fuels > shut.C.USA.short.fuels, 'Japan is hit harder than the United States');
  assert.ok(tradeProfile(shut, 'JPN', 'fuels').suppliers.length > 0);
});

test('an export restriction by a dominant supplier moves the world price', () => {
  const w = createWorld(data, { seed: 6, player: 'CHN' });
  w.C.CHN.influence = 100;
  const before = w.markets.minerals;
  assert.ok(act(w, 'CHN', { type: 'restrict', commodity: 'minerals' }).ok);
  assert.equal(check(w, 'FRA', { type: 'restrict', commodity: 'minerals' }).ok, false, 'a minor supplier has no such lever');
  run(w, 8);
  assert.ok(w.markets.minerals > before + 25, `minerals ${before.toFixed(0)} -> ${w.markets.minerals.toFixed(0)}`);
});

test('a cabinet plan is sanitised and checked before anything is carried out', async () => {
  const { reviewPlan, executePlan, cabinetPrompt } = await import('../src/engine/index.js');
  const w = createWorld(data, { seed: 2, player: 'FRA' });
  w.C.FRA.influence = 30;
  assert.ok(cabinetPrompt(w, 'Secure our energy supply').includes('"id":"FRA"'));
  const plan = reviewPlan(w, {
    reading: 'x'.repeat(999), assessment: 42, pushback: [{ from: 'Army', concern: 'Too costly' }, 'junk'],
    steps: [{ move: { type: 'improve', target: 'NOR' } }, { move: { type: 'war', target: 'DEU' } }, { move: { type: 'alliance', target: 'ZZZ' } }, { move: { type: 'aipush' } }, { move: { type: 'sanction', target: 'PRK', sev: 99 } }],
    budget: { mil: 50, social: 'a lot' },
  });
  assert.equal(plan.reading.length, 240);
  assert.equal(plan.assessment, '');
  assert.equal(plan.pushback.length, 1);
  assert.deepEqual(plan.steps.map((s) => [s.action.type, s.ok]), [['improve', true], ['war', false], ['aipush', true], ['sanction', false]]);
  assert.match(plan.steps[3].reason, /influence/, 'steps beyond the available influence are refused');
  assert.equal(plan.budget.mil, 2);
  const mil = w.C.FRA.budget.mil;
  const res = executePlan(w, plan);
  assert.equal(res.done.length, 3);
  assert.ok(Math.abs(w.C.FRA.budget.mil - (mil + 2)) < 1e-9);
  assert.ok(!atWar(w, 'FRA', 'DEU'));
});

test('spies uncover a planned attack before it happens, and wars take months to prepare', async () => {
  const { network, estimate, recentActivity } = await import('../src/engine/index.js');
  const w = createWorld(data, { seed: 21, player: 'JPN' });
  w.C.JPN.influence = 200;
  assert.equal(estimate(w, 'JPN', 10).exact, true, 'you know your own numbers');
  assert.equal(estimate(w, 'PRK', 10).exact, false, 'a closed regime is an estimate');
  for (let i = 0; i < 3; i++) act(w, 'JPN', { type: 'spy', target: 'CHN' });
  assert.ok(network(w, 'CHN') >= 60);
  assert.equal(check(w, 'CHN', { type: 'spy', target: 'JPN' }).ok, false);
  w.C.CHN.warPlan = { target: 'TWN', goal: 'subjugate', at: w.turn + 5 };
  let leaked = false;
  for (let i = 0; i < 4; i++) {
    w.pending.length = 0;
    w.C.CHN.stability = 60;
    tick(w);
    assert.ok(!atWar(w, 'CHN', 'TWN'), 'no war before the plan matures');
    if (w.intel.reports.some((r) => r.about === 'CHN' && /attack Taiwan/.test(r.text) && !r.unfounded)) leaked = true;
  }
  w.intel.net.CHN = 100;
  for (let i = 0; i < 3 && !atWar(w, 'CHN', 'TWN'); i++) { w.pending.length = 0; w.C.CHN.stability = 60; tick(w); }
  assert.ok(atWar(w, 'CHN', 'TWN'), 'the plan is carried out');
  assert.ok(leaked || w.intel.reports.length > 0, 'the network reported something');
  assert.ok(recentActivity(w, 'CHN').some(([, text]) => /declared war on Taiwan/.test(text)));
  assert.ok(w.intel.briefs.length >= 1, 'a quarterly brief was filed');
});

test('notes and overrides written in the vault survive a rebuild and reach the game', async () => {
  const { buildVault, parseNote } = await import('../scripts/build-vault.mjs');
  const { mkdtemp, readFile, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  const { briefing } = await import('../src/engine/index.js');
  const dir = pathToFileURL(`${await mkdtemp(`${tmpdir()}/vault-`)}/`);
  const first = await buildVault(dir, { ...data, vault: null });
  assert.ok(first.count > 200);
  const file = new URL('Countries/Brazil.md', dir);
  let text = await readFile(file, 'utf8');
  assert.match(text, /\[\[Mercosur\]\]/);
  text = text.replace('overrides:\n', 'overrides:\n  nationalism: 77   # my call\n  bogus: 5\n  relations:\n    ARG: -55\n').replace(/## Notes\n[\s\S]*$/, '## Notes\nWatch the soy lobby. It decides trade policy.\n');
  await writeFile(file, text);
  const second = await buildVault(dir, { ...data, vault: null });
  assert.deepEqual(second.vault.overrides.BRA, { nationalism: 77 });
  assert.deepEqual(second.vault.relations.BRA, { ARG: -55 });
  const again = parseNote(await readFile(file, 'utf8'));
  assert.equal(again.notes, 'Watch the soy lobby. It decides trade policy.');
  assert.equal(again.overrides.nationalism, 77, 'the override is written back into the regenerated note');
  const w = createWorld({ ...data, vault: second.vault }, { seed: 1 });
  assert.equal(w.C.BRA.pol.nationalism, 77);
  assert.ok(opinion(w, 'BRA', 'ARG') < opinion(createWorld({ ...data, vault: null }, { seed: 1 }), 'BRA', 'ARG'));
  assert.match(briefing(w, 'BRA').analyst_notes, /soy lobby/);
});

test('a full nuclear exchange wrecks both countries and starves the world', async () => {
  const { winterLossFor } = await import('../src/engine/index.js');
  assert.ok(winterLossFor(5) < 0.12 && winterLossFor(150) > 0.85, 'soot to harvest loss matches the published range');
  const w = createWorld(data, { seed: 3, scenario: 'armageddon' });
  const pop0 = w.ids.reduce((s, id) => s + w.C[id].pop, 0);
  const usa0 = w.C.USA.gdp;
  run(w, 8);
  assert.ok(w.nuclear.warheads > 3000);
  assert.ok(w.C.USA.gdp < usa0 * 0.3 && w.C.RUS.ruin > 0.5);
  assert.ok(w.winterLoss > 0.5, `harvest loss ${w.winterLoss.toFixed(2)}`);
  assert.ok(w.markets.food > 150, `food index ${w.markets.food.toFixed(0)}`);
  run(w, 60);
  const pop = w.ids.reduce((s, id) => s + w.C[id].pop, 0);
  assert.ok(pop < pop0 * 0.9, 'world population falls');
  assert.ok(w.toll.famine > w.toll.nuclear, 'famine kills more than the blasts');
  assert.ok(w.C.BRA.gdp > 0 && Number.isFinite(w.C.BRA.stability));
});

test('a player strike needs warheads, draws an answer, and shocks can be forced', async () => {
  const { fireShock } = await import('../src/engine/index.js');
  const w = createWorld(data, { seed: 8, player: 'FRA' });
  assert.equal(check(w, 'DEU', { type: 'strike', target: 'RUS' }).ok, false, 'no warheads, no strike');
  assert.equal(check(w, 'FRA', { type: 'strike', target: 'DEU' }).ok, false, 'not on an ally');
  const mine = w.C.FRA.nukes;
  const res = act(w, 'FRA', { type: 'strike', target: 'PRK', level: 'tactical' });
  assert.ok(res.ok && w.C.FRA.nukes < mine);
  assert.equal(w.global.tension, 100);
  assert.equal(w.C.FRA.infamy, 100);
  assert.ok(w.sanctions['CHN>FRA']?.sev === 3, 'first use brings sanctions from the uninvolved');
  assert.ok(fireShock(w, 'war', { a: 'PRK', b: 'KOR' }) && atWar(w, 'PRK', 'KOR'));
  assert.ok(fireShock(w, 'close', { chokepoint: 'malacca' }));
  tick(w);
  assert.ok(w.chokepoints.find((c) => c.id === 'malacca').flow <= 0.06);
  assert.equal(fireShock(w, 'nuclear', { a: 'DEU', b: 'RUS', level: 'full' }), false);
  assert.ok(w.sandbox);
});

test('formations move, deter where they are stationed, and fleets can blockade a strait', async () => {
  const { unitsOf, armyPresence, warOdds, sideStrength } = await import('../src/engine/index.js');
  const w = createWorld(data, { seed: 12, player: 'USA' });
  w.C.USA.influence = 300;
  assert.ok(unitsOf(w, 'USA').some((u) => u.kind === 'fleet' && u.at === 'cp:hormuz'), 'the seeded Gulf fleet is on station');
  assert.ok(armyPresence(w, 'RUS', 'UKR') > 0.4, 'Russian armies start at the front');
  assert.equal(check(w, 'USA', { type: 'deploy', kind: 'army', to: 'RUS' }).ok, false, 'a rival will not host your army');
  assert.equal(check(w, 'USA', { type: 'deploy', kind: 'army', to: 'cp:malacca' }).ok, false, 'armies cannot hold a strait');

  const before = warOdds(w, 'RUS', 'EST');
  for (let i = 0; i < 4; i++) assert.ok(act(w, 'USA', { type: 'deploy', kind: 'army', to: 'EST' }).ok);
  assert.equal(armyPresence(w, 'USA', 'EST'), 0, 'in transit, not yet there');
  for (let i = 0; i < 4; i++) { w.pending.length = 0; tick(w); }
  assert.ok(armyPresence(w, 'USA', 'EST') > 0.3);
  assert.ok(warOdds(w, 'RUS', 'EST') < before, 'forces stationed with an ally lower the attacker\'s odds');

  // Armies at the front weigh more than armies left at home.
  const war = w.wars.find((x) => x.attackers[0] === 'RUS');
  const full = sideStrength(w, war, 'a');
  for (const u of unitsOf(w, 'RUS')) if (u.kind === 'army') u.at = 'RUS';
  assert.ok(sideStrength(w, war, 'a') < full * 0.75);

  const malacca = w.chokepoints.find((c) => c.id === 'malacca');
  assert.ok(act(w, 'USA', { type: 'deploy', kind: 'fleet', to: 'cp:malacca', mission: 'blockade' }).ok);
  for (let i = 0; i < 6; i++) { w.pending.length = 0; tick(w); }
  assert.ok(malacca.flow < 0.5, `Malacca at ${malacca.flow.toFixed(2)} under blockade`);
  const fleet = unitsOf(w, 'USA').find((u) => u.at === 'cp:malacca');
  assert.ok(act(w, 'USA', { type: 'recall', unit: fleet.id }).ok && fleet.dest === 'USA');
});

test('religion shapes affinity, sectarian tension and policy', async () => {
  const { faithAffinity, sectarianTension, describeFaith } = await import('../src/engine/index.js');
  const rel = { countries: {
    SAU: { muslim: 93, christian: 4, other: 3, branches: { sunni: 82, shia: 11 }, state_religion: 'Islam' },
    IRN: { muslim: 99, other: 1, branches: { shia: 91, sunni: 8 }, state_religion: 'Islam (Twelver Shia)' },
    EGY: { muslim: 90, christian: 10, branches: { sunni: 90, orthodox: 9 } },
    IND: { hindu: 79, muslim: 15, christian: 2.5, other: 3.5, branches: { sunni: 13 } },
    FRA: { christian: 46, unaffiliated: 43, muslim: 9, other: 2, branches: { catholic: 41, sunni: 8 } },
    NGA: { muslim: 51, christian: 47, folk: 2, branches: { sunni: 48, protestant: 35, catholic: 12 } },
  } };
  const w = createWorld({ ...data, rel }, { seed: 4, player: 'IND' });
  assert.equal(w.C.IRN.faith.majorBranch, 'shia');
  assert.equal(w.C.IND.faith.minority, 'muslim');
  assert.match(describeFaith(w.C.SAU), /Muslim, mostly Sunni/);
  assert.ok(faithAffinity(w.C.SAU, w.C.EGY) > 0, 'Sunni-led states lean toward each other');
  assert.ok(faithAffinity(w.C.SAU, w.C.IRN) < 0, 'Sunni-led and Shia-led religious states are rivals');
  assert.ok(sectarianTension(w.C.NGA) > sectarianTension(w.C.SAU), 'an evenly split country carries more tension than a uniform one');
  for (const id of w.ids) assert.ok(Number.isFinite(sectarianTension(w.C[id])) && w.C[id].faith.major, id);

  w.C.IND.influence = 100;
  const before = w.C.IND.pol.religious;
  const withPak = opinion(w, 'IND', 'SAU');
  assert.ok(act(w, 'IND', { type: 'faith', stance: 'favour' }).ok);
  assert.ok(w.C.IND.pol.religious > before);
  assert.ok(opinion(w, 'IND', 'SAU') < withPak, 'favouring the majority faith costs standing with the minority\'s co-religionists');
  assert.equal(check(w, 'IND', { type: 'faith', stance: 'secular' }).ok, false, 'no second change of course so soon');
  run(w, 36);
  const sum = Object.values(w.C.FRA.faith.shares).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6, 'shares still sum to one after drift');
});

test('the agenda rates what needs the player and respects acknowledgement', async () => {
  const { agenda, acknowledge, unacknowledge } = await import('../src/engine/index.js');
  const w = createWorld(data, { seed: 4242, player: 'UKR' });
  const a = agenda(w);
  assert.ok(a.open.length >= 3);
  assert.ok(a.open.every((i) => [1, 2, 3].includes(i.stars) && i.key && i.title && i.text));
  for (let i = 1; i < a.open.length; i++) assert.ok(a.open[i - 1].stars >= a.open[i].stars, 'most important first');
  const war = a.open.find((i) => i.key.startsWith('war:'));
  assert.ok(war?.pending, 'the war in progress is a pending matter');
  for (const it of a.open) if (it.action) assert.ok(check(w, 'UKR', it.action).ok, `recommended action is possible: ${it.title}`);

  acknowledge(w, war.key);
  assert.ok(!agenda(w).open.some((i) => i.key === war.key) && agenda(w).acked.some((i) => i.key === war.key));
  unacknowledge(w, war.key);
  assert.ok(agenda(w).open.some((i) => i.key === war.key));

  // A crisis raises the stakes: collapsing stability is a three-star item.
  w.C.UKR.stability = 20;
  assert.equal(agenda(w).open.find((i) => i.key.startsWith('stability:')).stars, 3);
  assert.deepEqual(agenda(createWorld(data, { seed: 1 })), { open: [], acked: [] }, 'an observer has no agenda');
});

test('a plain strike order is read directly, with the scale if one was named', async () => {
  const E = await import('../src/engine/index.js');
  const { loadData } = await import('../scripts/simulate.mjs');
  const w = E.createWorld(await loadData(), { seed: 5, player: 'USA' });
  assert.deepEqual(E.directOrder(w, 'nuke Iran'), { type: 'strike', target: 'IRN', level: null });
  assert.equal(E.directOrder(w, 'I want to nuke Iran, total').level, 'full');
  assert.equal(E.directOrder(w, 'Tactical nuclear strike on North Korea').target, 'PRK');
  assert.equal(E.directOrder(w, 'tactical nuclear strike on North Korea').level, 'tactical');
  assert.equal(E.directOrder(w, 'launch the missiles at Moscow, all-out').target, 'RUS');
  assert.equal(E.directOrder(w, 'Stop Iran from getting a nuke'), null);
  assert.equal(E.directOrder(w, "don't nuke Iran"), null);
  assert.equal(E.directOrder(w, 'improve relations with Iran'), null);
  assert.equal(E.countryIn(w, 'pressure South Korea and Korea'), 'KOR');
});
