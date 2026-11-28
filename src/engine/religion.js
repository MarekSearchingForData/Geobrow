// Religion as demography and as a political force. Each country has a religious composition
// (data/seed/religion.json, from Pew Research and similar sources; see docs/research-religion.md).
// How much it matters to a state's behaviour depends on how far religion shapes that state
// (pol.religious, 0 secular to 100 clerical rule):
//   - governments that share a faith lean toward each other, more so when both are religious;
//     Sunni-led and Shia-led religious states are rivals;
//   - mixed societies under a religious or nationalist government carry sectarian tension,
//     which can break out as communal violence or persecution;
//   - publics side with co-religionists who are attacked or persecuted abroad.
// The model describes these dynamics; it takes no view on any faith.
import { clamp, chance, randRange } from './util.js';
import { log, addMod, shiftOpinion, neighborsOf, warsOf, opinion, recomputeOpinions } from './world.js';

export const FAITHS = {
  christian: 'Christian', muslim: 'Muslim', hindu: 'Hindu', buddhist: 'Buddhist', jewish: 'Jewish',
  folk: 'Folk and traditional', other: 'Other religions', unaffiliated: 'Unaffiliated',
};
export const BRANCHES = { catholic: 'Catholic', protestant: 'Protestant', orthodox: 'Orthodox', sunni: 'Sunni', shia: 'Shia' };
const PARENT = { catholic: 'christian', protestant: 'christian', orthodox: 'christian', sunni: 'muslim', shia: 'muslim' };

// Rough regional compositions for the few countries the data file may lack.
const FALLBACK = {
  'Europe & Central Asia': { christian: 65, unaffiliated: 25, muslim: 8, other: 2 },
  'Latin America & Caribbean': { christian: 88, unaffiliated: 9, folk: 2, other: 1 },
  'North America': { christian: 66, unaffiliated: 28, other: 6 },
  'Sub-Saharan Africa': { christian: 60, muslim: 32, folk: 6, unaffiliated: 2 },
  'Middle East, North Africa, Afghanistan & Pakistan': { muslim: 93, christian: 4, other: 3 },
  'South Asia': { hindu: 55, muslim: 35, buddhist: 5, christian: 3, other: 2 },
  'East Asia & Pacific': { buddhist: 30, unaffiliated: 30, christian: 20, muslim: 12, folk: 8 },
};

export function initReligion(world, rel) {
  const table = rel?.countries ?? {};
  for (const id of world.ids) {
    const c = world.C[id];
    const d = table[id];
    const src = d ?? FALLBACK[c.region] ?? { unaffiliated: 100 };
    const shares = {};
    let total = 0;
    for (const k of Object.keys(FAITHS)) { shares[k] = Math.max(0, Number(src[k]) || 0); total += shares[k]; }
    for (const k of Object.keys(shares)) shares[k] = total ? shares[k] / total : 0;
    const branch = {};
    for (const k of Object.keys(BRANCHES)) if (Number(d?.branches?.[k]) > 0) branch[k] = Number(d.branches[k]) / 100;
    c.faith = { shares, branch, state: typeof d?.state_religion === 'string' ? d.state_religion.slice(0, 60) : null, sourced: !!d };
    summarise(c);
  }
  world.holySites = (rel?.holy_sites ?? []).filter((s) => world.C[s.country]).map((s) => ({ name: String(s.name).slice(0, 60), country: s.country, faiths: (s.faiths ?? []).filter((f) => FAITHS[f]) }));
  // Sectarian tension present on day one is already part of each country's real stability.
  for (const id of world.ids) world.C[id].faith.tension0 = sectarianTension(world.C[id]);
}

// Derived fields: the largest faith, its leading branch, and how mixed the country is.
function summarise(c) {
  const f = c.faith;
  const [major, share] = Object.entries(f.shares).sort((a, b) => b[1] - a[1])[0];
  f.major = major;
  f.majorShare = share;
  const kin = Object.entries(f.branch).filter(([k]) => PARENT[k] === major).sort((a, b) => b[1] - a[1]);
  f.majorBranch = kin.length && kin[0][1] >= share * 0.5 ? kin[0][0] : null;
  // Fractionalisation among believers, scaled by the believing share. The unaffiliated are not a
  // community in this sense, and today only the Sunni-Shia divide is counted as a split within a faith.
  const R = 1 - f.shares.unaffiliated;
  const groups = [];
  for (const [k, v] of Object.entries(f.shares)) {
    if (k === 'unaffiliated') continue;
    if (k === 'muslim') {
      const sunni = Math.min(v, f.branch.sunni ?? 0);
      const shia = Math.min(v - sunni, f.branch.shia ?? 0);
      groups.push(sunni, shia, Math.max(0, v - sunni - shia));
    } else groups.push(v);
  }
  f.diversity = R > 0.05 ? clamp((1 - groups.reduce((t, v) => t + (v / R) ** 2, 0)) * R, 0, 1) : 0;
  // The largest community that is not the governing majority's own: another faith, or the other branch of Islam.
  f.minority = null;
  f.minorityShare = 0;
  if (major !== 'unaffiliated') {
    const others = Object.entries(f.shares).filter(([k]) => k !== major && k !== 'unaffiliated');
    if (major === 'muslim' && (f.majorBranch === 'sunni' || f.majorBranch === 'shia')) {
      const other = f.majorBranch === 'sunni' ? 'shia' : 'sunni';
      if (f.branch[other]) others.push([other, f.branch[other]]);
    }
    others.sort((x, y) => y[1] - x[1]);
    if (others[0] && others[0][1] >= 0.04) [f.minority, f.minorityShare] = others[0];
  }
}

export function describeFaith(c) {
  const f = c.faith;
  const name = f.majorBranch ? BRANCHES[f.majorBranch] : FAITHS[f.major];
  const pct = Math.round(f.majorShare * 100);
  return f.major === 'unaffiliated' ? `${pct}% unaffiliated` : `${pct}% ${FAITHS[f.major]}${f.majorBranch ? `, mostly ${name}` : ''}`;
}

// Does this country identify with a faith or branch key?
const identifies = (c, key) => c.faith.major === key || c.faith.majorBranch === key;

// Kinship or rivalry between two governments from religion, in opinion points.
export function faithAffinity(A, B) {
  const a = A.faith;
  const b = B.faith;
  if (!a || !b) return 0;
  const r = (A.pol.religious + B.pol.religious) / 200; // how far religion shapes both states
  if (a.major === 'unaffiliated' || b.major === 'unaffiliated') return a.major === b.major ? 2 : -3 * r;
  if (a.major !== b.major) return -7 * r * r;
  if (a.majorBranch && b.majorBranch && a.majorBranch !== b.majorBranch) {
    // Sunni-led and Shia-led religious states are rivals; Christian branches matter far less today.
    return a.major === 'muslim' ? 2 - 22 * Math.max(0, r - 0.3) : 3 + 2 * r; // secular governments barely register the divide
  }
  return 3 + 9 * r + (a.majorBranch && a.majorBranch === b.majorBranch ? 2 + 4 * r : 0);
}

// 0..100: pressure between religious communities inside a country.
export function sectarianTension(c) {
  const f = c.faith;
  const drive = 0.35 + c.pol.religious / 100 + Math.max(0, c.pol.nationalism - 50) / 120 + (c.pol.populist ? 0.15 : 0);
  return clamp(f.diversity * drive * 62 + c.civilWar * 0.15 + (c.unrest ?? 0) * 0.2, 0, 100);
}
// Stability lost to sectarian tension that has built up since the start.
export const sectarianDrag = (c) => Math.max(0, sectarianTension(c) - (c.faith.tension0 ?? 0)) * 0.25;

const kinStates = (world, key, except) => world.ids.filter((o) => !except.includes(o) && identifies(world.C[o], key));

export function stepReligion(world) {
  let changed = false;
  for (const id of world.ids) {
    const c = world.C[id];
    const f = c.faith;
    const tension = sectarianTension(c);
    const minorityName = f.minority ? (BRANCHES[f.minority] ?? FAITHS[f.minority]) : null;

    // Communal violence in mixed societies under pressure.
    if (f.minority && tension > 22 && chance(world, 0.0004 * tension * (c.stability < 45 ? 1.6 : 1))) {
      addMod(world, c, { key: 'communal', stability: -5, growth: -0.3 }, 12);
      for (const o of kinStates(world, f.minority, [id])) if (world.C[o].pol.religious > 35) shiftOpinion(world, id, o, -5);
      if (c.gdp > 1.5e11 || id === world.player) log(world, 'event', `Communal violence in ${c.name}: clashes between ${BRANCHES[f.minority] ? BRANCHES[f.majorBranch] : FAITHS[f.major]} and ${minorityName} communities leave many dead.`, [id], c.gdp > 8e11 || id === world.player);
    }
    // Persecution: a religious or nationalist government turns the state on a minority.
    if (id !== world.player && f.minority && tension > 40 && c.democracy < 55 && !c.mods.some((m) => m.key === 'persecution') && chance(world, 0.0025)) {
      addMod(world, c, { key: 'persecution', stability: 2, growth: -0.4 }, 36);
      c.infamy = clamp(c.infamy + 4, 0, 100);
      const kin = kinStates(world, f.minority, [id]);
      for (const o of kin) shiftOpinion(world, id, o, -(4 + world.C[o].pol.religious / 12));
      for (const n of neighborsOf(world, id)) if (world.C[n] && identifies(world.C[n], f.minority)) addMod(world, world.C[n], { key: `refugees_${id}`, stability: -3 }, 24);
      log(world, 'event', `${c.name} moves against its ${minorityName} minority: places of worship are closed and community leaders arrested.${kin.length ? ` Governments of ${minorityName}-majority countries protest.` : ''}`, [id], c.gdp > 3e11);
    }
    // Yearly drift: wealth secularises; hardship and anger bring religion back into politics.
    if (world.turn % 12 === 0) {
      const gdppc = c.gdp / c.pop;
      if (gdppc > 18000 && f.major !== 'unaffiliated' && f.shares[f.major] > 0.2) {
        const d = 0.0012;
        f.shares[f.major] -= d;
        f.shares.unaffiliated += d;
      }
      if (c.stability < 38 && c.pol.religious < 90 && f.major !== 'unaffiliated' && f.majorShare > 0.6) { c.pol.religious = clamp(c.pol.religious + 0.8, 0, 100); changed = true; } else if (gdppc > 30000 && c.pol.religious > 5 && c.pol.family !== 'theocracy') c.pol.religious = clamp(c.pol.religious - 0.25, 0, 100);
      summarise(c);
    }
  }

  // Solidarity: governments and publics side with co-religionists under attack by outsiders.
  for (const w of world.wars) {
    const A = world.C[w.attackers[0]];
    const D = world.C[w.defenders[0]];
    if (A.faith.major === D.faith.major && A.faith.majorBranch === D.faith.majorBranch) continue;
    const key = D.faith.majorBranch ?? D.faith.major;
    if (key === 'unaffiliated') continue;
    for (const o of kinStates(world, key, [A.id, D.id])) {
      const O = world.C[o];
      if (O.pol.religious < 30 || opinion(world, o, A.id) < -70) continue;
      shiftOpinion(world, o, A.id, -0.5 * (O.pol.religious / 100) * (w.intensity ?? 1));
    }
  }
  if (changed) recomputeOpinions(world);
}

// A populist or nationalist government in a religiously uniform country often governs in the majority faith's name.
export function onNationalistWin(world, c) {
  if (c.faith.major !== 'unaffiliated' && c.faith.majorShare > 0.7 && c.pol.religious > 20) c.pol.religious = clamp(c.pol.religious + randRange(world, 4, 14), 0, 100);
}

// What a revolution captured by clerics is called in this country.
export const clericalState = (c) => (c.faith.major === 'muslim' ? 'an Islamic state' : c.faith.major === 'unaffiliated' ? 'a state under religious law' : `a ${FAITHS[c.faith.major]} religious state`);

// The player's (or a government's) stance toward religion. Returns a description of what changed.
export function setFaithPolicy(world, id, stance) {
  const c = world.C[id];
  const f = c.faith;
  if (stance === 'appeal') {
    // Speak for the faith abroad.
    const key = f.majorBranch ?? f.major;
    let n = 0;
    for (const o of world.ids) {
      if (o === id) continue;
      const O = world.C[o];
      if (identifies(O, key) || O.faith.major === f.major) { shiftOpinion(world, id, o, 3 + O.pol.religious / 18); n++; } else if (O.pol.religious > 55) shiftOpinion(world, id, o, -2);
    }
    c.pol.religious = clamp(c.pol.religious + 4, 0, 100);
    return `You present ${c.name} as a voice for ${BRANCHES[f.majorBranch] ?? FAITHS[f.major]} believers. ${n} governments warm to you; religious states of other faiths take note.`;
  }
  if (stance === 'secular') {
    const backlash = f.majorShare > 0.75 && c.pol.religious > 45;
    c.pol.religious = clamp(c.pol.religious - 12, 0, 100);
    addMod(world, c, { key: 'faith_policy', stability: backlash ? -6 : f.diversity > 0.35 ? 3 : 0 }, 18);
    return backlash ? 'Religion is pushed back from the state. Clerics and the devout majority are angry.' : 'Religion is pushed back from the state. Minorities breathe easier.';
  }
  // favour the majority faith
  c.pol.religious = clamp(c.pol.religious + 10, 0, 100);
  const mixed = f.diversity > 0.3;
  addMod(world, c, { key: 'faith_policy', stability: mixed ? -4 : 3 }, 18);
  if (f.minority) for (const o of kinStates(world, f.minority, [id])) if (world.C[o].pol.religious > 30) shiftOpinion(world, id, o, -5);
  return mixed ? 'The state now favours the majority faith. In a mixed country that sets communities against each other.' : 'The state now favours the majority faith. The devout majority approves.';
}

export { warsOf };
