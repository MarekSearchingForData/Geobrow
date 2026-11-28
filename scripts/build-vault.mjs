// Builds vault/: an Obsidian vault that cross-links everything the simulation knows at the start.
// One note per country, bloc, war, flashpoint, commodity and chokepoint, joined by [[wikilinks]],
// so the graph view and backlinks show how things connect.
//
// The vault is also a way in. In any country note you may:
//   - write under "## Notes": the text is kept across rebuilds and is given to the language-model
//     governments and to your cabinet as analyst notes on that country;
//   - set values under `overrides:` in the frontmatter (see vault/README.md): they replace the
//     seeded values the next time the game is built.
// Run: npm run vault   (reads your edits, regenerates the rest, writes data/seed/vault.json)
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { loadData } from './simulate.mjs';
import * as E from '../src/engine/index.js';

const GEN_START = '<!-- generated: do not edit between these markers; run `npm run vault` to refresh -->';
const GEN_END = '<!-- /generated -->';
const OVERRIDE_KEYS = ['nationalism', 'econ', 'religious', 'democracy', 'stability', 'aggression', 'debt'];

const safe = (name) => name.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim();
const link = (name) => `[[${safe(name)}]]`;
const num = (v, d = 0) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);

// ---- reading what the user wrote -------------------------------------------------------------

// Parses the small part of YAML the vault uses: `iso: XXX` and an `overrides:` block of
// `key: number` lines, with an optional nested `relations:` block of `ISO: number`.
export function parseNote(text) {
  const out = { iso: null, overrides: {}, relations: {}, notes: '' };
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (fm) {
    let block = null;
    for (const raw of fm[1].split('\n')) {
      const line = raw.replace(/\s+#.*$/, '');
      const top = line.match(/^([A-Za-z_]+):\s*(.*)$/);
      if (top) {
        block = top[2] === '' ? top[1] : null;
        if (top[1] === 'iso') out.iso = top[2].trim();
        continue;
      }
      const kv = line.match(/^\s+([A-Za-z_]+):\s*(-?\d+(?:\.\d+)?)?\s*$/);
      if (!kv) continue;
      if (block === 'overrides' && kv[1] === 'relations' && kv[2] == null) block = 'relations';
      else if (block === 'overrides' && OVERRIDE_KEYS.includes(kv[1]) && kv[2] != null) out.overrides[kv[1]] = Number(kv[2]);
      else if (block === 'relations' && /^[A-Z]{3}$/.test(kv[1]) && kv[2] != null) out.relations[kv[1]] = Number(kv[2]);
    }
  }
  const at = text.indexOf('\n## Notes');
  if (at >= 0) out.notes = text.slice(at + '\n## Notes'.length).replace(/^[^\n]*\n/, '').trim();
  return out;
}

async function readExisting(dir) {
  const found = {};
  let files = [];
  try { files = await readdir(new URL('Countries/', dir)); } catch { return found; }
  for (const f of files) {
    if (!f.endsWith('.md')) continue;
    const note = parseNote(await readFile(new URL(`Countries/${f}`, dir), 'utf8'));
    if (note.iso) found[note.iso] = note;
  }
  return found;
}

function overridesYaml(note) {
  const lines = ['overrides:'];
  for (const k of OVERRIDE_KEYS) if (note?.overrides[k] != null) lines.push(`  ${k}: ${note.overrides[k]}`);
  const rel = Object.entries(note?.relations ?? {});
  if (rel.length) {
    lines.push('  relations:');
    for (const [id, v] of rel) lines.push(`    ${id}: ${v}`);
  }
  return lines.join('\n');
}

// ---- writing ---------------------------------------------------------------------------------

export async function buildVault(dir = new URL('../vault/', import.meta.url), data = null) {
  const existing = await readExisting(dir);
  // What the user set in the vault is applied before notes are generated, so the notes show the result.
  const vault = { overrides: {}, relations: {}, notes: {} };
  for (const [iso, n] of Object.entries(existing)) {
    if (Object.keys(n.overrides).length) vault.overrides[iso] = n.overrides;
    if (Object.keys(n.relations).length) vault.relations[iso] = n.relations;
    if (n.notes) vault.notes[iso] = n.notes.slice(0, 1500);
  }
  data ??= await loadData();
  const w = E.createWorld({ ...data, vault }, { seed: 1 });
  const name = (id) => w.C[id]?.name ?? id;
  const L = (id) => link(name(id));
  const files = {};
  const put = (path, text) => { files[path] = text.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'; };
  const pct = (v) => `${Math.round(v * 100)}%`;
  const usd = (bn) => (bn >= 100 ? `$${Math.round(bn)}bn` : bn >= 1 ? `$${bn.toFixed(1)}bn` : `$${Math.round(bn * 1000)}m`);
  const rank = E.ranking(w).map((r) => r.id);

  // Which importers sit behind each chokepoint, from the routed trade flows.
  const behind = {};
  for (const g of ['fuels', 'food', 'ores', 'electronics']) {
    for (const [e, i, v] of w.trade?.flows[g] ?? []) {
      if (!w.C[e] || !w.C[i]) continue;
      for (const [cp, share] of E.routeOf(w, e, i, g)) {
        const b = ((behind[cp] ??= {})[i] ??= { total: 0, fuels: 0 });
        b.total += v * share;
        if (g === 'fuels') b.fuels += v * share;
      }
    }
  }

  for (const id of w.ids) {
    const c = w.C[id];
    const others = w.ids.filter((o) => o !== id && w.C[o].gdp > 1.5e11).map((o) => [o, E.opinion(w, id, o)]).sort((a, b) => b[1] - a[1]);
    const blocs = E.alliancesOf(w, id);
    const wars = E.warsOf(w, id);
    const fps = w.flashpoints.filter((f) => f.parties.includes(id));
    const supplies = Object.keys(E.COMMODITIES).map((k) => [k, E.supplyShare(w, id, k)]).filter(([, v]) => v >= 0.03).sort((a, b) => b[1] - a[1]);
    const sancOut = w.ids.filter((o) => E.sanctionOn(w, id, o));
    const sancIn = w.ids.filter((o) => E.sanctionOn(w, o, id) && w.C[o].gdp > 3e11);
    const cps = Object.entries(behind).map(([cp, m]) => [cp, m[id]?.total ?? 0]).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const trade = ['fuels', 'food', 'ores', 'electronics'].map((g) => {
      const t = E.tradeProfile(w, id, g);
      if (!t || t.imports + t.exports < 0.2) return null;
      const partners = (list, total) => list.slice(0, 3).map(([o, v]) => `${L(o)} ${Math.round((v / total) * 100)}%`).join(', ');
      return `- **${E.FLOW_GROUPS[g].label}:** imports ${usd(t.imports)}${t.suppliers.length ? ` (from ${partners(t.suppliers, t.imports)})` : ''}; exports ${usd(t.exports)}${t.customers.length ? ` (to ${partners(t.customers, t.exports)})` : ''}`;
    }).filter(Boolean);
    const tags = ['country', `region/${c.region.split(/[ ,&]+/)[0].toLowerCase()}`, `regime/${c.pol.family}`];
    if (c.nukes) tags.push('nuclear');
    if (wars.length) tags.push('at-war');
    if (c.civilWar) tags.push('civil-war');

    const body = [
      `> ${E.describe(c)}. ${c.pol.leader ? `${c.pol.leader}${c.pol.party ? `, ${c.pol.party}` : ''}. ` : ''}Power rank #${rank.indexOf(id) + 1}.`,
      '',
      '| | |',
      '|---|---|',
      `| GDP | $${num(c.gdp / 1e9)}bn, growing ${num(c.growth, 1)}% |`,
      `| People | ${num(c.pop / 1e6, 1)}m |`,
      `| Stability | ${num(c.stability)} · public anger ${num(E.grievance(w, c))} |`,
      `| Debt | ${num(c.debt)}% of GDP |`,
      `| Military | strength ${num(c.forces, 1)}, ${num(c.budget.mil, 1)}% of GDP${c.nukes ? `, ${c.nukes} warheads` : ''} |`,
      `| AI capability | ${num(c.ai)} of 100, compute access ${pct(E.computeAccess(w, c))} |`,
      `| Nationalism / economic line | ${num(c.pol.nationalism)} / ${num(c.pol.econ)} |`,
      `| Religion | ${E.describeFaith(c)}${c.faith.minority ? `; largest minority ${(E.BRANCHES[c.faith.minority] ?? E.FAITHS[c.faith.minority]).toLowerCase()} ${pct(c.faith.minorityShare)}` : ''}; role in the state ${num(c.pol.religious)}; sectarian tension ${num(E.sectarianTension(c))} |`,
      `| Food | imports ${pct(c.x.cerealDep)} of its cereals; vulnerability ${num(c.x.foodVuln, 2)} |`,
      `| Energy | net fuel trade ${num(c.x.energy, 1)}% of GDP${c.x.energySelf != null ? `; produces ${num(c.x.energySelf)}% of what it uses` : ''} |`,
      '',
      blocs.length ? `**Blocs:** ${blocs.map((a) => link(a.name)).join(', ')}` : '',
      c.overlord ? `**Client of:** ${L(c.overlord)}` : '',
      wars.length ? `**Wars:** ${wars.map((x) => link(x.name)).join(', ')}` : '',
      c.civilWar ? `**Civil war:** intensity ${num(c.civilWar)}` : c.unrest ? `**Insurgency:** level ${num(c.unrest)}` : '',
      fps.length ? `**Flashpoints:** ${fps.map((f) => `${link(f.name)} (${num(f.tension)})`).join(', ')}` : '',
      supplies.length ? `**Supplies the world:** ${supplies.map(([k, v]) => `${pct(v)} of ${link(E.COMMODITIES[k].label)}`).join(', ')}` : '',
      cps.length ? `**Depends on:** ${cps.map(([cp, v]) => `${link(w.chokepoints.find((x) => x.id === cp)?.name ?? cp)} (${usd(v)} of imports)`).join(', ')}` : '',
      (w.geo.neighbors[id] ?? []).filter((n) => w.C[n]).length ? `**Neighbours:** ${(w.geo.neighbors[id] ?? []).filter((n) => w.C[n]).map(L).join(', ')}` : '',
      '',
      '### Relations',
      `- Closest: ${others.slice(0, 5).map(([o, v]) => `${L(o)} ${Math.round(v)}`).join(', ')}`,
      `- Worst: ${others.slice(-5).reverse().map(([o, v]) => `${L(o)} ${Math.round(v)}`).join(', ')}`,
      sancOut.length ? `- Sanctions imposed on: ${sancOut.map(L).join(', ')}` : '',
      sancIn.length ? `- Under sanctions from: ${sancIn.slice(0, 12).map(L).join(', ')}${sancIn.length > 12 ? ` and ${sancIn.length - 12} more` : ''}` : '',
      Object.keys(w.chipControls).some((k) => k.endsWith(`>${id}`) && w.chipControls[k]) ? `- Chip controls from: ${Object.keys(w.chipControls).filter((k) => k.endsWith(`>${id}`) && w.chipControls[k]).map((k) => L(k.split('>')[0])).join(', ')}` : '',
      '',
      trade.length ? '### Trade (2023)' : '',
      ...trade,
    ].filter((x) => x !== '').join('\n').replace(/\n(### )/g, '\n\n$1').replace('\n| | |', '\n\n| | |').replace(/\n\*\*/g, '\n\n**');

    put(`Countries/${safe(c.name)}.md`, `---
iso: ${id}
region: "${c.region}"
regime: ${c.pol.family}
gdp_bn: ${num(c.gdp / 1e9)}
population_m: ${num(c.pop / 1e6, 1)}
power_rank: ${rank.indexOf(id) + 1}
tags: [${tags.join(', ')}]
${overridesYaml(existing[id])}
---
# ${c.name}

${GEN_START}
${body}
${GEN_END}

## Notes
${existing[id]?.notes ?? ''}`);
  }

  for (const a of w.alliances) {
    put(`Blocs/${safe(a.name)}.md`, `---\ntags: [bloc, ${a.defense ? 'bloc/defence' : a.econ ? 'bloc/economic' : 'bloc/forum'}]\n---\n# ${a.name}\n\n${a.defense ? 'Defence pact' : a.econ ? 'Economic bloc' : 'Forum'}${a.defense && a.econ ? ' and economic bloc' : ''}, ${a.members.length} members${a.closed ? ', closed to new members' : ''}.\n\n**Members:** ${a.members.map(L).join(', ')}\n\nCombined GDP $${num(a.members.reduce((s, m) => s + w.C[m].gdp, 0) / 1e12, 1)}tn; combined military strength ${num(a.members.reduce((s, m) => s + w.C[m].forces, 0))}.`);
  }
  for (const x of w.wars) {
    put(`Wars/${safe(x.name)}.md`, `---\ntags: [war]\n---\n# ${x.name}\n\n**Attackers:** ${x.attackers.map(L).join(', ')}\n**Defenders:** ${x.defenders.map(L).join(', ')}\n${x.backers.a.length ? `**Arming the attackers:** ${x.backers.a.map(L).join(', ')}\n` : ''}${x.backers.d.length ? `**Arming the defenders:** ${x.backers.d.map(L).join(', ')}\n` : ''}\nAim: ${E.GOALS[x.goal].toLowerCase()}. Running ${-x.start} months at the start. Front ${num(x.score)} (positive favours the attackers; 100 is total victory). Intensity ${x.intensity}.\n\n${w.flashpoints.filter((f) => x.attackers.concat(x.defenders).filter((id) => f.parties.includes(id)).length >= 2).map((f) => `Related flashpoint: ${link(f.name)}`).join('\n')}`);
  }
  for (const f of w.flashpoints) {
    put(`Flashpoints/${safe(f.name)}.md`, `---\ntags: [flashpoint, flashpoint/${f.type}]\ntension: ${num(f.tension)}\n---\n# ${f.name}\n\n**Parties:** ${f.parties.map(L).join(', ')}\n\nType: ${f.type}. Tension ${num(f.tension)} of 100 at the start${f.tension >= 100 ? ' (open war)' : ''}.\n\n${w.wars.filter((x) => x.attackers.concat(x.defenders).filter((id) => f.parties.includes(id)).length >= 2).map((x) => `Related war: ${link(x.name)}`).join('\n')}`);
  }
  for (const [k, def] of Object.entries(E.COMMODITIES)) {
    const sup = Object.entries(w.supply[k]).filter(([id]) => w.C[id]).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const level = k === 'oil' ? `$${num(w.global.oil)} a barrel` : `index ${num(w.markets[k])} (100 is normal)`;
    const cps = w.chokepoints.filter((c) => (k === 'oil' ? c.oil : k === 'gas' ? c.gas : k === 'food' ? c.food : 0) > 0.01);
    put(`Commodities/${safe(def.label)}.md`, `---\ntags: [commodity]\n---\n# ${def.label}\n\nOpening level: ${level}. A loss of 10% of world supply lifts the price by about ${num(def.elasticity * 10)}%.\n\n**Suppliers:** ${sup.map(([id, v]) => `${L(id)} ${pct(v)}`).join(', ')}\n\n${cps.length ? `**Chokepoints:** ${cps.map((c) => link(c.name)).join(', ')}` : ''}`);
  }
  for (const cp of w.chokepoints) {
    const dep = Object.entries(behind[cp.id] ?? {}).sort((a, b) => b[1].total - a[1].total).slice(0, 12);
    put(`Chokepoints/${safe(cp.name)}.md`, `---\ntags: [chokepoint${cp.flow < 0.95 ? ', disrupted' : ''}]\n---\n# ${cp.name}\n\nCarrying ${pct(cp.flow)} of normal traffic at the start. Share of world supply that passes: oil ${pct(cp.oil)}, LNG ${pct(cp.gas)}, grain ${pct(cp.food)}, seaborne trade ${pct(cp.trade)}.\n\n${cp.littoral.length ? `**Littoral states:** ${cp.littoral.map(L).join(', ')}\n\n` : ''}${dep.length ? `**Importers most exposed** (2023 imports routed through it): ${dep.map(([id, v]) => `${L(id)} ${usd(v.total)}${v.fuels > 0.5 ? ` (${usd(v.fuels)} fuels)` : ''}`).join(', ')}\n\n` : ''}Affects ${[cp.oil > 0.01 && link('Oil'), cp.gas > 0.01 && link('Gas'), cp.food > 0.01 && link('Food')].filter(Boolean).join(', ') || 'general cargo'}.`);
  }
  put('Index.md', `# Meridian world, ${E.dateLabel(w.date)}\n\nA linked map of the simulation's starting state. Open the graph view to see how countries, blocs, wars, flashpoints, commodities and chokepoints connect.\n\n## Leading powers\n${rank.slice(0, 15).map((id, i) => `${i + 1}. ${L(id)}`).join('\n')}\n\n## Wars\n${w.wars.map((x) => `- ${link(x.name)}`).join('\n')}\n\n## Hottest flashpoints\n${[...w.flashpoints].sort((a, b) => b.tension - a.tension).slice(0, 15).map((f) => `- ${link(f.name)} (${num(f.tension)})`).join('\n')}\n\n## Commodities\n${Object.values(E.COMMODITIES).map((d) => `- ${link(d.label)}`).join('\n')}\n\n## Chokepoints\n${w.chokepoints.map((c) => `- ${link(c.name)} (${pct(c.flow)} of normal traffic)`).join('\n')}\n\n## Blocs\n${w.alliances.filter((a) => !a.bilateral).map((a) => `- ${link(a.name)}`).join('\n')}`);
  put('README.md', `# How this vault works

Open this folder in Obsidian. Everything between the generated markers in a note is rebuilt by \`npm run vault\`; do not edit it. Two things are yours and survive rebuilds:

**Notes.** Anything you write under \`## Notes\` in a country note is kept. The game also hands it to the language-model governments and to your cabinet as analyst notes on that country, so what you write there shapes how they play.

**Overrides.** In a country note's frontmatter, add values under \`overrides:\` to replace the seeded ones:

\`\`\`yaml
overrides:
  nationalism: 70      # 0 to 100
  econ: -20            # -100 statist to 100 radical market
  religious: 10        # 0 to 100
  democracy: 55        # 0 to 100
  stability: 48        # 0 to 100
  aggression: 0.4      # 0 to 1: readiness to act on a claim
  debt: 95             # % of GDP
  relations:           # standing bias in relations with another country, -100 to 100
    CHN: -40
\`\`\`

Then run \`npm run vault\` (writes \`data/seed/vault.json\`) and \`npm run build\`.
`);

  for (const [path, text] of Object.entries(files)) {
    const url = new URL(path, dir);
    await mkdir(new URL('.', url), { recursive: true });
    await writeFile(url, text);
  }
  return { vault, count: Object.keys(files).length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { vault, count } = await buildVault();
  await writeFile(new URL('../data/seed/vault.json', import.meta.url), JSON.stringify(vault, null, 1) + '\n');
  console.log(`vault: ${count} notes; overrides for ${Object.keys(vault.overrides).length} countries, relation overrides for ${Object.keys(vault.relations).length}, notes on ${Object.keys(vault.notes).length}`);
}
