// One month of world time.
import { clamp, randNorm, dateLabel } from './util.js';
import {
  forceTarget, deficitPct, stabilityTarget, inflationTarget, sanctionHit, sanctionCost, warIntensity,
  modSum, globalModSum, power, convergence, recomputeOpinions, log, snapshotYear, worldGdp, hasTradeDeal, sameEconBloc,
  warsOf, allied, opinion,
} from './world.js';
import { resolveWars } from './wars.js';
import { rollEvents, stepCivilWars } from './events.js';
import { runAI } from './ai.js';
import { stepMarkets, commodityGrowth, rollMarketEvents } from './markets.js';
import { stepAI, aiGrowth, rollAIEvents } from './airace.js';
import { stepPolitics } from './politics.js';
import { stepFlashpoints } from './flashpoints.js';
import { stepFlows, flowGrowth } from './flows.js';
import { stepIntel, recordNote } from './intel.js';
import { stepDoom } from './doom.js';
import { runScript } from './scenarios.js';
import { stepMilitary } from './military.js';
import { stepReligion } from './religion.js';

function stepGlobal(world) {
  const g = world.global;
  g.mods = g.mods.filter((m) => m.until > world.turn);
  // Business cycle: a slow mean-reverting wobble in world growth, in percentage points.
  g.cycle = g.cycle * 0.94 + randNorm(world) * 0.18;
  // Oil and the other commodity markets are stepped in markets.js.

  // Tension: wars weighted by the economic weight involved, plus sanctions among the biggest economies.
  const total = worldGdp(world);
  let t = 12;
  for (const w of world.wars) {
    const weight = [...w.attackers, ...w.defenders].reduce((s, id) => s + world.C[id].gdp, 0) / total;
    t += (6 + 60 * Math.sqrt(weight)) * (0.4 + 0.6 * (w.intensity ?? 1));
  }
  const majors = world.ids.filter((id) => world.C[id].gdp / total > 0.02);
  for (const a of majors) for (const b of majors) if (a < b && opinion(world, a, b) < -40) t += 1.5;
  for (const id of world.ids) if (world.C[id].nukeExposed && !world.C[id].nukes) t += 4;
  g.tension = clamp(g.tension + (clamp(t, 0, 100) - g.tension) * 0.08, 0, 100);
}

function stepEconomy(world, c) {
  c.mods = c.mods.filter((m) => m.until > world.turn);
  const g = world.global;
  const b = c.budget;
  const war = warIntensity(world, c);
  let trade = 0;
  if (world._cache.tradeCount) trade = Math.min(0.6, (world._cache.tradeCount[c.id] ?? 0) * 0.04);

  const annual =
    c.potential +
    0.4 + // the technology frontier keeps moving for everyone
    clamp(0.35 * (b.invest - c.norm.invest), -1.5, 1.5) +
    (c.stability - 50) * 0.02 +
    (g.cycle + globalModSum(world, 'growth')) * (0.5 + c.openness * 0.5) +
    commodityGrowth(world, c) +
    aiGrowth(c) +
    flowGrowth(world, c) +
    trade +
    modSum(c, 'growth') -
    sanctionHit(world, c) -
    sanctionCost(world, c) -
    war * 9 -
    Math.max(0, c.debt - Math.max(100, c.debt0)) * 0.02 -
    Math.max(0, b.mil - 5) * 0.12 -
    Math.max(0, c.inflation - 12) * 0.05 -
    (c.civilWar ? 1 : 0) +
    (c.overlord ? -0.5 : 0) +
    randNorm(world) * 0.5;

  c.growth = c.growth * 0.8 + annual * 0.2; // smoothed, so the displayed figure does not jitter
  c.gdp *= 1 + annual / 1200;

  const gdppc = c.gdp / c.pop;
  // Population follows its real current rate, which drifts down as fertility falls everywhere.
  c.pop *= 1 + c.popGrowth / 1200;
  if (world.turn % 12 === 0) c.popGrowth = clamp(c.popGrowth - 0.035, -1.2, 3.5);
  c.tech = clamp(c.tech + (b.invest - 2) * 0.02 * (1 - c.tech / 110), 1, 100);
  // The frontier keeps moving, so potential growth is re-derived as a country gets richer.
  if (world.turn % 12 === 0) {
    const conv = convergence(c);
    c.potential = c.potential * 0.85 + (0.5 * clamp(c.dataGrowth, -2, 7) + 0.5 * conv) * 0.15;
    c.dataGrowth = c.dataGrowth * 0.9 + conv * 0.1;
  }

  // Public finances.
  const deficit = deficitPct(c, world);
  c.debt = Math.max(0, c.debt + deficit / 12 - (c.debt * (annual + Math.min(c.inflation, 12))) / 1200);
  c.inflOffset *= 0.97;
  c.inflation += (inflationTarget(world, c) - c.inflation) * 0.1;

  // Politics.
  c.stabOffset *= 0.985;
  c.stability = clamp(c.stability + (stabilityTarget(world, c) - c.stability) * 0.07 + randNorm(world) * 0.5, 0, 100);
  if (!warsOf(world, c.id).length) c.weariness = Math.max(0, c.weariness - 0.4);
  c.infamy = Math.max(0, c.infamy - 0.35);

  // Armed forces take years to build and decay if the money stops.
  const target = forceTarget(c);
  c.forces += (target - c.forces) * (target > c.forces ? 0.035 : 0.02);
  c.troops += (c.pop * 0.004 * (b.mil / 2.5) - c.troops) / 240;

  // Weapons programme.
  if (c.nukeProgress != null && !c.nukes) {
    c.nukeProgress += 1 * (0.6 + c.tech / 100);
    c.debt += 0.05;
    if (c.nukeProgress >= 48) {
      c.nukes = 10;
      c.nukeProgress = null;
      world.global.tension = clamp(world.global.tension + 8, 0, 100);
      log(world, 'event', `${c.name} conducts its first nuclear test. It is now a nuclear-armed state.`, [c.id], true);
    }
  } else if (c.nukes > 0 && c.nukes < 300 && world.turn % 12 === 0) c.nukes += Math.round(3 + c.budget.mil);

  c.influence = clamp(c.influence + 2 + 6 * Math.sqrt(power(world, c) / 100) + (c.stability - 50) / 50, 0, 400);
}

function countTrade(world) {
  const n = {};
  for (const k of Object.keys(world.tradeDeals)) {
    const [a, b] = k.split('|');
    if (!world.C[a] || !world.C[b] || sameEconBloc(world, a, b)) continue;
    // A deal with a large economy matters more than one with a small one.
    n[a] = (n[a] ?? 0) + Math.min(4, Math.sqrt(world.C[b].gdp / 2e11));
    n[b] = (n[b] ?? 0) + Math.min(4, Math.sqrt(world.C[a].gdp / 2e11));
  }
  world._cache.tradeCount = n;
}

function decayMemory(world) {
  for (const k of Object.keys(world.mem)) {
    world.mem[k] *= 0.985;
    if (Math.abs(world.mem[k]) < 0.5) delete world.mem[k];
  }
}

function recordPlayer(world) {
  if (!world.player) return;
  const c = world.C[world.player];
  world.history.player.push([world.turn, c.gdp, c.stability, c.debt, c.forces, power(world, c)]);
  if (world.history.player.length > 720) world.history.player.shift();
}

// Advances the world one month. Returns false if a decision is waiting on the player.
export function tick(world) {
  if (world.over || world.pending.length) return false;
  world.turn += 1;
  world.date.m += 1;
  if (world.date.m > 12) {
    world.date.m = 1;
    world.date.y += 1;
  }

  runScript(world);
  stepGlobal(world);
  stepMarkets(world);
  stepFlows(world);
  countTrade(world);
  for (const id of world.ids) stepEconomy(world, world.C[id]);
  stepAI(world);
  stepPolitics(world);
  stepReligion(world);
  stepFlashpoints(world);
  stepCivilWars(world);
  stepMilitary(world);
  resolveWars(world);
  stepDoom(world);
  if (!world.over) rollEvents(world);
  if (!world.over) rollMarketEvents(world);
  if (!world.over) rollAIEvents(world);
  if (!world.over) runAI(world);
  if (!world.over) stepIntel(world);
  decayMemory(world);
  recomputeOpinions(world);
  recordPlayer(world);
  if (world.date.m === 1) {
    // Budgets are public: a big shift in arms spending is news.
    for (const id of world.ids) {
      const c = world.C[id];
      const was = c.milLast ?? c.budget.mil;
      if (Math.abs(c.budget.mil - was) >= 0.4) recordNote(world, id, `${c.budget.mil > was ? 'raised' : 'cut'} military spending from ${was.toFixed(1)}% to ${c.budget.mil.toFixed(1)}% of GDP`);
      c.milLast = c.budget.mil;
    }
    snapshotYear(world);
    const top = world.history.years.at(-1).top;
    log(world, 'global', `${world.date.y} opens. Leading powers: ${top.slice(0, 3).map(([id]) => world.C[id].name).join(', ')}. World tension ${Math.round(world.global.tension)}.`, [], false);
  }
  return true;
}

export { dateLabel, allied, hasTradeDeal };
