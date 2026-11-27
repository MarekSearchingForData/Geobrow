// Builds data/countries.json from the World Bank API (latest non-empty value per indicator)
// merged with data/seed/overrides.json for places the World Bank does not cover well.
// Run: npm run data
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const iso = require('i18n-iso-countries');

const INDICATORS = {
  gdp: 'NY.GDP.MKTP.CD', // current US$
  pop: 'SP.POP.TOTL',
  popGrowth: 'SP.POP.GROW', // annual %
  growth: 'NY.GDP.MKTP.KD.ZG', // annual %
  milPct: 'MS.MIL.XPND.GD.ZS', // military spending, % of GDP
  troops: 'MS.MIL.TOTL.P1', // armed forces personnel
  inflation: 'FP.CPI.TOTL.ZG',
  unemployment: 'SL.UEM.TOTL.ZS',
  tradePct: 'NE.TRD.GNFS.ZS', // trade, % of GDP
  fuelExportPct: 'TX.VAL.FUEL.ZS.UN', // fuel, % of merchandise exports
  stabilityWgi: 'GOV_WGI_PV.EST', // WGI political stability, about -2.5..2.5
  voiceWgi: 'GOV_WGI_VA.EST', // WGI voice and accountability, about -2.5..2.5
  govEffWgi: 'GOV_WGI_GE.EST', // WGI government effectiveness
  rndPct: 'GB.XPD.RSDV.GD.ZS', // R&D spending, % of GDP
  // Trade structure, used for food, energy, mineral and chip exposure.
  merchImports: 'TM.VAL.MRCH.CD.WT', // merchandise imports, current US$
  merchExports: 'TX.VAL.MRCH.CD.WT',
  foodImpPct: 'TM.VAL.FOOD.ZS.UN', // food, % of merchandise imports
  foodExpPct: 'TX.VAL.FOOD.ZS.UN',
  fuelImpPct: 'TM.VAL.FUEL.ZS.UN',
  oresExpPct: 'TX.VAL.MMTL.ZS.UN', // ores and metals, % of merchandise exports
  hightechExpPct: 'TX.VAL.TECH.MF.ZS', // high-technology, % of manufactured exports
  cerealsMt: 'AG.PRD.CREL.MT', // cereal production, tonnes
  undernourished: 'SN.ITK.DEFC.ZS', // % of population
  agriPct: 'NV.AGR.TOTL.ZS', // agriculture, % of GDP
  waterStress: 'ER.H2O.FWST.ZS', // freshwater withdrawal, % of available
  energyImpPct: 'EG.IMP.CONS.ZS', // net energy imports, % of energy use
  // Society, used for political pressure.
  gini: 'SI.POV.GINI',
  youthUnemp: 'SL.UEM.1524.ZS',
  urbanPct: 'SP.URB.TOTL.IN.ZS',
  over65Pct: 'SP.POP.65UP.TO.ZS',
  internetPct: 'IT.NET.USER.ZS',
};

async function getJson(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (i === tries - 1) throw err;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

const base = 'https://api.worldbank.org/v2';
const meta = (await getJson(`${base}/country?format=json&per_page=400`))[1];
const countries = {};
for (const c of meta) {
  if (c.region.value === 'Aggregates') continue;
  countries[c.id] = {
    id: c.id,
    name: c.name,
    region: c.region.value.trim(),
    income: c.incomeLevel.value,
    num: iso.alpha3ToNumeric(c.id) ?? null,
  };
}

for (const [key, code] of Object.entries(INDICATORS)) {
  const rows = (await getJson(`${base}/country/all/indicator/${code}?format=json&mrnev=1&per_page=400`))[1] ?? [];
  let n = 0;
  for (const r of rows) {
    const c = countries[r.countryiso3code];
    if (!c || r.value == null) continue;
    c[key] = r.value;
    c[`${key}Year`] = Number(r.date);
    n++;
  }
  console.log(`${key.padEnd(14)} ${code.padEnd(20)} ${n} countries`);
}

const overrides = JSON.parse(await readFile(new URL('../data/seed/overrides.json', import.meta.url), 'utf8'));
for (const [id, o] of Object.entries(overrides.countries)) {
  countries[id] = { ...(countries[id] ?? { id }), ...o, overridden: Object.keys(o) };
}

const out = Object.values(countries)
  // dependent territories are drawn on the map but are not actors
  .filter((c) => !['HKG', 'MAC', 'PRI', 'NCL', 'PYF', 'GUM', 'VIR', 'CUW', 'ABW'].includes(c.id))
  .filter((c) => c.gdp && c.pop && c.pop >= 250_000)
  .sort((a, b) => b.gdp - a.gdp);

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(
  new URL('../data/countries.json', import.meta.url),
  JSON.stringify({ source: 'World Bank Open Data (CC BY 4.0), latest available year per indicator; see data/seed/overrides.json', fetched: new Date().toISOString().slice(0, 10), countries: out }, null, 1),
);
console.log(`wrote ${out.length} countries`);
