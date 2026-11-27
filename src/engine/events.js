// The event library. Each entry is modelled on a recurring type of real-world event and fires
// from conditions inside the simulation, not from a script. `p` is a monthly probability.
import { clamp, chance, rand, randRange, pick, weightedPick } from './util.js';
import {
  log, nameOf, opinion, shiftOpinion, addMod, neighborsOf, worldGdp, allied, atWar, warsOf,
  recomputeOpinions, sanctionOn, deficitPct, power,
} from './world.js';
import { declareWar, warOdds, nuclearUmbrella } from './wars.js';
import { electionSwing, onCoup, onRevolution, holdsElections } from './politics.js';
import { crisisFactor } from './flashpoints.js';

const isPlayer = (world, c) => c.id === world.player;
const rich = (c) => c.gdp / c.pop;
const major = (c) => c.gdp > 1e12;

// ---------- country events ----------

export const COUNTRY_EVENTS = [
  {
    id: 'coup',
    p: (w, c) => (c.stability < 35 && c.democracy < 60 && !c.overlord ? 0.0025 * (40 - c.stability) * (1.3 - c.govEff / 100) : 0),
    run(w, c) {
      const old = c.democracy;
      c.democracy = clamp(c.democracy - randRange(w, 5, 25), 2, 98);
      onCoup(w, c);
      c.stability = clamp(35 + randRange(w, 0, 12), 0, 100);
      c.stabOffset += 6;
      c.budget.mil = clamp(c.budget.mil + 0.8, 0.2, 30);
      for (const o of w.ids) if (w.C[o].democracy > 65 && major(w.C[o])) shiftOpinion(w, c.id, o, -12);
      log(w, 'event', `Military officers seize power in ${c.name}. The constitution is suspended.`, [c.id], major(c) || old > 45);
      if (isPlayer(w, c)) w.over = { reason: `A coup has removed you from office in ${c.name}.`, turn: w.turn };
    },
  },
  {
    id: 'protests',
    p: (w, c) => (c.stability < 45 ? 0.0012 * (48 - c.stability) : 0.0005) + (c.foodStress ?? 0) * 0.0008, // bread riots
    title: (c) => `Mass protests in ${c.name}`,
    text: (c) => `Hundreds of thousands are on the streets over living costs and the government's record. Stability stands at ${Math.round(c.stability)}.`,
    choices: [
      { label: 'Make concessions', hint: 'Social spending +1% of GDP, stability recovers', apply(w, c) { c.budget.social += 1; addMod(w, c, { key: 'concessions', stability: 7 }, 18); } },
      { label: 'Crack down', hint: 'Order restored by force; freedoms shrink, democracies object', apply(w, c) {
        c.democracy = clamp(c.democracy - (c.democracy > 15 ? 5 : 0), 2, 98);
        addMod(w, c, { key: 'crackdown', stability: c.democracy < 40 ? 5 : -5 }, 18);
        for (const o of w.ids) if (w.C[o].democracy > 65 && major(w.C[o])) shiftOpinion(w, c.id, o, -6);
      } },
      { label: 'Wait it out', hint: 'No cost now; unrest lingers', apply(w, c) { addMod(w, c, { key: 'unrest', stability: -4, growth: -0.4 }, 12); } },
    ],
    ai: (w, c) => (c.democracy < 35 ? 1 : c.debt > 110 ? 2 : 0),
    announce: (w, c, i) => log(w, 'event', `Mass protests in ${c.name}. ${['The government offers concessions.', 'Security forces clear the streets.', 'The government refuses to budge.'][i]}`, [c.id], major(c)),
  },
  {
    id: 'revolution',
    p: (w, c) => (c.democracy < 40 && c.stability < 30 && !c.overlord ? 0.0025 : 0),
    run(w, c) {
      c.democracy = clamp(c.democracy + randRange(w, 20, 40), 2, 98);
      onRevolution(w, c);
      c.stability = 40;
      c.stabOffset += 8;
      c.aggression *= 0.6;
      for (const o of w.ids) if (w.C[o].democracy > 65 && major(w.C[o])) shiftOpinion(w, c.id, o, 15);
      recomputeOpinions(w);
      log(w, 'event', `Revolution in ${c.name}: the old regime collapses and a transitional government promises elections.`, [c.id], true);
      if (isPlayer(w, c)) w.over = { reason: `Revolution has swept your government from power in ${c.name}.`, turn: w.turn };
    },
  },
  {
    id: 'election',
    p: (w, c) => (holdsElections(c) && w.turn - c.lastElection >= 48 ? 1 : 0),
    run(w, c) {
      c.lastElection = w.turn;
      const incumbentWins = chance(w, clamp(0.25 + c.stability / 130 + (c.growth - 1.5) / 20, 0.1, 0.9));
      if (isPlayer(w, c)) {
        if (incumbentWins) {
          c.influence += 15;
          log(w, 'event', `You win re-election in ${c.name}. A fresh mandate brings political capital.`, [c.id], true);
        } else {
          w.over = { reason: `You lost the election in ${c.name}. Voters judged stability at ${Math.round(c.stability)} and growth at ${c.growth.toFixed(1)}%.`, turn: w.turn, soft: true };
        }
        return;
      }
      // Hybrid regimes tilt the field: the incumbent rarely loses, and when the count is stolen people notice.
      if (c.pol.family === 'hybrid' && !incumbentWins && chance(w, 0.6)) {
        addMod(w, c, { key: 'stolen_vote', stability: -7 }, 12);
        if (major(c)) log(w, 'event', `The government of ${c.name} claims victory in an election observers call rigged. Protests follow.`, [c.id]);
        return;
      }
      if (incumbentWins) return;
      // A change of government: who wins depends on how angry voters are (see politics.js).
      const winners = electionSwing(w, c);
      c.stabOffset += 3;
      c.budget.mil = clamp(c.budget.mil + (c.pol.nationalism - 50) / 100, 0.2, 30);
      c.norm.social = clamp(c.norm.social - c.pol.econ / 60, 4, 45);
      recomputeOpinions(w);
      if (c.gdp > 4e11 || c.pol.populist) log(w, 'event', `Elections in ${c.name} bring ${winners} to power.`, [c.id], major(c) && c.pol.populist);
    },
  },
  {
    id: 'debt_crisis',
    // Markets tolerate the debt a country has long carried; trouble starts when it climbs well past that.
    p: (w, c) => { const limit = Math.max(95, c.debt0 + 25); return c.debt > limit && !c.mods.some((m) => m.key === 'austerity' || m.key === 'default') ? 0.0006 * (c.debt - limit + 5) * (c.growth < 1 ? 2 : 1) : 0; },
    title: (c) => `Debt crisis in ${c.name}`,
    text: (c) => `Bond markets have turned. Public debt is ${Math.round(c.debt)}% of GDP and borrowing costs are spiralling.`,
    choices: [
      { label: 'Austerity', hint: 'Cut social spending 2% of GDP; stability suffers, debt falls', apply(w, c) { c.budget.social = Math.max(2, c.budget.social - 2); c.debt -= 6; addMod(w, c, { key: 'austerity', stability: -6, growth: -0.8 }, 24); } },
      { label: 'Default', hint: 'Debt −40; a deep recession and lasting distrust', apply(w, c) { c.debt = Math.max(20, c.debt - 40); addMod(w, c, { key: 'default', growth: -3.5, stability: -8 }, 24); for (const o of w.ids) if (major(w.C[o])) shiftOpinion(w, c.id, o, -5); } },
      { label: 'Seek a bailout', hint: 'Debt −15 and calm markets; costs 20 influence', apply(w, c) { c.debt -= 15; c.influence = Math.max(0, c.influence - 20); addMod(w, c, { key: 'austerity', stability: -3, growth: -0.3 }, 24); } },
    ],
    ai: (w, c) => (c.debt > c.debt0 + 70 ? 1 : c.stability < 40 ? 2 : 0),
    announce: (w, c, i) => log(w, 'econ', `Debt crisis in ${c.name}. ${['Parliament passes an austerity budget.', 'The government defaults on its bonds.', 'An international bailout is agreed.'][i]}`, [c.id], major(c)),
  },
  {
    id: 'banking_crisis',
    p: (w, c) => 0.0004 + (c.inflation > 15 ? 0.001 : 0),
    run(w, c) {
      c.gdp *= 0.985;
      c.debt += 4;
      addMod(w, c, { key: 'banking', growth: -1.5, stability: -3 }, 12);
      if (major(c) || isPlayer(w, c)) log(w, 'econ', `A run on banks in ${c.name} forces a state rescue. Debt rises and credit dries up.`, [c.id], isPlayer(w, c));
    },
  },
  {
    id: 'disaster',
    p: () => 0.0022,
    run(w, c) {
      const sev = randRange(w, 0.003, 0.02) * (rich(c) > 30000 ? 0.4 : 1);
      c.gdp *= 1 - sev;
      addMod(w, c, { key: 'disaster', stability: -3 }, 6);
      const what = pick(w, ['A major earthquake strikes', 'Catastrophic flooding hits', 'A severe drought grips', 'A powerful cyclone devastates parts of']);
      if (sev > 0.008 || isPlayer(w, c)) log(w, 'event', `${what} ${c.name}. Damage is put at ${(sev * 100).toFixed(1)}% of GDP.`, [c.id], isPlayer(w, c));
    },
  },
  {
    id: 'breakthrough',
    p: (w, c) => (c.tech > 55 ? 0.0006 * c.budget.invest : 0),
    run(w, c) {
      c.tech = clamp(c.tech + 2, 0, 100);
      addMod(w, c, { key: 'breakthrough', growth: 0.7 }, 36);
      const field = pick(w, ['fusion engineering', 'semiconductor fabrication', 'machine intelligence', 'battery chemistry', 'biotechnology', 'quantum computing']);
      if (major(c) || isPlayer(w, c)) log(w, 'event', `Laboratories in ${c.name} announce a breakthrough in ${field}.`, [c.id], isPlayer(w, c));
    },
  },
  {
    id: 'discovery',
    p: (w, c) => (rich(c) < 20000 ? 0.0005 : 0.0001),
    run(w, c) {
      c.fuelShare = clamp(c.fuelShare + 0.05, 0, 1);
      addMod(w, c, { key: 'discovery', growth: 1.5 }, 48);
      const what = pick(w, ['offshore gas', 'lithium', 'rare earth', 'oil', 'copper']);
      log(w, 'econ', `Large ${what} reserves are confirmed in ${c.name}.`, [c.id], isPlayer(w, c));
    },
  },
  {
    id: 'civil_war',
    p: (w, c) => (!c.civilWar && c.stability < 20 ? 0.004 * (22 - c.stability) * (c.govEff < 40 ? 1.5 : 0.6) : 0),
    run(w, c) {
      c.civilWar = 60;
      log(w, 'war', `Civil war breaks out in ${c.name}. Rebel forces hold parts of the country.`, [c.id], true);
    },
  },
  {
    id: 'scandal',
    p: (w, c) => 0.0012 * (1.2 - c.govEff / 100),
    title: (c) => `Corruption scandal in ${c.name}`,
    text: () => 'Leaked documents implicate senior ministers in a kickback scheme. The press wants heads.',
    choices: [
      { label: 'Purge the cabinet', hint: 'Short-term turmoil, better government afterwards', apply(w, c) { c.govEff = clamp(c.govEff + 2, 0, 100); addMod(w, c, { key: 'scandal', stability: -3 }, 6); } },
      { label: 'Deny everything', hint: 'Costs 10 influence; lingering distrust', apply(w, c) { c.influence = Math.max(0, c.influence - 10); addMod(w, c, { key: 'scandal', stability: -5 }, 12); } },
    ],
    ai: (w, c) => (c.democracy > 50 ? 0 : 1),
    announce: (w, c, i) => { if (major(c)) log(w, 'event', `A corruption scandal shakes ${c.name}. ${['Several ministers resign.', 'The government dismisses the allegations.'][i]}`, [c.id]); },
  },
  {
    id: 'terror',
    p: (w, c) => 0.0006 + (c.civilWar || neighborsOf(w, c.id).some((n) => w.C[n]?.civilWar) ? 0.002 : 0),
    run(w, c) {
      addMod(w, c, { key: 'terror', stability: -3 }, 9);
      if (major(c) || isPlayer(w, c)) log(w, 'event', `A coordinated terror attack hits ${c.name}'s capital.`, [c.id], isPlayer(w, c));
    },
  },
  {
    id: 'nuke_discovered',
    p: (w, c) => (c.nukeProgress != null && c.nukeProgress > 6 && !c.nukeExposed ? 0.04 : 0),
    run(w, c) {
      c.nukeExposed = true;
      w.global.tension = clamp(w.global.tension + 6, 0, 100);
      log(w, 'event', `Intelligence services reveal that ${c.name} is building nuclear weapons.`, [c.id], true);
      for (const o of w.ids) {
        const O = w.C[o];
        if (o === c.id || o === w.player || allied(w, o, c.id) || !(O.nukes > 0 || O.gdp > 2e12)) continue;
        if (opinion(w, o, c.id) < 25 && sanctionOn(w, o, c.id) < 2) {
          w.sanctions[`${o}>${c.id}`] = { sev: 2, since: w.turn };
          log(w, 'econ', `${O.name} sanctions ${c.name} over its weapons programme.`, [o, c.id], isPlayer(w, c));
        }
      }
      recomputeOpinions(w);
    },
  },
];

// ---------- pair events ----------

export const PAIR_EVENTS = [
  {
    id: 'border_clash',
    // Chosen among hostile neighbours.
    pairs: (w) => w._cache.hostileNeighbors,
    p: (w, a, b) => 0.006 * clamp((-opinion(w, a, b) - 30) / 40, 0, 1.5),
    run(w, a, b) {
      shiftOpinion(w, a, b, -8);
      w.global.tension = clamp(w.global.tension + 1.5, 0, 100);
      const A = w.C[a];
      const B = w.C[b];
      const player = a === w.player || b === w.player;
      log(w, 'war', `Troops from ${A.name} and ${B.name} exchange fire along their border. Both sides report dead.`, [a, b], player || (major(A) && major(B)));
      if (player) {
        const other = a === w.player ? b : a;
        w.pending.push({
          type: 'event', event: 'border_clash', country: w.player, data: { other },
          title: `Border clash with ${nameOf(w, other)}`,
          text: `Your soldiers have been killed in a firefight on the ${nameOf(w, other)} frontier. The army wants to respond.`,
          options: [
            { label: 'De-escalate', hint: 'Open a hotline; relations recover slightly, hawks grumble' },
            { label: 'Retaliate', hint: 'Limited strikes; relations worsen, your public approves' },
          ],
        });
      } else if (!atWar(w, a, b) && !allied(w, a, b) && !((w.truces[`${a}|${b}`] ?? 0) > w.turn)) {
        // Rarely, a skirmish is the spark.
        const [x, y] = A.aggression >= B.aggression ? [a, b] : [b, a];
        const odds = warOdds(w, x, y);
        if (w.C[x].aggression > 0.3 && odds > 0.6 && !nuclearUmbrella(w, y) && chance(w, 0.06 * w.C[x].aggression * crisisFactor(w, x, y)) && y !== w.player) {
          declareWar(w, x, y, 'reparations');
        }
      }
    },
    choices: [
      { apply(w, c, d) { shiftOpinion(w, c.id, d.other, 6); addMod(w, c, { key: 'dove', stability: -1 }, 6); } },
      { apply(w, c, d) { shiftOpinion(w, c.id, d.other, -12); addMod(w, c, { key: 'hawk', stability: 2 }, 6); w.global.tension = clamp(w.global.tension + 2, 0, 100); } },
    ],
  },
  {
    id: 'trade_dispute',
    pairs: (w) => w._cache.majorPairs,
    p: (w, a, b) => (opinion(w, a, b) < 0 && !sanctionOn(w, a, b) ? 0.004 : 0.0003),
    run(w, a, b) {
      if (a === w.player) [a, b] = [b, a];
      if (allied(w, a, b) && chance(w, 0.6)) return;
      w.sanctions[`${a}>${b}`] = { sev: 1, since: w.turn, tariff: true };
      shiftOpinion(w, a, b, -6);
      recomputeOpinions(w);
      log(w, 'econ', `${nameOf(w, a)} raises tariffs on imports from ${nameOf(w, b)}, citing unfair competition.`, [a, b], b === w.player);
    },
  },
  {
    id: 'spy_scandal',
    pairs: (w) => w._cache.majorPairs,
    p: () => 0.0012,
    run(w, a, b) {
      shiftOpinion(w, a, b, -10);
      if (a === w.player || b === w.player || (major(w.C[a]) && major(w.C[b]) && opinion(w, a, b) < 0)) log(w, 'diplo', `${nameOf(w, a)} expels diplomats from ${nameOf(w, b)} after uncovering a spy ring.`, [a, b]);
    },
  },
  {
    id: 'summit',
    pairs: (w) => w._cache.majorPairs,
    p: (w, a, b) => (opinion(w, a, b) < -20 && !atWar(w, a, b) ? 0.002 + w.global.tension / 30000 : 0),
    run(w, a, b) {
      shiftOpinion(w, a, b, 14);
      w.global.tension = clamp(w.global.tension - 4, 0, 100);
      log(w, 'diplo', `Leaders of ${nameOf(w, a)} and ${nameOf(w, b)} hold a summit and agree to reopen talks.`, [a, b], true);
    },
  },
  {
    id: 'cyberattack',
    pairs: (w) => w._cache.majorPairs,
    p: (w, a, b) => (opinion(w, a, b) < -30 ? 0.003 : 0),
    run(w, a, b) {
      const [x, y] = chance(w, 0.5) ? [a, b] : [b, a];
      w.C[y].gdp *= 0.998;
      shiftOpinion(w, a, b, -6);
      log(w, 'event', `A cyberattack cripples ports and payment systems in ${nameOf(w, y)}. Officials blame ${nameOf(w, x)}.`, [a, b], y === w.player);
    },
  },
];

// ---------- global events ----------

export const GLOBAL_EVENTS = [
  {
    id: 'pandemic',
    p: (w) => (w.global.mods.some((m) => m.key === 'pandemic') ? 0 : 1 / 240),
    run(w) {
      w.global.mods.push({ key: 'pandemic', growth: -4, stability: -3, until: w.turn + 14 });
      log(w, 'global', 'A novel respiratory virus spreads across continents. Borders close and supply chains seize up.', [], true);
    },
  },
  {
    id: 'financial_crisis',
    p: (w) => (w.global.mods.some((m) => m.key === 'crash') ? 0 : 1 / 200),
    run(w) {
      w.global.mods.push({ key: 'crash', growth: -3, stability: -2, until: w.turn + 18 });
      for (const id of w.ids) w.C[id].debt += 3;
      log(w, 'global', 'A global financial crisis begins as a wave of defaults spreads through the banking system.', [], true);
    },
  },
  {
    id: 'oil_shock',
    p: () => 1 / 90,
    run(w) {
      const up = chance(w, 0.55);
      w.global.oil = clamp(w.global.oil * (up ? randRange(w, 1.25, 1.6) : randRange(w, 0.6, 0.8)), 25, 220);
      log(w, 'global', up ? `Oil spikes to $${Math.round(w.global.oil)} a barrel after supply disruptions.` : `An oil glut pushes crude down to $${Math.round(w.global.oil)} a barrel.`, [], true);
    },
  },
  {
    id: 'boom',
    p: (w) => (w.global.mods.some((m) => m.key === 'boom') ? 0 : 1 / 180),
    run(w) {
      w.global.mods.push({ key: 'boom', growth: 1, stability: 1, until: w.turn + 30 });
      log(w, 'global', 'A wave of automation lifts productivity worldwide. Markets rally.', [], true);
    },
  },
];

const byId = Object.fromEntries([...COUNTRY_EVENTS, ...PAIR_EVENTS].map((e) => [e.id, e]));

function fireCountry(world, ev, c) {
  if (!ev.choices) return ev.run(world, c);
  if (isPlayer(world, c)) {
    world.pending.push({
      type: 'event', event: ev.id, country: c.id, data: {},
      title: ev.title(c), text: ev.text(c),
      options: ev.choices.map((o) => ({ label: o.label, hint: o.hint })),
    });
  } else {
    const i = ev.ai(world, c);
    ev.choices[i].apply(world, c, {});
    ev.announce(world, c, i);
  }
}

export function applyEventChoice(world, p, option) {
  const ev = byId[p.event];
  const c = world.C[p.country];
  ev.choices[option].apply(world, c, p.data ?? {});
  if (ev.announce) ev.announce(world, c, option);
}

function refreshPairCaches(world) {
  const hostile = [];
  for (const a of world.ids) for (const b of neighborsOf(world, a)) if (a < b && world.C[b] && opinion(world, a, b) < -30 && !atWar(world, a, b)) hostile.push([a, b]);
  const majors = world.ids.filter((id) => world.C[id].gdp > 8e11);
  const pairs = [];
  for (let i = 0; i < majors.length; i++) for (let j = i + 1; j < majors.length; j++) pairs.push([majors[i], majors[j]]);
  world._cache.hostileNeighbors = hostile;
  world._cache.majorPairs = pairs;
}

export function rollEvents(world) {
  for (const ev of GLOBAL_EVENTS) if (chance(world, ev.p(world))) ev.run(world);

  for (const id of world.ids) {
    const c = world.C[id];
    for (const ev of COUNTRY_EVENTS) {
      if (world.over) return;
      const p = ev.p(world, c);
      if (p > 0 && chance(world, p)) fireCountry(world, ev, c);
    }
  }

  refreshPairCaches(world);
  for (const ev of PAIR_EVENTS) {
    const pairs = ev.pairs(world);
    for (const [a, b] of pairs) {
      // Pair lists for the big economies are long, so scale the per-pair chance down.
      const scale = ev.pairs === PAIR_EVENTS[0].pairs ? 1 : 12 / Math.max(12, pairs.length);
      const p = ev.p(world, a, b) * scale;
      if (p > 0 && chance(world, p)) ev.run(world, a, b);
    }
  }
}

// Civil wars grind on until the state recovers or the regime falls; neighbours pay for it too.
export function stepCivilWars(world) {
  for (const id of world.ids) {
    const c = world.C[id];
    if (!c.civilWar) continue;
    c.gdp *= 1 - 0.0025 * (c.civilWar / 60);
    c.forces *= 0.995;
    for (const n of neighborsOf(world, id)) if (world.C[n] && chance(world, 0.05)) addMod(world, world.C[n], { key: `refugees_${id}`, stability: -2 }, 12);
    c.civilWar = clamp(c.civilWar + randRange(world, -4, 3.2) + (c.stability > 30 ? -2 : 0), 0, 100);
    if (c.civilWar <= 5) {
      c.civilWar = 0;
      const rebelsWin = chance(world, 0.4);
      if (rebelsWin) {
        c.democracy = clamp(c.democracy + randRange(world, -15, 25), 2, 98);
        onRevolution(world, c);
        c.stabOffset += 10;
        recomputeOpinions(world);
      } else c.stabOffset += 6;
      log(world, 'war', rebelsWin ? `The civil war in ${c.name} ends as rebel forces take the capital.` : `The civil war in ${c.name} ends with the government back in control.`, [id], true);
      if (rebelsWin && id === world.player) world.over = { reason: `Rebel forces have taken your capital. Your government in ${c.name} is finished.`, turn: world.turn };
    }
  }
}

export { deficitPct, power, worldGdp, warsOf, weightedPick, rand };
