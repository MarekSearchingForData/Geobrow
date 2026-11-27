// The AI race. Each country has an AI capability score; 100 stands for transformative AI.
// Progress needs money, talent and compute, and compute needs chips that a handful of
// countries make and can withhold. Seeded from published national AI rankings and compute
// shares (see docs/research-resources.md).
import { clamp, chance } from './util.js';
import { log, addMod, worldGdp, allied, opinion, shiftOpinion } from './world.js';

const SEED_FLOOR = 18; // a country with no measurable AI sector
const LEADER_NOW = 68; // where today's leader sits on the 0-100 scale

export function initAI(world, res, countries) {
  const idx = res?.ai?.capability_index ?? {};
  const compute = res?.ai?.compute_share ?? {};
  const top = Math.max(1, ...Object.values(idx).filter(Number.isFinite));
  for (const d of countries) {
    const c = world.C[d.id];
    if (!c) continue;
    let ai;
    if (Number.isFinite(idx[d.id])) ai = SEED_FLOOR + (LEADER_NOW - SEED_FLOOR) * Math.sqrt(idx[d.id] / top);
    else ai = SEED_FLOOR + clamp((c.tech - 35) * 0.35, 0, 22); // unranked: inferred from general technology
    if (Number.isFinite(compute[d.id])) ai = Math.max(ai, SEED_FLOOR + (LEADER_NOW - SEED_FLOOR) * Math.sqrt(compute[d.id] / Math.max(...Object.values(compute))));
    c.ai = clamp(ai, 5, 95);
    c.ai0 = c.ai;
  }
  world.chipControls = {}; // "FROM>TO" -> severity 1..3
  const sev = { HEAVY: 3, MODERATE: 2, LIGHT: 1 };
  for (const e of res?.ai?.export_controls ?? []) if (world.C[e.from] && world.C[e.to]) world.chipControls[`${e.from}>${e.to}`] = sev[e.severity] ?? 2;
  world.ai = { frontier: frontier(world), milestones: [] };
}

export const frontier = (world) => world.ids.reduce((m, id) => Math.max(m, world.C[id].ai), 0);
export const chipLeverage = (world, id) => world.supply?.chips?.[id] ?? 0;

// 0..1: how much of the compute it wants a country can actually get.
export function computeAccess(world, c) {
  let denied = 0;
  for (const from of world.ids) {
    const s = world.chipControls[`${from}>${c.id}`];
    if (s) denied += (s / 3) * chipLeverage(world, from) * 1.6;
  }
  const own = chipLeverage(world, c.id) * 2.5 + (c.chipSelf ?? 0);
  const scarcity = clamp(100 / world.markets.chips, 0.4, 1.1);
  return clamp(1 - clamp(denied, 0, 0.85) + own, 0.15, 1) * scarcity;
}

export function stepAI(world) {
  const total = worldGdp(world);
  const f = frontier(world);
  for (const id of world.ids) {
    const c = world.C[id];
    const access = computeAccess(world, c);
    const scale = clamp(0.45 + 2.2 * Math.sqrt(c.gdp / total), 0.45, 1.5); // frontier training runs need a large economy
    let d = 0.1 * (0.5 + c.budget.invest / 6) * access * (0.4 + c.tech / 100) * (1 - c.ai / 115) * scale;
    if (c.ai < f - 18) d += 0.006 * (f - 18 - c.ai) * access; // open models and know-how diffuse
    if (c.civilWar) d *= 0.3;
    c.ai = clamp(c.ai + d, 5, 100);
    // Countries cut off from foreign chips slowly build their own supply chain.
    if (access < 0.7 && c.tech > 45) c.chipSelf = clamp((c.chipSelf ?? 0) + 0.0015 * c.budget.invest, 0, 0.6);
  }
  const now = frontier(world);
  world.ai.frontier = now;
  for (const [level, key, text, effect] of MILESTONES) {
    if (now >= level && !world.ai.milestones.includes(key)) {
      world.ai.milestones.push(key);
      const leader = world.ids.reduce((a, b) => (world.C[a].ai >= world.C[b].ai ? a : b));
      log(world, 'global', text.replace('{L}', world.C[leader].name), [leader], true);
      effect(world, leader);
    }
  }
}

const MILESTONES = [
  [74, 'agents', 'AI systems built in {L} now carry out most routine office work unaided. Firms start cutting white-collar jobs.', (w) => {
    w.global.mods.push({ key: 'ai_boom', growth: 0.6, stability: -1, until: w.turn + 48 });
  }],
  [82, 'science', 'Laboratories in {L} report AI systems that design and run their own experiments. The pace of discovery quickens.', (w, L) => {
    w.global.mods.push({ key: 'ai_science', growth: 0.8, until: w.turn + 60 });
    addMod(w, w.C[L], { key: 'ai_lead', growth: 1.2 }, 60);
    w.global.tension = clamp(w.global.tension + 5, 0, 100);
  }],
  [90, 'military', 'Autonomous weapons and AI-run cyber operations from {L} outclass anything its rivals can field.', (w, L) => {
    w.C[L].forces *= 1.15;
    w.global.tension = clamp(w.global.tension + 10, 0, 100);
    for (const o of w.ids) if (o !== L && !allied(w, o, L) && opinion(w, o, L) < -20) shiftOpinion(w, o, L, -8);
  }],
  [97, 'transformative', '{L} announces AI that outperforms human experts in every field. Whoever controls it holds a decisive lead.', (w, L) => {
    addMod(w, w.C[L], { key: 'ai_transform', growth: 4 }, 120);
    w.global.tension = clamp(w.global.tension + 15, 0, 100);
  }],
];

// Annual growth from AI adopted since the start, in percentage points.
export const aiGrowth = (c) => 0.045 * (c.ai - c.ai0);
// Jobs lost to automation unsettle politics unless social spending keeps up.
export const aiUnrest = (c) => Math.max(0, 0.22 * (c.ai - c.ai0) - 2.5 * Math.max(0, c.budget.social - c.norm.social));
export const aiForces = (c) => 1 + (c.ai - 40) / 300;

export function rollAIEvents(world) {
  const f = world.ai.frontier;
  if (f > 78 && chance(world, 0.0015 * (f - 75))) {
    const leader = world.ids.reduce((a, b) => (world.C[a].ai >= world.C[b].ai ? a : b));
    world.C[leader].gdp *= 0.99;
    addMod(world, world.C[leader], { key: 'ai_incident', stability: -4 }, 12);
    world.global.tension = clamp(world.global.tension + 3, 0, 100);
    log(world, 'event', `An AI system in ${world.C[leader].name} acts outside its operators' control and takes down financial networks for days before it is contained.`, [leader], true);
  }
  // Governments with leverage tighten chip controls on rivals who are catching up.
  for (const from of world.ids) {
    if (from === world.player || chipLeverage(world, from) < 0.08) continue;
    const A = world.C[from];
    for (const to of world.ids) {
      if (to === from || allied(world, from, to)) continue;
      const cur = world.chipControls[`${from}>${to}`] ?? 0;
      const B = world.C[to];
      if (cur < 3 && opinion(world, from, to) < -55 && B.ai > A.ai - 15 && B.ai > 40 && chance(world, 0.01)) {
        world.chipControls[`${from}>${to}`] = cur + 1;
        shiftOpinion(world, from, to, -6);
        log(world, 'econ', `${A.name} ${cur ? 'tightens' : 'imposes'} controls on chip and AI exports to ${B.name}.`, [from, to], true);
      } else if (cur && opinion(world, from, to) > 5 && chance(world, 0.03)) {
        delete world.chipControls[`${from}>${to}`];
        log(world, 'econ', `${A.name} lifts its chip export controls on ${B.name}.`, [from, to], true);
      }
    }
  }
}
