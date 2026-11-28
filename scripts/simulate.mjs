// Headless run for tuning and curiosity: node scripts/simulate.mjs [years] [seed] [playerISO3]
import { readFile } from 'node:fs/promises';
import { createWorld, tick, ranking, fmtMoney, opinion } from '../src/engine/index.js';

export async function loadData() {
  const read = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
  const optional = (p) => read(p).catch(() => null);
  const [{ countries }, geo, seed, res, pol, flows, vault, rel] = await Promise.all([read('../data/countries.json'), read('../data/geo.json'), read('../data/seed/world.json'), optional('../data/seed/resources.json'), optional('../data/seed/politics.json'), optional('../data/flows.json'), optional('../data/seed/vault.json'), optional('../data/seed/religion.json')]);
  return { countries, geo, seed, res, pol, flows, vault, rel };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const years = Number(process.argv[2] ?? 25);
  const seed = Number(process.argv[3] ?? 1);
  const data = await loadData();
  const world = createWorld(data, { seed, player: process.argv[4] ?? null });
  const row = (w) => ranking(w).slice(0, 10).map((r) => `${r.id} ${r.power.toFixed(1)}`).join('  ');
  console.log(`start  ${row(world)}`);
  for (let i = 0; i < years * 12; i++) {
    if (!tick(world)) { world.pending.length = 0; if (world.over) break; }
  }
  for (const e of world.log.filter((l) => l.major)) console.log(`${e.date.padEnd(9)} ${e.text}`);
  console.log(`\nend    ${row(world)}`);
  for (const id of ['USA', 'CHN', 'IND', 'RUS', 'DEU', 'JPN', 'UKR', 'IRN', 'NGA', 'BRA']) {
    const c = world.C[id];
    console.log(`${id} gdp ${fmtMoney(c.gdp).padStart(9)} (x${(c.gdp / c.gdp0).toFixed(2)}) growth ${c.growth.toFixed(1).padStart(5)} stab ${c.stability.toFixed(0).padStart(3)} debt ${c.debt.toFixed(0).padStart(4)} infl ${c.inflation.toFixed(1).padStart(5)} mil ${c.budget.mil.toFixed(1)} forces ${c.forces.toFixed(0)} dem ${c.democracy.toFixed(0)} ${c.overlord ? 'client of ' + c.overlord : ''}`);
  }
  console.log(`tension ${world.global.tension.toFixed(0)} oil ${world.global.oil.toFixed(0)} wars ${world.wars.map((w) => `${w.name} ${w.score.toFixed(0)}`).join('; ')}`);
  console.log(`USA-CHN ${opinion(world, 'USA', 'CHN').toFixed(0)} USA-RUS ${opinion(world, 'USA', 'RUS').toFixed(0)} alliances ${world.alliances.length} sanctions ${Object.keys(world.sanctions).length} deals ${Object.keys(world.tradeDeals).length}`);
}
