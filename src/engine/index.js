// Public surface of the simulation engine.
import { attachGeo, recomputeOpinions } from './world.js';
import { attachFlows, stepFlows } from './flows.js';
import { resolvePending } from './actions.js';
import { applyEventChoice } from './events.js';

export * from './world.js';
export { tick } from './sim.js';
export { act, check, COST, LABEL, allianceScore, peaceAccept } from './actions.js';
export { GOALS, warOdds, sideStrength, nuclearUmbrella, projection } from './wars.js';
export { clamp, dateLabel, fmtMoney, pairKey } from './util.js';
export { DESKS, deskRoster, deskPrompt, briefing, applyPlan, applyDeskReply } from './agents.js';
export { COMMODITIES, supplyShare, foodStress } from './markets.js';
export { computeAccess, chipLeverage, frontier } from './airace.js';
export { FAMILIES, describe, grievance, isDemocracy, holdsElections } from './politics.js';
export { flashpointBetween } from './flashpoints.js';
export { cabinetPrompt, reviewPlan, executePlan, directOrder, countryIn } from './cabinet.js';
export { LEVELS, winterLossFor, escalationRisk } from './doom.js';
export { agenda, acknowledge, unacknowledge } from './advisor.js';
export { FAITHS, BRANCHES, describeFaith, sectarianTension, faithAffinity } from './religion.js';
export { MISSIONS, CP_POS, unitsOf, unitsAt, unitStrength, unitName, placeName, unitPosition, canStation, armyPresence, isCp, travelMonths } from './military.js';
export { SHOCKS, SCENARIOS, fireShock, applyScenario } from './scenarios.js';
export { network, knowledge, openness, estimate, confidence, recentActivity, reportsOn, briefPrompt, composeBrief } from './intel.js';
export { FLOW_GROUPS, flowLinks, tradeProfile, routeOf, pairTrade } from './flows.js';

// Answer a queued decision (event choice, call to arms, peace offer).
export function decide(world, index, option) {
  const p = resolvePending(world, index, option);
  if (p?.type === 'event') applyEventChoice(world, p, option);
  recomputeOpinions(world);
}

export const save = (world) => JSON.stringify(world);

export function load(json, geo, flows = null) {
  const world = JSON.parse(json);
  attachGeo(world, geo);
  attachFlows(world, flows);
  recomputeOpinions(world);
  return world;
}
