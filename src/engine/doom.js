// The worst outcomes: nuclear use, escalation, nuclear winter and the death toll.
//
// Three rungs. A tactical strike hits armies in the field. A limited strike destroys a handful
// of cities. A full exchange is aimed at ending the other country. Each use invites an answer in
// kind, and each answer can climb a rung. Burning cities loft soot into the stratosphere; enough
// of it cuts sunlight and harvests worldwide for years (Robock, Toon, Xia et al.: a few
// teragrams from a regional war already costs a noticeable share of world calories, 150 Tg from
// a US-Russia exchange most of them).
import { clamp, chance } from './util.js';
import { log, nameOf, allied, opinion, shiftOpinion, defenseAllies, addMod, recomputeOpinions, neighborsOf } from './world.js';
import { endWar } from './wars.js';

export const LEVELS = { tactical: 'Tactical', limited: 'Limited', full: 'Full-scale' };
const ORDER = ['tactical', 'limited', 'full'];
const up = (level) => ORDER[Math.min(2, ORDER.indexOf(level) + 1)];

export function initDoom(world) {
  world.toll = { war: 0, nuclear: 0, famine: 0, disease: 0 }; // deaths in millions since the start
  world.nuclear = { uses: 0, warheads: 0, soot: 0, struck: {} }; // soot in teragrams still aloft
  world.winterLoss = 0;
}

// Share of world harvests lost to soot now aloft.
export const winterLossFor = (soot) => clamp(1 - Math.exp(-soot / 60), 0, 0.92);

// Warheads needed to wreck a country of this size beyond recovery.
const toDestroy = (c) => 25 + Math.sqrt(c.pop / 1e6) * 7;

// One strike, without the reply. Returns the warheads used.
function strike(world, user, target, level) {
  const U = world.C[user];
  const T = world.C[target];
  const used = Math.max(1, Math.min(U.nukes, level === 'tactical' ? 8 : level === 'limited' ? 40 : Math.ceil(U.nukes * 0.6)));
  U.nukes -= used;
  const N = world.nuclear;
  N.uses += 1;
  N.warheads += used;
  let dead = 0;
  if (level === 'tactical') {
    T.forces *= 0.68;
    T.gdp *= 0.985;
    T.stability = clamp(T.stability - 12, 0, 100);
    dead = 0.05 + used * 0.01;
    N.soot += used * 0.005;
  } else {
    // Damage saturates: the first warheads on a country's cities do the most harm.
    const d = level === 'limited' ? clamp(1 - Math.exp(-used / (toDestroy(T) * 3)), 0.05, 0.35) : clamp(1 - Math.exp(-used / toDestroy(T)), 0.2, 0.97);
    dead = (T.pop / 1e6) * d * (level === 'limited' ? 0.25 : 0.45);
    T.pop -= dead * 1e6;
    T.gdp *= 1 - d * (level === 'limited' ? 0.7 : 0.9);
    T.forces *= 1 - d * 0.8;
    T.tech = clamp(T.tech * (1 - d * 0.3), 1, 100);
    T.ai = clamp(T.ai * (1 - d * 0.5), 5, 100);
    T.stability = clamp(T.stability - 30 - d * 60, 0, 100);
    T.ruin = clamp((T.ruin ?? 0) + d, 0, 1);
    N.soot += Math.min(used, toDestroy(T) * 4) * 0.045; // cities burn; rubble struck twice adds little
    addMod(world, T, { key: 'nuclear_ruin', growth: -6 * d, stability: -15 * d }, 120);
    if (d > 0.5) {
      T.civilWar = Math.max(T.civilWar, 70);
      T.pol.family = 'failed_state';
      T.pol.leader = null;
      for (const n of neighborsOf(world, target)) if (world.C[n]) addMod(world, world.C[n], { key: `refugees_${target}`, stability: -6, growth: -0.5 }, 48);
    }
    if (target === world.player && d > 0.5 && !world.over) world.over = { reason: `${T.name}'s cities are gone. There is no government left to lead.`, turn: world.turn };
  }
  world.toll.nuclear += dead;
  N.struck[target] = world.turn;
  U.infamy = 100;
  const what = level === 'tactical' ? `uses tactical nuclear weapons against ${T.name}'s forces` : level === 'limited' ? `destroys several cities in ${T.name} with nuclear weapons` : `launches an all-out nuclear attack on ${T.name}`;
  log(world, 'war', `${U.name} ${what}. ${used} warhead${used > 1 ? 's' : ''}; about ${dead >= 1 ? `${dead.toFixed(dead >= 10 ? 0 : 1)} million` : `${Math.round(dead * 1000)},000`} dead.`, [user, target], true);
  return used;
}

// A use and everything it sets off. Returns a summary of the exchange.
export function nuclearUse(world, user, target, level = 'tactical', { war = null } = {}) {
  const first = world.nuclear.uses === 0;
  const U = world.C[user];
  if (!U || !world.C[target] || U.nukes <= 0 || !LEVELS[level]) return { ok: false };
  const queue = [[user, target, level]];
  const fired = [];
  let rounds = 0;
  let worst = 'tactical';
  while (queue.length && rounds++ < 8) {
    const [a, b, lv] = queue.shift();
    if (world.C[a].nukes <= 0) continue;
    strike(world, a, b, lv);
    fired.push([a, b, lv]);
    if (ORDER.indexOf(lv) > ORDER.indexOf(worst)) worst = lv;
    const B = world.C[b];
    // The victim answers if it can. A country losing its cities usually still has submarines at sea.
    if (B.nukes > 0) {
      const p = lv === 'tactical' ? 0.6 : lv === 'limited' ? 0.85 : (B.ruin ?? 0) > 0.9 ? 0.75 : 0.97;
      if (chance(world, p)) queue.push([b, a, chance(world, lv === 'tactical' ? 0.25 : 0.5) ? up(lv) : lv]);
    } else if (lv !== 'tactical') {
      // Extended deterrence: a nuclear ally may answer for a victim that cannot.
      const patron = defenseAllies(world, b).filter((o) => world.C[o].nukes > 0 && o !== a && !allied(world, o, a)).sort((x, y) => world.C[y].nukes - world.C[x].nukes)[0];
      if (patron && chance(world, lv === 'full' ? 0.6 : 0.35)) {
        log(world, 'war', `${nameOf(world, patron)} answers for ${B.name}: its nuclear guarantee is invoked.`, [patron, a, b], true);
        queue.push([patron, a, 'limited']);
      }
    }
  }

  const N = world.nuclear;
  world.global.tension = 100;
  world.winterLoss = winterLossFor(N.soot);
  const shock = worst === 'tactical' ? 1.5 : worst === 'limited' ? 4 : 9;
  world.global.mods = world.global.mods.filter((m) => m.key !== 'nuclear_shock');
  world.global.mods.push({ key: 'nuclear_shock', growth: -shock, stability: -shock, until: world.turn + (worst === 'full' ? 72 : 30) });
  // Whoever went first is cut off by everyone who is not on its side.
  if (first || worst !== 'tactical') {
    for (const o of world.ids) {
      if (o === user || allied(world, o, user)) continue;
      shiftOpinion(world, o, user, -40);
      if (world.C[o].gdp > 2e11 && (world.sanctions[`${o}>${user}`]?.sev ?? 0) < 3) world.sanctions[`${o}>${user}`] = { sev: 3, since: world.turn };
    }
  }
  if (first) log(world, 'global', 'The nuclear taboo that held since 1945 is broken. Markets close. Governments everywhere go on alert.', [], true);
  if (world.winterLoss > 0.08) log(world, 'global', `Soot from burning cities spreads through the stratosphere. Scientists expect world harvests to fall by about ${Math.round(world.winterLoss * 100)}% for years.`, [], true);
  // Anything beyond the battlefield ends the war: there is nothing left to win.
  if (war && world.wars.includes(war)) {
    if (worst === 'tactical') war.score = clamp(war.score + (war.attackers.includes(user) ? 22 : -22), -100, 100);
    else endWar(world, war, 'ceasefire');
  }
  recomputeOpinions(world);
  return { ok: true, fired, worst, winter: world.winterLoss };
}

// Chance per month that a nuclear power losing a war reaches for the next rung.
export function escalationRisk(world, war, id) {
  const c = world.C[id];
  if (!c || c.nukes <= 0) return 0;
  const pos = war.attackers.includes(id) ? war.score : -war.score;
  if (pos > -45) return 0;
  const home = war.defenders[0] === id ? 2.2 : 1; // losing your own soil is different from losing an expedition
  const desperate = clamp((-pos - 45) / 55, 0, 1);
  return clamp(0.012 * home * (0.4 + desperate * 2) * (0.6 + c.pol.nationalism / 120), 0, 0.2);
}

export function stepDoom(world) {
  const N = world.nuclear;
  // Soot falls out over years.
  if (N.soot > 0) {
    N.soot *= 0.982;
    if (N.soot < 0.05) N.soot = 0;
    const was = world.winterLoss;
    world.winterLoss = winterLossFor(N.soot);
    if (was > 0.08 && world.winterLoss <= 0.08) log(world, 'global', 'Skies are clearing. Harvests begin to recover from the nuclear winter.', [], true);
  }
  const w = world.winterLoss;
  for (const id of world.ids) {
    const c = world.C[id];
    // Mass starvation under a darkened sky: worst where food was already short.
    if (w > 0.12) {
      const rate = w * (0.25 + c.x.foodVuln + c.x.cerealDep * 0.5) * 0.011;
      const dead = (c.pop / 1e6) * rate;
      c.pop -= dead * 1e6;
      world.toll.famine += dead;
      c.gdp *= 1 - w * 0.012;
    }
    if (c.civilWar) world.toll.war += (c.civilWar / 60) * 0.0015 * Math.sqrt(c.pop / 3e7);
    if ((c.ruin ?? 0) > 0) c.ruin = Math.max(0, c.ruin - 0.002);
  }
  for (const war of world.wars) {
    const size = war.attackers.concat(war.defenders).reduce((s, id) => s + world.C[id].forces, 0);
    world.toll.war += 0.0004 * size * (war.intensity ?? 1);
  }
}

export { opinion };
