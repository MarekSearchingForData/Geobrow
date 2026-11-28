// Regional flashpoints: named disputes with a tension level, seeded from data/seed/politics.json.
// Tension follows relations between the parties, jumps with incidents, eases with talks, and
// feeds both the chance of war and the markets that depend on the region.
import { clamp, chance, randNorm } from './util.js';
import { opinion, atWar, log, shiftOpinion } from './world.js';

export function initFlashpoints(world, pol) {
  world.flashpoints = (pol?.flashpoints ?? [])
    .map((f) => ({
      id: f.id,
      name: f.name,
      type: f.type ?? 'territorial',
      parties: (f.parties ?? []).filter((id) => world.C[id]),
      tension: clamp(f.tension ?? 40, 0, 100),
      offset: 0,
    }))
    .filter((f) => f.parties.length >= 2);
  // Whatever today's tension owes to things the model does not see is kept as an offset that fades.
  for (const f of world.flashpoints) f.offset = f.tension - structural(world, f);
}

function pairs(f) {
  const out = [];
  for (let i = 0; i < f.parties.length; i++) for (let j = i + 1; j < f.parties.length; j++) out.push([f.parties[i], f.parties[j]]);
  return out;
}

function structural(world, f) {
  let worst = 100;
  let war = false;
  let nat = 0;
  for (const [a, b] of pairs(f)) {
    worst = Math.min(worst, opinion(world, a, b));
    if (atWar(world, a, b)) war = true;
  }
  for (const id of f.parties) nat += world.C[id].pol.nationalism / f.parties.length;
  if (war) return 100;
  // Parties on the same side: the dispute is an insurgency they face together, so it tracks the fighting at home.
  if (worst > 30) return clamp(Math.max(...f.parties.map((id) => Math.max(world.C[id].civilWar, world.C[id].unrest))) + 10, 0, 95);
  return clamp(38 - worst * 0.45 + (nat - 50) * 0.3, 0, 95);
}

export const flashpointBetween = (world, a, b) => world.flashpoints.filter((f) => f.parties.includes(a) && f.parties.includes(b)).sort((x, y) => y.tension - x.tension)[0];

export function stepFlashpoints(world) {
  for (const f of world.flashpoints) {
    f.offset *= 0.985;
    const target = clamp(structural(world, f) + f.offset, 0, 100);
    f.tension = clamp(f.tension + (target - f.tension) * 0.1 + randNorm(world) * 1.2, 0, 100);
    if (f.tension >= 100 || pairs(f).some(([a, b]) => atWar(world, a, b))) { f.tension = 100; continue; }

    // Incidents are commoner the hotter the dispute already is.
    if (chance(world, 0.004 + f.tension / 2500)) {
      const [a, b] = pairs(f)[Math.floor((world.turn + f.name.length) % pairs(f).length)];
      const jump = 4 + Math.abs(randNorm(world)) * 6;
      f.offset += jump;
      // Parties on the same side face an insurgency together; the incident is an attack on one of them.
      if (opinion(world, a, b) > 30) {
        if (f.tension > 55) log(world, 'war', `${f.name}: insurgents mount a major attack in ${world.C[a].name}. The government vows to hit back.`, [a, b], false);
        continue;
      }
      shiftOpinion(world, a, b, -4);
      world.global.tension = clamp(world.global.tension + jump / 25, 0, 100); // one local incident barely moves the world
      const involved = a === world.player || b === world.player;
      if (f.tension > 55 || involved) log(world, 'war', incidentText(world, f, a, b), [a, b], f.tension + jump > 80 || involved);
    } else if (f.tension > 45 && chance(world, 0.006)) {
      f.offset -= 10;
      const [a, b] = pairs(f)[0];
      shiftOpinion(world, a, b, 5);
      log(world, 'diplo', `Talks over ${f.name} produce a de-escalation agreement between ${world.C[a].name} and ${world.C[b].name}.`, [a, b], f.tension > 70);
    }
  }
}

function incidentText(world, f, a, b) {
  const A = world.C[a].name;
  const B = world.C[b].name;
  switch (f.type) {
    case 'maritime': return `${f.name}: vessels from ${A} and ${B} collide in disputed waters. Both sides send reinforcements.`;
    case 'nuclear': return `${f.name}: missile tests and alerts by ${A} draw a show of force from ${B}.`;
    case 'proxy': return `${f.name}: ${A} and ${B} trade accusations after an attack by armed proxies.`;
    case 'resource': return `${f.name}: ${A} and ${B} clash over control of water and resources.`;
    case 'ethnic': return `${f.name}: communal violence flares, and ${A} and ${B} blame each other.`;
    default: return `${f.name}: forces of ${A} and ${B} exchange fire. Both sides report casualties.`;
  }
}

// Multiplier on the chance a government acts on a claim: wars come out of crises, not out of calm.
export function crisisFactor(world, a, b) {
  const f = flashpointBetween(world, a, b);
  if (!f) return 0.6;
  return clamp(0.15 + (f.tension - 40) / 28, 0.1, 2.4);
}
