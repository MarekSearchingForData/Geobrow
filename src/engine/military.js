// Armed forces as formations with a place on the map. A country's strength is split into armies
// (land and air) and fleets. Each formation is somewhere: at home, stationed with an ally, at a
// war front, or (fleets) on a chokepoint. Where they are matters:
//   - armies in a war theatre fight at full weight; forces left at home barely count abroad;
//   - armies stationed with an ally count toward its defence, which deters an attacker;
//   - a fleet on a chokepoint can escort shipping through trouble or blockade it;
//   - whatever is abroad is missing from the defence of the homeland, and costs money.
import { clamp } from './util.js';
import { log, nameOf, allied, atWar, opinion, shiftOpinion, distanceKm, isNeighbor, warsOf, sideOf } from './world.js';

// Approximate positions of the chokepoints, for drawing and for travel times.
export const CP_POS = {
  hormuz: [56.4, 26.6], bab_el_mandeb: [43.4, 12.6], suez: [32.5, 30.4], malacca: [100.5, 3], taiwan_strait: [119.6, 24.4],
  turkish_straits: [28.9, 41], panama: [-79.7, 9.1], danish_straits: [11.2, 55.6], cape_of_good_hope: [18.8, -35],
};
// Naval share of total strength for the main maritime powers; the rest are mostly land forces.
const NAVAL = {
  USA: 0.38, GBR: 0.38, JPN: 0.4, CHN: 0.3, FRA: 0.28, RUS: 0.2, IND: 0.22, AUS: 0.35, ITA: 0.3, KOR: 0.25, TWN: 0.25, TUR: 0.2, ESP: 0.25,
  NLD: 0.3, IDN: 0.25, BRA: 0.2, IRN: 0.25, SAU: 0.15, EGY: 0.15, GRC: 0.3, SGP: 0.35, CAN: 0.25, DEU: 0.15, PAK: 0.15, NOR: 0.3, DNK: 0.3,
  PRT: 0.3, THA: 0.2, VNM: 0.2, PHL: 0.25, MYS: 0.25, ARE: 0.2, ISR: 0.15, DZA: 0.15, ZAF: 0.2, CHL: 0.3, ARG: 0.2, MEX: 0.2, SWE: 0.25,
};
export const MISSIONS = { defend: 'Garrison', escort: 'Escort shipping', blockade: 'Blockade', patrol: 'Show the flag' };
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th'];

export const isCp = (loc) => typeof loc === 'string' && loc.startsWith('cp:');
export const unitStrength = (world, u) => u.frac * world.C[u.owner].forces;
export const unitName = (u) => `${ORD[u.n] ?? `${u.n + 1}th`} ${u.kind === 'army' ? 'Army' : 'Fleet'}`;
export const unitsOf = (world, id) => world.units.filter((u) => u.owner === id);
export const unitsAt = (world, loc) => world.units.filter((u) => u.at === loc && !u.dest);
export function placeName(world, loc) {
  if (isCp(loc)) return world.chokepoints.find((c) => `cp:${c.id}` === loc)?.name ?? loc.slice(3);
  return nameOf(world, loc);
}
const posOf = (world, loc) => (isCp(loc) ? CP_POS[loc.slice(3)] : world.geo.centroids[loc]);

export function initMilitary(world, seed) {
  world.units = [];
  let seq = 0;
  for (const id of world.ids) {
    const c = world.C[id];
    if (c.forces < 1.5) continue; // too small to field a formation worth tracking
    const naval = NAVAL[id] ?? 0.1;
    const fleetStr = c.forces * naval;
    const nF = fleetStr >= 2 ? clamp(Math.round(fleetStr / 7), 1, 6) : 0;
    const armyShare = nF ? 1 - naval : 1;
    const nA = clamp(Math.round((c.forces * armyShare) / 7), 1, 10);
    for (let i = 0; i < nA; i++) world.units.push({ id: ++seq, owner: id, kind: 'army', n: i, frac: armyShare / nA, at: id, dest: null, eta: 0, mission: 'defend' });
    for (let i = 0; i < nF; i++) world.units.push({ id: ++seq, owner: id, kind: 'fleet', n: i, frac: naval / nF, at: id, dest: null, eta: 0, mission: 'defend' });
  }
  world.unitSeq = seq;
  // Standing foreign deployments today: [owner, kind, place, count, mission].
  for (const [owner, kind, at, count = 1, mission] of seed?.deployments ?? []) {
    if (!world.C[owner] || !(isCp(at) ? CP_POS[at.slice(3)] : world.C[at])) continue;
    const home = world.units.filter((u) => u.owner === owner && u.kind === kind && u.at === owner).slice(0, count);
    for (const u of home) { u.at = at; u.mission = mission ?? (isCp(at) ? 'patrol' : 'defend'); u.garrison = true; }
  }
  // Armies already committed to the wars in progress.
  for (const w of world.wars) {
    if (w.ground === false) continue; // air and naval campaigns put no armies ashore
    const T = w.defenders[0];
    for (const [i, id] of w.attackers.entries()) {
      const want = Math.round(armies(world, id).length * (i === 0 ? 0.6 : 0.3) * Math.min(1, (w.intensity ?? 1) + 0.15));
      for (const u of armies(world, id).filter((x) => x.at === id).slice(0, want)) u.at = T;
    }
  }
}

const armies = (world, id) => world.units.filter((u) => u.owner === id && u.kind === 'army');

// Share of a country's army strength that is in place at a location (not in transit). null if it fields no formations.
export function armyPresence(world, id, loc) {
  let total = 0;
  let there = 0;
  for (const u of world.units) {
    if (u.owner !== id || u.kind !== 'army') continue;
    total += u.frac;
    if (u.at === loc && !u.dest) there += u.frac;
  }
  return total ? there / total : null;
}

// Naval strength a country has in place at a location.
export function fleetAt(world, id, loc) {
  let s = 0;
  for (const u of world.units) if (u.owner === id && u.kind === 'fleet' && u.at === loc && !u.dest) s += unitStrength(world, u);
  return s;
}

// Multiplier on a participant's weight in a war, from where its armies actually are.
// `expected` is the share a government normally commits; deploying exactly that reproduces the
// abstract model, more helps, less hurts. In `plan` mode (estimating a war that has not started)
// attackers are assumed to deploy as expected and defenders get credit for what is already there.
export function deploymentFactor(world, id, theatre, { leader, attacker, plan = false, ground = true } = {}) {
  if (!ground && id !== theatre) return 1; // fought from the air and the sea
  if (id === theatre) {
    const home = armyPresence(world, id, id);
    return home == null ? 1 : 0.4 + 0.6 * home; // air and coastal forces fight wherever the army is
  }
  const expected = leader ? 0.6 : 0.3;
  let pres = armyPresence(world, id, theatre);
  if (pres == null) return 1;
  if (plan) pres = attacker ? expected : Math.max(pres, expected);
  return 0.35 + 0.65 * clamp(pres / expected, 0, attacker ? 1.25 : 1.6);
}

// May this owner put a formation at this place?
export function canStation(world, owner, loc, kind) {
  if (isCp(loc)) return kind === 'fleet' ? { ok: true } : { ok: false, reason: 'Only fleets can hold a strait' };
  const H = world.C[loc];
  if (!H) return { ok: false, reason: 'Unknown place' };
  if (loc === owner) return { ok: true };
  if (atWar(world, owner, loc)) return { ok: true, front: true };
  if (allied(world, owner, loc) || H.overlord === owner) return { ok: true };
  // Fighting on the same side as the host in one of its wars.
  if (world.wars.some((w) => sideOf(w, loc) && (sideOf(w, loc) === sideOf(w, owner) || w.backers[sideOf(w, loc)].includes(owner)))) return { ok: true };
  if (opinion(world, owner, loc) >= 55) return { ok: true };
  return { ok: false, reason: `${H.name} will not host your forces` };
}

export function travelMonths(world, from, to) {
  const a = posOf(world, from);
  const b = posOf(world, to);
  if (!a || !b) return 2;
  if (!isCp(from) && !isCp(to) && isNeighbor(world, from, to)) return 1;
  const R = 6371;
  const rad = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return clamp(Math.ceil((2 * R * Math.asin(Math.sqrt(h))) / 3500), 1, 5);
}

export function orderMove(world, u, to, mission) {
  u.from = u.dest ? u.from : u.at;
  u.dest = to;
  u.depart = world.turn;
  u.eta = world.turn + travelMonths(world, u.from, to);
  u.mission = mission ?? (isCp(to) ? 'patrol' : 'defend');
  u.garrison = false;
}

function arrive(world, u) {
  const to = u.dest;
  u.at = to;
  u.dest = null;
  u.from = null;
  const owner = world.C[u.owner];
  if (isCp(to) || to === u.owner) return;
  // Foreign troops next door are read as a threat by the host's rivals.
  if (u.kind === 'army' && !atWar(world, u.owner, to)) {
    for (const f of world.flashpoints) {
      if (!f.parties.includes(to)) continue;
      const rival = f.parties.find((p) => p !== to && p !== u.owner && opinion(world, p, u.owner) < -20);
      if (!rival) continue;
      f.offset += 2.5;
      shiftOpinion(world, u.owner, rival, -3);
      if (u.owner === world.player || rival === world.player || owner.gdp > 2e12) log(world, 'war', `${owner.name} stations its ${unitName(u)} in ${nameOf(world, to)}. ${nameOf(world, rival)} calls it a provocation.`, [u.owner, to, rival], u.owner === world.player || rival === world.player);
      break;
    }
  }
}

// Effect of fleets on a chokepoint's traffic. Called from the market step after conflict effects.
export function navalEffect(world, cp) {
  const loc = `cp:${cp.id}`;
  let block = 0;
  let escort = 0;
  const blockers = [];
  for (const u of world.units) {
    if (u.at !== loc || u.dest || u.kind !== 'fleet') continue;
    const s = unitStrength(world, u);
    if (u.mission === 'blockade') { block += s; if (!blockers.includes(u.owner)) blockers.push(u.owner); } else if (u.mission === 'escort') escort += s;
  }
  let flow = cp.flow;
  if (escort > 0 && !block) flow += (1 - flow) * clamp(escort / 40, 0, 0.4) * 0.15; // convoys get some extra cargo through each month, never all of it
  if (block > 0) flow = Math.min(flow, clamp(1 - block / (block + escort + 2.5), 0.05, 1));
  return { flow, blockers };
}

export function stepMilitary(world) {
  for (const u of world.units) if (u.dest && world.turn >= u.eta) arrive(world, u);

  for (const id of world.ids) {
    const c = world.C[id];
    const mine = world.units.filter((u) => u.owner === id);
    if (!mine.length) continue;
    // Formations whose host no longer wants them, or whose owner lost them the right to stay, go home.
    for (const u of mine) {
      if (u.dest || u.at === id) continue;
      if (!canStation(world, id, u.at, u.kind).ok) {
        if (id === world.player) log(world, 'war', `Your ${unitName(u)} can no longer stay in ${placeName(world, u.at)} and is ordered home.`, [id], true);
        orderMove(world, u, id);
      }
    }
    // Upkeep: forces abroad cost more than forces in barracks.
    const abroad = mine.reduce((s, u) => s + (u.at !== id || u.dest ? u.frac : 0), 0);
    c.debt += (abroad * c.budget.mil * 0.2) / 12;

    if (id === world.player) continue;
    // AI governments move armies to their wars and bring them back afterwards.
    const land = mine.filter((u) => u.kind === 'army');
    const wanted = {}; // theatre -> number of armies
    for (const w of warsOf(world, id)) {
      const T = w.defenders[0];
      if (T === id || w.ground === false) continue;
      const lead = w.attackers[0] === id;
      const share = (lead ? 0.6 : 0.3) * Math.min(1, (w.intensity ?? 1) + 0.15);
      wanted[T] = Math.max(wanted[T] ?? 0, Math.round(land.length * share));
    }
    // A planned attack is preceded by armies moving up to the border (the build-up spies and satellites see).
    if (c.warPlan && isNeighbor(world, id, c.warPlan.target)) c.massing = c.warPlan.target;
    else c.massing = null;
    for (const [T, n] of Object.entries(wanted)) {
      let have = land.filter((u) => (u.at === T && !u.dest) || u.dest === T).length;
      for (const u of land) {
        if (have >= n) break;
        if (u.at === id && !u.dest) { orderMove(world, u, T); have++; }
      }
    }
    for (const u of land) {
      if (u.dest || u.at === id || u.garrison) continue;
      if (!wanted[u.at]) orderMove(world, u, id); // the war there is over
    }
    // A country that is itself invaded calls everything home.
    if (warsOf(world, id).some((w) => w.defenders[0] === id)) for (const u of land) if (u.at !== id && !u.dest && !wanted[u.at]) orderMove(world, u, id);
  }

  // A blockade is an act just short of war against everyone who depends on the strait.
  for (const cp of world.chokepoints) {
    const { blockers } = navalEffect(world, cp);
    for (const b of blockers) {
      const B = world.C[b];
      B.infamy = clamp(B.infamy + 0.8, 0, 100);
      world.global.tension = clamp(world.global.tension + 0.4, 0, 100);
      if ((cp.blockadeNoted ?? -99) < world.turn - 12) {
        cp.blockadeNoted = world.turn;
        log(world, 'war', `${B.name}'s navy is blockading ${cp.name}. Ships that try to pass are turned back or seized.`, [b], true);
        for (const id of cp.littoral) if (id !== b) shiftOpinion(world, b, id, -10);
      }
    }
  }
}

// Where a moving formation is right now, as [lon, lat].
export function unitPosition(world, u) {
  if (!u.dest) return posOf(world, u.at);
  const a = posOf(world, u.from ?? u.at);
  const b = posOf(world, u.dest);
  if (!a || !b) return a ?? b;
  const t = clamp((world.turn - u.depart + 0.5) / Math.max(1, u.eta - u.depart), 0.1, 0.9);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export { distanceKm };
