// Interstate war: declaration, monthly resolution, nuclear escalation and peace terms.
import { clamp, chance, randNorm, pairKey } from './util.js';
import {
  log, nameOf, opinion, shiftOpinion, allied, defenseAllies, isNeighbor, distanceKm, maxForces,
  sideOf, addMod, warsOf, atWar, recomputeOpinions,
} from './world.js';

export const GOALS = {
  subjugate: 'Subjugation',
  regime: 'Regime change',
  reparations: 'Reparations',
};

// Share of a backer's strength that arrives as weapons and money, without troops.
const BACKER_SHARE = 0.04;

// How much of a participant's strength actually reaches the theatre.
export function projection(world, id, theatre) {
  if (id === theatre) return 1.25; // fighting at home
  if (isNeighbor(world, id, theatre)) return 1;
  const c = world.C[id];
  const reach = 800 + 11000 * Math.sqrt(c.forces / maxForces(world));
  return 0.8 * clamp(reach / distanceKm(world, id, theatre), 0.05, 1);
}

export function sideStrength(world, war, side) {
  const theatre = war.defenders[0];
  const members = side === 'a' ? war.attackers : war.defenders;
  let s = 0;
  members.forEach((id, i) => {
    const commit = i === 0 ? (side === 'a' ? 0.8 : 1) : 0.6; // allies keep forces at home
    s += world.C[id].forces * projection(world, id, theatre) * commit * (0.5 + world.C[id].stability / 200);
  });
  for (const id of war.backers[side]) s += world.C[id].forces * BACKER_SHARE * projection(world, id, theatre);
  return s;
}

// Odds the attacker would eventually prevail, counting the allies likely to answer the call.
export function warOdds(world, attacker, defender) {
  const mock = {
    attackers: [attacker, ...world.ids.filter((o) => world.C[o].overlord === attacker)],
    defenders: [defender, ...defenseAllies(world, defender).filter((o) => o !== attacker && !allied(world, o, attacker))],
    backers: { a: [], d: [] },
  };
  const a = sideStrength(world, mock, 'a');
  const d = sideStrength(world, mock, 'd');
  return a / (a + d);
}

export function nuclearUmbrella(world, id) {
  if (world.C[id].nukes > 0) return true;
  return defenseAllies(world, id).some((o) => world.C[o].nukes > 0);
}

export function declareWar(world, attacker, defender, goal = 'reparations') {
  const A = world.C[attacker];
  const D = world.C[defender];
  const war = {
    id: ++world.warSeq,
    name: `${A.name}–${D.name} War`,
    attackers: [attacker],
    defenders: [defender],
    backers: { a: [], d: [] },
    score: 0,
    goal,
    intensity: 1,
    start: world.turn,
    stall: 0,
  };
  const provoked = opinion(world, attacker, defender) < -70 || D.infamy > 30;
  A.infamy = clamp(A.infamy + (provoked ? 15 : 30), 0, 100);
  if (A.democracy > 60 && !provoked) A.stability -= 6;
  world.wars.push(war);
  log(world, 'war', `${A.name} declares war on ${D.name}. Stated aim: ${GOALS[goal].toLowerCase()}.`, [attacker, defender], true);

  for (const o of world.ids) if (world.C[o].overlord === attacker && !sideOf(war, o)) war.attackers.push(o);
  for (const o of defenseAllies(world, defender)) {
    if (o === attacker || sideOf(war, o) || allied(world, o, attacker)) continue;
    if (o === world.player) {
      world.pending.push({
        type: 'call_to_arms',
        war: war.id,
        title: `${D.name} invokes your defence pact`,
        text: `${A.name} has attacked ${D.name}. Your treaty obliges you to come to its defence. Refusing will end the alliance and cost you standing with every other member.`,
        options: [
          { label: 'Honour the treaty', hint: `Join the war against ${A.name}` },
          { label: 'Stay out', hint: 'Leave the alliance; allies lose trust in you' },
        ],
      });
    } else if (chance(world, clamp(0.55 + opinion(world, o, defender) / 200, 0.3, 0.97))) {
      war.defenders.push(o);
      log(world, 'war', `${nameOf(world, o)} enters the war in defence of ${D.name}.`, [o, defender]);
    }
  }
  // Close partners rarely fight, but they do send weapons.
  for (const o of world.ids) {
    if (sideOf(war, o) || o === world.player) continue;
    if (opinion(world, o, defender) > 45 && opinion(world, o, attacker) < -20 && world.C[o].forces > D.forces * 0.5) war.backers.d.push(o);
  }
  world.global.tension = clamp(world.global.tension + 4 + 60 * Math.min(A.gdp, D.gdp) / 3e13, 0, 100);
  recomputeOpinions(world);
  return war;
}

export function joinWar(world, war, id, side) {
  if (sideOf(war, id)) return;
  (side === 'a' ? war.attackers : war.defenders).push(id);
  for (const s of ['a', 'd']) war.backers[s] = war.backers[s].filter((b) => b !== id);
  log(world, 'war', `${nameOf(world, id)} joins the ${war.name} on the side of ${nameOf(world, side === 'a' ? war.attackers[0] : war.defenders[0])}.`, [id], true);
  recomputeOpinions(world);
}

function nuclearStrike(world, war, user, target) {
  const U = world.C[user];
  const T = world.C[target];
  const mutual = T.nukes > 0;
  log(world, 'war', mutual
    ? `Nuclear weapons are used in the ${war.name}. ${U.name} and ${T.name} exchange strikes; cities on both sides are destroyed.`
    : `${U.name} uses nuclear weapons against ${T.name}. The taboo that held since 1945 is broken.`, [user, target], true);
  const hit = (c, share) => {
    c.gdp *= 1 - share;
    c.pop *= 1 - share / 6;
    c.forces *= 0.5;
    c.stability = clamp(c.stability - 35, 0, 100);
  };
  hit(T, mutual ? 0.3 : 0.2);
  if (mutual) hit(U, 0.3);
  U.infamy = 100;
  world.global.tension = 100;
  world.global.mods.push({ key: 'nuclear_winter', growth: mutual ? -4 : -2, stability: -6, until: world.turn + (mutual ? 36 : 18) });
  for (const o of world.ids) {
    if (o === user || allied(world, o, user)) continue;
    if (world.C[o].gdp > 3e11 && !world.sanctions[`${o}>${user}`]) world.sanctions[`${o}>${user}`] = { sev: 3, since: world.turn };
  }
  endWar(world, war, 'ceasefire');
}

export function resolveWars(world) {
  for (const war of [...world.wars]) {
    if (!world.wars.includes(war)) continue;
    const a = sideStrength(world, war, 'a');
    const d = sideStrength(world, war, 'd');
    const edge = (a - d) / (a + d || 1);
    const before = war.score;
    const k = war.intensity ?? 1;
    war.score = clamp(war.score + (5 * edge + randNorm(world) * 1.5) * k, -100, 100);
    war.stall = Math.abs(war.score - before) < 1.2 * k ? war.stall + 1 : Math.max(0, war.stall - 1);

    // Attrition: each side bleeds in proportion to what it faces.
    const bleed = (ids, enemyShare) => {
      ids.forEach((id, i) => {
        const c = world.C[id];
        // The public tires of a war in proportion to what it costs them.
        const burden = clamp(enemyShare * 2, 0.3, 1.2) * k;
        c.forces *= 1 - (i === 0 ? 0.022 : 0.008) * 2 * enemyShare * k;
        c.weariness = clamp(c.weariness + (i === 0 ? 0.55 : 0.2) * burden * (c.democracy > 60 && ids === war.attackers ? 1.4 : 1), 0, 45);
      });
    };
    bleed(war.attackers, d / (a + d || 1));
    bleed(war.defenders, a / (a + d || 1));

    const lead = { a: war.attackers[0], d: war.defenders[0] };
    const A = world.C[lead.a];
    const D = world.C[lead.d];

    // Nuclear thresholds. A nuclear state facing defeat on its own soil is the dangerous case.
    if (D.nukes > 0 && war.score > 55) {
      if (war.score > 70 && chance(world, 0.05)) { nuclearStrike(world, war, lead.d, lead.a); continue; }
      if (lead.a !== world.player) { endWar(world, war, 'limited_a'); continue; } // AI attackers stop short of the brink
      if (world.turn % 3 === 0) log(world, 'war', `${D.name} warns it will use nuclear weapons if the advance continues.`, [lead.a, lead.d], true);
    }
    if (A.nukes > 0 && war.score < -75) {
      if (chance(world, 0.012)) { nuclearStrike(world, war, lead.a, lead.d); continue; }
      if (world.turn % 4 === 0) log(world, 'war', `${A.name}, losing the war, raises its nuclear alert level.`, [lead.a, lead.d], true);
    }

    if (war.score >= 100) { endWar(world, war, 'attacker'); continue; }
    if (war.score <= -100) { endWar(world, war, 'defender'); continue; }

    aiPeace(world, war, lead, A, D);
  }
}

function aiPeace(world, war, lead, A, D) {
  const months = world.turn - war.start;
  const playerLeads = lead.a === world.player || lead.d === world.player;
  if (playerLeads) {
    // The AI side sues for peace when it is clearly losing; the player decides.
    const aiIsAttacker = lead.d === world.player;
    const aiPos = aiIsAttacker ? war.score : -war.score;
    const ai = aiIsAttacker ? A : D;
    const asked = world.pending.some((p) => p.type === 'peace_offer' && p.war === war.id);
    if (!asked && months > 6 && months % 6 === 0 && (aiPos < -35 || (war.stall > 8 && ai.weariness > 20))) {
      const concede = aiPos < -35;
      world.pending.push({
        type: 'peace_offer',
        war: war.id,
        concede,
        title: `${ai.name} proposes peace`,
        text: concede
          ? `${ai.name} offers to end the ${war.name} and pay reparations. The front stands at ${Math.round(Math.abs(war.score))}% in your favour.`
          : `After ${months} months of stalemate, ${ai.name} proposes a ceasefire along the current lines.`,
        options: [
          { label: 'Accept', hint: concede ? 'War ends; you receive reparations' : 'War ends with no winner' },
          { label: 'Fight on', hint: 'The war continues' },
        ],
      });
    }
    return;
  }
  if (months < 9) return;
  if (war.stall > 10 && Math.abs(war.score) < 30 && chance(world, 0.05)) return endWar(world, war, 'ceasefire');
  if (war.score > 45 && D.weariness > 28 && chance(world, 0.06)) return endWar(world, war, 'limited_a');
  if (war.score < -45 && A.weariness > 24 && chance(world, 0.08)) return endWar(world, war, 'limited_d');
  // Long wars run out of money and patience even without a decision on the battlefield.
  if (months > 30 && Math.abs(war.score) < 60 && chance(world, 0.0025 * (months / 12))) return endWar(world, war, 'ceasefire');
}

function reparations(world, winner, loser, share) {
  const amount = loser.gdp * share;
  loser.gdp -= amount;
  winner.gdp += amount * 0.6;
  addMod(world, loser, { key: 'reparations', growth: -1, stability: -4 }, 36);
}

// outcome: attacker | defender (total victory), limited_a | limited_d (negotiated win), ceasefire
export function endWar(world, war, outcome) {
  world.wars = world.wars.filter((w) => w !== war);
  world.pending = world.pending.filter((p) => p.war !== war.id);
  const a = war.attackers[0];
  const d = war.defenders[0];
  const A = world.C[a];
  const D = world.C[d];
  const ids = [a, d];

  if (outcome === 'attacker') {
    if (war.goal === 'subjugate') {
      D.overlord = a;
      for (const al of world.alliances) if (al.defense) al.members = al.members.filter((m) => m !== d);
      for (const o of world.ids) if (world.C[o].overlord === d) world.C[o].overlord = null;
      D.stability = clamp(D.stability - 15, 0, 100);
      D.forces *= 0.5;
      delete world.mem[pairKey(a, d)];
      log(world, 'war', `${D.name} capitulates. A government answering to ${A.name} takes power.`, ids, true);
      if (d === world.player) world.over = { reason: `Your government has fallen. ${D.name} now answers to ${A.name}.`, turn: world.turn };
    } else if (war.goal === 'regime') {
      D.democracy = clamp(D.democracy + (A.democracy - D.democracy) * 0.7, 2, 98);
      for (const al of world.alliances) if (al.defense && !al.members.includes(a)) al.members = al.members.filter((m) => m !== d);
      world.mem[pairKey(a, d)] = 60;
      D.stability = clamp(D.stability - 20, 0, 100);
      D.forces *= 0.5;
      D.aggression *= 0.5;
      log(world, 'war', `The government of ${D.name} is overthrown. ${A.name} installs a friendly administration.`, ids, true);
    } else {
      reparations(world, A, D, 0.05);
      D.forces *= 0.75;
      log(world, 'war', `${D.name} sues for peace and accepts ${A.name}'s terms, including reparations.`, ids, true);
    }
    A.stability = clamp(A.stability + 6, 0, 100);
  } else if (outcome === 'defender') {
    reparations(world, D, A, 0.04);
    A.stability = clamp(A.stability - 18, 0, 100);
    A.forces *= 0.75;
    D.stability = clamp(D.stability + 8, 0, 100);
    log(world, 'war', `${A.name}'s invasion of ${D.name} ends in defeat. ${A.name} withdraws and pays reparations.`, ids, true);
  } else if (outcome === 'limited_a') {
    reparations(world, A, D, 0.02);
    log(world, 'war', `The ${war.name} ends in a negotiated settlement favouring ${A.name}.`, ids, true);
  } else if (outcome === 'limited_d') {
    reparations(world, D, A, 0.02);
    A.stability = clamp(A.stability - 8, 0, 100);
    log(world, 'war', `The ${war.name} ends in a negotiated settlement favouring ${D.name}.`, ids, true);
  } else {
    log(world, 'war', `A ceasefire ends the fighting in the ${war.name}. Neither side achieved its aims.`, ids, true);
  }

  // Exhaustion keeps the peace for a decade; a settled claim is dropped for good.
  world.truces[pairKey(a, d)] = world.turn + 120;
  if (outcome === 'attacker' || outcome === 'defender') world.claims = world.claims.filter(([x, y]) => !((x === a && y === d) || (x === d && y === a)));

  // The grudge outlives the war, except where the loser's government was replaced.
  const reset = outcome === 'attacker' && war.goal !== 'reparations';
  for (const x of war.attackers) for (const y of war.defenders) {
    if (reset && x === a && y === d) continue;
    shiftOpinion(world, x, y, -30);
  }
  world.global.tension = clamp(world.global.tension - 3, 0, 100);
  recomputeOpinions(world);
}

export const playerWars = (world) => (world.player ? warsOf(world, world.player) : []);
export { atWar };
