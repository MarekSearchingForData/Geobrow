// Physical trade flows. The base matrix is real bilateral trade by commodity group (World Bank
// WITS / UN Comtrade, see scripts/fetch-flows.mjs). Each month every link is checked: is the
// exporter producing, is the route open, are the two governments still trading? What fails to
// arrive is a shortfall for the importer and lost revenue for the exporter.
import { clamp } from './util.js';
import { isNeighbor, atWar, warsOf } from './world.js';

export const FLOW_GROUPS = {
  fuels: { label: 'Fuels', hit: 0.8, cap: 4 },
  food: { label: 'Food', hit: 0.6, cap: 2.5 },
  ores: { label: 'Ores and metals', hit: 0.8, cap: 2.5 },
  electronics: { label: 'Electronics and machinery', hit: 0.3, cap: 3 },
  total: { label: 'All goods', hit: 0, cap: 0 },
};

const GULF = new Set(['SAU', 'ARE', 'KWT', 'QAT', 'BHR', 'IRQ', 'IRN']);
const MED_SOUTH = new Set(['MAR', 'DZA', 'TUN', 'LBY', 'EGY', 'ISR', 'LBN', 'SYR', 'JOR', 'PSE']);
const BLACK_SEA = { UKR: { food: 0.8, fuels: 0.3, ores: 0.7 }, RUS: { food: 0.6, fuels: 0.25, ores: 0.2 }, ROU: { food: 0.5 }, BGR: { food: 0.5 }, GEO: { ores: 0.6 }, KAZ: { fuels: 0.6, food: 0.3 }, AZE: { fuels: 0.3 } };
const HORMUZ_SHARE = { SAU: 0.65, ARE: 0.7, IRQ: 0.9 }; // the rest moves by pipeline to the Red Sea, Fujairah or Ceyhan
const PACIFIC_SOUTH = new Set(['CHL', 'PER', 'ECU']);

// Coarse shipping zone for a country, from its region and where its centre lies.
function zoneOf(world, id) {
  const c = world.C[id];
  const [lon, lat] = world.geo.centroids[id];
  if (GULF.has(id)) return 'gulf';
  if (MED_SOUTH.has(id) || id === 'TUR') return 'europe';
  switch (c.region) {
    case 'North America':
    case 'Latin America & Caribbean': return 'americas';
    case 'East Asia & Pacific': return lat < -10 ? 'oceania' : lon > 104 ? 'eastasia' : 'seasia';
    case 'South Asia': return 'southasia';
    case 'Sub-Saharan Africa': return lon > 28 && lat < 13 ? 'africa_e' : 'africa_w';
    case 'Europe & Central Asia': return lon > 46 && lat < 52 ? 'centralasia' : 'europe';
    default: return lon > 60 ? 'southasia' : 'redsea'; // Afghanistan, Pakistan; Oman, Yemen, Djibouti-side states
  }
}

// Chokepoints a cargo passes between two countries: [[id, share of the trade that uses it]].
export function routeOf(world, exp, imp, group) {
  if (isNeighbor(world, exp, imp)) return []; // pipelines, rail and trucks
  const key = `${exp}>${imp}>${group}`;
  const cache = (world._cache.routes ??= {});
  if (cache[key]) return cache[key];
  const zones = (world._cache.zones ??= {});
  const a = (zones[exp] ??= zoneOf(world, exp));
  const b = (zones[imp] ??= zoneOf(world, imp));
  const either = (x, y) => (a === x && y.includes(b)) || (b === x && y.includes(a));
  const r = [];
  if (a === 'gulf' && b !== 'gulf') r.push(['hormuz', group === 'fuels' ? HORMUZ_SHARE[exp] ?? 1 : 0.5]);
  if (b === 'gulf' && a !== 'gulf') r.push(['hormuz', imp === 'SAU' ? 0.25 : 0.5]); // dry cargo has more ways in than crude has out
  if (either('europe', ['gulf', 'southasia', 'eastasia', 'seasia', 'oceania', 'africa_e', 'redsea'])) {
    // Tankers have largely kept moving through the Red Sea; container lines divert round the Cape.
    r.push(['suez', group === 'fuels' ? 0.3 : 0.9]);
    r.push(['bab_el_mandeb', group === 'fuels' ? 0.3 : 0.9]);
  }
  if (either('redsea', ['southasia', 'eastasia', 'seasia', 'americas', 'africa_w'])) r.push(['bab_el_mandeb', 0.6]);
  if (either('eastasia', ['gulf', 'southasia', 'europe', 'africa_e', 'africa_w', 'redsea'])) r.push(['malacca', 0.85]);
  if ((exp === 'TWN' || imp === 'TWN') && a !== b) r.push(['taiwan_strait', 0.8]);
  else if ((['JPN', 'KOR'].includes(exp) || ['JPN', 'KOR'].includes(imp)) && either('eastasia', ['gulf', 'southasia', 'europe', 'africa_e', 'africa_w', 'seasia', 'redsea'])) r.push(['taiwan_strait', 0.5]);
  else if ((exp === 'CHN' || imp === 'CHN') && either('eastasia', ['gulf', 'southasia', 'europe', 'africa_e', 'africa_w', 'redsea'])) r.push(['taiwan_strait', 0.3]);
  const bs = BLACK_SEA[exp]?.[group];
  if (bs && b !== 'centralasia') r.push(['turkish_straits', bs]);
  if (exp === 'RUS' && group === 'fuels' && b === 'europe') r.push(['danish_straits', 0.35]);
  if (either('americas', ['eastasia']) && (exp === 'USA' || imp === 'USA')) r.push(['panama', 0.2]);
  if ((PACIFIC_SOUTH.has(exp) || PACIFIC_SOUTH.has(imp)) && either('americas', ['europe'])) r.push(['panama', 0.5]);
  cache[key] = r;
  return r;
}

export function attachFlows(world, flows) {
  Object.defineProperty(world, 'trade', { value: flows ?? null, enumerable: false, writable: true });
  if (!flows) return;
  // Index total two-way trade per pair for the sanctions model.
  const pair = {};
  for (const [e, i, v] of flows.flows.total) {
    const k = e < i ? `${e}|${i}` : `${i}|${e}`;
    pair[k] = (pair[k] ?? 0) + v;
  }
  world._cache.pairTrade = pair;
}
export const pairTrade = (world, a, b) => world._cache.pairTrade?.[a < b ? `${a}|${b}` : `${b}|${a}`] ?? 0;

// Share of a producer's exports that still leave the country.
function exporterOutput(world, id, group) {
  const c = world.C[id];
  let d = (c.civilWar / 100) * 0.35;
  for (const w of warsOf(world, id)) {
    const home = w.defenders[0] === id ? 0.6 : w.attackers[0] === id ? 0.12 : 0;
    d = Math.max(d, home * (0.3 + 0.7 * (w.intensity ?? 1)));
  }
  const key = group === 'ores' ? 'minerals' : group === 'electronics' ? 'chips' : group;
  if (world.restrictions[`${id}:${key}`]) d += 0.6;
  if (group === 'food') for (const h of world.harvest) if (h.ids.includes(id)) d += h.loss;
  if (group === 'food') d += world.winterLoss ?? 0;
  return 1 - clamp(d, 0, 0.97);
}

// Fraction of one link's normal volume that is delivered this month.
export function delivered(world, exp, imp, group, output) {
  if (!world.C[exp] || !world.C[imp]) return 1;
  if (atWar(world, exp, imp)) return 0;
  let f = output ?? exporterOutput(world, exp, group);
  // Sanctions imposed since the start cut real trade; older ones are already in the 2023 figures.
  for (const k of [`${exp}>${imp}`, `${imp}>${exp}`]) {
    const s = world.sanctions[k];
    if (s && s.since > 0) f *= s.sev >= 3 ? 0.12 : s.sev === 2 ? 0.55 : 0.85;
  }
  const cps = (world._cache.cpFlow ??= Object.fromEntries(world.chokepoints.map((c) => [c.id, c.flow])));
  for (const [id, share] of routeOf(world, exp, imp, group)) {
    const flow = cps[id];
    if (flow != null && flow < 1) f *= 1 - share * (1 - flow) * 0.6; // the rest reroutes at a cost
  }
  return clamp(f, 0, 1);
}

export function stepFlows(world) {
  const t = world.trade;
  if (!t) return;
  world._cache.cpFlow = Object.fromEntries(world.chokepoints.map((c) => [c.id, c.flow]));
  const short = {};
  const lostExp = {};
  const disrupted = {}; // group -> world share of trade not delivered
  for (const g of Object.keys(FLOW_GROUPS)) {
    const got = {};
    const base = {};
    const sent = {};
    const sbase = {};
    const out = {};
    let worldGot = 0;
    let worldBase = 0;
    for (const [e, i, v] of t.flows[g]) {
      if (!world.C[e] || !world.C[i] || !(v > 0)) continue;
      const d = delivered(world, e, i, g, (out[e] ??= exporterOutput(world, e, g)));
      got[i] = (got[i] ?? 0) + v * d;
      base[i] = (base[i] ?? 0) + v;
      sent[e] = (sent[e] ?? 0) + v * d;
      sbase[e] = (sbase[e] ?? 0) + v;
      worldGot += v * d;
      worldBase += v;
    }
    disrupted[g] = worldBase ? 1 - worldGot / worldBase : 0;
    for (const id of Object.keys(base)) (short[id] ??= {})[g] = 1 - got[id] / base[id];
    for (const id of Object.keys(sbase)) (lostExp[id] ??= {})[g] = 1 - sent[id] / sbase[id];
  }
  world.flowState = { disrupted };

  for (const id of world.ids) {
    const c = world.C[id];
    const adapt = (c.adapt ??= {});
    const eff = {};
    for (const g of ['fuels', 'food', 'ores', 'electronics']) {
      const raw = short[id]?.[g] ?? 0;
      // Buyers find other suppliers and substitutes over a couple of years, up to a point.
      // Shortfalls already present on day one are months old, so buyers have partly adjusted.
      adapt[g] = clamp((adapt[g] ?? (raw > 0.03 ? 0.45 : 0)) + (raw > 0.03 ? 0.025 : -0.05), 0, 0.7);
      eff[g] = raw * (1 - adapt[g]);
    }
    c.short = eff;
    c.lostExp = lostExp[id] ?? {};
  }
}

const impPct = (world, c, g) => ((world.trade.totals[g].imports[c.id] ?? 0) * 1e9) / c.gdp0 * 100;
const expPct = (world, c, g) => ((world.trade.totals[g].exports[c.id] ?? 0) * 1e9) / c.gdp0 * 100;

// Growth lost to undelivered imports and unsold exports, percentage points a year.
export function flowGrowth(world, c) {
  if (!world.trade || !c.short) return 0;
  let v = 0;
  for (const g of ['fuels', 'food', 'ores', 'electronics']) {
    const f = FLOW_GROUPS[g];
    v -= Math.min(f.cap, c.short[g] * impPct(world, c, g) * f.hit);
    v -= Math.min(4, (c.lostExp[g] ?? 0) * expPct(world, c, g) * 0.35);
  }
  return v;
}

// Extra food stress from grain that physically fails to arrive, in stability points.
export const flowFoodStress = (c) => (c.short ? c.short.food * c.x.cerealDep * 30 : 0);

// The links worth drawing: for one country, or the largest in the world.
export function flowLinks(world, group, focus = null, limit = 60) {
  const t = world.trade;
  if (!t) return [];
  world._cache.cpFlow ??= Object.fromEntries(world.chokepoints.map((c) => [c.id, c.flow]));
  const out = [];
  for (const [e, i, v] of t.flows[group]) {
    if (!world.C[e] || !world.C[i]) continue;
    if (focus && e !== focus && i !== focus) continue;
    out.push({ from: e, to: i, value: v, delivered: delivered(world, e, i, group) });
    if (out.length >= limit) break; // links are stored largest first
  }
  return out;
}

// A country's trade in one group: totals and its main partners.
export function tradeProfile(world, id, group) {
  const t = world.trade;
  if (!t) return null;
  const sup = [];
  const cus = [];
  for (const [e, i, v] of t.flows[group]) {
    if (i === id && world.C[e]) sup.push([e, v, delivered(world, e, i, group)]);
    if (e === id && world.C[i]) cus.push([i, v, delivered(world, e, i, group)]);
  }
  return { imports: t.totals[group].imports[id] ?? 0, exports: t.totals[group].exports[id] ?? 0, suppliers: sup.slice(0, 4), customers: cus.slice(0, 4), short: world.C[id].short?.[group] ?? 0 };
}
