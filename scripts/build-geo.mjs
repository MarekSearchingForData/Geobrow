// Builds data/geo.json: a trimmed world topology keyed by ISO3, plus land neighbours and centroids.
// Run: npm run geo (needs data/countries.json, so run `npm run data` first)
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { geoCentroid, geoArea } from 'd3-geo';
import { feature, neighbors } from 'topojson-client';

const require = createRequire(import.meta.url);
const topo = require('world-atlas/countries-50m.json');
const { countries } = JSON.parse(await readFile(new URL('../data/countries.json', import.meta.url), 'utf8'));
const byNum = new Map(countries.map((c) => [c.num, c.id]));
const byName = { Kosovo: 'XKX' };

const geoms = topo.objects.countries.geometries;
for (const g of geoms) {
  g.properties = { id: byNum.get(g.id) ?? byName[g.properties.name] ?? null, name: g.properties.name };
  delete g.id;
}
// Antarctica only distorts the projection.
topo.objects.countries.geometries = geoms.filter((g) => g.properties.name !== 'Antarctica');
delete topo.objects.land;

const list = topo.objects.countries.geometries;
const adj = neighbors(list);
const nb = {};
const centroids = {};
list.forEach((g, i) => {
  const id = g.properties.id;
  if (!id) return;
  nb[id] = [...new Set(adj[i].map((j) => list[j].properties.id).filter(Boolean))];
  // Centroid of the largest polygon, so France is in Europe rather than pulled toward Guiana.
  const f = feature(topo, g);
  let best = f;
  if (f.geometry.type === 'MultiPolygon') {
    let bestArea = -1;
    for (const coords of f.geometry.coordinates) {
      const poly = { type: 'Polygon', coordinates: coords };
      const a = geoArea(poly);
      if (a > bestArea) [bestArea, best] = [a, poly];
    }
  }
  centroids[id] = geoCentroid(best).map((v) => Math.round(v * 100) / 100);
});

const missing = countries.filter((c) => !centroids[c.id]).map((c) => c.id);
if (missing.length) console.warn('no geometry for:', missing.join(' '));

await writeFile(new URL('../data/geo.json', import.meta.url), JSON.stringify({ topo, neighbors: nb, centroids }));
console.log(`geo.json: ${list.length} shapes, ${Object.keys(nb).length} with data`);
