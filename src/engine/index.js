// Public surface of the simulation engine.
import { attachGeo, recomputeOpinions } from './world.js';
import { resolvePending } from './actions.js';
import { applyEventChoice } from './events.js';

export * from './world.js';
export { tick } from './sim.js';
export { act, check, COST, LABEL, allianceScore, peaceAccept } from './actions.js';
export { GOALS, warOdds, sideStrength, nuclearUmbrella, projection } from './wars.js';
export { clamp, dateLabel, fmtMoney, pairKey } from './util.js';
export { DESKS, deskRoster, deskPrompt, briefing, applyPlan, applyDeskReply } from './agents.js';

// Answer a queued decision (event choice, call to arms, peace offer).
export function decide(world, index, option) {
  const p = resolvePending(world, index, option);
  if (p?.type === 'event') applyEventChoice(world, p, option);
  recomputeOpinions(world);
}

export const save = (world) => JSON.stringify(world);

export function load(json, geo) {
  const world = JSON.parse(json);
  attachGeo(world, geo);
  recomputeOpinions(world);
  return world;
}
