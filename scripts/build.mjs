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
await writeFile(new URL('dist/world.json', root), JSON.stringify({ countries: slim, geo, seed }));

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
