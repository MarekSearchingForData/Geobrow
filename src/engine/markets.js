// Commodity markets, chokepoints and food security. Supply shares and chokepoint flows come from
// data/seed/resources.json (USGS, EIA, FAO, USDA and industry sources; see docs/research-resources.md);
// each country's exposure comes from its World Bank trade structure.
import { clamp, randNorm, chance, pick, randRange } from './util.js';
import { warsOf, log, addMod, worldGdp, neighborsOf, opinion, shiftOpinion } from './world.js';
import { navalEffect } from './military.js';

// Elasticity: how far the price index moves for a given share of world supply lost.
export const COMMODITIES = {
  oil: { label: 'Oil', unit: '$/bbl', elasticity: 5 }, // short-run demand barely responds: a 10% loss lifts prices by half
  gas: { label: 'Gas', elasticity: 3.5 },
  food: { label: 'Food', elasticity: 4 },
  minerals: { label: 'Critical minerals', elasticity: 4 },
  chips: { label: 'Chips', elasticity: 6 },
};
const OIL_BASE = 68;

const frac = (obj) => Object.fromEntries(Object.entries(obj ?? {}).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => [k, v / 100]));
function blend(parts) {
  const out = {};
  let total = 0;
  for (const [obj, w] of parts) if (obj && Object.keys(obj).length) total += w;
  for (const [obj, w] of parts) {
    if (!obj || !Object.keys(obj).length) continue;
    for (const [id, v] of Object.entries(frac(obj))) out[id] = (out[id] ?? 0) + (v * w) / total;
  }
  return out;
}

// World supply shares per commodity, as fractions.
export function buildSupply(res) {
  if (!res) return { oil: {}, gas: {}, food: {}, minerals: {}, chips: {} };
  const minerals = Object.values(res.minerals ?? {}).flatMap((m) => [[m.mining, 1], [m.refining, 1]]);
  return {
    oil: blend([[res.oil?.net_export_share ?? res.oil?.production_share, 1]]),
    gas: blend([[res.gas?.export_share, 1]]),
    food: blend([[res.food?.wheat_export_share, 0.4], [res.food?.maize_export_share, 0.3], [res.food?.rice_export_share, 0.2], [res.food?.soybean_export_share, 0.1]]),
    minerals: blend(minerals),
    chips: blend([[res.chips?.advanced_logic_share, 0.5], [res.chips?.all_fab_capacity_share, 0.25], [res.chips?.equipment_share, 0.25]]),
  };
}

// Per-country exposure from World Bank trade data: positive numbers are net exports as % of GDP.
export function exposure(d, res) {
  const pctOfGdp = (expPct, impPct) => (((expPct ?? 0) * (d.merchExports ?? 0) - (impPct ?? 0) * (d.merchImports ?? 0)) / 100 / d.gdp) * 100;
  const gdppc = d.gdp / d.pop;
  const cerealKg = d.cerealsMt ? (d.cerealsMt * 1000) / d.pop : 150;
  const depRatio = res?.food?.cereal_import_dependency_pct?.[d.id];
  const dep = depRatio != null ? clamp(depRatio / 100, 0, 1) : clamp(1 - cerealKg / 280, 0, 1);
  const poor = clamp(1 - Math.log10(gdppc / 800) / 1.5, 0, 1);
  const acute = res?.food?.acute_food_insecurity?.[d.id] ?? 0;
  return {
    food: pctOfGdp(d.foodExpPct, d.foodImpPct),
    energy: pctOfGdp(d.fuelExportPct, d.fuelImpPct),
    minerals: pctOfGdp(d.oresExpPct, 0),
    cerealDep: dep,
    cerealsMt: d.cerealsMt ? d.cerealsMt / 1e6 : null,
    energySelf: d.energyImpPct != null ? 100 - d.energyImpPct : null, // domestic energy production as % of use
    undernourished: d.undernourished ?? (poor > 0.6 ? 20 : 3),
    acute,
    // Vulnerability to a food price spike: import-dependent, poor, already hungry.
    foodVuln: clamp(0.4 * dep * (0.4 + 0.6 * poor) + 0.35 * clamp((d.undernourished ?? 3) / 35, 0, 1) + 0.15 * poor + 0.12 * acute, 0, 1),
  };
}

export function initMarkets(world, res) {
  world.supply = buildSupply(res);
  world.restrictions = {}; // "ISO:commodity" -> { since }
  world.harvest = []; // regional harvest failures: { ids, loss, until, label }
  world.chokepoints = (res?.chokepoints ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    oil: (c.oil_share_pct ?? 0) / 100,
    gas: (c.lng_share_pct ?? 0) / 100,
    trade: (c.trade_share_pct ?? 0) / 100,
    food: (c.grain_share_pct ?? 0) / 100,
    littoral: (c.littoral ?? []).filter((id) => world.C[id]),
    // Only chokepoints reported as disrupted start below full flow; elsewhere a lower oil figure
    // reflects less oil to carry, not a blockage.
    flow: c.status_nov_2026 === 'open' ? 1 : clamp((c.flow_vs_normal_pct ?? 100) / 100, 0.05, 1),
  }));
  // Opening levels are today's real ones (FAO food price index against its recent norm; gas after
  // the loss of half of Qatar's LNG). The supply already missing on day one is priced in: from here
  // on, prices move with the change in lost supply.
  const ffpi = res?.food?.fao_food_price_index?.value;
  world.markets = { food: ffpi ? clamp((ffpi / 124) * 100, 80, 200) : 100, gas: res ? 135 : 100, minerals: res ? 108 : 100, chips: res ? 106 : 100, shipping: 0, hist: [] };
  world.markets.base = supplyLost(world);
  world.markets.start = { oil: world.global.oil, food: world.markets.food, gas: world.markets.gas, minerals: world.markets.minerals, chips: world.markets.chips };
  world.markets.shipping = shippingLoss(world);
}

function conflictLevel(world, id) {
  const c = world.C[id];
  if (!c) return 0;
  let v = c.civilWar ? (c.civilWar / 100) * 0.5 : 0;
  for (const w of warsOf(world, id)) {
    const lead = w.attackers[0] === id || w.defenders[0] === id;
    v = Math.max(v, (lead ? 0.5 : 0.2) + 0.5 * (w.intensity ?? 1) * (w.defenders[0] === id ? 1 : 0.5));
  }
  return clamp(v, 0, 1);
}

function embargoed(world, id) {
  // Sweeping sanctions from most of the world economy keep part of an exporter's output off the market.
  let share = 0;
  const total = worldGdp(world);
  for (const from of world.ids) if ((world.sanctions[`${from}>${id}`]?.sev ?? 0) >= 3) share += world.C[from].gdp / total;
  return share > 0.35 ? 0.12 : 0;
}

export function supplyLost(world) {
  const lost = { oil: 0, gas: 0, food: 0, minerals: 0, chips: 0 };
  for (const k of Object.keys(lost)) {
    for (const [id, share] of Object.entries(world.supply[k])) {
      const c = world.C[id];
      if (!c) continue;
      let d = 0;
      for (const w of warsOf(world, id)) {
        const home = w.defenders[0] === id ? 0.7 : w.attackers[0] === id ? 0.2 : 0.03;
        d = Math.max(d, home * (0.3 + 0.7 * (w.intensity ?? 1)));
      }
      d += (c.civilWar / 100) * 0.35;
      if (k === 'oil' || k === 'gas') d += embargoed(world, id);
      if (world.restrictions[`${id}:${k}`]) d += 0.6;
      if (k === 'food') for (const h of world.harvest) if (h.ids.includes(id)) d += h.loss;
      if (k === 'food') d += world.winterLoss ?? 0; // soot from burning cities dims the sun everywhere
      lost[k] += share * clamp(d, 0, 0.97);
    }
  }
  // Cargo that cannot pass a chokepoint is partly rerouted; the rest is lost to the market.
  for (const cp of world.chokepoints) {
    const shut = (1 - cp.flow) * (cp.id === 'hormuz' ? 0.8 : 0.45); // little Gulf crude has another way out
    lost.oil += cp.oil * shut;
    lost.gas += cp.gas * shut;
    lost.food += cp.food * shut;
  }
  if (world.flashpoints) {
    const tw = world.flashpoints.find((f) => f.id === 'taiwan_strait');
    if (tw && tw.tension > 85) lost.chips += 0.04 * ((tw.tension - 85) / 15);
  }
  return lost;
}

function shippingLoss(world) {
  return world.chokepoints.reduce((s, cp) => s + cp.trade * (1 - cp.flow) * 0.5, 0);
}

export function stepMarkets(world) {
  const m = world.markets;
  world.harvest = world.harvest.filter((h) => h.until > world.turn);

  for (const cp of world.chokepoints) {
    const threat = cp.littoral.reduce((v, id) => Math.max(v, conflictLevel(world, id)), 0);
    const target = 1 - 0.65 * threat;
    cp.flow = clamp(cp.flow + (target - cp.flow) * 0.06, 0.05, 1);
    if ((cp.blockedUntil ?? 0) > world.turn) cp.flow = 0.05; // shut outright (scenarios and the crisis lab)
    else if (world.units) cp.flow = navalEffect(world, cp).flow; // escorts and blockades
  }

  const lost = supplyLost(world);
  // Crisis premiums fade as demand adjusts and new supply comes on: opening levels drift back toward normal.
  for (const k of ['food', 'gas', 'minerals', 'chips']) m.start[k] += (100 - m.start[k]) * 0.01;
  m.start.oil += (72 - m.start.oil) * 0.01;
  for (const k of Object.keys(m.base)) m.base[k] *= 0.995;
  const oilTarget = m.start.oil + OIL_BASE * COMMODITIES.oil.elasticity * (lost.oil - m.base.oil) + world.global.cycle * 4;
  world.global.oil = clamp(world.global.oil + (oilTarget - world.global.oil) * 0.15 + randNorm(world) * 2, 25, 260);
  // Gas and fertiliser link energy to food: dear gas raises next season's food costs.
  const fertiliser = Math.max(0, m.gas - 110) * 0.15;
  for (const k of ['gas', 'food', 'minerals', 'chips']) {
    const target = m.start[k] + 100 * COMMODITIES[k].elasticity * (lost[k] - m.base[k]) + (k === 'food' ? fertiliser : 0);
    m[k] = clamp(m[k] + (target - m[k]) * 0.12 + randNorm(world) * 1.2, 60, 400);
  }
  m.shipping = shippingLoss(world);
  m.lost = lost;
  if (world.turn % 3 === 0) {
    m.hist.push([world.turn, Math.round(world.global.oil), Math.round(m.food), Math.round(m.minerals), Math.round(m.chips)]);
    if (m.hist.length > 160) m.hist.shift();
  }
}

// How hard this month's food prices press on a country, in stability points.
export function foodStress(world, c) {
  const spike = clamp((world.markets.food - 105) / 100, 0, 1.6);
  const shielded = world.restrictions[`${c.id}:food`] ? 0.5 : 1;
  const local = c.civilWar ? 1 + c.civilWar / 150 : 1;
  return spike * c.x.foodVuln * 34 * shielded * local + c.x.acute * 1.5 * local;
}

// Growth effect of commodity prices on one economy, in percentage points a year.
export function commodityGrowth(world, c) {
  const m = world.markets;
  const oil = world.global.oil / 75 - 1;
  return (
    oil * clamp(c.x.energy * 0.1, -1.2, 3) +
    (m.gas / 100 - 1) * clamp(c.x.energy * 0.04, -0.6, 1) +
    (m.food / 100 - 1) * clamp(c.x.food * 0.15, -1.2, 2) +
    (m.minerals / 100 - 1) * clamp(c.x.minerals * 0.15 - (0.5 * c.tech) / 100, -1, 2.5) -
    (m.chips / 100 - 1) * 1.5 * (c.tech / 100) * (1 - clamp((world.supply.chips[c.id] ?? 0) * 3, 0, 0.7)) -
    m.shipping * 12 * c.openness
  );
}

export const supplyShare = (world, id, k) => world.supply[k]?.[id] ?? 0;

const HARVESTS = [
  ['South Asia', 'A failed monsoon cuts harvests across South Asia'],
  ['East Asia & Pacific', 'El Niño drought withers rice and palm crops across South-East Asia and Australia'],
  ['Europe & Central Asia', 'Heat and drought scorch the Black Sea and European grain belts'],
  ['North America', 'A heat dome over the Great Plains cuts the North American harvest'],
  ['Latin America & Caribbean', 'La Niña drought hits soybean and maize crops in Brazil and Argentina'],
  ['Sub-Saharan Africa', 'Rains fail across the Sahel and the Horn of Africa'],
  ['Middle East, North Africa, Afghanistan & Pakistan', 'Drought empties reservoirs from Morocco to Iraq'],
];

export function rollMarketEvents(world) {
  // Harvest failures: about one serious regional failure every two to three years, slowly more often as the climate warms.
  const pHarvest = 0.03 + Math.min(0.03, world.turn / 12000);
  if (chance(world, pHarvest)) {
    const [region, text] = pick(world, HARVESTS);
    const ids = world.ids.filter((id) => world.C[id].region === region);
    const loss = randRange(world, 0.1, 0.3);
    world.harvest.push({ ids, loss, until: world.turn + 12, label: region });
    const share = ids.reduce((s, id) => s + supplyShare(world, id, 'food'), 0);
    for (const id of ids) if (world.C[id].x.foodVuln > 0.35) addMod(world, world.C[id], { key: 'harvest', stability: -4, growth: -0.6 }, 12);
    log(world, 'global', `${text}. Output is down about ${Math.round(loss * 100)}%${share > 0.08 ? ', and the region supplies a large share of traded grain' : ''}.`, [], share > 0.05);
  }

  for (const id of world.ids) {
    const c = world.C[id];
    const stress = foodStress(world, c);
    c.foodStress = stress;

    // Famine: a price spike or harvest failure on top of war and an already hungry population.
    if (stress > 9 && (c.civilWar > 30 || c.x.acute >= 2) && !c.mods.some((m) => m.key === 'famine') && chance(world, 0.04)) {
      world.toll.famine += (c.pop / 1e6) * 0.005;
      c.pop *= 0.995;
      addMod(world, c, { key: 'famine', stability: -8, growth: -2 }, 18);
      for (const n of neighborsOf(world, id)) if (world.C[n]) addMod(world, world.C[n], { key: `refugees_${id}`, stability: -2 }, 18);
      log(world, 'event', `Famine is declared in parts of ${c.name}. Aid agencies warn of mass deaths and a wave of refugees.`, [id], c.pop > 2.5e7 || id === world.player);
    }

    // Exporters ban sales abroad to protect their own consumers, which makes the world shortage worse.
    for (const k of ['food', 'minerals']) {
      const key = `${id}:${k}`;
      const share = supplyShare(world, id, k);
      if (id === world.player || share < 0.03) continue;
      if (world.restrictions[key]) {
        const calm = k === 'food' ? world.markets.food < 118 : world.turn - world.restrictions[key].since > 18 && chance(world, 0.08);
        if (calm) {
          delete world.restrictions[key];
          log(world, 'econ', `${c.name} lifts its export restrictions on ${COMMODITIES[k].label.toLowerCase()}.`, [id], share > 0.08);
        }
      } else if (k === 'food' && world.markets.food > 135 && (c.x.foodVuln > 0.25 || c.inflation > 7) && chance(world, 0.08)) {
        world.restrictions[key] = { since: world.turn };
        log(world, 'econ', `${c.name} bans grain exports to hold down prices at home.`, [id], share > 0.06);
      } else if (k === 'minerals' && share > 0.15 && chance(world, 0.02)) {
        // Mineral leverage is used against whoever is squeezing the producer's technology sector.
        const squeezer = world.ids.find((o) => (world.chipControls?.[`${o}>${id}`] ?? 0) >= 2 && opinion(world, id, o) < -55);
        if (squeezer) {
          world.restrictions[key] = { since: world.turn };
          shiftOpinion(world, id, squeezer, -8);
          log(world, 'econ', `${c.name} restricts exports of critical minerals in answer to ${world.C[squeezer].name}'s technology controls.`, [id, squeezer], true);
        }
      }
    }
  }
}
