// Builds the playable site into dist/: index.html, app.js and world.json.
// `node scripts/build.mjs --serve` also serves it on http://localhost:8000 and rebuilds on reload.
import { build, context } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');
const serve = process.argv.includes('--serve');

await mkdir(new URL('dist/', root), { recursive: true });

const [{ countries }, geo, seed] = await Promise.all(['data/countries.json', 'data/geo.json', 'data/seed/world.json'].map(async (p) => JSON.parse(await read(p))));
// Drop the per-indicator year fields the game does not use.
const slim = countries.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !k.endsWith('Year') && k !== 'overridden' && k !== 'income')));
// Research-backed seeds for resources, AI, governments and flashpoints. Only the fields the game reads are shipped.
const optional = async (p) => { try { return JSON.parse(await read(p)); } catch { return null; } };
const res = await optional('data/seed/resources.json');
const pol = await optional('data/seed/politics.json');
if (pol) for (const f of pol.flashpoints ?? []) { delete f.source; delete f.last_incident; delete f.backers; }
if (pol) for (const g of Object.values(pol.governments ?? {})) { delete g.note; delete g.confidence; delete g.since; }
if (pol) for (const v of Object.values(pol.insurgencies ?? {})) { delete v.source; delete v.note; delete v.actors; }
if (pol) delete pol.ideological_trends;
const flows = await optional('data/flows.json');
// Only the fields the game reads from the religion research file.
async function slimReligion() {
  const r = await optional('data/seed/religion.json');
  if (!r) return null;
  for (const c of Object.values(r.countries ?? {})) { delete c.confidence; delete c.year; }
  return { countries: r.countries, holy_sites: (r.holy_sites ?? []).map(({ name, country, faiths }) => ({ name, country, faiths })) };
}
await writeFile(new URL('dist/world.json', root), JSON.stringify({ countries: slim, geo, seed, res, pol, flows, vault: await optional('data/seed/vault.json'), rel: await slimReligion() }));

const page = (await read('src/page.html')).replace('/*CSS*/', await read('src/styles.css'));
// dist/page.html is the body-only form some hosts wrap in their own document shell.
await writeFile(new URL('dist/page.html', root), page);
await writeFile(new URL('dist/index.html', root), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n${page.replace(/<div id="app">[\s\S]*$/, '')}</head>\n<body>\n${page.slice(page.indexOf('<div id="app">'))}</body>\n</html>\n`);

const options = { entryPoints: ['src/ui/main.js'], bundle: true, format: 'iife', minify: !serve, sourcemap: serve, target: 'es2022', outfile: 'dist/app.js', absWorkingDir: new URL('.', root).pathname, logLevel: 'info' };
if (serve) {
  const ctx = await context(options);
  const { port } = await ctx.serve({ servedir: 'dist', port: 8000 });
  console.log(`http://localhost:${port}`);
} else {
  await build(options);
}
