// Ideology. Each government has a regime family and three leanings: nationalism (0 multilateralist,
// 100 extreme), economic orientation (-100 command economy, 100 radical market) and the role of
// religion in the state. Seeded from data/seed/politics.json (see docs/research-politics.md);
// they change through elections, coups, revolutions and slow drift.
import { clamp, chance, randRange, randNorm } from './util.js';
import { neighborsOf, log, recomputeOpinions } from './world.js';
import { aiUnrest } from './airace.js';
import { onNationalistWin, clericalState } from './religion.js';

export const FAMILIES = {
  liberal_democracy: 'Liberal democracy',
  electoral_democracy: 'Electoral democracy',
  hybrid: 'Hybrid regime',
  personalist_autocracy: 'Personalist autocracy',
  one_party: 'One-party state',
  military_junta: 'Military junta',
  absolute_monarchy: 'Absolute monarchy',
  theocracy: 'Theocracy',
  transitional: 'Transitional government',
  failed_state: 'Contested state',
};
export const isDemocracy = (c) => c.pol.family === 'liberal_democracy' || c.pol.family === 'electoral_democracy';
export const holdsElections = (c) => isDemocracy(c) || (c.pol.family === 'hybrid' && c.democracy > 45);

function familyFromScore(dem) {
  return dem >= 72 ? 'liberal_democracy' : dem >= 52 ? 'electoral_democracy' : dem >= 36 ? 'hybrid' : 'personalist_autocracy';
}

export function initPolitics(world, pol, countries) {
  const govs = pol?.governments ?? {};
  for (const d of countries) {
    const c = world.C[d.id];
    if (!c) continue;
    const g = govs[d.id];
    c.pol = {
      family: FAMILIES[g?.family] ? g.family : familyFromScore(c.democracy),
      nationalism: clamp(Number.isFinite(g?.nationalism) ? g.nationalism : 55 - (c.democracy - 50) * 0.3, 0, 100),
      econ: clamp(Number.isFinite(g?.econ) ? g.econ : 0, -100, 100),
      religious: clamp(Number.isFinite(g?.religious) ? g.religious : 10, 0, 100),
      populist: !!g?.populist,
      leader: typeof g?.leader === 'string' ? g.leader.slice(0, 80) : null,
      party: typeof g?.party === 'string' ? g.party.slice(0, 80) : null,
      sourced: !!g,
    };
    c.soc = { gini: d.gini ?? 38, youthUnemp: d.youthUnemp ?? 15, over65: d.over65Pct ?? 8, urban: d.urbanPct ?? 55 };
    if (g?.next_election && /^\d{4}-\d{2}/.test(g.next_election)) {
      const [y, m] = g.next_election.split('-').map(Number);
      const months = (y - world.date.y) * 12 + (m - world.date.m);
      if (months > 0 && months < 72) c.lastElection = months - 48; // so the next vote falls on the real date
    }
  }
}

// Short label such as "Nationalist-populist electoral democracy".
export function describe(c) {
  const p = c.pol;
  const bits = [];
  if (p.religious >= 60 && p.family !== 'theocracy') bits.push('Religious');
  if (p.nationalism >= 62) bits.push(p.populist ? 'Nationalist-populist' : 'Nationalist');
  else if (p.populist) bits.push(p.econ < -15 ? 'Left-populist' : 'Populist');
  else if (p.nationalism <= 30) bits.push('Internationalist');
  if (!p.populist || p.nationalism >= 62 || Math.abs(p.econ) >= 50) {
    if (p.econ <= -45) bits.push('statist');
    else if (p.econ <= -15 && isDemocracy(c)) bits.push('centre-left');
    else if (p.econ >= 50) bits.push('free-market');
    else if (p.econ >= 15 && isDemocracy(c)) bits.push('centre-right');
  }
  const fam = FAMILIES[p.family];
  const s = (bits.length ? `${bits.join(' ')} ${fam}` : fam).toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}

// Public anger with the way things are, 0..100. High grievance turns voters toward outsiders.
export function grievance(world, c) {
  return clamp(
    12 +
      Math.min(30, Math.max(0, c.inflation - 3) * 2.2) +
      Math.max(0, 1.5 - c.growth) * 5 +
      (c.soc.youthUnemp - 12) * 0.5 +
      (c.soc.gini - 35) * 0.6 +
      (c.foodStress ?? 0) * 1.5 +
      aiUnrest(c) * 1.2 +
      c.weariness * 0.8 +
      c.mods.filter((m) => m.key.startsWith('refugees')).length * 5 +
      (50 - c.stability) * 0.3,
    0,
    100,
  );
}

function regionalMood(world, c) {
  const ns = neighborsOf(world, c.id).map((n) => world.C[n]).filter(Boolean);
  return ns.length ? ns.reduce((s, n) => s + n.pol.nationalism, 0) / ns.length : 50;
}

// A change of government through the ballot box. Returns a phrase describing the winners.
export function electionSwing(world, c) {
  const p = c.pol;
  const g = grievance(world, c);
  const surge = chance(world, clamp(0.2 + (g - 30) / 110 + (regionalMood(world, c) - 50) / 250, 0.08, 0.8));
  p.leader = null;
  p.party = null;
  if (surge && !p.populist) {
    // Outsiders win. Whether they come from the nationalist right or the populist left depends on what hurts.
    const left = chance(world, clamp(0.3 + (c.soc.gini - 38) / 60 - (c.mods.some((m) => m.key.startsWith('refugees')) ? 0.2 : 0), 0.1, 0.7));
    p.populist = true;
    if (left) {
      p.econ = clamp(-45 + randNorm(world) * 12, -90, 0);
      p.nationalism = clamp(p.nationalism + randRange(world, 0, 12), 0, 100);
      return 'a left-populist movement promising to break with the old order';
    }
    p.nationalism = clamp(Math.max(p.nationalism, 55) + randRange(world, 10, 24), 0, 100);
    p.econ = clamp(p.econ + randRange(world, -10, 25), -100, 100);
    onNationalistWin(world, c);
    return 'a nationalist-populist party on a platform of borders, tariffs and sovereignty';
  }
  // Ordinary alternation: the other mainstream bloc takes over and the country drifts back toward the centre.
  p.populist = false;
  p.econ = clamp(-0.7 * p.econ + randNorm(world) * 14, -70, 70);
  p.nationalism = clamp(p.nationalism + (38 - p.nationalism) * 0.5 + randNorm(world) * 6, 5, 90);
  return p.econ < -10 ? 'a centre-left coalition' : p.econ > 10 ? 'a centre-right coalition' : 'a centrist coalition';
}

export function onCoup(world, c) {
  c.pol.family = 'military_junta';
  c.pol.populist = false;
  c.pol.nationalism = clamp(c.pol.nationalism + 15, 0, 100);
  c.pol.leader = null;
  c.pol.party = 'Military council';
}

export function onRevolution(world, c) {
  const islamist = c.pol.religious > 45 && c.faith?.major !== 'unaffiliated' && chance(world, 0.35);
  c.pol.family = 'transitional';
  c.pol.populist = false;
  c.pol.leader = null;
  c.pol.party = null;
  c.pol.transitionUntil = world.turn + 24;
  c.pol.heading = islamist ? 'theocracy' : null;
  c.pol.nationalism = clamp(c.pol.nationalism - 8, 0, 100);
}

export function stepPolitics(world) {
  let changed = false;
  for (const id of world.ids) {
    const c = world.C[id];
    const p = c.pol;
    // Transitions resolve: most become shaky democracies or hybrids, some are captured.
    if (p.family === 'transitional' && (p.transitionUntil ?? 0) <= world.turn) {
      if (p.heading === 'theocracy') {
        p.family = 'theocracy';
        p.religious = Math.max(p.religious, 85);
        c.democracy = Math.min(c.democracy, 25);
        log(world, 'event', `Clerical parties take control of the transition in ${c.name} and declare ${clericalState(c)}.`, [id], true);
      } else {
        p.family = familyFromScore(c.democracy);
        if (c.gdp > 2e11) log(world, 'event', `${c.name} holds its first vote under a new constitution.`, [id]);
      }
      delete p.transitionUntil;
      changed = true;
    }
    // Populists in office wear down courts, press and electoral bodies: the backsliding V-Dem tracks.
    if (p.populist && isDemocracy(c)) c.democracy = clamp(c.democracy - (p.nationalism > 60 ? 0.14 : 0.07), 2, 98);
    else if (p.family === 'liberal_democracy' && c.democracy < 72 && c.stability > 55) c.democracy += 0.05;
    // The family label follows the score once the gap is clear.
    if (world.turn % 12 === 0 && ['liberal_democracy', 'electoral_democracy', 'hybrid'].includes(p.family)) {
      const f = familyFromScore(c.democracy);
      if (f !== p.family) {
        const down = c.democracy < 52;
        p.family = f === 'personalist_autocracy' && !down ? 'hybrid' : f;
        if (c.gdp > 3e11) log(world, 'event', down ? `Observers downgrade ${c.name}: elections continue, but the opposition, courts and press no longer constrain the government.` : `Reforms in ${c.name} restore independent courts and a free press.`, [id], c.gdp > 1e12);
        changed = true;
      }
    }
  }
  if (changed) recomputeOpinions(world);
}

// Ideological kinship between two governments, in opinion points.
export function affinity(A, B) {
  const a = A.pol;
  const b = B.pol;
  let v = 0;
  if (a.family === b.family) v += a.family === 'liberal_democracy' ? 6 : 4;
  if (a.populist && b.populist && Math.sign(a.econ + 15) === Math.sign(b.econ + 15)) v += 6; // movements that see each other as allies
  if (a.religious > 60 && b.religious > 60) v += 4;
  v -= Math.abs(a.nationalism - b.nationalism) * 0.08;
  return v;
}
// Nationalist governments value blocs less.
export const blocWeight = (A, B) => 1 - clamp((Math.max(A.pol.nationalism, B.pol.nationalism) - 55) / 100, 0, 0.35);
