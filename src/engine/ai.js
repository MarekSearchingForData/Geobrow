// How governments other than the player behave. Larger powers act more often.
import { clamp, chance, rand, weightedPick, pairKey } from './util.js';
import {
  opinion, allied, atWar, warsOf, power, sanctionOn, neighborsOf, hasTradeDeal, deficitPct, isNeighbor,
  sphereOf, log,
} from './world.js';
import { act, check, allianceScore, COST } from './actions.js';
import { warOdds, nuclearUmbrella } from './wars.js';
import { crisisFactor } from './flashpoints.js';
import { pairTrade } from './flows.js';
import { recordNote } from './intel.js';

function budget(world, c) {
  const b = c.budget;
  const fighting = warsOf(world, c.id).length > 0;
  const threat = neighborsOf(world, c.id).some((n) => world.C[n] && opinion(world, c.id, n) < -40 && world.C[n].forces > c.forces * 0.8);
  const deficit = deficitPct(c, world);
  let { mil, social, invest } = b;
  if (fighting) mil += 0.25;
  else if (mil > Math.max(c.norm.mil, threat ? 4 : 0) + 0.3) mil -= 0.25; // demobilise after a war
  else if (threat && mil < 4) mil += 0.08;
  if (c.stability < 40 && deficit < 7) social += 0.15;
  if (deficit > 5 || c.debt > 120) {
    social -= 0.12;
    if (!fighting && !threat) mil -= 0.05;
  } else if (deficit < 1 || c.debt < c.debt0 * 0.8) {
    // Fiscal room gets spent.
    invest += 0.05;
    social += 0.05;
  }
  act(world, c.id, { type: 'budget', budget: { mil: clamp(mil, c.norm.mil * 0.7, fighting ? 25 : Math.max(8, c.norm.mil)), social: clamp(social, c.norm.social - 4, c.norm.social + 4), invest: clamp(invest, 1.5, 8) } });
}

function considerWar(world, c) {
  // A decision for war takes months to carry out: mobilisation, positioning, pretext. The plan can
  // leak to a spy network, and it is called off if the moment passes.
  if (c.warPlan) {
    const { target, goal, at } = c.warPlan;
    const off = c.overlord || warsOf(world, c.id).length || c.stability < 35 || atWar(world, c.id, target) || allied(world, c.id, target) || opinion(world, c.id, target) > -25;
    if (off) { c.warPlan = null; return false; }
    if (world.turn < at) return true;
    c.warPlan = null;
    c.influence = Math.max(c.influence, COST.war); // a government set on war finds the political capital
    if (check(world, c.id, { type: 'war', target, goal }).ok) act(world, c.id, { type: 'war', target, goal });
    return true;
  }
  if (c.overlord || warsOf(world, c.id).length || c.stability < 40 || c.weariness > 8) return false;
  for (const [a, target, goal] of world.claims) {
    if (a !== c.id) continue;
    const T = world.C[target];
    if (atWar(world, a, target) || allied(world, a, target) || T.overlord === a) continue;
    if ((world.truces[pairKey(a, target)] ?? 0) > world.turn) continue;
    if (opinion(world, a, target) > -35) continue;
    const odds = warOdds(world, a, target);
    // Nuclear deterrence does most of the work of keeping great powers apart.
    const deterred = nuclearUmbrella(world, target) ? 0.08 : 1;
    // Wars grow out of crises: a hot flashpoint and a nationalist government make the leap likelier.
    const p = 0.02 * c.aggression * (0.7 + c.pol.nationalism / 170) * crisisFactor(world, a, target) * clamp((odds - 0.55) * 4, 0, 1) * deterred * (1 + world.global.tension / 100);
    if (!chance(world, p)) continue;
    if (!check(world, a, { type: 'war', target, goal: goal ?? 'reparations' }).reason?.startsWith('Needs') && !check(world, a, { type: 'war', target, goal: goal ?? 'reparations' }).ok) continue;
    c.warPlan = { target, goal: goal ?? 'reparations', at: world.turn + 2 + Math.floor(rand(world) * 4) };
    // Half the time the build-up is too big to hide.
    if (chance(world, 0.5)) {
      recordNote(world, a, `is massing troops and equipment near ${T.name}`);
      if (target === world.player || T.gdp > 5e11 || c.gdp > 1e12) log(world, 'war', `Satellite images show ${c.name} massing troops and equipment near ${T.name}.`, [a, target], true);
    }
    return true;
  }
  return false;
}

function diplomacy(world, c) {
  const others = world.ids.filter((o) => o !== c.id);
  const big = c.gdp > 1e12;
  const roll = rand(world);
  // A yearly plan from a language-model government (see agents.js) steers whom to court and whom to isolate.
  const focus = c.focus && c.focus.until > world.turn ? c.focus : { court: [], pressure: [] };

  if (roll < 0.3) {
    // Court a useful partner: someone lukewarm-to-friendly, weighted toward neighbours and big economies.
    const t = weightedPick(world, others, (o) => {
      const op = opinion(world, c.id, o);
      if (op < -10 || op > 70 || atWar(world, c.id, o)) return 0;
      return (isNeighbor(world, c.id, o) ? 3 : 1) * Math.sqrt(world.C[o].gdp / 1e11) * (focus.court.includes(o) ? 8 : 1);
    });
    if (t) act(world, c.id, { type: 'improve', target: t });
  } else if (roll < 0.36) {
    if ((world._cache.tradeCount?.[c.id] ?? 0) > 14) return;
    const t = weightedPick(world, others, (o) => (!hasTradeDeal(world, c.id, o) && check(world, c.id, { type: 'trade', target: o }).ok ? Math.sqrt(world.C[o].gdp / 1e11) * (isNeighbor(world, c.id, o) ? 3 : 1) : 0));
    if (t) act(world, c.id, { type: 'trade', target: t });
  } else if (roll < 0.55) {
    // Punish aggressors and rivals.
    const t = weightedPick(world, others, (o) => {
      const op = opinion(world, c.id, o);
      const marked = focus.pressure.includes(o);
      // Sanctioning a major trading partner is self-harm: governments only do it to a proven aggressor.
      if (big && world.trade && (pairTrade(world, c.id, o) * 1e9) / c.gdp0 > 0.012 && world.C[o].infamy < 40 && !marked) return 0;
      if (op > (marked ? 0 : -45) || allied(world, c.id, o) || sanctionOn(world, c.id, o) >= 2) return 0;
      return (world.C[o].infamy + 10) * (o === world.player ? 1.5 : 1) * (marked ? 8 : 1);
    });
    if (t && big) act(world, c.id, { type: 'sanction', target: t, sev: world.C[t].infamy > 50 ? 3 : 2 });
    else if (t) act(world, c.id, { type: 'denounce', target: t });
  } else if (roll < 0.62) {
    // Old quarrels fade: sanctions come off once relations recover.
    const t = others.find((o) => sanctionOn(world, c.id, o) && opinion(world, c.id, o) > -5 && world.C[o].infamy < 15);
    if (t) act(world, c.id, { type: 'lift', target: t });
  } else if (roll < 0.7 && big) {
    // Great powers buy friends among the unaligned.
    const t = weightedPick(world, others, (o) => {
      const O = world.C[o];
      const op = opinion(world, c.id, o);
      return O.gdp < c.gdp * 0.1 && op > -20 && op < 50 && !O.overlord ? 1 + (O.stability < 40 ? 2 : 0) : 0;
    });
    if (t) act(world, c.id, { type: 'aid', target: t });
  } else if (roll < 0.72) {
    // Pacts are for governments that feel threatened.
    if (!neighborsOf(world, c.id).some((n) => world.C[n] && opinion(world, c.id, n) < -40) && !world.claims.some(([, y]) => y === c.id)) return;
    const t = others.filter((o) => !allied(world, c.id, o) && opinion(world, c.id, o) > 55).sort((x, y) => allianceScore(world, c.id, y) - allianceScore(world, c.id, x))[0];
    if (t && t !== world.player && check(world, c.id, { type: 'alliance', target: t }).ok && world.alliances.filter((a) => a.bilateral && a.members.includes(c.id)).length < 3) act(world, c.id, { type: 'alliance', target: t });
  } else if (roll < 0.8 && c.aggression > 0.35) {
    const t = weightedPick(world, others, (o) => (opinion(world, c.id, o) < -50 && !allied(world, c.id, o) && world.C[o].stability < 55 ? 1 : 0));
    if (t) act(world, c.id, { type: 'destabilize', target: t });
  } else if (roll < 0.83) {
    // Arm a friend who is under attack.
    for (const w of world.wars) {
      const d = w.defenders[0];
      if (w.attackers.includes(c.id) || w.defenders.includes(c.id) || w.backers.d.includes(c.id)) continue;
      if (opinion(world, c.id, d) > 40 && opinion(world, c.id, w.attackers[0]) < -15 && c.forces > 5) {
        act(world, c.id, { type: 'arm', war: w.id, side: 'd' });
        break;
      }
    }
  }
}

function nuclearAmbition(world, c) {
  if (c.nukes > 0 || c.nukeProgress != null || c.tech < 40 || c.overlord) return;
  // Proliferation pressure: a hostile nuclear neighbour and no umbrella.
  if (c.gdp < 1e11 || nuclearUmbrella(world, c.id)) return;
  const threatened = world.ids.some((o) => world.C[o].nukes > 0 && opinion(world, c.id, o) < -50 && (isNeighbor(world, c.id, o) || world.claims.some(([x, y]) => x === o && y === c.id)));
  if (threatened && chance(world, 0.002 * (1 + c.aggression * 3)) && check(world, c.id, { type: 'nuke' }).ok) act(world, c.id, { type: 'nuke' });
}

export function runAI(world) {
  for (const id of world.ids) {
    if (id === world.player || world.over) continue;
    const c = world.C[id];
    if (world.turn % 3 === id.charCodeAt(0) % 3) budget(world, c);
    if (considerWar(world, c)) continue;
    nuclearAmbition(world, c);
    // Activity scales with weight in the world: the top powers move most months.
    const p = clamp(0.06 + power(world, c) / 12, 0.06, 0.8);
    if (chance(world, p)) diplomacy(world, c);
  }
}

export { log };
