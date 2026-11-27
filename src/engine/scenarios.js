// Worst-case scenarios. A shock is something forced on the world from outside the rules:
// a war that deterrence would normally prevent, a strait shut, a plague. Scenarios are scripts of
// shocks on a timetable; the crisis lab fires single shocks on demand.
import { clamp } from './util.js';
import { log, nameOf, addMod, atWar, recomputeOpinions } from './world.js';
import { declareWar } from './wars.js';
import { nuclearUse } from './doom.js';
import { onCoup } from './politics.js';

export const SHOCKS = {
  war: {
    label: 'Start a war',
    needs: ['a', 'b'],
    run(w, { a, b, goal = 'subjugate' }) {
      if (!w.C[a] || !w.C[b] || a === b || atWar(w, a, b)) return false;
      // A government set on war walks out of any pact that stands in the way.
      for (const al of w.alliances) if (al.defense && al.members.includes(a) && al.members.includes(b)) al.members = al.members.filter((m) => m !== a);
      if (w.C[b].overlord === a) w.C[b].overlord = null;
      w.C[a].warPlan = null;
      recomputeOpinions(w);
      declareWar(w, a, b, goal);
      return true;
    },
  },
  nuclear: {
    label: 'Nuclear strike',
    needs: ['a', 'b', 'level'],
    run(w, { a, b, level = 'limited' }) {
      if (!w.C[a] || !w.C[b] || a === b || w.C[a].nukes <= 0) return false;
      const war = w.wars.find((x) => (x.attackers.includes(a) && x.defenders.includes(b)) || (x.attackers.includes(b) && x.defenders.includes(a)));
      return nuclearUse(w, a, b, level, { war }).ok;
    },
  },
  close: {
    label: 'Close a chokepoint',
    needs: ['chokepoint'],
    run(w, { chokepoint, months = 18 }) {
      const cp = w.chokepoints.find((c) => c.id === chokepoint);
      if (!cp) return false;
      cp.blockedUntil = w.turn + months;
      cp.flow = 0.05;
      log(w, 'global', `${cp.name} is closed to shipping. Tankers and container ships turn back.`, [], true);
      return true;
    },
  },
  pandemic: {
    label: 'Lethal pandemic',
    needs: [],
    run(w, { lethality = 0.012 }) {
      w.global.mods = w.global.mods.filter((m) => m.key !== 'pandemic');
      w.global.mods.push({ key: 'pandemic', growth: -8, stability: -8, until: w.turn + 24 });
      let dead = 0;
      for (const id of w.ids) {
        const c = w.C[id];
        // Poorer health systems and older populations lose more.
        const rate = lethality * (0.6 + (100 - c.govEff) / 100 + c.soc.over65 / 40);
        dead += (c.pop / 1e6) * rate;
        c.pop *= 1 - rate;
      }
      w.toll.disease += dead;
      log(w, 'global', `A pandemic far deadlier than Covid sweeps the world. Health systems collapse; about ${Math.round(dead)} million die in the first waves.`, [], true);
      return true;
    },
  },
  crash: {
    label: 'Global financial collapse',
    needs: [],
    run(w) {
      w.global.mods = w.global.mods.filter((m) => m.key !== 'crash');
      w.global.mods.push({ key: 'crash', growth: -7, stability: -6, until: w.turn + 36 });
      for (const id of w.ids) { w.C[id].debt += 12; w.C[id].gdp *= 0.96; }
      log(w, 'global', 'The world financial system seizes up. Banks fail on every continent and trade finance stops.', [], true);
      return true;
    },
  },
  harvest: {
    label: 'Multiple breadbasket failure',
    needs: [],
    run(w, { loss = 0.35, months = 24 }) {
      w.harvest.push({ ids: [...w.ids], loss, until: w.turn + months, label: 'World' });
      log(w, 'global', `Heat, drought and floods wreck harvests in every major breadbasket at once. World grain output is down about ${Math.round(loss * 100)}%.`, [], true);
      return true;
    },
  },
  coup: {
    label: 'Coup',
    needs: ['a'],
    run(w, { a }) {
      const c = w.C[a];
      if (!c) return false;
      c.democracy = clamp(c.democracy - 30, 2, 98);
      c.stability = 30;
      onCoup(w, c);
      c.aggression = clamp(c.aggression + 0.2, 0, 1);
      recomputeOpinions(w);
      log(w, 'event', `Military officers seize power in ${c.name}. The constitution is suspended.`, [a], true);
      if (a === w.player && !w.over) w.over = { reason: `A coup has removed you from office in ${c.name}.`, turn: w.turn };
      return true;
    },
  },
  collapse: {
    label: 'State collapse',
    needs: ['a'],
    run(w, { a }) {
      const c = w.C[a];
      if (!c) return false;
      c.civilWar = 85;
      c.stability = 8;
      c.pol.family = 'failed_state';
      addMod(w, c, { key: 'collapse', growth: -8, stability: -20 }, 48);
      log(w, 'war', `The government of ${c.name} loses control of the country. Armed factions fight for the capital.`, [a], true);
      if (a === w.player && !w.over) w.over = { reason: `The state has collapsed around you in ${c.name}.`, turn: w.turn };
      return true;
    },
  },
};

// Starting scenarios: `in` is months from the start.
export const SCENARIOS = [
  { id: 'baseline', name: 'The world as it is', text: 'No forced events. Whatever happens comes out of the simulation.', script: [] },
  { id: 'taiwan', name: 'Invasion of Taiwan', text: 'China attacks Taiwan within a year and the strait closes. The chip supply chain breaks; the United States must decide.', script: [{ in: 7, shock: 'war', a: 'CHN', b: 'TWN', goal: 'subjugate' }, { in: 7, shock: 'close', chokepoint: 'taiwan_strait', months: 30 }] },
  { id: 'baltic', name: 'Russia attacks NATO', text: 'Russia invades Estonia. Article 5 is invoked and two nuclear blocs are at war.', script: [{ in: 5, shock: 'war', a: 'RUS', b: 'EST', goal: 'subjugate' }] },
  { id: 'gulf', name: 'The Gulf burns', text: 'Iran strikes Saudi Arabia and the Strait of Hormuz is shut completely for two years.', script: [{ in: 2, shock: 'close', chokepoint: 'hormuz', months: 24 }, { in: 3, shock: 'war', a: 'IRN', b: 'SAU', goal: 'regime' }] },
  { id: 'southasia', name: 'India–Pakistan nuclear war', text: 'A border war goes nuclear: the regional exchange climate scientists have modelled, with famine far beyond the subcontinent.', script: [{ in: 4, shock: 'war', a: 'IND', b: 'PAK', goal: 'reparations' }, { in: 8, shock: 'nuclear', a: 'PAK', b: 'IND', level: 'limited' }] },
  { id: 'korea', name: 'Second Korean War', text: 'North Korea attacks the South. Seoul is in artillery range and Pyongyang has warheads.', script: [{ in: 3, shock: 'war', a: 'PRK', b: 'KOR', goal: 'subjugate' }] },
  { id: 'polycrisis', name: 'Everything fails at once', text: 'A financial collapse, a failed world harvest and a lethal pandemic inside eighteen months.', script: [{ in: 4, shock: 'crash' }, { in: 9, shock: 'harvest', loss: 0.35, months: 24 }, { in: 16, shock: 'pandemic', lethality: 0.012 }] },
  { id: 'armageddon', name: 'Full nuclear exchange', text: 'Russia and the United States empty their arsenals at each other in the first year. What is left afterwards is the scenario.', script: [{ in: 6, shock: 'nuclear', a: 'RUS', b: 'USA', level: 'full' }, { in: 6, shock: 'nuclear', a: 'USA', b: 'RUS', level: 'full' }] },
];

export function applyScenario(world, id) {
  const s = SCENARIOS.find((x) => x.id === id) ?? SCENARIOS[0];
  world.scenario = s.id;
  world.script = s.script.map(({ in: months, ...rest }) => ({ at: world.turn + months, ...rest }));
}

export function fireShock(world, shock, params = {}) {
  const def = SHOCKS[shock];
  if (!def) return false;
  const ok = def.run(world, params);
  if (ok) world.sandbox = true; // the run now includes events forced from outside the rules
  return ok;
}

export function runScript(world) {
  if (!world.script?.length) return;
  const due = world.script.filter((s) => s.at <= world.turn);
  world.script = world.script.filter((s) => s.at > world.turn);
  for (const { shock, at, ...params } of due) SHOCKS[shock]?.run(world, params);
}

export { nameOf };
