// World construction and the read-only queries the rest of the engine leans on.
import { clamp, pairKey, haversineKm, dateLabel } from './util.js';
import { exposure, initMarkets, foodStress } from './markets.js';
import { initAI, aiForces, aiUnrest } from './airace.js';
import { initPolitics, affinity, blocWeight } from './politics.js';
import { initFlashpoints } from './flashpoints.js';
import { attachFlows, stepFlows, pairTrade, flowFoodStress } from './flows.js';
import { initIntel } from './intel.js';
import { initDoom } from './doom.js';
import { applyScenario } from './scenarios.js';
import { initMilitary } from './military.js';
import { initReligion, faithAffinity, sectarianDrag } from './religion.js';

export const START = { y: 2026, m: 12 };

const DEFAULT_DEBT = 55;

// Military strength points. Spending is PPP-adjusted (a dollar buys more soldiers in a poorer
// country), sub-linear in budget, and scaled by technology and manpower.
export function forceTarget(c) {
  const spendBn = (c.gdp * c.budget.mil) / 100 / 1e9;
  const gdppc = c.gdp / c.pop;
  const ppp = clamp((gdppc / 80000) ** -0.25, 1, 2.6);
  const manpower = 1 + 0.15 * Math.log10(c.troops / 1e5 + 1);
  return (spendBn * ppp) ** 0.65 * (0.6 + c.tech / 125) * manpower * (c.ai == null ? 1 : aiForces(c));
}

export function revenuePct(c, world) {
  const oil = world ? world.global.oil : 75;
  return 18 + 0.22 * c.govEff + (c.fuelShare * 8 * oil) / 75;
}

export function interestRate(c) {
  // Well-run states borrow cheaply even with heavy debts.
  return 1 + Math.max(0, c.debt - 60) * 0.03 * (1.5 - c.govEff / 100) + (100 - c.stability) * 0.03;
}

export function deficitPct(c, world) {
  const b = c.budget;
  return b.mil + b.social + b.invest + (c.debt * interestRate(c)) / 100 - revenuePct(c, world);
}

// Catch-up growth: poorer, well-governed economies can grow fastest.
export function convergence(c) {
  return clamp(6.5 - 2.6 * Math.log10(c.gdp / c.pop / 800), 1.6, 6.5) * (0.4 + 0.006 * c.govEff);
}

function potentialGrowth(c) {
  const gdppc = c.gdp / c.pop;
  const conv = convergence(c);
  return 0.5 * clamp(c.dataGrowth, -2, 7) + 0.5 * conv;
}

export function createWorld(data, { seed = 1, player = null, scenario = 'baseline' } = {}) {
  const { countries, geo, seed: s, res = null, pol = null } = data;
  const world = {
    version: 1,
    date: { ...START },
    turn: 0,
    rng: seed >>> 0,
    seed,
    player,
    ids: [],
    C: {},
    alliances: s.alliances.map((a) => ({ ...a, members: [...a.members] })),
    sanctions: {}, // "FROM>TO" -> { sev: 1..3, since: turn }
    tradeDeals: {}, // pairKey -> true
    truces: {}, // pairKey -> turn until which neither side will attack the other
    mem: {}, // pairKey -> decaying opinion memory from actions and incidents
    wars: [],
    warSeq: 0,
    global: { tension: 45, oil: s.global?.oil ?? 75, cycle: 0, mods: (s.global?.mods ?? []).map(({ months, ...m }) => ({ ...m, until: months })) },
    log: [],
    pending: [], // decisions waiting on the player
    history: { years: [], player: [] },
    over: null,
  };
  attachGeo(world, geo);
  attachFlows(world, data.flows);
  initDoom(world);

  for (const d of countries) {
    if (!geo.centroids[d.id]) continue; // nothing to draw, nothing to border
    const gdppc = d.gdp / d.pop;
    const govEff = clamp(50 + 20 * (d.govEffWgi ?? -0.3), 2, 98);
    const c = {
      id: d.id,
      name: d.name,
      region: d.region,
      pop: d.pop,
      popGrowth: clamp(d.popGrowth ?? 1, -1.5, 3.5), // real current rate, % a year
      gdp: d.gdp,
      gdp0: d.gdp,
      dataGrowth: d.growth ?? 2,
      growth: d.growth ?? 2, // annualised, last month
      govEff,
      democracy: clamp(50 + 20 * (d.voiceWgi ?? 0), 2, 98),
      stability: clamp(50 + 14 * (d.stabilityWgi ?? 0) + 6 * (d.govEffWgi ?? 0), 5, 95),
      tech: clamp(20 * Math.log10(gdppc / 500) + 8 * (d.rndPct ?? 0.2), 3, 97),
      inflation: clamp(d.inflation ?? 4, 0, 60),
      troops: d.troops || d.pop * 0.003,
      openness: clamp((d.tradePct ?? 60) / 100, 0.2, 1.6),
      fuelShare: clamp((d.fuelExportPct ?? 0) / 100, 0, 1) * clamp((d.tradePct ?? 60) / 100, 0.2, 1),
      debt: s.debt?.[d.id] ?? DEFAULT_DEBT,
      debt0: s.debt?.[d.id] ?? DEFAULT_DEBT,
      nukes: s.nukes?.[d.id] ?? 0,
      nukeProgress: null, // months of work done on a weapons programme
      aggression: s.aggression?.[d.id] ?? 0.1,
      infamy: 0,
      influence: 40,
      weariness: 0,
      civilWar: 0, // 0 none, otherwise intensity 1..100
      overlord: null,
      mods: [], // timed modifiers { key, growth, stability, until }
      budget: { mil: clamp(d.milPct ?? 1.5, 0.3, 30), social: 0, invest: 0 },
      forces: 0,
      lastElection: -Math.floor((d.pop % 48)), // staggers election cycles deterministically
    };
    c.budget.invest = clamp(2 + (d.rndPct ?? 0.3), 2, 7);
    c.potential = potentialGrowth(c);
    // Start each country on a deficit that roughly holds its debt ratio steady.
    const deficit0 = clamp((c.debt * (c.potential + 2)) / 100 + 0.5, 1.5, 9);
    c.budget.social = clamp(revenuePct(c, world) - c.budget.mil - c.budget.invest - (c.debt * interestRate(c)) / 100 + deficit0, 4, 45);
    c.norm = { social: c.budget.social, invest: c.budget.invest, mil: Math.min(c.budget.mil, 5) };
    c.forces = forceTarget(c);
    c.inflOffset = 0;
    c.stabOffset = 0;
    c.x = exposure(d, res); // trade exposure to food, energy and minerals
    c.unrest = 0; // insurgency or organised violence short of civil war, 0..40
    world.C[d.id] = c;
    world.ids.push(d.id);
  }

  const known = (id) => !!world.C[id];
  for (const a of world.alliances) a.members = a.members.filter(known);
  // A sender may be a bloc id, meaning every member applies the measure.
  for (const [from, b, sev] of s.sanctions ?? []) {
    const senders = world.alliances.find((al) => al.id === from)?.members ?? [from];
    for (const a of senders) if (known(a) && known(b) && a !== b) world.sanctions[`${a}>${b}`] = { sev, since: -36 };
  }
  for (const [a, b] of s.tradeDeals ?? []) if (known(a) && known(b)) world.tradeDeals[pairKey(a, b)] = true;
  world.history0 = {};
  for (const [a, b, v] of s.relations ?? []) if (known(a) && known(b)) world.history0[pairKey(a, b)] = v;
  world.claims = (s.claims ?? []).filter(([a, b]) => known(a) && known(b));
  for (const id of world.ids) if (s.aggression?.[id] == null) world.C[id].aggression = 0.04 + (1 - world.C[id].democracy / 100) * 0.12;
  for (const [id, level] of Object.entries(s.civilWars ?? {})) if (known(id)) world.C[id].civilWar = level;
  for (const [client, lord] of Object.entries(s.clients ?? {})) if (known(client) && known(lord)) world.C[client].overlord = lord;
  for (const w of s.wars ?? []) {
    if (!w.attackers.every(known) || !w.defenders.every(known)) continue;
    world.wars.push({
      id: ++world.warSeq,
      name: w.name,
      attackers: [...w.attackers],
      defenders: [...w.defenders],
      backers: { a: (w.backersA ?? []).filter(known), d: (w.backersD ?? []).filter(known) },
      score: w.score ?? 0,
      goal: w.goal ?? 'subjugate',
      intensity: w.intensity ?? 1,
      ...(w.ground === false ? { ground: false } : {}),
      start: -(w.months ?? 0),
      stall: 0,
    });
    for (const id of [...w.attackers, ...w.defenders]) world.C[id].weariness = Math.min(25, (w.months ?? 0) * 0.4);
    for (const id of w.attackers) world.C[id].infamy = w.infamy ?? 30;
  }

  // Insurgencies from the research file: the worst are civil wars, the rest a standing drag.
  for (const [id, v] of Object.entries(pol?.insurgencies ?? {})) {
    if (!known(id) || !Number.isFinite(v?.level)) continue;
    if (v.level >= 55) world.C[id].civilWar = Math.max(world.C[id].civilWar, clamp(v.level, 0, 95));
    else world.C[id].unrest = Math.max(world.C[id].civilWar, v.level);
  }
  const mine = countries.filter((d) => world.C[d.id]);
  initPolitics(world, pol, mine);
  // Edits made in the Obsidian vault (scripts/build-vault.mjs): value overrides and analyst notes.
  const V = data.vault ?? {};
  for (const [id, o] of Object.entries(V.overrides ?? {})) {
    const c = world.C[id];
    if (!c) continue;
    for (const k of ['nationalism', 'econ', 'religious']) if (Number.isFinite(o[k])) c.pol[k] = clamp(o[k], k === 'econ' ? -100 : 0, 100);
    for (const k of ['democracy', 'stability']) if (Number.isFinite(o[k])) c[k] = clamp(o[k], 2, 98);
    if (Number.isFinite(o.aggression)) c.aggression = clamp(o.aggression, 0, 1);
    if (Number.isFinite(o.debt)) c.debt = c.debt0 = clamp(o.debt, 0, 400);
  }
  for (const [a, m] of Object.entries(V.relations ?? {})) for (const [b, v] of Object.entries(m)) if (known(a) && known(b) && Number.isFinite(v)) world.history0[pairKey(a, b)] = clamp(v, -100, 100);
  initReligion(world, data.rel ?? null);
  world.notes = {};
  for (const [id, text] of Object.entries(V.notes ?? {})) if (known(id) && typeof text === 'string') world.notes[id] = text.slice(0, 1500);
  initMarkets(world, res);
  initAI(world, res, mine);
  initFlashpoints(world, pol);
  stepFlows(world); // who is already short of what on day one
  initIntel(world);
  initMilitary(world, s);
  applyScenario(world, scenario);
  for (const id of world.ids) world.C[id].forces = forceTarget(world.C[id]);

  // Start every country in equilibrium: whatever the formulas say on day one, the offsets
  // absorb the gap to the real-world starting value and then fade over a few years.
  recomputeOpinions(world);
  for (const id of world.ids) {
    const c = world.C[id];
    c.stabOffset = c.stability - stabilityTarget(world, c);
    c.inflOffset = c.inflation - inflationTarget(world, c);
  }
  snapshotYear(world);
  return world;
}

export function attachGeo(world, geo) {
  Object.defineProperty(world, 'geo', { value: { neighbors: geo.neighbors, centroids: geo.centroids }, enumerable: false, writable: true });
  Object.defineProperty(world, '_op', { value: null, enumerable: false, writable: true });
  Object.defineProperty(world, '_cache', { value: {}, enumerable: false, writable: true });
}

// ---------- queries ----------

export const neighborsOf = (world, id) => world.geo.neighbors[id] ?? [];
export const isNeighbor = (world, a, b) => neighborsOf(world, a).includes(b);
export const distanceKm = (world, a, b) => haversineKm(world.geo.centroids[a], world.geo.centroids[b]);

export function alliancesOf(world, id) {
  return world.alliances.filter((a) => a.members.includes(id));
}
export function allied(world, a, b) {
  if (a === b) return true;
  const ca = world.C[a];
  const cb = world.C[b];
  if (ca.overlord === b || cb.overlord === a) return true;
  return world.alliances.some((al) => al.defense && al.members.includes(a) && al.members.includes(b));
}
export function defenseAllies(world, id) {
  const out = new Set();
  for (const al of world.alliances) if (al.defense && al.members.includes(id)) for (const m of al.members) if (m !== id) out.add(m);
  for (const o of world.ids) if (world.C[o].overlord === id) out.add(o);
  if (world.C[id].overlord) out.add(world.C[id].overlord);
  return [...out];
}
export function sameEconBloc(world, a, b) {
  return world.alliances.some((al) => al.econ && al.members.includes(a) && al.members.includes(b));
}
export const sanctionOn = (world, from, to) => world.sanctions[`${from}>${to}`]?.sev ?? 0;
export const hasTradeDeal = (world, a, b) => !!world.tradeDeals[pairKey(a, b)];

export function warsOf(world, id) {
  return world.wars.filter((w) => w.attackers.includes(id) || w.defenders.includes(id));
}
export function atWar(world, a, b) {
  return world.wars.some((w) => (w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a)));
}
export const sideOf = (war, id) => (war.attackers.includes(id) ? 'a' : war.defenders.includes(id) ? 'd' : null);

// Structural opinion between two governments, before memory of recent acts.
// Pair flags are gathered once per rebuild so each pair costs O(1).
const F_DEF = 1, F_ECON = 2, F_FORUM = 4, F_WAR = 8;

function buildOpinions(world) {
  const n = world.ids.length;
  const idx = Object.fromEntries(world.ids.map((id, i) => [id, i]));
  world._cache.idx = idx;
  const flags = new Uint8Array(n * n);
  const sanc = new Uint8Array(n * n);
  const mark = (members, bit) => {
    for (let x = 0; x < members.length; x++) for (let y = x + 1; y < members.length; y++) {
      const i = idx[members[x]], j = idx[members[y]];
      if (i == null || j == null) continue;
      flags[i * n + j] |= bit;
      flags[j * n + i] |= bit;
    }
  };
  for (const al of world.alliances) mark(al.members, al.defense ? (al.econ ? F_DEF | F_ECON : F_DEF) : al.econ ? F_ECON : F_FORUM);
  for (const w of world.wars) for (const x of w.attackers) for (const y of w.defenders) mark([x, y], F_WAR);
  for (const k in world.sanctions) {
    const [from, to] = k.split('>');
    const i = idx[from], j = idx[to];
    if (i == null || j == null) continue;
    const sev = world.sanctions[k].sev;
    if (sev > sanc[i * n + j]) sanc[i * n + j] = sanc[j * n + i] = sev;
  }
  const op = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    const a = world.ids[i];
    const A = world.C[a];
    for (let j = i + 1; j < n; j++) {
      const b = world.ids[j];
      const B = world.C[b];
      const f = flags[i * n + j];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      const bw = blocWeight(A, B);
      let v = 16 - Math.abs(A.democracy - B.democracy) * 0.4 + affinity(A, B) + faithAffinity(A, B);
      if (f & F_DEF) v += 50 * bw;
      if (f & F_ECON) v += 22 * bw;
      if (f & F_FORUM) v += 8;
      if (A.overlord === b || B.overlord === a) v += 60;
      if (A.region === B.region) v += 5;
      if (world.tradeDeals[k]) v += 10;
      v -= 14 * sanc[i * n + j];
      v += world.history0[k] ?? 0;
      if (f & F_WAR) v -= 90;
      // Aggressors are distrusted by everyone except their own allies.
      if (!(f & F_DEF)) v -= 0.5 * (A.infamy + B.infamy);
      v = clamp(v + (world.mem[k] ?? 0), -100, 100);
      op[i * n + j] = v;
      op[j * n + i] = v;
    }
  }
  world._op = op;
}

// Marks the cached matrix stale; it is rebuilt the next time anyone asks for an opinion.
export function recomputeOpinions(world) {
  world._op = null;
}

export function opinion(world, a, b) {
  if (a === b) return 100;
  if (!world._op) buildOpinions(world);
  const idx = world._cache.idx;
  return world._op[idx[a] * world.ids.length + idx[b]];
}

// Nudges the remembered part of a relationship and keeps the cached matrix in step.
export function shiftOpinion(world, a, b, delta) {
  if (a === b) return;
  const k = pairKey(a, b);
  world.mem[k] = clamp((world.mem[k] ?? 0) + delta, -120, 120);
  if (world._op) {
    const idx = world._cache.idx;
    const n = world.ids.length;
    const v = clamp(world._op[idx[a] * n + idx[b]] + delta, -100, 100);
    world._op[idx[a] * n + idx[b]] = v;
    world._op[idx[b] * n + idx[a]] = v;
  }
}

export const modSum = (c, field) => c.mods.reduce((s, m) => s + (m[field] ?? 0), 0);
export const globalModSum = (world, field) => world.global.mods.reduce((s, m) => s + (m[field] ?? 0), 0);

export function addMod(world, c, mod, months) {
  c.mods = c.mods.filter((m) => m.key !== mod.key);
  c.mods.push({ ...mod, until: world.turn + months });
}

// Growth lost to sanctions, percentage points a year. Where bilateral trade is known the bite is
// the trade actually at stake; otherwise it falls back on the sender's weight in the world economy.
export function sanctionHit(world, c) {
  let hit = 0;
  const total = worldGdp(world);
  for (const from of world.ids) {
    const s = world.sanctions[`${from}>${c.id}`];
    if (!s) continue;
    // Sanctions bite hardest at first; targets reroute trade over about five years.
    const adapt = clamp(1 - (world.turn - s.since) / 60, 0.4, 1);
    const tr = pairTrade(world, from, c.id);
    if (world.trade) hit += (s.sev / 3) * ((tr * 1e9) / c.gdp0) * 100 * 0.3 * adapt + s.sev * 0.6 * (world.C[from].gdp / total) * adapt; // trade lost, plus finance and technology denied
    else hit += s.sev * 3 * (world.C[from].gdp / total) * c.openness * adapt;
  }
  return Math.min(hit, 7);
}

export function sanctionCost(world, c) {
  let cost = 0;
  const total = worldGdp(world);
  for (const to of world.ids) {
    const s = world.sanctions[`${c.id}>${to}`];
    if (!s) continue;
    if (world.trade) cost += (s.sev / 3) * ((pairTrade(world, c.id, to) * 1e9) / c.gdp0) * 100 * 0.12;
    else cost += s.sev * 0.9 * (world.C[to].gdp / total) * c.openness;
  }
  return Math.min(cost, 2.5);
}

export function worldGdp(world) {
  if (world._cache.gdpTurn !== world.turn) {
    world._cache.gdpTurn = world.turn;
    world._cache.gdp = world.ids.reduce((s, id) => s + world.C[id].gdp, 0);
    world._cache.maxForces = world.ids.reduce((s, id) => Math.max(s, world.C[id].forces), 1);
    world._cache.sumForces = world.ids.reduce((s, id) => s + world.C[id].forces, 0);
  }
  return world._cache.gdp;
}
export const maxForces = (world) => (worldGdp(world), world._cache.maxForces);
export const sumForces = (world) => (worldGdp(world), world._cache.sumForces);

export function warIntensity(world, c) {
  // How hard a war presses on this country's economy, 0..1. Fighting on home soil is ruinous;
  // a distant expedition against a much weaker state barely registers.
  let v = 0;
  for (const w of warsOf(world, c.id)) {
    const k = w.intensity ?? 1;
    if (w.defenders[0] === c.id) v = Math.max(v, k * (0.6 + Math.max(0, w.score) / 250));
    else if (w.attackers[0] === c.id) {
      const foe = world.C[w.defenders[0]];
      v = Math.max(v, k * (0.05 + 0.25 * clamp(foe.forces / (c.forces || 1), 0, 1) + Math.max(0, -w.score) / 200));
    } else v = Math.max(v, 0.06 * k);
  }
  return v;
}

export function stabilityTarget(world, c) {
  const legitimacy = Math.abs(c.democracy - 50) * 0.15; // consolidated regimes of either kind hold together
  return clamp(
    50 +
      (c.govEff - 50) * 0.3 +
      legitimacy +
      (c.growth - 2) * 1.6 -
      Math.min(15, Math.max(0, c.inflation - 5) * 0.5) +
      (c.budget.social - c.norm.social) * 2.5 -
      c.weariness -
      c.civilWar * 0.3 -
      c.unrest * 0.15 -
      foodStress(world, c) -
      flowFoodStress(c) -
      sectarianDrag(c) -
      aiUnrest(c) +
      modSum(c, 'stability') +
      globalModSum(world, 'stability') +
      c.stabOffset,
    0,
    100,
  );
}

export function inflationTarget(world, c) {
  return clamp(
    2 +
      Math.max(0, deficitPct(c, world) - 4) * 0.8 +
      (world.global.oil - 75) * 0.03 +
      (world.markets.food - 100) * 0.03 * (1 + 2 * c.x.foodVuln) +
      sanctionHit(world, c) * 1.2 +
      warIntensity(world, c) * 6 +
      c.inflOffset,
    -1,
    200,
  );
}

// Composite national power, 0..100-ish share-like score used for rankings and AI weighting.
export function power(world, c) {
  const econ = c.gdp / worldGdp(world);
  const mil = c.forces / sumForces(world);
  const nuke = c.nukes > 0 ? 0.01 + Math.min(0.02, c.nukes / 200000) : 0;
  return 100 * (0.45 * econ + 0.4 * mil + nuke) * (0.7 + c.tech / 250) * (0.6 + c.stability / 250);
}

export function sphereOf(world, id) {
  return world.ids.filter((o) => world.C[o].overlord === id);
}

export function ranking(world) {
  return world.ids
    .map((id) => {
      const c = world.C[id];
      let p = power(world, c);
      for (const cl of sphereOf(world, id)) p += 0.5 * power(world, world.C[cl]);
      return { id, power: p };
    })
    .sort((a, b) => b.power - a.power);
}

export function log(world, kind, text, ids = [], major = false) {
  world.log.push({ t: world.turn, date: dateLabel(world.date), kind, text, ids, major });
  if (world.log.length > 600) world.log.splice(0, world.log.length - 600);
}

export function snapshotYear(world) {
  const top = ranking(world).slice(0, 12);
  world.history.years.push({ y: world.date.y + (world.date.m - 1) / 12, top: top.map((r) => [r.id, Math.round(r.power * 100) / 100]), tension: Math.round(world.global.tension), wars: world.wars.length });
}

export const nameOf = (world, id) => world.C[id]?.name ?? id;
