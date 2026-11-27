// Builds data/flows.json: real bilateral trade flows by commodity group, from the World Bank's
// WITS TradeStats API (UN Comtrade data). For each pair the importer's own report is used where
// it exists, otherwise the exporter's ("mirror" data), which covers economies that do not report.
// Run: npm run flows (needs data/countries.json)
import { readFile, writeFile } from 'node:fs/promises';

const GROUPS = { fuels: 'Fuels', food: 'Food', ores: 'OresMtls', electronics: '84-85_MachElec', total: 'Total' };
const YEARS = [2023, 2022, 2021, 2020];
const ALIAS = { OAS: 'TWN', ROM: 'ROU', ZAR: 'COD', SER: 'SRB', MNT: 'MNE', TMP: 'TLS', SUD: 'SDN', WBG: 'PSE', KSV: 'XKX' };
const REPORTER_ALIAS = { ROU: 'rom', COD: 'zar', SRB: 'ser', MNE: 'mnt', TLS: 'tmp', SDN: 'sud', PSE: 'wbg', XKX: 'ksv' };

const { countries } = JSON.parse(await readFile(new URL('../data/countries.json', import.meta.url), 'utf8'));
const ids = new Set(countries.map((c) => c.id));
const norm = (code) => ALIAS[code] ?? code;

async function fetchOne(id, indicator) {
  const rep = REPORTER_ALIAS[id] ?? id.toLowerCase();
  for (const year of YEARS) {
    const url = `https://wits.worldbank.org/API/V1/SDMX/V21/datasource/tradestats-trade/reporter/${rep}/year/${year}/partner/all/product/all/indicator/${indicator}?format=JSON`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url);
        if (res.status === 404) break; // no data for this year
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = await res.json();
        const dims = d.structure.dimensions.series;
        const partners = dims.find((x) => x.id === 'PARTNER').values.map((v) => norm(v.id));
        const products = dims.find((x) => x.id === 'PRODUCTCODE').values.map((v) => v.id);
        const out = {};
        for (const [key, s] of Object.entries(d.dataSets[0].series)) {
          const [, , p, k] = key.split(':').map(Number);
          const group = Object.keys(GROUPS).find((g) => GROUPS[g] === products[k]);
          const partner = partners[p];
          const value = Object.values(s.observations)[0]?.[0];
          if (!group || !ids.has(partner) || partner === id || !(value > 0)) continue;
          (out[group] ??= {})[partner] = value / 1e6; // thousands of US$ -> US$ bn
        }
        return { year, out };
      } catch (err) {
        if (attempt === 2) console.warn(`${id} ${indicator} ${year}: ${err.message}`);
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }
  return null;
}

const imports = {};
const exports_ = {};
const years = {};
const queue = [...ids];
await Promise.all(Array.from({ length: 5 }, async () => {
  while (queue.length) {
    const id = queue.shift();
    const [m, x] = await Promise.all([fetchOne(id, 'MPRT-TRD-VL'), fetchOne(id, 'XPRT-TRD-VL')]);
    if (m) { imports[id] = m.out; years[id] = m.year; }
    if (x) exports_[id] = x.out;
    if (!m && !x) console.warn(`${id}: no trade data, will rely on partners' reports`);
  }
}));

// links[group] = [[exporter, importer, US$ bn]], importer-reported first, mirror otherwise.
const flows = {};
const totals = {};
for (const g of Object.keys(GROUPS)) {
  const pair = new Map();
  for (const [imp, byGroup] of Object.entries(imports)) for (const [exp, v] of Object.entries(byGroup[g] ?? {})) pair.set(`${exp}>${imp}`, v);
  for (const [exp, byGroup] of Object.entries(exports_)) for (const [imp, v] of Object.entries(byGroup[g] ?? {})) if (!imports[imp] && !pair.has(`${exp}>${imp}`)) pair.set(`${exp}>${imp}`, v);
  const world = [...pair.values()].reduce((s, v) => s + v, 0);
  const impTotal = {};
  const expTotal = {};
  for (const [k, v] of pair) {
    const [exp, imp] = k.split('>');
    impTotal[imp] = (impTotal[imp] ?? 0) + v;
    expTotal[exp] = (expTotal[exp] ?? 0) + v;
  }
  // Keep every link that matters to the world market or to either partner.
  const keep = [];
  for (const [k, v] of pair) {
    const [exp, imp] = k.split('>');
    if (v >= world * 0.0004 || v >= impTotal[imp] * 0.04 || v >= expTotal[exp] * 0.04) keep.push([exp, imp, Math.round(v * 1000) / 1000]);
  }
  keep.sort((a, b) => b[2] - a[2]);
  flows[g] = keep;
  const r = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  totals[g] = { world: Math.round(world), imports: r(impTotal), exports: r(expTotal) };
  console.log(`${g.padEnd(12)} world $${Math.round(world)}bn, ${pair.size} pairs, kept ${keep.length}`);
}

await writeFile(new URL('../data/flows.json', import.meta.url), JSON.stringify({
  source: 'World Bank WITS TradeStats (UN Comtrade), importer-reported values with exporter-reported mirror data for non-reporters. US$ bn a year.',
  fetched: new Date().toISOString().slice(0, 10),
  reportYear: years,
  nonReporters: [...ids].filter((id) => !imports[id]),
  groups: GROUPS,
  totals,
  flows,
}));
console.log(`reporters ${Object.keys(imports).length}/${ids.size}; non-reporters: ${[...ids].filter((id) => !imports[id]).join(' ')}`);
