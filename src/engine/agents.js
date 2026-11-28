// Language-model governments. A model is briefed on a handful of countries once a year and
// returns a plan for each: a public stance, a posture, and a few concrete moves. The engine
// treats the reply as untrusted: every move goes through the same check() the player faces,
// and anything malformed is dropped. The monthly rule-based AI then carries the plan out.
import { clamp } from './util.js';
import {
  opinion, warsOf, alliancesOf, sanctionOn, ranking, log, power, deficitPct, nameOf, sideOf, sphereOf,
} from './world.js';
import { act, check } from './actions.js';
import { warOdds, GOALS } from './wars.js';
import { describe, grievance } from './politics.js';
import { describeFaith, sectarianTension } from './religion.js';

export const DESKS = [
  ['North America', 'North America'],
  ['Latin America & Caribbean', 'Latin America'],
  ['Europe & Central Asia', 'Europe and Central Asia'],
  ['Middle East, North Africa, Afghanistan & Pakistan', 'Middle East and North Africa'],
  ['Sub-Saharan Africa', 'Sub-Saharan Africa'],
  ['South Asia', 'South Asia'],
  ['East Asia & Pacific', 'East Asia and Pacific'],
];

const MOVES = ['improve', 'aid', 'trade', 'alliance', 'denounce', 'sanction', 'lift', 'destabilize', 'arm', 'war', 'peace'];
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

// The strongest independent governments in each region, excluding the player.
export function deskRoster(world, perDesk = 5) {
  const rank = ranking(world).map((r) => r.id);
  return DESKS.map(([region, label]) => ({
    region,
    label,
    ids: rank.filter((id) => world.C[id].region === region && id !== world.player && !world.C[id].overlord).slice(0, perDesk),
  })).filter((d) => d.ids.length);
}

export function briefing(world, id) {
  const c = world.C[id];
  const others = world.ids.filter((o) => o !== id && world.C[o].gdp > 1.5e11).map((o) => [o, Math.round(opinion(world, id, o))]).sort((a, b) => b[1] - a[1]);
  const rank = ranking(world).findIndex((r) => r.id === id) + 1;
  return {
    id,
    name: c.name,
    rank,
    regime: describe(c),
    religion: `${describeFaith(c)}; religion in the state ${Math.round(c.pol.religious)}/100; sectarian tension ${Math.round(sectarianTension(c))}/100`,
    ...(world.notes?.[id] ? { analyst_notes: world.notes[id].slice(0, 700) } : {}),
    public_anger: round(grievance(world, c)),
    ai_capability: round(c.ai),
    food_stress: round(c.foodStress ?? 0, 1),
    flashpoints: world.flashpoints.filter((f) => f.parties.includes(id)).map((f) => ({ name: f.name, tension: Math.round(f.tension), with: f.parties.filter((x) => x !== id) })),
    gdp_bn: round(c.gdp / 1e9),
    growth_pct: round(c.growth, 1),
    stability: round(c.stability),
    debt_pct: round(c.debt),
    deficit_pct: round(deficitPct(c, world), 1),
    inflation_pct: round(c.inflation, 1),
    forces: round(c.forces, 1),
    warheads: c.nukes,
    budget_pct_gdp: { mil: round(c.budget.mil, 1), social: round(c.budget.social, 1), invest: round(c.budget.invest, 1) },
    influence: Math.floor(c.influence),
    blocs: alliancesOf(world, id).map((a) => a.name),
    clients: sphereOf(world, id),
    civil_war: c.civilWar > 0,
    wars: warsOf(world, id).map((w) => ({ name: w.name, side: sideOf(w, id) === 'a' ? 'attacker' : 'defender', against: (sideOf(w, id) === 'a' ? w.defenders : w.attackers)[0], front: Math.round(sideOf(w, id) === 'a' ? w.score : -w.score), months: world.turn - w.start })),
    friends: others.slice(0, 4),
    rivals: others.slice(-4).reverse(),
    claims_on: world.claims.filter(([a]) => a === id).map(([, b]) => ({ id: b, win_odds: round(warOdds(world, id, b), 2) })),
    sanctions_imposed: world.ids.filter((o) => sanctionOn(world, id, o)),
    sanctioned_by: world.ids.filter((o) => sanctionOn(world, o, id) && world.C[o].gdp > 5e11),
  };
}

export function deskPrompt(world, desk) {
  const headlines = world.log.filter((l) => l.major && l.t > world.turn - 14).slice(-18).map((l) => `${l.date}: ${l.text}`);
  const top = ranking(world).slice(0, 10).map((r) => `${r.id} ${r.power.toFixed(1)}`).join(', ');
  return `You are playing the governments of several countries in a geopolitical simulation game. It is ${world.date.y}. Decide each government's strategy for the coming year, separately, each pursuing its own national interest as its real-world character and regime type would. Governments do not share secrets with each other just because you play several.

World state
- Power ranking: ${top}
- Global tension ${Math.round(world.global.tension)}/100, oil $${Math.round(world.global.oil)}, food price index ${Math.round(world.markets.food)}, critical minerals ${Math.round(world.markets.minerals)}, chips ${Math.round(world.markets.chips)} (100 is normal)
- AI frontier ${Math.round(world.ai.frontier)}/100 (100 is transformative AI)
- Recent headlines:
${headlines.map((h) => `  - ${h}`).join('\n') || '  - (none)'}

Countries you govern (${desk.label}). Relations run from -100 (bitter) to 100 (close). "front" is war progress in that country's favour, -100..100. Country codes are ISO alpha-3.
${JSON.stringify(desk.ids.map((id) => briefing(world, id)))}

Available moves, each costing influence (improve 8, aid 6, trade 12, alliance 25, denounce 5, sanction 10, lift 3, destabilize 20, arm 10, war 30):
- improve / aid / trade / alliance / denounce / sanction / lift / destabilize: {"type", "target"}
- arm: {"type":"arm","target": the country to supply, which must be leading a side in a war}
- war: {"type":"war","target","goal":"reparations"|"regime"|"subjugate"} - rare, costly, and suicidal against nuclear-armed states or their allies
- peace: {"type":"peace","target": the enemy war leader}
Moves that are impossible or unaffordable are ignored. Most years a government makes one to three moves.

Reply with JSON only, in this shape, one entry per country you govern:
{"plans":[{"id":"XXX","stance":"one sentence the government would say publicly, under 160 characters","posture":"hawkish"|"steady"|"dovish","budget":{"mil":0,"social":0,"invest":0},"court":["ISO codes to draw closer this year, up to 3"],"pressure":["ISO codes to isolate this year, up to 3"],"moves":[]}]}
"budget" values are changes in percentage points of GDP, each between -1 and 1.`;
}

const idList = (world, v, self) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && world.C[x] && x !== self).slice(0, 3) : []);

// Applies one country's plan. Returns a short record of what was actually done.
export function applyPlan(world, id, plan) {
  const c = world.C[id];
  const done = [];
  if (!c || !plan || typeof plan !== 'object' || id === world.player || c.overlord) return done;

  if (c.aggr0 == null) c.aggr0 = c.aggression;
  const lean = plan.posture === 'hawkish' ? 1 : plan.posture === 'dovish' ? -1 : 0;
  c.aggression = clamp(c.aggr0 * (1 + 0.5 * lean) + 0.05 * lean, 0.01, 1);

  const b = plan.budget && typeof plan.budget === 'object' ? plan.budget : {};
  const delta = (k) => (Number.isFinite(Number(b[k])) ? clamp(Number(b[k]), -1, 1) : 0);
  act(world, id, { type: 'budget', budget: { mil: c.budget.mil + delta('mil'), social: clamp(c.budget.social + delta('social'), c.norm.social - 5, c.norm.social + 5), invest: c.budget.invest + delta('invest') } });

  c.focus = { court: idList(world, plan.court, id), pressure: idList(world, plan.pressure, id), until: world.turn + 12 };

  let wars = 0;
  for (const m of Array.isArray(plan.moves) ? plan.moves.slice(0, 4) : []) {
    if (!m || !MOVES.includes(m.type) || !world.C[m.target] || m.target === id) continue;
    let action = { type: m.type, target: m.target };
    if (m.type === 'war') {
      if (wars++ || warsOf(world, id).length) continue; // one war at a time
      if (warOdds(world, id, m.target) < 0.4) continue; // the general staff refuses a war it expects to lose
      action.goal = GOALS[m.goal] ? m.goal : 'reparations';
      c.influence = Math.max(c.influence, 30);
    } else if (m.type === 'sanction') {
      action.sev = Math.min(3, sanctionOn(world, id, m.target) + 2);
    } else if (m.type === 'arm') {
      const w = world.wars.find((x) => x.attackers[0] === m.target || x.defenders[0] === m.target);
      if (!w) continue;
      action = { type: 'arm', war: w.id, side: w.attackers[0] === m.target ? 'a' : 'd' };
    } else if (m.type === 'peace') {
      const w = world.wars.find((x) => (x.attackers[0] === id && x.defenders[0] === m.target) || (x.defenders[0] === id && x.attackers[0] === m.target));
      if (!w || w.attackers[0] === world.player || w.defenders[0] === world.player) continue; // the player negotiates in person
      const pos = w.attackers[0] === id ? w.score : -w.score;
      action = { type: 'peace', war: w.id, terms: pos > 45 ? 'demand' : pos < -45 ? 'concede' : 'white' };
    }
    if (!check(world, id, action).ok) continue;
    const res = act(world, id, action);
    if (res.ok && !res.rejected) done.push(`${m.type} ${m.target}`);
  }

  const stance = typeof plan.stance === 'string' ? plan.stance.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (stance) log(world, 'voice', `${c.name}: “${stance}”`, [id], power(world, c) > 1.2);
  return done;
}

// Applies a whole desk reply. Only countries on that desk's roster are accepted.
export function applyDeskReply(world, desk, reply) {
  const plans = Array.isArray(reply?.plans) ? reply.plans : [];
  const seen = new Set();
  let applied = 0;
  for (const p of plans) {
    if (!p || !desk.ids.includes(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    applyPlan(world, p.id, p);
    applied++;
  }
  return applied;
}

export { nameOf };
