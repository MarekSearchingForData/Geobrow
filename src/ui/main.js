// Browser front end: map, panels, clock. All game rules live in src/engine.
import { geoNaturalEarth1, geoPath, geoGraticule10 } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom } from 'd3-zoom';
import { feature } from 'topojson-client';
import * as E from '../engine/index.js';
import * as Council from './council.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const SAVE_KEY = 'meridian.save.v6'; // unchanged: the rework is interface only // bumped when the world gains fields older saves lack
const DAYS_PER_SEC = [0, 1, 7, 30]; // pause, a day, a week, a month per second
const FRAME_MS = 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const daysIn = (d) => new Date(d.y, d.m, 0).getDate();
const FEATURED = [
  ['USA', 'The incumbent superpower'], ['CHN', 'The challenger'], ['IND', 'The rising giant'], ['RUS', 'At war, under sanctions'],
  ['DEU', "Europe's anchor"], ['FRA', 'Nuclear middle power'], ['GBR', 'Global reach, tight budget'], ['JPN', 'Rich, aging, exposed'],
  ['BRA', 'Non-aligned heavyweight'], ['TUR', 'Between every bloc'], ['POL', 'The front-line state'], ['UKR', 'Survive the invasion'],
  ['SAU', 'Oil power at war'], ['IRN', 'Blockaded and bombed'], ['KOR', 'Next to a nuclear rival'], ['TWN', "In Beijing's sights"],
  ['NGA', "Africa's biggest economy"], ['IDN', 'Quiet regional power'],
];

let data;
let world;
let selected = null;
let tab = 'world';
let mode = 'relations';
let speed = 0;
let timer = null;
let paths;
let centroidXY = {};
let projection;
let markerLayer;
let lastPanelKey = '';
let drawerOpen = false; // the right-hand drawer
const sub = { nation: 'overview', country: 'overview', world: 'powers' }; // sub-tab per section
let logOpen = false;
let logFilter = 'major';
let agendaItems = { open: [], acked: [] };
let showAcked = false;
let moveSel = null; // a formation of yours picked up on the map: { unit, kind, place }
let labelLayer;
let councilBusy = false;
let flowsOn = false;
let forcesOn = false;
let unitLayer;
let zoomK = 1;
let cabinetBusy = false;
let cabinetPlan = null;
let cabinetNote = '';
let orderDraft = '';
let briefIndex = 0;
let scenarioChoice = 'baseline';
const lab = { shock: 'war', a: 'CHN', b: 'TWN', level: 'limited', chokepoint: 'hormuz' };
let briefBusy = false;
let briefProse = {};
let briefSeen = 0;
let flowGroup = 'fuels';
let flowLayer;
let mapSize = [960, 500];
let councilNote = '';

// ---------- formatting ----------
const money = E.fmtMoney;
const pct = (v, d = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}%`;
const people = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}bn` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : `${Math.round(n / 1e3)}k`);
const regime = (c) => (c.democracy >= 65 ? 'Democracy' : c.democracy >= 40 ? 'Hybrid regime' : 'Autocracy');
const relWord = (v) => (v >= 60 ? 'Close' : v >= 25 ? 'Friendly' : v > -25 ? 'Neutral' : v > -60 ? 'Hostile' : 'Bitter');
const me = () => (world?.player ? world.C[world.player] : null);
const nm = (id) => esc(E.nameOf(world, id));

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3200);
}

// ---------- persistence ----------
function autosave() {
  try { localStorage.setItem(SAVE_KEY, E.save(world)); } catch { /* storage unavailable: play on without saves */ }
}
function readSave() {
  try { return localStorage.getItem(SAVE_KEY); } catch { return null; }
}

// ---------- map ----------
function drawMap() {
  const box = $('mapwrap').getBoundingClientRect();
  const W = Math.max(320, Math.round(box.width));
  const H = Math.max(240, Math.round(box.height));
  const wide = W > 820;
  const svg = select('#map').attr('viewBox', `0 0 ${W} ${H}`).attr('preserveAspectRatio', 'xMidYMid meet');
  const feats = feature(data.geo.topo, data.geo.topo.objects.countries).features;
  // The map fills the screen. Leave room for the top bar, the layer rail and the ticker;
  // the country drawer slides over the map's right edge.
  const extent = wide ? [[156, 70], [W - 14, H - 58]] : [[4, 256], [W - 4, Math.max(400, H * 0.52)]];
  projection = geoNaturalEarth1().fitExtent(extent, { type: 'FeatureCollection', features: feats });
  const path = geoPath(projection);
  svg.append('defs').html('<radialGradient id="oceanGrad" cx="50%" cy="42%" r="75%"><stop offset="0" style="stop-color:var(--ocean-a)"></stop><stop offset="1" style="stop-color:var(--ocean-b)"></stop></radialGradient>');
  const root = svg.append('g');
  // The globe itself: an ocean with a faint graticule, so the land sits on something.
  root.append('path').datum({ type: 'Sphere' }).attr('class', 'sphere').attr('d', path);
  root.append('path').datum(geoGraticule10()).attr('class', 'grat').attr('d', path);
  paths = root.append('g').attr('class', 'land').selectAll('path').data(feats).join('path')
    .attr('d', path)
    .attr('class', 'c nodata')
    .on('click', (ev, f) => onCountryClick(f.properties.id))
    .on('pointermove', (ev, f) => showTip(ev, f))
    .on('pointerleave', () => ($('tip').hidden = true));
  flowLayer = root.append('g');
  markerLayer = root.append('g');
  labelLayer = root.append('g').attr('class', 'labels');
  unitLayer = root.append('g').on('click', onUnitClick);
  mapSize = [W, H];
  for (const [id, ll] of Object.entries(data.geo.centroids)) centroidXY[id] = projection(ll);
  svg.call(zoom().scaleExtent([1, 14]).translateExtent([[-W * 0.25, -H * 0.25], [W * 1.25, H * 1.25]])
    .on('zoom', (ev) => {
      root.attr('transform', ev.transform);
      zoomK = ev.transform.k;
      markerLayer.selectAll('circle').attr('r', function () { return this.dataset.r / Math.sqrt(zoomK); });
      rescaleMarks();
      hidePopover();
    })
    .on('end', () => {
      // Counters and labels are laid out for the current zoom, so redo them once the gesture settles.
      if (!world) return;
      unitLayer.html(forceMarks());
      labelLayer.html(labelMarks());
      rescaleMarks();
    }));
}

// Counters and labels stay a readable size on screen at any zoom.
function rescaleMarks() {
  const k = (1 / Math.sqrt(zoomK)).toFixed(3);
  unitLayer.selectAll('[data-x]').attr('transform', function () { return `translate(${this.dataset.x},${this.dataset.y}) scale(${k})`; });
  labelLayer.selectAll('text').attr('font-size', (11.5 / zoomK ** 0.72).toFixed(2));
}

// Names of the countries that matter at this zoom: the leading powers first, more as you zoom in.
// A label is dropped if it would sit on top of one already placed.
function labelMarks() {
  if (!world) return '';
  const n = zoomK > 4 ? 140 : zoomK > 2.4 ? 70 : zoomK > 1.5 ? 40 : 24;
  const ids = [world.player, selected, ...E.ranking(world).slice(0, n).map((r) => r.id)].filter((id, i, arr) => id && arr.indexOf(id) === i);
  const fs = 11.5 / zoomK ** 0.72;
  const placed = [];
  const out = [];
  for (const id of ids) {
    const xy = centroidXY[id];
    if (!xy) continue;
    const name = E.nameOf(world, id);
    const w = name.length * fs * 0.5 + fs;
    const box = [xy[0] - w / 2, xy[1] - 3 - fs, xy[0] + w / 2, xy[1] - 3 + fs * 0.4];
    if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    placed.push(box);
    out.push(`<text x="${xy[0].toFixed(1)}" y="${(xy[1] - 3).toFixed(1)}"${id === world.player ? ' class="mine"' : ''}>${esc(name)}</text>`);
  }
  return out.join('');
}

function onCountryClick(id) {
  if (!id || !world?.C[id]) return;
  hidePopover();
  if (moveSel) return moveTo(id);
  pick(id);
}

function onUnitClick(ev) {
  const g = ev.target.closest('[data-cp],[data-place]');
  if (!g || !world) return;
  ev.stopPropagation();
  if (g.dataset.cp) return showStraitPopover(g.dataset.cp, ev);
  const { owner, place, kind } = g.dataset;
  if (world.player && owner === world.player) return startMove(place, kind);
  if (place.startsWith('cp:')) return showStraitPopover(place.slice(3), ev);
  if (moveSel) return moveTo(place);
  if (world.C[place]) pick(place);
}

// ---------- directing forces on the map ----------
function startMove(place, kind) {
  const p = world.player;
  const here = E.unitsAt(world, place).filter((u) => u.owner === p && u.kind === kind);
  if (!here.length) return;
  moveSel = { unit: here[0].id, kind, place, more: here.length - 1 };
  forcesOn = true;
  hidePopover();
  render();
}

function cancelMove() {
  moveSel = null;
  render();
}

function moveTo(loc, mission) {
  const res = E.act(world, world.player, { type: 'move', unit: moveSel.unit, to: loc, mission });
  toast(res.ok ? res.text : res.reason);
  if (res.ok) {
    // If more formations of the same kind are waiting at that place, keep ordering them.
    const next = E.unitsAt(world, moveSel.place).filter((u) => u.owner === world.player && u.kind === moveSel.kind)[0];
    moveSel = next ? { ...moveSel, unit: next.id, more: moveSel.more - 1 } : null;
    autosave();
  }
  hidePopover();
  render(true);
}

function renderMoveBar() {
  const bar = $('movebar');
  $('app').classList.toggle('moving', !!moveSel);
  if (!moveSel || !world.player) { bar.hidden = true; return; }
  const u = world.units.find((x) => x.id === moveSel.unit);
  if (!u) { moveSel = null; bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = `<span><b>${E.unitName(u)}</b> <span class="num sub">${E.unitStrength(world, u).toFixed(1)}</span> at ${esc(E.placeName(world, u.at))} selected${moveSel.more > 0 ? `, ${moveSel.more} more here` : ''}. Click a country${u.kind === 'fleet' ? ' or a strait' : ''} to send it there.</span>
    <span class="inline">${u.at !== world.player ? '<button class="ghost" data-mv="home">Send home</button>' : ''}<button class="ghost" data-mv="cancel">Cancel</button></span>`;
}

function hidePopover() {
  const pop = $('popover');
  if (pop) pop.hidden = true;
}

function showStraitPopover(cpId, ev) {
  const cp = world.chokepoints.find((c) => c.id === cpId);
  if (!cp) return;
  const loc = `cp:${cpId}`;
  const p = world.player;
  const there = E.unitsAt(world, loc);
  const by = {};
  for (const u of there) (by[`${u.owner}|${u.mission}`] ??= { owner: u.owner, mission: u.mission, str: 0 }).str += E.unitStrength(world, u);
  const fleets = Object.values(by).map((e) => `<div class="row"><span>${nm(e.owner)}</span><span class="sub">${E.MISSIONS[e.mission].toLowerCase()} · ${e.str.toFixed(1)}</span></div>`).join('');
  const canSend = p && (moveSel?.kind === 'fleet' || E.unitsOf(world, p).some((u) => u.kind === 'fleet' && u.at === p && !u.dest));
  const orders = canSend ? `<div class="lbl">${moveSel?.kind === 'fleet' ? 'Send the selected fleet to' : 'Send a fleet from home to'}</div><div class="inline">${[['escort', 'Escort'], ['patrol', 'Show the flag'], ['blockade', 'Blockade']].map(([m, l]) => `<button class="ghost${m === 'blockade' ? ' danger' : ''}" data-pm="${m}" data-cp="${cpId}">${l}</button>`).join('')}</div>` : p ? '<div class="sub">No fleet of yours is free. Select one of your fleets on the map first.</div>' : '';
  const pop = $('popover');
  pop.innerHTML = `<div class="row"><b>${esc(cp.name)}</b><span class="num" style="color:var(--${cp.flow < 0.7 ? 'foe' : 'muted'})">${Math.round(cp.flow * 100)}%</span></div>
    <div class="sub">of normal traffic. Carries ${[cp.oil > 0.01 && `${Math.round(cp.oil * 100)}% of world oil`, cp.gas > 0.01 && `${Math.round(cp.gas * 100)}% of LNG`, cp.trade > 0.01 && `${Math.round(cp.trade * 100)}% of seaborne trade`].filter(Boolean).join(', ') || 'regional traffic'}.</div>
    ${fleets ? `<div class="list">${fleets}</div>` : '<div class="sub">No fleets on station.</div>'}${orders}`;
  pop.hidden = false;
  const box = $('mapwrap').getBoundingClientRect();
  pop.style.left = `${E.clamp(ev.clientX - box.left + 10, 8, box.width - 260)}px`;
  pop.style.top = `${E.clamp(ev.clientY - box.top + 10, 8, box.height - pop.offsetHeight - 8)}px`;
}

function campOf(id) {
  const leaders = ['USA', 'CHN', 'RUS'];
  if (world.player && !leaders.includes(world.player)) leaders.push(world.player);
  let best = null;
  leaders.forEach((L, i) => {
    if (!world.C[L]) return;
    let t = 0;
    if (id === L) t = 1;
    else if (world.C[id].overlord === L) t = 0.85;
    else if (E.allied(world, id, L)) t = 0.65;
    else if (E.opinion(world, id, L) > 45) t = 0.3;
    if (t && (!best || t > best[1])) best = [`camp${i}`, t];
  });
  return best;
}

const MODES = {
  relations: {
    label: 'Relations',
    ref: () => world.player ?? selected ?? 'USA',
    style(id) {
      const ref = MODES.relations.ref();
      if (id === ref) return ['me', 1];
      const v = E.opinion(world, ref, id);
      return [v >= 0 ? 'pos' : 'neg', Math.max(0.08, Math.abs(v) / 100)];
    },
    tip: (id) => { const ref = MODES.relations.ref(); return id === ref ? '' : `${relWord(E.opinion(world, ref, id))} toward ${E.nameOf(world, ref)} (${Math.round(E.opinion(world, ref, id))})`; },
    legend: () => `<span><i style="background:var(--accent)"></i>${nm(MODES.relations.ref())}</span><span><i style="background:var(--foe)"></i>Hostile</span><span><i style="background:var(--land)"></i>Neutral</span><span><i style="background:var(--friend)"></i>Friendly</span>`,
  },
  camps: {
    label: 'Camps',
    style: (id) => campOf(id) ?? ['', 0],
    tip: (id) => { const c = world.C[id]; return c.overlord ? `Client of ${E.nameOf(world, c.overlord)}` : E.alliancesOf(world, id).filter((a) => a.defense).map((a) => a.name).slice(0, 2).join(', ') || 'No defence pact'; },
    legend: () => ['USA', 'CHN', 'RUS', world.player].filter((id, i, arr) => id && arr.indexOf(id) === i).map((id, i) => `<span><i style="background:var(--camp-${i})"></i>${nm(id)}</span>`).join('') + '<span class="sub">darker = closer</span>',
  },
  stability: {
    label: 'Stability',
    style: (id) => { const s = world.C[id].stability; return s < 40 ? ['neg', (40 - s) / 40 + 0.15] : ['seq', (s - 40) / 60]; },
    tip: (id) => `Stability ${Math.round(world.C[id].stability)}`,
    legend: () => `<span><i style="background:var(--foe)"></i>Fragile</span><span class="ramp" style="background:linear-gradient(90deg,var(--seq-lo),var(--seq-hi))"></span><span>Stable</span>`,
  },
  wealth: {
    label: 'Wealth',
    style: (id) => { const c = world.C[id]; return ['seq', E.clamp(Math.log10(c.gdp / c.pop / 500) / 2.3, 0.03, 1)]; },
    tip: (id) => { const c = world.C[id]; return `${money(c.gdp / c.pop)} per head`; },
    legend: () => `<span>$500</span><span class="ramp" style="background:linear-gradient(90deg,var(--seq-lo),var(--seq-hi))"></span><span>$100k per head</span>`,
  },
  regimes: {
    label: 'Regimes',
    style(id) {
      const c = world.C[id];
      const f = c.pol.family;
      if (f === 'liberal_democracy' || f === 'electoral_democracy') return ['camp0', f === 'liberal_democracy' ? 0.85 : 0.5];
      if (f === 'hybrid') return ['camp3', 0.6];
      if (f === 'military_junta' || f === 'transitional' || f === 'failed_state') return ['warn', 0.75];
      return ['camp1', f === 'one_party' || f === 'theocracy' ? 0.9 : 0.65];
    },
    tip: (id) => `${E.describe(world.C[id])} · nationalism ${Math.round(world.C[id].pol.nationalism)}`,
    legend: () => '<span><i style="background:var(--camp-0)"></i>Democracy</span><span><i style="background:var(--camp-3)"></i>Hybrid</span><span><i style="background:var(--camp-1)"></i>Autocracy</span><span><i style="background:var(--warn)"></i>Junta or transition</span>',
  },
  food: {
    label: 'Food',
    style(id) {
      const c = world.C[id];
      const stress = c.foodStress ?? E.foodStress(world, c);
      if (stress > 1.5) return ['neg', 0.25 + stress / 14];
      const share = E.supplyShare(world, id, 'food');
      if (share > 0.02) return ['pos', 0.3 + share * 4];
      return ['warn', c.x.foodVuln * 0.8];
    },
    tip(id) {
      const c = world.C[id];
      const share = E.supplyShare(world, id, 'food');
      return `${share > 0.02 ? `${Math.round(share * 100)}% of world grain exports · ` : ''}imports ${Math.round(c.x.cerealDep * 100)}% of its cereals · food stress ${(c.foodStress ?? 0).toFixed(1)}`;
    },
    legend: () => `<span><i style="background:var(--foe)"></i>Food crisis</span><span><i style="background:var(--warn)"></i>Vulnerable</span><span><i style="background:var(--friend)"></i>Grain exporter</span><span class="sub">index ${Math.round(world.markets.food)}</span>`,
  },
  ai: {
    label: 'AI',
    style: (id) => ['seq', E.clamp((world.C[id].ai - 15) / 70, 0.02, 1)],
    tip: (id) => `AI capability ${Math.round(world.C[id].ai)} · compute access ${Math.round(E.computeAccess(world, world.C[id]) * 100)}%`,
    legend: () => `<span>Little</span><span class="ramp" style="background:linear-gradient(90deg,var(--seq-lo),var(--seq-hi))"></span><span>Frontier (${Math.round(world.ai.frontier)}/100)</span>`,
  },
  faith: {
    label: 'Religion',
    style: (id) => { const f = world.C[id].faith; return [`f-${f.major}`, 0.35 + 0.65 * f.majorShare]; },
    tip: (id) => { const c = world.C[id]; return `${E.describeFaith(c)}${c.faith.minority ? `; ${Math.round(c.faith.minorityShare * 100)}% ${(E.BRANCHES[c.faith.minority] ?? E.FAITHS[c.faith.minority]).toLowerCase()}` : ''}`; },
    legend: () => ['christian', 'muslim', 'hindu', 'buddhist', 'jewish', 'folk', 'unaffiliated'].map((k) => `<span><i style="background:var(--f-${k})"></i>${E.FAITHS[k].replace(' and traditional', '')}</span>`).join('') + '<span class="sub">largest group; darker = larger share</span>',
  },
  conflict: {
    label: 'Conflict',
    style(id) {
      if ((world.C[id].ruin ?? 0) > 0.15) return ['ruin', 1];
      const wars = E.warsOf(world, id);
      if (wars.length) return ['neg', wars.some((w) => w.attackers[0] === id || w.defenders[0] === id) ? 1 : 0.55];
      if (world.C[id].civilWar) return ['warn', 0.5 + world.C[id].civilWar / 200];
      return ['', 0];
    },
    tip: (id) => ((world.C[id].ruin ?? 0) > 0.15 ? `Devastated by nuclear attack (${Math.round(world.C[id].ruin * 100)}% destroyed) ` : '') + (E.warsOf(world, id).map((w) => w.name).join(', ') || (world.C[id].civilWar ? 'Civil war' : 'At peace')),
    legend: () => `<span><i style="background:var(--foe)"></i>At war</span><span><i style="background:var(--warn)"></i>Civil war</span>`,
  },
};

function showTip(ev, f) {
  const id = f.properties.id;
  const tip = $('tip');
  if (!world || !id || !world.C[id]) { tip.hidden = true; return; }
  const extra = MODES[mode].tip(id);
  tip.innerHTML = `<b>${nm(id)}</b>${extra ? ` · ${esc(extra)}` : ''}`;
  tip.hidden = false;
  const box = $('mapwrap').getBoundingClientRect();
  const x = Math.min(ev.clientX - box.left + 12, box.width - tip.offsetWidth - 8);
  tip.style.left = `${Math.max(4, x)}px`;
  tip.style.top = `${Math.max(4, ev.clientY - box.top - 34)}px`;
}

function renderMap() {
  if (!world) return;
  const m = MODES[mode];
  paths.each(function (f) {
    const id = f.properties.id;
    if (!id || !world.C[id]) { this.setAttribute('class', 'c nodata'); return; }
    const [cls, t] = m.style(id);
    this.setAttribute('class', `c ${cls}${id === selected ? ' sel' : ''}`);
    this.style.setProperty('--t', E.clamp(t, 0, 1).toFixed(3));
  });
  paths.filter((f) => f.properties.id === selected).raise();

  const marks = [];
  for (const w of world.wars) {
    const a = centroidXY[w.attackers[0]];
    const d = centroidXY[w.defenders[0]];
    if (a && d) marks.push(`<line class="front" x1="${a[0]}" y1="${a[1]}" x2="${d[0]}" y2="${d[1]}"></line><circle class="flash" data-r="4.5" r="4.5" cx="${d[0]}" cy="${d[1]}"><title>${esc(w.name)}</title></circle>`);
  }
  for (const id of world.ids) if (world.C[id].civilWar && centroidXY[id]) marks.push(`<circle class="civil" data-r="3" r="3" cx="${centroidXY[id][0]}" cy="${centroidXY[id][1]}"><title>Civil war in ${nm(id)}</title></circle>`);
  for (const [id, t] of Object.entries(world.nuclear.struck)) if (centroidXY[id] && world.turn - t < 60) marks.push(`<circle class="nuked" data-r="7" r="7" cx="${centroidXY[id][0]}" cy="${centroidXY[id][1]}"><title>${nm(id)}: struck with nuclear weapons</title></circle>`);
  for (const f of world.flashpoints) {
    if (mode !== 'conflict' || f.tension < 50 || f.tension >= 100) continue; // rings only in the Conflict view
    const pts = f.parties.map((id) => centroidXY[id]).filter(Boolean);
    if (pts.length < 2) continue;
    const x = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const y = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const r = (3 + f.tension / 14).toFixed(1);
    marks.push(`<circle class="hot${f.tension > 78 ? ' brink' : ''}" data-r="${r}" r="${r}" cx="${x}" cy="${y}"><title>${esc(f.name)}: tension ${Math.round(f.tension)}</title></circle>`);
  }
  markerLayer.html(marks.join(''));
  markerLayer.selectAll('circle').attr('r', function () { return this.dataset.r / Math.sqrt(zoomK); });
  flowLayer.html(flowArcs());
  unitLayer.html(forceMarks());
  labelLayer.html(labelMarks());
  rescaleMarks();
  $('legend').innerHTML = m.legend() + `<span class="key"><i class="dot war"></i>War<i class="dot civ"></i>Civil war${mode === 'conflict' ? '<i class="dot ring"></i>Flashpoint' : ''}</span>` + (forcesOn ? `<span class="key"><i class="dot sq"></i>Army<i class="dot tri"></i>Fleet<i class="dot dia"></i>Strait${world.player ? ' · click yours to move' : ''}</span>` : '') + (flowsOn ? `<span class="sub">Arrows: ${E.FLOW_GROUPS[flowGroup].label.toLowerCase()}, 2023 trade${selected ? ` of ${nm(selected)}` : ', largest links'} · red = disrupted</span>` : '');
}

// ---------- top bar ----------
function stat(label, value, cls = '', title = '') {
  return `<div class="stat" title="${esc(title)}"><span class="lbl">${label}</span><b class="${cls}">${value}</b></div>`;
}

// Date and the bar that fills as the month goes by. Cheap enough to call ten times a second.
function renderClock() {
  const dim = daysIn(world.date);
  const day = E.clamp(world.day ?? 0, 0, dim - 0.01);
  $('date').textContent = `${Math.floor(day) + 1} ${MONTHS[world.date.m - 1]} ${world.date.y}`;
  const bar = $('monthbar');
  bar.firstElementChild.style.width = `${((day / dim) * 100).toFixed(1)}%`;
  bar.setAttribute('aria-valuenow', String(Math.round((day / dim) * 100)));
}

function renderTop() {
  renderClock();
  const g = world.global;
  const c = me();
  let html = '';
  if (c) {
    const rank = E.ranking(world).findIndex((r) => r.id === c.id) + 1;
    html +=
      stat('GDP', `${money(c.gdp)} <small class="${c.growth >= 0 ? 'up' : 'down'}">${pct(c.growth)}</small>`, '', 'Size of the economy and annual growth') +
      stat('Stability', Math.round(c.stability), c.stability < 35 ? 'down' : '', 'Below 35 invites coups, revolution and civil war') +
      stat('Debt', `${Math.round(c.debt)}%`, c.debt > Math.max(95, c.debt0 + 25) ? 'down' : '', 'Public debt as a share of GDP') +
      stat('Forces', `${c.forces.toFixed(0)}`, '', 'Military strength points') +
      stat('Influence', Math.floor(c.influence), 'up', 'Political capital, spent on diplomatic actions') +
      stat('Rank', `#${rank}`, '', 'Position in the world power ranking');
  } else {
    html += stat('Mode', 'Observer') + stat('World GDP', money(E.worldGdp(world))) + stat('Wars', world.wars.length);
  }
  const dead = world.toll.war + world.toll.nuclear + world.toll.famine + world.toll.disease;
  if (dead >= 20 || world.nuclear.uses) html += stat('Dead', deaths(dead), 'down', 'Deaths from war, nuclear strikes, famine and disease since 2026');
  if (world.winterLoss > 0.03) html += stat('Harvests', `−${Math.round(world.winterLoss * 100)}%`, 'down', 'World harvests lost to soot from nuclear fires');
  html += stat('Tension', Math.round(g.tension), g.tension > 60 ? 'down' : '', 'Global tension, 0 to 100') + stat('Oil', `$${Math.round(g.oil)}`, '', 'Brent crude, dollars a barrel');
  $('stats').innerHTML = html;
}

// ---------- feed ----------
function alertChips() {
  const out = [];
  const chip = (cls, label, goto, title = '') => out.push(`<button class="chip alert ${cls}" data-goto="${goto}" title="${esc(title)}">${label}</button>`);
  const p = world.player;
  const c = me();
  if (c) {
    if (world.intel.briefs.length && world.intel.briefs.at(-1).t > briefSeen) chip('me', 'New brief', 'brief', 'Your intelligence service has filed its quarterly brief');
    if (cabinetPlan) chip('me', 'Plan awaiting approval', 'agenda');
    const grave = agendaItems.open.filter((i) => i.stars === 3 && !i.ui).length;
    if (grave) chip('bad', `★★★ ${grave} urgent`, 'agenda', 'Open the agenda');
    const wars = E.warsOf(world, p).length;
    if (wars) chip('bad', `At war${wars > 1 ? ` ×${wars}` : ''}`, 'nation:military');
    if (c.stability < 35) chip('bad', `Stability ${Math.round(c.stability)}`, 'nation:society', 'Below 35 invites coups, revolution and civil war');
    if ((c.foodStress ?? 0) > 6) chip('bad', 'Food stress', 'nation:economy');
    if ((c.short?.fuels ?? 0) > 0.1) chip('warn', `Fuel imports −${Math.round(c.short.fuels * 100)}%`, 'nation:economy');
    const due = 48 - (world.turn - c.lastElection);
    if (E.holdsElections(c) && due > 0 && due <= 6) chip('warn', `Election in ${due} mo`, 'nation:overview');
    const hot = world.flashpoints.filter((f) => f.parties.includes(p) && f.tension > 78 && f.tension < 100).length;
    if (hot) chip('bad', `${hot} crisis${hot > 1 ? 'es' : ''} on your borders`, 'world:conflicts');
  }
  if (world.winterLoss > 0.05) chip('bad', `Harvests −${Math.round(world.winterLoss * 100)}%`, 'world:conflicts', 'Nuclear winter');
  const shut = world.chokepoints.filter((x) => x.flow < 0.7).length;
  if (shut) chip('warn', `${shut} strait${shut > 1 ? 's' : ''} disrupted`, 'world:markets');
  if (world.markets.food > 130) chip('warn', `Food +${Math.round(world.markets.food - 100)}%`, 'world:markets');
  return out.join('');
}

// The ticker: the latest thing that matters, alerts that need you, and the full log one click away.
function renderFeed() {
  const p = world.player;
  const relevant = (l) => l.major || (p && l.ids.includes(p));
  const last = world.log.findLast(relevant);
  $('tickHead').innerHTML = `${last ? `<time>${last.date}</time><span class="txt k-${last.kind}">${esc(last.text)}</span>` : '<span class="txt">No dispatches yet. Press play.</span>'}<span class="more">${logOpen ? 'Close' : 'Log'}</span>`;
  $('tickHead').setAttribute('aria-expanded', String(logOpen));
  $('alerts').innerHTML = alertChips();
  $('feed').hidden = !logOpen;
  if (!logOpen) return;
  const filters = [['major', 'Headlines'], ['mine', 'About you'], ['intel', 'Intelligence'], ['all', 'Everything']].filter(([k]) => p || (k !== 'mine' && k !== 'intel'));
  if (!filters.some(([k]) => k === logFilter)) logFilter = 'major';
  $('feedFilters').innerHTML = filters.map(([k, label]) => `<button class="ghost" data-log="${k}" aria-pressed="${k === logFilter}">${label}</button>`).join('');
  const keep = { major: (l) => l.major, mine: (l) => l.ids.includes(p), intel: (l) => l.kind === 'intel' || l.kind === 'voice', all: () => true }[logFilter];
  const items = world.log.filter(keep).slice(-120).reverse();
  $('feedList').innerHTML = items.map((l) => `<li class="k-${l.kind}${l.major ? ' major' : ''}"><time>${l.date}</time><span>${esc(l.text)}</span></li>`).join('') || '<li><time></time><span class="sub">Nothing here yet.</span></li>';
}

// ---------- panel pieces ----------
function sparkline(values) {
  if (values.length < 2) return '';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 300, 50 - ((v - lo) / (hi - lo || 1)) * 44 - 2]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 300 54" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="53" x2="300" y2="53"></line><path class="area" d="${d}L300,54L0,54Z"></path><path d="${d}"></path></svg>`;
}

function statGrid(c) {
  const rank = E.ranking(world).findIndex((r) => r.id === c.id) + 1;
  // Other governments' sensitive numbers are your analysts' estimates, better with allies and spies.
  const foreign = world.player && c.id !== world.player;
  const est = (v, salt, digits) => {
    if (!foreign) return [v.toFixed(digits), ''];
    const e = E.estimate(world, c.id, v, salt);
    return e.exact ? [v.toFixed(digits), ''] : [`~${e.value.toFixed(digits)}`, `Estimate, give or take ${e.band}%. A spy network narrows it.`];
  };
  const [forces, fTip] = est(c.forces, 1, 1);
  const [stab, sTip] = est(c.stability, 2, 0);
  return `<div class="grid">
    ${stat('GDP', money(c.gdp))}${stat('Growth', pct(c.growth), c.growth >= 0 ? 'up' : 'down')}${stat('People', people(c.pop))}
    ${stat('Stability', stab, c.stability < 35 ? 'down' : '', sTip)}${stat('Debt', `${Math.round(c.debt)}%`)}${stat('Inflation', `${c.inflation.toFixed(1)}%`)}
    ${stat('Forces', forces, '', fTip)}${stat('Warheads', c.nukes ? c.nukes.toLocaleString('en') : 'None')}${stat('Tech', Math.round(c.tech))}
    ${stat('Power rank', `#${rank}`)}${stat('Military', `${c.budget.mil.toFixed(1)}%`, '', 'Share of GDP')}${stat('Per head', money(c.gdp / c.pop))}
  </div>`;
}

function statusChips(id) {
  const c = world.C[id];
  const chips = [`<span class="chip">${esc(E.describe(c))}</span>`];
  if (c.overlord) chips.push(`<span class="chip bad">Client of ${nm(c.overlord)}</span>`);
  if (c.civilWar) chips.push('<span class="chip bad">Civil war</span>');
  if (c.nukes) chips.push('<span class="chip">Nuclear power</span>');
  if (c.nukeExposed && !c.nukes) chips.push('<span class="chip bad">Weapons programme</span>');
  for (const a of E.alliancesOf(world, id)) if (!a.bilateral) chips.push(`<span class="chip">${esc(a.name)}</span>`);
  return `<div class="chips">${chips.join('')}</div>`;
}

function warCard(w) {
  const p = world.player;
  const side = p ? E.sideOf(w, p) : null;
  const pos = Math.round(w.score);
  const lead = pos >= 0 ? w.attackers[0] : w.defenders[0];
  const names = (ids) => ids.map(nm).join(', ');
  let actions = '';
  if (p && !side) {
    for (const s of ['a', 'd']) {
      const r = E.check(world, p, { type: 'arm', war: w.id, side: s });
      const friend = s === 'a' ? w.attackers[0] : w.defenders[0];
      actions += `<button class="ghost" data-act="arm" data-war="${w.id}" data-side="${s}" ${r.ok ? '' : 'disabled'} title="${r.ok ? `${E.COST.arm} influence` : esc(r.reason)}">Arm ${nm(friend)}</button>`;
    }
  } else if (side && (side === 'a' ? w.attackers[0] : w.defenders[0]) === p) {
    for (const [terms, label] of [['white', 'Offer ceasefire'], ['demand', 'Demand reparations'], ['concede', 'Concede and pay']]) {
      const r = E.check(world, p, { type: 'peace', war: w.id, terms });
      actions += `<button class="ghost" data-act="peace" data-war="${w.id}" data-terms="${terms}" title="${r.accept ? 'They would accept' : 'They would refuse'}">${label}${r.accept ? ' ✓' : ''}</button>`;
    }
  }
  return `<div class="war">
    <div class="row"><b>${esc(w.name)}</b><span class="sub num">${Math.max(0, world.turn - w.start)} mo</span></div>
    <div class="sub">${names(w.attackers)} <b>vs</b> ${names(w.defenders)} · aim: ${E.GOALS[w.goal].toLowerCase()}</div>
    <div class="meter rel ${pos < 0 ? 'neg' : ''}"><i style="width:${Math.abs(pos) / 2}%"></i></div>
    <div class="sub">${Math.abs(pos) < 8 ? 'Stalemate' : `${nm(lead)} ahead, ${Math.abs(pos)}% of the way to victory`}${w.backers.a.length + w.backers.d.length ? ` · arms from ${[...w.backers.a, ...w.backers.d].map(nm).join(', ')}` : ''}</div>
    ${actions ? `<div class="inline">${actions}</div>` : ''}
  </div>`;
}

function actionButton(type, action, { label, danger, wide, extra } = {}) {
  const r = E.check(world, world.player, action);
  const attrs = Object.entries(action).map(([k, v]) => `data-${k === 'type' ? 'act' : k}="${esc(v)}"`).join(' ');
  const hint = r.ok ? `${r.cost} influence${extra ? ` · ${extra(r)}` : ''}` : r.reason;
  return `<button class="act${danger ? ' danger' : ''}${wide ? ' wide' : ''}" ${attrs} ${r.ok ? '' : 'disabled'}><b>${label ?? E.LABEL[type]}</b><small>${esc(hint)}</small></button>`;
}

function flowArcs() {
  if (!flowsOn || !world.trade) return '';
  const links = E.flowLinks(world, flowGroup, selected, selected ? 28 : 48);
  const W = mapSize[0];
  const out = [];
  for (const l of links) {
    const a = centroidXY[l.from];
    const b = centroidXY[l.to];
    if (!a || !b) continue;
    const w = E.clamp(Math.sqrt(l.value) * 0.42, 0.7, 7).toFixed(1);
    const cls = `flow g-${flowGroup}${l.delivered < 0.8 ? ' cut' : ''}`;
    const title = `<title>${nm(l.from)} → ${nm(l.to)}: $${l.value >= 10 ? l.value.toFixed(0) : l.value.toFixed(1)}bn a year of ${E.FLOW_GROUPS[flowGroup].label.toLowerCase()}, ${Math.round(l.delivered * 100)}% arriving</title>`;
    const lonA = data.geo.centroids[l.from][0];
    const lonB = data.geo.centroids[l.to][0];
    const arc = (p, q) => {
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const k = 0.16;
      return `M${p[0].toFixed(1)},${p[1].toFixed(1)}Q${((p[0] + q[0]) / 2 - dy * k).toFixed(1)},${((p[1] + q[1]) / 2 + dx * k).toFixed(1)} ${q[0].toFixed(1)},${q[1].toFixed(1)}`;
    };
    let d;
    if (Math.abs(lonA - lonB) > 180) {
      // Across the Pacific: leave by one edge of the map and arrive by the other.
      const y = (a[1] + b[1]) / 2;
      const [exitA, enterB] = lonA < lonB ? [[4, y], [W - 4, y]] : [[W - 4, y], [4, y]];
      d = `${arc(a, exitA)}${arc(enterB, b)}`;
    } else d = arc(a, b);
    out.push(`<path class="${cls}" d="${d}" style="stroke-width:${w}px;opacity:${(0.35 + 0.55 * l.delivered).toFixed(2)}">${title}</path>`);
  }
  return out.join('');
}

function tradeBlock(id) {
  if (!world.trade) return '';
  const c = world.C[id];
  const usd = (v) => (v >= 100 ? `$${Math.round(v)}bn` : v >= 1 ? `$${v.toFixed(1)}bn` : v > 0 ? `$${Math.round(v * 1000)}m` : '–');
  const rows = [];
  const notes = [];
  for (const g of ['fuels', 'food', 'ores', 'electronics']) {
    const t = E.tradeProfile(world, id, g);
    rows.push(`<tr><td>${E.FLOW_GROUPS[g].label}</td><td class="r num">${usd(t.imports)}</td><td class="r num">${usd(t.exports)}</td><td class="r num" style="color:var(--${t.short > 0.08 ? 'foe' : 'muted'})">${t.short > 0.005 ? `${Math.round(t.short * 100)}%` : '–'}</td></tr>`);
    const big = t.imports >= t.exports ? t.suppliers : t.customers;
    const total = t.imports >= t.exports ? t.imports : t.exports;
    if (big.length && total > 0) notes.push(`<div class="sub"><b>${E.FLOW_GROUPS[g].label}</b> ${t.imports >= t.exports ? 'from' : 'to'} ${big.slice(0, 3).map(([o, v, d]) => `<button class="link" data-pick="${o}" style="display:inline;width:auto;padding:0">${nm(o)}</button> ${Math.round((v / total) * 100)}%${d < 0.8 ? ` <span style="color:var(--foe)">(${Math.round(d * 100)}% arriving)</span>` : ''}`).join(', ')}</div>`);
  }
  const home = [];
  if (c.x.energySelf != null) home.push(`produces ${Math.round(E.clamp(c.x.energySelf, 0, 999))}% of the energy it uses`);
  if (c.x.cerealsMt != null) home.push(`grows ${c.x.cerealsMt >= 10 ? Math.round(c.x.cerealsMt) : c.x.cerealsMt.toFixed(1)}m tonnes of cereals a year and imports ${Math.round(c.x.cerealDep * 100)}% of its supply`);
  return `<div><div class="row"><h3 class="lbl">Trade flows</h3><button class="ghost" data-ui="flows" style="padding:2px 8px;font-size:12px">${flowsOn ? 'Hide on map' : 'Show on map'}</button></div>
    <table><thead><tr><th>Goods</th><th class="r">Imports</th><th class="r">Exports</th><th class="r" title="Share of normal imports not arriving">Short</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <div class="list" style="gap:3px;margin-top:6px">${notes.join('')}</div>
    ${home.length ? `<div class="sub" style="margin-top:6px">At home: ${home.join('; ')}.</div>` : ''}</div>`;
}

function meterRow(label, value, max = 100, cls = '') {
  return `<div><div class="row"><span class="lbl">${label}</span><b class="num">${Math.round(value)}</b></div><div class="meter ${cls}"><i style="width:${E.clamp((value / max) * 100, 0, 100)}%"></i></div></div>`;
}

function governmentBlock(id) {
  const c = world.C[id];
  const p = c.pol;
  const econ = p.econ <= -45 ? 'statist' : p.econ <= -15 ? 'left of centre' : p.econ < 15 ? 'mixed' : p.econ < 50 ? 'market-friendly' : 'radically pro-market';
  return `<div><h3 class="lbl">Government</h3>
    <div class="sub" style="margin-bottom:6px">${p.leader ? `${esc(p.leader)}${p.party ? ` · ${esc(p.party)}` : ''}. ` : ''}Economic line: ${econ}.${p.religious >= 50 ? ' Religion shapes the state.' : ''}${E.holdsElections(c) ? '' : ' No competitive elections.'}</div>
    <div class="list" style="gap:8px">${meterRow('Nationalism', p.nationalism)}${meterRow('Public anger', E.grievance(world, c))}</div></div>`;
}

function resourceBlock(id) {
  const c = world.C[id];
  const shares = Object.keys(E.COMMODITIES).map((k) => [k, E.supplyShare(world, id, k)]).filter(([, v]) => v >= 0.03).sort((a, b) => b[1] - a[1]);
  const net = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
  const controls = world.ids.filter((o) => world.chipControls[`${o}>${id}`]);
  const banned = Object.keys(E.COMMODITIES).filter((k) => world.restrictions[`${id}:${k}`]);
  return `<div><h3 class="lbl">Resources and technology</h3>
    <div class="grid">
      ${stat('AI capability', Math.round(c.ai), '', '100 stands for transformative AI')}${stat('Compute access', `${Math.round(E.computeAccess(world, c) * 100)}%`, '', 'Share of the chips it wants that it can get')}${stat('Food stress', (c.foodStress ?? 0).toFixed(1), (c.foodStress ?? 0) > 6 ? 'down' : '', 'Stability points lost to food prices')}
      ${stat('Food trade', net(c.x.food), '', 'Net food exports, % of GDP')}${stat('Energy trade', net(c.x.energy), '', 'Net fuel exports, % of GDP')}${stat('Cereal imports', `${Math.round(c.x.cerealDep * 100)}%`, '', 'Share of cereal supply that is imported')}
    </div>
    ${shares.length ? `<div class="chips" style="margin-top:8px">${shares.map(([k, v]) => `<span class="chip good">${Math.round(v * 100)}% of world ${E.COMMODITIES[k].label.toLowerCase()}</span>`).join('')}</div>` : ''}
    ${banned.length ? `<div class="chips" style="margin-top:6px">${banned.map((k) => `<span class="chip bad">Restricting ${E.COMMODITIES[k].label.toLowerCase()} exports</span>`).join('')}</div>` : ''}
    ${controls.length ? `<div class="sub" style="margin-top:6px">Chip controls imposed by ${controls.map(nm).join(', ')}.</div>` : ''}</div>`;
}

function marketsBlock() {
  const m = world.markets;
  const row = (label, value, idx, title) => `<tr title="${title}"><td>${label}</td><td class="r num">${value}</td><td class="r num" style="color:var(--${idx > 115 ? 'foe' : idx < 92 ? 'friend' : 'muted'})">${idx >= 100 ? '+' : '−'}${Math.abs(Math.round(idx - 100))}%</td></tr>`;
  const cps = world.chokepoints.filter((c) => c.flow < 0.95).sort((a, b) => a.flow - b.flow);
  const bans = Object.keys(world.restrictions).filter((k) => world.restrictions[k]).map((k) => k.split(':'));
  return `<div><h3 class="lbl">Markets</h3><table><thead><tr><th>Commodity</th><th class="r">Level</th><th class="r">vs normal</th></tr></thead><tbody>
    ${row('Oil', `$${Math.round(world.global.oil)}`, (world.global.oil / 75) * 100, 'Brent crude, dollars a barrel')}
    ${row('Gas', Math.round(m.gas), m.gas, 'Index, 100 is normal')}
    ${row('Food', Math.round(m.food), m.food, 'World food price index, 100 is normal')}
    ${row('Critical minerals', Math.round(m.minerals), m.minerals, 'Rare earths, lithium, cobalt, nickel, copper, graphite')}
    ${row('Chips', Math.round(m.chips), m.chips, 'Scarcity of semiconductors')}
    </tbody></table>
    ${cps.length ? `<div class="sub" style="margin-top:6px">Chokepoints: ${cps.map((c) => `${esc(c.name)} at ${Math.round(c.flow * 100)}% of normal traffic`).join('; ')}.</div>` : ''}
    ${bans.length ? `<div class="sub" style="margin-top:4px">Export restrictions: ${bans.map(([id, k]) => `${nm(id)} (${E.COMMODITIES[k].label.toLowerCase()})`).join(', ')}.</div>` : ''}</div>`;
}

function flashpointsBlock() {
  const list = [...world.flashpoints].sort((a, b) => b.tension - a.tension).slice(0, 9);
  if (!list.length) return '';
  return `<div><h3 class="lbl">Flashpoints</h3><div class="list" style="gap:7px">${list.map((f) => `<div><div class="row"><button class="link" data-pick="${f.parties[0]}" style="width:auto;padding:0"><span>${esc(f.name)}</span></button><span class="num sub">${f.tension >= 100 ? 'war' : Math.round(f.tension)}</span></div><div class="meter"><i style="width:${f.tension}%;background:var(--${f.tension > 75 ? 'foe' : f.tension > 50 ? 'warn' : 'seq-hi'})"></i></div></div>`).join('')}</div></div>`;
}

function aiRaceBlock() {
  const top = [...world.ids].sort((a, b) => world.C[b].ai - world.C[a].ai).slice(0, 7);
  return `<div><div class="row"><h3 class="lbl">AI race</h3><span class="num sub">frontier ${Math.round(world.ai.frontier)} / 100</span></div><div class="list">${top.map((id) => `<button class="link" data-pick="${id}"><span>${nm(id)}</span><span class="num">${Math.round(world.C[id].ai)} <span class="sub">· ${Math.round(E.computeAccess(world, world.C[id]) * 100)}% compute</span></span></button>`).join('')}</div></div>`;
}

const deaths = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)}bn` : m >= 1 ? `${m.toFixed(m >= 10 ? 0 : 1)}m` : `${Math.round(m * 1000)}k`);

function tollBlock() {
  const t = world.toll;
  const total = t.war + t.nuclear + t.famine + t.disease;
  const N = world.nuclear;
  const parts = [['War', t.war], ['Nuclear strikes', t.nuclear], ['Famine', t.famine], ['Disease', t.disease]].filter(([, v]) => v >= 0.05);
  return `<div><div class="row"><h3 class="lbl">The cost so far</h3><span class="num sub">${deaths(total)} dead since 2026</span></div>
    ${parts.length ? `<table><tbody>${parts.map(([k, v]) => `<tr><td>${k}</td><td class="r num">${deaths(v)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${N.uses ? `<div class="sub" style="margin-top:6px;color:var(--foe)">${N.warheads.toLocaleString('en')} nuclear warheads used in ${N.uses} strike${N.uses > 1 ? 's' : ''}.${world.winterLoss > 0.03 ? ` Soot aloft is cutting world harvests by ${Math.round(world.winterLoss * 100)}%.` : ''}</div>` : ''}
    ${world.script?.length ? `<div class="sub" style="margin-top:6px">Scenario “${esc(E.SCENARIOS.find((s) => s.id === world.scenario)?.name ?? '')}”: ${world.script.length} scripted event${world.script.length > 1 ? 's' : ''} still to come.</div>` : ''}</div>`;
}

function labBlock() {
  const def = E.SHOCKS[lab.shock];
  const byName = [...world.ids].sort((a, b) => world.C[a].name.localeCompare(world.C[b].name));
  const pickList = (key, list, label) => `<select id="lab_${key}" data-lab="${key}" aria-label="${label}">${list.map(([v, l]) => `<option value="${v}" ${lab[key] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const countries = (key, label, filter = () => true) => pickList(key, byName.filter(filter).map((id) => [id, world.C[id].name]), label);
  const fields = [];
  if (def.needs.includes('a')) fields.push(countries('a', lab.shock === 'war' ? 'Attacker' : lab.shock === 'nuclear' ? 'Striking country' : 'Country', lab.shock === 'nuclear' ? (id) => world.C[id].nukes > 0 : undefined));
  if (def.needs.includes('b')) fields.push(`<span class="sub">against</span>${countries('b', 'Target')}`);
  if (def.needs.includes('level')) fields.push(pickList('level', Object.entries(E.LEVELS), 'Scale'));
  if (def.needs.includes('chokepoint')) fields.push(pickList('chokepoint', world.chokepoints.map((c) => [c.id, c.name]), 'Chokepoint'));
  return `<div><h3 class="lbl">Crisis lab</h3>
    <div class="sub" style="margin-bottom:6px">Force an event the rules would rarely produce, and watch what follows. This overrides deterrence and diplomacy; nothing here can be undone.</div>
    <div class="inline">${pickList('shock', Object.entries(E.SHOCKS).map(([k, d]) => [k, d.label]), 'Event')}${fields.join('')}<button class="act danger" data-ui="labFire" style="flex-direction:row"><b>Trigger</b></button></div></div>`;
}

function confirmStrike(target, asked = null) {
  const p = world.player;
  const r = E.check(world, p, { type: 'strike', target, level: 'tactical' });
  const T = world.C[target];
  if (!r.ok) return toast(r.reason);
  const mark = (lv) => (asked === lv ? ' asked' : '');
  const tag = (lv) => (asked === lv ? ' <span class="chip bad">Your order</span>' : '');
  const reply = r.theirs > 0 ? `${nm(target)} has about ${r.theirs.toLocaleString('en')} warheads and will almost certainly answer in kind, possibly one step higher.` : r.patron ? `${nm(target)} has no nuclear weapons, but ${nm(r.patron)} guarantees its defence and may answer for it.` : `${nm(target)} cannot answer with nuclear weapons.`;
  const fullWinter = E.winterLossFor(Math.min(Math.ceil(r.mine * 0.6), 400) * 0.045 + (r.theirs > 0 ? Math.min(Math.ceil(r.theirs * 0.6), 400) * 0.045 : 0));
  showModal(`<div class="card"><span class="lbl">Nuclear release authority</span><h2>Use nuclear weapons against ${nm(target)}?</h2>
    <p>You hold ${r.mine.toLocaleString('en')} warheads. ${reply}</p>
    <p class="sub">Any use breaks a taboo that has held since 1945. Every government not allied to you will cut you off, and it cannot be undone.</p>
    <div class="options">
      <button class="act danger${mark('tactical')}" data-level="tactical"><b>Tactical strike${tag('tactical')}</b><small>A few warheads on ${nm(target)}'s forces in the field. Breaks its army, kills tens of thousands, and invites the same in return.</small></button>
      <button class="act danger${mark('limited')}" data-level="limited"><b>Limited strike${tag('limited')}</b><small>Dozens of warheads on cities and bases. Millions dead in ${nm(target)}; the war ends because nothing is left to win.</small></button>
      <button class="act danger${mark('full')}" data-level="full"><b>Total attack${tag('full')}</b><small>Most of your arsenal, aimed at ending ${nm(target)} as a country.${T.pop > 5e7 ? ` If it answers in kind, soot from the fires could cut world harvests by around ${Math.round(fullWinter * 100)}% for years.` : ''}</small></button>
      <button class="ghost" data-level="">Stand down</button>
    </div></div>`, (b) => {
    if (b.dataset.level == null) return;
    closeModal();
    if (!b.dataset.level) return;
    const res = E.act(world, p, { type: 'strike', target, level: b.dataset.level });
    toast(res.ok ? res.text : res.reason);
    autosave();
    render(true);
    showPending();
  });
}

function confirmShock() {
  const def = E.SHOCKS[lab.shock];
  const params = { a: lab.a, b: lab.b, level: lab.level, chokepoint: lab.chokepoint };
  const what = lab.shock === 'war' ? `${nm(lab.a)} attacks ${nm(lab.b)}` : lab.shock === 'nuclear' ? `${nm(lab.a)} launches a ${E.LEVELS[lab.level].toLowerCase()} nuclear strike on ${nm(lab.b)}` : lab.shock === 'close' ? `${esc(world.chokepoints.find((c) => c.id === lab.chokepoint)?.name ?? '')} is closed for 18 months` : lab.shock === 'coup' || lab.shock === 'collapse' ? `${def.label} in ${nm(lab.a)}` : def.label;
  showModal(`<div class="card"><span class="lbl">Crisis lab</span><h2>${what}?</h2><p>This happens now, whatever the rules of deterrence and diplomacy would have allowed. It cannot be undone.</p>
    <div class="inline"><button class="primary" data-go="yes">Trigger it</button><button class="ghost" data-go="no">Cancel</button></div></div>`, (b) => {
    if (!b.dataset.go) return;
    closeModal();
    if (b.dataset.go !== 'yes') return;
    toast(E.fireShock(world, lab.shock, params) ? 'Done. Watch the dispatches.' : 'That cannot happen as specified.');
    autosave();
    render(true);
    showPending();
  });
}

// ---------- armed forces ----------
function unitClass(owner) {
  const p = world.player;
  if (p) {
    if (owner === p) return 'u-me';
    if (E.atWar(world, p, owner)) return 'u-foe';
    if (E.allied(world, p, owner)) return 'u-ally';
    return E.opinion(world, p, owner) < -30 ? 'u-foe' : 'u-neutral';
  }
  const camp = campOf(owner);
  return camp ? `u-${camp[0]}` : 'u-neutral';
}

function unitShape(kind, x, y, size, cls, title, extra = '') {
  const s = size.toFixed(1);
  // Armies are blocks, fleets are wedges. data-r lets the zoom handler keep them a constant size.
  const shape = kind === 'army'
    ? `<rect x="${-size}" y="${-size * 0.7}" width="${size * 2}" height="${size * 1.4}" rx="1"></rect>`
    : `<path d="M0,${-size * 1.1}L${size * 1.1},${size * 0.8}L${-size * 1.1},${size * 0.8}Z"></path>`;
  return `<g class="unit ${cls}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-s="${s}" ${extra}>${shape}<title>${title}</title></g>`;
}

function forceMarks() {
  if (!forcesOn || !world.units) return '';
  const out = [];
  // Straits are places too.
  for (const cp of world.chokepoints) {
    const xy = projection(E.CP_POS[cp.id] ?? [0, 0]);
    if (!E.CP_POS[cp.id]) continue;
    out.push(`<g class="straitg" data-cp="${cp.id}" data-x="${xy[0].toFixed(1)}" data-y="${xy[1].toFixed(1)}" transform="translate(${xy[0].toFixed(1)},${xy[1].toFixed(1)})"><path class="strait${cp.flow < 0.7 ? ' shut' : ''}" d="M0,-7L7,0L0,7L-7,0Z"></path><title>${esc(cp.name)}: ${Math.round(cp.flow * 100)}% of normal traffic. Click for orders.</title></g>`);
  }
  const groups = new Map(); // place -> owner|kind -> { n, str, mission }
  for (const u of world.units) {
    if (u.dest) {
      const from = projection(E.unitPosition(world, u));
      const to = projection(E.isCp(u.dest) ? E.CP_POS[u.dest.slice(3)] : data.geo.centroids[u.dest]);
      if (!from || !to) continue;
      out.push(`<line class="march ${unitClass(u.owner)}" x1="${from[0].toFixed(1)}" y1="${from[1].toFixed(1)}" x2="${to[0].toFixed(1)}" y2="${to[1].toFixed(1)}"></line>`);
      out.push(unitShape(u.kind, from[0], from[1], 5, `${unitClass(u.owner)} moving`, `${nm(u.owner)} ${E.unitName(u)}, bound for ${esc(E.placeName(world, u.dest))}, arriving in ${Math.max(1, u.eta - world.turn)} month${u.eta - world.turn > 1 ? 's' : ''}`));
      continue;
    }
    const g = groups.get(u.at) ?? groups.set(u.at, new Map()).get(u.at);
    const k = `${u.owner}|${u.kind}`;
    const e = g.get(k) ?? g.set(k, { owner: u.owner, kind: u.kind, n: 0, str: 0, mission: u.mission }).get(k);
    e.n++;
    e.str += E.unitStrength(world, u);
    if (u.mission === 'blockade') e.mission = 'blockade';
  }
  for (const [place, g] of groups) {
    const base = projection(E.isCp(place) ? E.CP_POS[place.slice(3)] : data.geo.centroids[place]);
    if (!base) continue;
    const list = [...g.values()].sort((a, b) => (a.owner === place ? -1 : 1) - (b.owner === place ? -1 : 1) || b.str - a.str);
    const floor = zoomK > 3 ? 0 : zoomK > 1.7 ? 5 : 11;
    const shown = list.filter((e) => e.owner !== place || e.owner === world.player || place === selected || e.str >= floor);
    shown.forEach((e, i) => {
      const home = e.owner === place;
      const gap = 15 / Math.sqrt(zoomK);
      const x = base[0] + ((i % 4) - Math.min(shown.length - 1, 3) / 2) * gap;
      const y = base[1] + gap * 0.8 + Math.floor(i / 4) * gap;
      const size = E.clamp(2.6 + Math.sqrt(e.str) * 1.05, 3.6, 9.5);
      const picked = moveSel && e.owner === world.player && moveSel.place === place && moveSel.kind === e.kind;
      const where = E.isCp(place) ? `on ${esc(E.placeName(world, place))}` : home ? 'at home' : `in ${nm(place)}`;
      const what = `${e.n} ${e.kind === 'army' ? (e.n > 1 ? 'armies' : 'army') : e.n > 1 ? 'fleets' : 'fleet'}`;
      out.push(unitShape(e.kind, x, y, size, `${unitClass(e.owner)}${home ? '' : ' abroad'}${e.mission === 'blockade' ? ' blockade' : ''}${picked ? ' picked' : ''}`, `${nm(e.owner)}: ${what}, strength ${e.str.toFixed(1)}, ${where}${E.isCp(place) ? ` (${E.MISSIONS[e.mission].toLowerCase()})` : ''}${e.owner === world.player ? '. Click to give orders.' : ''}`, `data-owner="${e.owner}" data-place="${place}" data-kind="${e.kind}"`));
    });
  }
  return out.join('');
}

function forcesHereBlock(id) {
  if (!world.units) return '';
  const here = E.unitsAt(world, id);
  const coming = world.units.filter((u) => u.dest === id);
  if (!here.length && !coming.length) return '';
  const by = {};
  for (const u of here) { const e = (by[u.owner] ??= { army: 0, fleet: 0, str: 0 }); e[u.kind]++; e.str += E.unitStrength(world, u); }
  const rows = Object.entries(by).sort((a, b) => (a[0] === id ? -1 : 1) - (b[0] === id ? -1 : 1) || b[1].str - a[1].str);
  const known = world.player && id !== world.player ? E.knowledge(world, id) : 100;
  return `<div><h3 class="lbl">Forces here</h3><div class="list">${rows.map(([o, e]) => `<div class="row"><span>${o === id ? 'Its own' : nm(o)}: ${[e.army && `${e.army} arm${e.army > 1 ? 'ies' : 'y'}`, e.fleet && `${e.fleet} fleet${e.fleet > 1 ? 's' : ''}`].filter(Boolean).join(', ')}</span><span class="num sub">${known < 60 && o !== world.player ? '~' : ''}${e.str.toFixed(1)}</span></div>`).join('')}</div>
    ${coming.length ? `<div class="sub" style="margin-top:4px">On the way: ${coming.map((u) => `${nm(u.owner)} ${E.unitName(u)} (${Math.max(1, u.eta - world.turn)} mo)`).join(', ')}.</div>` : ''}</div>`;
}

function armedForcesBlock(p) {
  const mine = E.unitsOf(world, p);
  if (!mine.length) return '<div><h3 class="lbl">Armed forces</h3><div class="sub">Your forces are too small to field formations worth directing.</div></div>';
  const row = (u) => {
    const where = u.dest ? `→ ${esc(E.placeName(world, u.dest))}, ${Math.max(1, u.eta - world.turn)} mo` : u.at === p ? 'At home' : esc(E.placeName(world, u.at));
    const onStrait = u.kind === 'fleet' && E.isCp(u.dest ?? u.at);
    const orders = onStrait ? `<select data-unitmission="${u.id}" aria-label="Orders for ${E.unitName(u)}">${['patrol', 'escort', 'blockade'].map((m) => `<option value="${m}" ${u.mission === m ? 'selected' : ''}>${E.MISSIONS[m]}</option>`).join('')}</select>` : '';
    const recall = u.at !== p || u.dest ? `<button class="ghost" data-act="recall" data-unit="${u.id}" style="padding:1px 7px;font-size:12px">Recall</button>` : '';
    return `<tr><td>${E.unitName(u)}</td><td class="r num">${E.unitStrength(world, u).toFixed(1)}</td><td>${where}</td><td class="r"><span class="inline" style="justify-content:flex-end">${orders}${recall}</span></td></tr>`;
  };
  const fleetFree = mine.some((u) => u.kind === 'fleet' && u.at === p && !u.dest);
  const away = mine.reduce((s, u) => s + (u.at !== p || u.dest ? E.unitStrength(world, u) : 0), 0);
  return `<div><div class="row"><h3 class="lbl">Armed forces</h3><button class="ghost" data-ui="forces" style="padding:2px 8px;font-size:12px">${forcesOn ? 'Hide on map' : 'Show on map'}</button></div>
    <table><thead><tr><th>Formation</th><th class="r">Strength</th><th>Where</th><th></th></tr></thead><tbody>${mine.map(row).join('')}</tbody></table>
    <div class="sub" style="margin-top:6px">${away > 0 ? `${away.toFixed(1)} of ${me().forces.toFixed(1)} strength is away from home: it costs more, and it is missing if you are attacked. ` : ''}To station a formation in a country or send it to a front, select the country and use Send an army or Send a fleet. Armies with an ally deter an attack on it; armies at a front fight at full weight.</div>
    ${mine.some((u) => u.kind === 'fleet') ? `<div class="inline" style="margin-top:6px"><select id="cpSel" aria-label="Strait">${world.chokepoints.filter((c) => E.CP_POS[c.id]).map((c) => `<option value="cp:${c.id}">${esc(c.name)}</option>`).join('')}</select><select id="cpMission" aria-label="Orders"><option value="escort">Escort shipping</option><option value="patrol">Show the flag</option><option value="blockade">Blockade</option></select><button class="ghost" data-ui="sendFleet" ${fleetFree ? '' : 'disabled title="No fleet is free at home"'}>Send a fleet</button></div>` : ''}</div>`;
}

function faithBlock(id) {
  const c = world.C[id];
  const f = c.faith;
  const groups = Object.entries(f.shares).filter(([, v]) => v >= 0.005).sort((a, b) => b[1] - a[1]);
  const branches = Object.entries(f.branch).filter(([, v]) => v >= 0.03).sort((a, b) => b[1] - a[1]);
  const tension = E.sectarianTension(c);
  const role = c.pol.religious >= 75 ? 'Religious law governs the state' : c.pol.religious >= 50 ? 'Religion shapes the state' : c.pol.religious >= 25 ? 'Religion has an official place' : 'The state is secular in practice';
  return `<div><h3 class="lbl">Religion</h3>
    <div class="faithbar" role="img" aria-label="Religious composition">${groups.map(([k, v]) => `<i style="width:${(v * 100).toFixed(1)}%;background:var(--f-${k})" title="${E.FAITHS[k]} ${Math.round(v * 100)}%"></i>`).join('')}</div>
    <div class="chips" style="margin-top:6px">${groups.slice(0, 5).map(([k, v]) => `<span class="chip"><i class="swatch" style="background:var(--f-${k})"></i>${E.FAITHS[k]} ${v >= 0.1 ? Math.round(v * 100) : (v * 100).toFixed(1)}%</span>`).join('')}</div>
    <div class="sub" style="margin-top:6px">${branches.length ? `${branches.map(([k, v]) => `${E.BRANCHES[k]} ${Math.round(v * 100)}%`).join(', ')} of the population. ` : ''}${f.state ? `State religion: ${esc(f.state)}. ` : ''}${role}.${f.sourced ? '' : ' Composition is a regional estimate.'}</div>
    <div class="list" style="gap:8px;margin-top:8px">${meterRow('Role of religion in the state', c.pol.religious)}${meterRow('Sectarian tension', tension)}</div></div>`;
}

const section = (title, body) => (body ? `<div><h3 class="lbl">${title}</h3>${body}</div>` : '');
const buttons = (list) => { const b = list.filter(Boolean); return b.length ? `<div class="actions">${b.join('')}</div>` : ''; };

function countryActions(id) {
  const c = world.C[id];
  const p = world.player;
  const sanc = E.sanctionOn(world, p, id);
  return `<div class="sub">You have <b class="num">${Math.floor(me().influence)}</b> influence. Relations with ${nm(id)}: <b class="num">${Math.round(E.opinion(world, p, id))}</b>.</div>` +
    section('Engage', buttons([
      actionButton('improve', { type: 'improve', target: id }),
      actionButton('aid', { type: 'aid', target: id }, { extra: (r) => `costs ${money(r.money)}` }),
      actionButton('trade', { type: 'trade', target: id }),
      actionButton('alliance', { type: 'alliance', target: id }),
      c.overlord === p && actionButton('release', { type: 'release', target: id }),
    ])) +
    section('Pressure', buttons([
      actionButton('denounce', { type: 'denounce', target: id }),
      actionButton('sanction', { type: 'sanction', target: id, sev: Math.min(3, sanc + 1) }, { label: sanc ? 'Tighten sanctions' : 'Impose sanctions' }),
      sanc && actionButton('lift', { type: 'lift', target: id }),
      E.chipLeverage(world, p) >= 0.03 && actionButton('chipban', { type: 'chipban', target: id }, { label: world.chipControls[`${p}>${id}`] ? 'Tighten chip controls' : 'Impose chip controls' }),
      world.chipControls[`${p}>${id}`] && actionButton('chiplift', { type: 'chiplift', target: id }),
    ])) +
    section('Covert', buttons([
      actionButton('spy', { type: 'spy', target: id }, { label: E.network(world, id) > 1 ? 'Reinforce spy network' : 'Build spy network', extra: (r) => `network ${Math.round(r.level)} of 100` }),
      actionButton('destabilize', { type: 'destabilize', target: id }, { extra: (r) => `${Math.round(r.odds * 100)}% odds`, danger: true }),
    ])) +
    section('Force', buttons([
      actionButton('deploy', { type: 'deploy', kind: 'army', to: id }, { label: 'Send an army', extra: (r) => `arrives in ${r.months} mo · ${r.idle} free at home` }),
      E.unitsOf(world, p).some((u) => u.kind === 'fleet') && actionButton('deploy', { type: 'deploy', kind: 'fleet', to: id }, { label: 'Send a fleet', extra: (r) => `arrives in ${r.months} mo · ${r.idle} free at home` }),
      actionButton('war', { type: 'war', target: id }, { danger: true, wide: true, extra: (r) => `${Math.round(r.odds * 100)}% odds of winning${r.nuclear ? ' · nuclear umbrella' : ''}` }),
      me().nukes > 0 && actionButton('strike', { type: 'strike', target: id, level: 'tactical' }, { danger: true, wide: true, extra: (r) => `you hold ${r.mine.toLocaleString('en')} warheads, they hold ${r.theirs.toLocaleString('en')}` }),
    ]));
}

function relationsBlock(id) {
  const p = world.player;
  if (!p || p === id) return '';
  const v = E.opinion(world, p, id);
  const status = [];
  if (E.atWar(world, p, id)) status.push('<span class="chip bad">At war with you</span>');
  else if (E.allied(world, p, id)) status.push('<span class="chip good">Your ally</span>');
  if (E.hasTradeDeal(world, p, id)) status.push('<span class="chip good">Trade deal</span>');
  if (E.sanctionOn(world, p, id)) status.push('<span class="chip me">Under your sanctions</span>');
  if (E.sanctionOn(world, id, p)) status.push('<span class="chip bad">Sanctions you</span>');
  return `<div><div class="row"><span class="lbl">Relations with you</span><b class="num">${relWord(v)} ${Math.round(v)}</b></div>
    <div class="meter rel ${v < 0 ? 'neg' : ''}"><i style="width:${Math.abs(v) / 2}%"></i></div>
    <div class="row" style="margin-top:6px"><div class="chips">${status.join('')}</div><button class="ghost" data-sub="actions" style="padding:2px 9px;font-size:12px">Actions ›</button></div></div>`;
}

function friendsBlock(id) {
  const others = world.ids.filter((o) => o !== id && world.C[o].gdp > 2e11).map((o) => [o, E.opinion(world, id, o)]).sort((a, b) => b[1] - a[1]);
  const row = ([o, v]) => `<button class="link" data-pick="${o}"><span>${nm(o)}</span><span class="num" style="color:var(--${v >= 0 ? 'friend' : 'foe'})">${Math.round(v)}</span></button>`;
  return section('Closest partners', `<div class="list">${others.slice(0, 4).map(row).join('')}</div>`) + section('Worst relations', `<div class="list">${others.slice(-4).reverse().map(row).join('')}</div>`);
}

function warsBlock(id, title = 'Wars') {
  const wars = E.warsOf(world, id);
  return wars.length ? section(title, `<div class="list" style="gap:8px">${wars.map(warCard).join('')}</div>`) : '';
}

function countryPanel(id) {
  const c = world.C[id];
  const p = world.player;
  switch (sub.country) {
    case 'actions': return p && p !== id ? countryActions(id) : '';
    case 'military': return (forcesHereBlock(id) + warsBlock(id)) || '<div class="sub">No formations of note and no wars.</div>';
    case 'economy': return resourceBlock(id) + tradeBlock(id);
    case 'society': return governmentBlock(id) + faithBlock(id) + friendsBlock(id);
    default: return `${statusChips(id)}${relationsBlock(id)}${statGrid(c)}${activityBlock(id)}${warsBlock(id)}`;
  }
}

function budgetBlock(c) {
  const rev = E.revenuePct(c, world);
  const interest = (c.debt * E.interestRate(c)) / 100;
  const def = E.deficitPct(c, world);
  const slider = (key, label, min, max, hint) => `<label class="slider" title="${hint}"><span>${label}</span><b class="num" id="bv_${key}">${c.budget[key].toFixed(1)}%</b><input type="range" id="b_${key}" data-budget="${key}" min="${min}" max="${max}" step="0.1" value="${c.budget[key].toFixed(1)}"></label>`;
  return `<div><h3 class="lbl">Budget, % of GDP</h3><div class="list" style="gap:10px">
    ${slider('mil', 'Military', 0.3, 20, 'Builds forces over several years. Above 5% it drags on growth.')}
    ${slider('social', 'Social spending', Math.max(2, c.norm.social - 8).toFixed(1), (c.norm.social + 8).toFixed(1), `Each point above ${c.norm.social.toFixed(1)}% lifts stability; cuts lower it.`)}
    ${slider('invest', 'Investment', 0.5, 12, 'Raises growth and technology.')}
    <div class="row sub"><span>Revenue <b class="num">${rev.toFixed(1)}%</b> · interest <b class="num">${interest.toFixed(1)}%</b></span><span>Deficit <b class="num" id="bv_def" style="color:var(--${def > 4 ? 'foe' : 'ink'})">${def.toFixed(1)}%</b></span></div>
  </div></div>`;
}

function leversBlock(p) {
  const out = [];
  for (const k of ['food', 'minerals', 'chips']) {
    if (E.supplyShare(world, p, k) < 0.03) continue;
    out.push(world.restrictions[`${p}:${k}`]
      ? actionButton('unrestrict', { type: 'unrestrict', commodity: k }, { label: `Reopen ${E.COMMODITIES[k].label.toLowerCase()} exports` })
      : actionButton('restrict', { type: 'restrict', commodity: k }, { label: `Restrict ${E.COMMODITIES[k].label.toLowerCase()} exports`, danger: true, extra: (r) => `${Math.round(r.share * 100)}% of world supply` }));
  }
  out.push(actionButton('aipush', { type: 'aipush' }, { extra: (r) => `costs ${money(r.money)}` }));
  out.push(actionButton('faith', { type: 'faith', stance: 'appeal' }, { label: 'Appeal to co-religionists' }));
  out.push(actionButton('faith', { type: 'faith', stance: 'favour' }, { label: 'Favour the majority faith' }));
  out.push(actionButton('faith', { type: 'faith', stance: 'secular' }, { label: 'Curb religion in the state' }));
  return `<div><h3 class="lbl">Economic and social levers</h3><div class="actions">${out.join('')}</div></div>`;
}

function ordersBlock() {
  const head = '<h3 class="lbl">Your orders <span class="sub" style="text-transform:none;letter-spacing:0">· press / from anywhere</span></h3>';
  if (!Council.available()) return `<div>${head}<div class="sub">In the Claude-hosted version you govern by telling your cabinet what you want in plain words; it answers with what is feasible, who will push back, and a plan to approve. This copy has no access to Claude, so use the controls below.</div></div>`;
  const p = cabinetPlan;
  let body = '';
  if (cabinetBusy) body = '<div class="sub" role="status">The cabinet is meeting. This can take up to a minute.</div>';
  else if (p) {
    const b = p.budget;
    const budget = ['mil', 'social', 'invest'].filter((k) => b[k]).map((k) => `${{ mil: 'military', social: 'social', invest: 'investment' }[k]} ${b[k] > 0 ? '+' : '−'}${Math.abs(b[k])}`).join(', ');
    const can = p.steps.filter((s) => s.ok).length + (budget ? 1 : 0);
    body = `<div class="plan">
      ${p.reading ? `<div class="sub">${esc(p.reading)}</div>` : ''}
      ${p.assessment ? `<p>${esc(p.assessment)}</p>` : ''}
      ${p.pushback.length ? `<div><span class="lbl">Pushback</span><ul>${p.pushback.map((x) => `<li><b>${esc(x.from)}:</b> ${esc(x.concern)}</li>`).join('')}</ul></div>` : ''}
      ${p.steps.length || budget ? `<div><span class="lbl">The plan</span><ol>${p.steps.map((s) => `<li class="${s.ok ? (s.grave ? 'grave' : '') : 'no'}"><b>${esc(s.label)}</b>${s.cost ? ` <span class="num sub">${s.cost}</span>` : ''}${s.why ? ` · ${esc(s.why)}` : ''}${s.reason ? `<br><span class="sub">${s.ok ? '' : 'Cannot be done: '}${esc(s.reason)}</span>` : ''}</li>`).join('')}${budget ? `<li><b>Budget</b> · ${budget} points of GDP</li>` : ''}</ol></div>` : '<div class="sub">The cabinet proposes no action.</div>'}
      ${p.later.length ? `<div><span class="lbl">Not yet</span><ul>${p.later.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${p.risks ? `<div class="sub"><b>Risk:</b> ${esc(p.risks)}</div>` : ''}
      <div class="inline">${can ? `<button class="primary" data-ui="carry">Carry it out</button>` : ''}<button class="ghost" data-ui="drop">Drop it</button></div>
    </div>`;
  } else if (cabinetNote) body = `<div class="sub">${esc(cabinetNote)}</div>`;
  return `<div>${head}
    <textarea id="orderText" rows="3" maxlength="1200" placeholder="Tell your government what you want. For example: cut our dependence on Gulf oil within five years, or: isolate Russia without being dragged into the war.">${esc(orderDraft)}</textarea>
    <div class="inline" style="margin-top:6px"><button class="primary" data-ui="brief" ${cabinetBusy ? 'disabled' : ''}>Brief the cabinet</button>
      <label class="sub inline" title="Each January the cabinet acts on your latest order without asking. It never starts a war or a weapons programme on its own."><input type="checkbox" id="autoCab" ${world.cabinetAuto ? 'checked' : ''}> Let it act on my standing order each year</label></div>
    ${world.mandate ? `<div class="sub" style="margin-top:4px">Standing order: “${esc(world.mandate.slice(0, 140))}${world.mandate.length > 140 ? '…' : ''}”</div>` : ''}
    <div style="margin-top:8px">${body}</div></div>`;
}

async function briefCabinet(directive, auto = false) {
  if (cabinetBusy || !world?.player || !directive.trim()) return;
  // A plain order to use nuclear weapons is not a matter for interpretation: go straight to
  // release authority and let the leader pick the scale.
  const direct = auto ? null : E.directOrder(world, directive);
  if (direct) {
    const r = E.check(world, world.player, { type: 'strike', target: direct.target, level: 'tactical' });
    setSpeed(0);
    cabinetPlan = null;
    cabinetNote = r.ok ? '' : `You ordered a nuclear strike on ${nm(direct.target)}. It cannot be carried out: ${r.reason.toLowerCase()}.${me().nukes > 0 ? '' : ' A weapons programme can be started from Your state, Budget, and takes about four years.'}`;
    renderPanel(true);
    if (r.ok) confirmStrike(direct.target, direct.level);
    return;
  }
  cabinetBusy = true;
  cabinetPlan = null;
  cabinetNote = '';
  if (!auto) setSpeed(0);
  renderPanel(true);
  const forWorld = world;
  try {
    const reply = await Council.ask(E.cabinetPrompt(world, directive, auto ? '' : world.mandate ?? ''), world.council?.tier === 'quick' && auto ? 'quick' : 'default');
    if (world !== forWorld) return;
    const plan = E.reviewPlan(world, reply);
    if (auto) {
      const res = E.executePlan(world, plan, { allowGrave: false });
      cabinetNote = res.done.length ? `${E.dateLabel(world.date)}: acting on your standing order, the cabinet did this: ${res.done.join('; ')}.${res.failed.length ? ` Held back: ${res.failed.join('; ')}.` : ''}` : `${E.dateLabel(world.date)}: the cabinet found nothing it could do on your standing order this year.`;
      if (res.done.length) toast(`Cabinet acted: ${res.done.slice(0, 2).join('; ')}${res.done.length > 2 ? '…' : ''}`);
    } else {
      world.mandate = directive.trim().slice(0, 1200);
      cabinetPlan = plan;
    }
  } catch (err) {
    if (world === forWorld) cabinetNote = Council.reasonFor(err);
  } finally {
    cabinetBusy = false;
    if (world === forWorld) { autosave(); render(true); }
  }
}

const stars = (n) => `<span class="stars s${n}" aria-label="${n} of 3 stars" title="${['', 'An opportunity', 'Costing you now', 'Can end your government if ignored'][n]}">${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i></span>`;

function refreshAgenda() {
  agendaItems = world.player ? E.agenda(world) : { open: [], acked: [] };
  if (!world.player) return;
  // Two things only the interface knows about.
  const extra = [];
  if (cabinetPlan) extra.push({ stars: 3, key: 'ui:plan', pending: true, title: 'Your cabinet has a plan ready', text: 'It is waiting above for you to carry out or drop.', ui: true });
  if (world.intel.briefs.length && world.intel.briefs.at(-1).t > briefSeen) extra.push({ stars: 2, key: `ui:brief:${world.intel.briefs.at(-1).t}`, pending: true, title: 'A new intelligence brief is waiting', text: `Filed ${world.intel.briefs.at(-1).date}.`, goto: 'brief', ui: true });
  agendaItems.open = [...extra, ...agendaItems.open].sort((a, b) => b.stars - a.stars);
}

function agendaPanel() {
  const { open, acked } = agendaItems;
  const item = (it, i, isAcked) => `<li class="s${it.stars}">
      ${stars(it.stars)}
      <div><div class="row"><b>${esc(it.title)}</b>${it.pending ? '<span class="chip">Pending</span>' : '<span class="chip good">Advice</span>'}</div>
        <div class="sub">${esc(it.text)}</div>
        <div class="inline">${it.action && !isAcked ? `<button class="primary" data-agenda="act" data-i="${i}">${esc(it.actionLabel)}</button>` : ''}${it.goto ? `<button class="ghost" data-goto="${it.goto}">Open</button>` : ''}${it.ui ? '' : isAcked ? `<button class="ghost" data-agenda="restore" data-i="${i}">Bring back</button>` : `<button class="ghost" data-agenda="ack" data-i="${i}">Acknowledge</button>`}</div></div></li>`;
  const counts = [3, 2, 1].map((n) => open.filter((i) => i.stars === n).length);
  return `${ordersBlock()}
    <div><div class="row"><h3 class="lbl">Needs your attention</h3><span class="sub num">${counts[0]} ★★★ · ${counts[1]} ★★ · ${counts[2]} ★</span></div>
      ${open.length ? `<ul class="agenda">${open.map((it, i) => item(it, i, false)).join('')}</ul>` : '<div class="sub">Nothing is waiting on you. Press play, or give an order above.</div>'}
      <div class="row" style="margin-top:8px"><label class="sub inline" title="The clock stops when a new three-star item appears"><input type="checkbox" id="pause3" ${world.pauseOn3 !== false ? 'checked' : ''}> Pause when something ★★★ comes up</label>
        ${acked.length ? `<button class="ghost" data-agenda="toggle" style="padding:2px 9px;font-size:12px">${showAcked ? 'Hide' : 'Show'} acknowledged (${acked.length})</button>` : ''}</div>
      ${showAcked && acked.length ? `<ul class="agenda acked">${acked.map((it, i) => item(it, i, true)).join('')}</ul>` : ''}</div>`;
}

function nationPanel() {
  const c = me();
  const p = world.player;
  switch (sub.nation) {
    case 'budget': {
      const blocs = E.alliancesOf(world, p);
      const joinable = world.alliances.filter((a) => !a.closed && !a.bilateral && !a.members.includes(p));
      const nuke = E.check(world, p, { type: 'nuke' });
      return `${budgetBlock(c)}${leversBlock(p)}
        <div><h3 class="lbl">Blocs and pacts</h3><div class="list">
          ${blocs.map((a) => `<div class="row"><span>${esc(a.name)} <span class="sub">${a.defense ? 'defence' : a.econ ? 'economic' : 'forum'} · ${a.members.length}</span></span><button class="ghost" data-act="leave" data-alliance="${a.id}" title="${E.COST.leave} influence">Leave</button></div>`).join('') || '<span class="sub">You belong to no bloc.</span>'}
        </div>
        ${joinable.length ? `<div class="inline" style="margin-top:8px"><select id="joinSel" aria-label="Bloc to join">${joinable.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select><button class="ghost" data-act="join">Apply to join</button></div>` : ''}</div>
        <div><h3 class="lbl">Strategic programmes</h3><div class="actions">
          ${c.nukes ? `<div class="sub">You hold ${c.nukes.toLocaleString('en')} warheads.</div>` : c.nukeProgress != null ? `<div class="sub">Weapons programme ${Math.round((c.nukeProgress / 48) * 100)}% complete${c.nukeExposed ? ', and the world knows' : ', still secret'}.</div>` : `<button class="act danger wide" data-act="nuke" ${nuke.ok ? '' : 'disabled'}><b>Start a nuclear weapons programme</b><small>${nuke.ok ? `${nuke.cost} influence · about four years · expect sanctions if discovered` : esc(nuke.reason)}</small></button>`}
        </div></div>`;
    }
    case 'military': return armedForcesBlock(p) + warsBlock(p, 'Your wars');
    case 'economy': return resourceBlock(p) + tradeBlock(p);
    case 'society': return governmentBlock(p) + faithBlock(p) + friendsBlock(p);
    default: {
      const hist = world.history.player.map((h) => h[5]);
      const clients = E.sphereOf(world, p);
      return `${statusChips(p)}${statGrid(c)}
        ${hist.length > 2 ? `<div><div class="row"><span class="lbl">Your power over time</span><span class="num sub">${hist.at(-1).toFixed(2)}</span></div>${sparkline(hist)}</div>` : ''}
        ${warsBlock(p, 'Your wars')}
        ${clients.length ? section('Client states', `<div class="list">${clients.map((o) => `<button class="link" data-pick="${o}"><span>${nm(o)}</span><span class="num sub">${money(world.C[o].gdp)}</span></button>`).join('')}</div>`) : ''}
        <div class="inline"><button class="ghost" data-ui="new">New game</button><span class="sub">The game saves itself in this browser.</span></div>`;
    }
  }
}

function addMonths(d, n) {
  const t = d.y * 12 + d.m - 1 + Math.max(0, n);
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
}

function worldPanel() {
  switch (sub.world) {
    case 'conflicts':
      return `${tollBlock()}<div><h3 class="lbl">Wars</h3><div class="list" style="gap:8px">${world.wars.map(warCard).join('') || '<span class="sub">No interstate wars. Enjoy it.</span>'}</div></div>${flashpointsBlock()}`;
    case 'markets':
      return `${marketsBlock()}${section('Blocs', `<div class="list">${world.alliances.filter((a) => !a.bilateral).map((a) => `<div class="row"><span>${esc(a.name)}</span><span class="sub">${a.defense ? 'defence' : a.econ ? 'economic' : 'forum'} · ${a.members.length} members</span></div>`).join('')}</div>`)}`;
    case 'tools':
      return `${councilBlock()}${labBlock()}<div class="inline"><button class="ghost" data-ui="new">New game</button><span class="sub">The game saves itself in this browser.</span></div>`;
    default: {
      const rank = E.ranking(world).slice(0, 20);
      const years = world.history.years;
      return `<div class="sub">${world.ids.length} states · ${world.wars.length} interstate wars · ${world.ids.filter((id) => world.C[id].civilWar).length} civil wars</div>
        ${years.length > 2 ? `<div><div class="row"><span class="lbl">Global tension</span><span class="num sub">${Math.round(world.global.tension)} / 100</span></div>${sparkline(years.map((y) => y.tension))}</div>` : ''}
        <div><h3 class="lbl">Power ranking</h3><table><thead><tr><th></th><th>State</th><th class="r">Power</th><th class="r">GDP</th><th class="r">Forces</th></tr></thead><tbody>
          ${rank.map((r, i) => { const c = world.C[r.id]; return `<tr class="pick${r.id === world.player ? ' mine' : ''}" data-pick="${r.id}"><td class="num">${i + 1}</td><td>${nm(r.id)}</td><td class="r num">${r.power.toFixed(1)}</td><td class="r num">${money(c.gdp)}</td><td class="r num">${c.forces.toFixed(0)}</td></tr>`; }).join('')}
        </tbody></table></div>
        ${aiRaceBlock()}`;
    }
  }
}

function councilBlock() {
  if (!Council.available()) return '<div><h3 class="lbl">Claude-run governments</h3><div class="sub">Not available in this copy of the game. When it is opened as a Claude artifact, Claude can set the yearly strategy of the leading governments in each region; here they all use the built-in AI.</div></div>';
  const cfg = world.council ?? { on: false, tier: 'quick' };
  const n = E.deskRoster(world).reduce((s, d) => s + d.ids.length, 0);
  return `<div><h3 class="lbl">Claude-run governments</h3>
    <div class="sub" style="margin-bottom:6px">Each January Claude sets the strategy of the ${n} leading governments, in ${E.DESKS.length} regional requests: a public stance, a posture, whom to court or isolate, and a few moves. The built-in AI carries the plans out. This uses your Claude usage, and the clock pauses while they deliberate.</div>
    <div class="inline"><button class="${cfg.on ? 'primary' : 'ghost'}" data-ui="council">${cfg.on ? 'On: turn off' : 'Turn on'}</button>
      <select id="councilTier" aria-label="How hard Claude thinks"><option value="quick" ${cfg.tier !== 'default' ? 'selected' : ''}>Quick (seconds)</option><option value="default" ${cfg.tier === 'default' ? 'selected' : ''}>Deliberate (up to a minute a desk)</option></select>
      ${cfg.on ? `<button class="ghost" data-ui="convene" ${councilBusy ? 'disabled' : ''}>Convene now</button>` : ''}</div>
    ${councilNote ? `<div class="sub" style="margin-top:6px">${esc(councilNote)}</div>` : ''}</div>`;
}

function briefPanel() {
  const briefs = world.intel.briefs;
  const nets = Object.keys(world.intel.net).filter((id) => world.intel.net[id] > 1).sort((a, b) => world.intel.net[b] - world.intel.net[a]);
  const netBlock = `<div><h3 class="lbl">Spy networks</h3>${nets.length ? `<div class="list" style="gap:7px">${nets.map((id) => `<div><div class="row"><button class="link" data-pick="${id}" style="width:auto;padding:0"><span>${nm(id)}</span></button><span class="num sub">${Math.round(world.intel.net[id])} · ${E.confidence(world.intel.net[id]).toLowerCase()} confidence</span></div><div class="meter"><i style="width:${world.intel.net[id]}%"></i></div></div>`).join('')}</div>` : '<div class="sub">None. Select a country and choose Build spy network. Networks take months to produce, fade if neglected, and are sometimes caught.</div>'}
    <div class="sub" style="margin-top:6px">Without a network you see only what a country makes public. Allies share more; closed regimes hide the most. A thin network also passes on rumours that turn out to be false.</div></div>`;
  if (!briefs.length) return `<div class="sub">Your service files its first brief at the end of the quarter. Press play.</div>${netBlock}`;
  briefIndex = E.clamp(briefIndex, 0, briefs.length - 1);
  const b = briefs[briefs.length - 1 - briefIndex];
  const prose = briefProse[b.t];
  return `<div><div class="row"><span class="sub">${esc(b.date)} · for the head of government of ${nm(world.player)}</span>
      <span class="inline"><button class="ghost" data-ui="briefPrev" ${briefIndex >= briefs.length - 1 ? 'disabled' : ''} style="padding:2px 8px" aria-label="Earlier brief">‹</button><button class="ghost" data-ui="briefNext" ${briefIndex <= 0 ? 'disabled' : ''} style="padding:2px 8px" aria-label="Later brief">›</button></span></div></div>
    ${prose ? `<div class="plan"><p style="white-space:pre-wrap">${esc(prose)}</p></div>` : ''}
    ${b.sections.map((s) => `<div><h3 class="lbl">${esc(s.title)}</h3>${s.items.length ? `<ul class="brief">${s.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="sub">${esc(s.empty)}</div>`}</div>`).join('')}
    ${Council.available() && !prose ? `<div class="inline"><button class="ghost" data-ui="briefWrite" ${briefBusy ? 'disabled' : ''}>${briefBusy ? 'Writing…' : 'Have Claude write this up'}</button><span class="sub">Prose version from these facts only.</span></div>` : ''}
    ${netBlock}`;
}

async function writeBrief() {
  const briefs = world.intel.briefs;
  const b = briefs[briefs.length - 1 - briefIndex];
  if (!b || briefBusy) return;
  briefBusy = true;
  renderPanel(true);
  const forWorld = world;
  try {
    const textOut = await Council.write(E.briefPrompt(world, b));
    if (world === forWorld) briefProse[b.t] = String(textOut).slice(0, 2400);
  } catch (err) {
    toast(Council.reasonFor(err));
  } finally {
    briefBusy = false;
    if (world === forWorld) renderPanel(true);
  }
}

function activityBlock(id) {
  const acts = E.recentActivity(world, id, 6);
  const reps = world.player ? E.reportsOn(world, id, 4) : [];
  const k = world.player ? E.knowledge(world, id) : 100;
  const net = world.player ? E.network(world, id) : 0;
  const ago = (t) => { const m = world.turn - t; return m <= 0 ? 'this month' : m === 1 ? 'last month' : m < 12 ? `${m} months ago` : `${Math.floor(m / 12)}y ago`; };
  return `<div><div class="row"><h3 class="lbl">What they are doing</h3>${world.player && id !== world.player ? `<span class="sub num" title="How much of this country you can see: public sources, allies' sharing, and your spy network">visibility ${Math.round(k)}${net > 1 ? ` · network ${Math.round(net)}` : ''}</span>` : ''}</div>
    ${acts.length ? `<ul class="brief">${acts.map(([t, text]) => `<li>${esc(text[0].toUpperCase() + text.slice(1))} <span class="sub">· ${ago(t)}</span></li>`).join('')}</ul>` : '<div class="sub">No public moves on record yet.</div>'}
    ${reps.length ? `<div style="margin-top:6px"><span class="lbl">From our sources</span><ul class="brief">${reps.map((r) => `<li>${esc(r.text)} <span class="chip">${r.conf} confidence</span> <span class="sub">· ${ago(r.t)}</span></li>`).join('')}</ul></div>` : ''}</div>`;
}

const SUBS = {
  agenda: [],
  nation: [['overview', 'Overview'], ['budget', 'Policy'], ['military', 'Military'], ['economy', 'Economy'], ['society', 'Society']],
  country: [['overview', 'Overview'], ['actions', 'Actions'], ['military', 'Military'], ['economy', 'Economy'], ['society', 'Society']],
  world: [['powers', 'Powers'], ['conflicts', 'Conflicts'], ['markets', 'Markets'], ['tools', 'Tools']],
  brief: [],
};

function renderTabs() {
  const p = world.player;
  const fresh = p && world.intel.briefs.length && world.intel.briefs.at(-1).t > briefSeen && !(drawerOpen && tab === 'brief');
  const n3 = agendaItems.open.filter((i) => i.stars === 3).length;
  const sections = [
    ['agenda', p ? `Agenda${n3 ? ` <span class="dot">★${n3}</span>` : agendaItems.open.length ? ` <span class="count">${agendaItems.open.length}</span>` : ''}` : null],
    ['nation', p ? 'Your state' : null],
    ['country', selected && selected !== p ? E.nameOf(world, selected) : null],
    ['brief', p ? `Brief${fresh ? ' <span class="dot">●</span>' : ''}` : null],
    ['world', 'World'],
  ].filter(([, l]) => l);
  if (!sections.some(([k]) => k === tab)) tab = sections[0][0];
  $('sections').innerHTML = sections.map(([k, l]) => `<button data-section="${k}" aria-pressed="${drawerOpen && k === tab}">${k === 'country' ? esc(l) : l}</button>`).join('');

  let subs = SUBS[tab];
  if (tab === 'country' && (!p || selected === p)) subs = subs.filter(([k]) => k !== 'actions');
  if (subs.length && !subs.some(([k]) => k === sub[tab])) sub[tab] = subs[0][0];
  $('tabs').innerHTML = subs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === sub[tab]}">${l}</button>`).join('');

  const c = tab === 'nation' ? me() : tab === 'country' ? world.C[selected] : null;
  $('sideTitle').innerHTML = tab === 'nation' ? `${nm(p)}<small>You lead the government. ${E.holdsElections(c) ? `Next election ${E.dateLabel(addMonths(world.date, 48 - (world.turn - c.lastElection)))}.` : 'No elections to lose, only coups and revolutions.'}</small>`
    : tab === 'country' ? `${nm(selected)}<small>${esc(c.region)} · power rank #${E.ranking(world).findIndex((r) => r.id === selected) + 1}</small>`
      : tab === 'agenda' ? `How do you want to proceed?<small>${agendaItems.open.length ? `${agendaItems.open.length} matter${agendaItems.open.length > 1 ? 's' : ''} for your attention, most important first.` : 'Nothing is waiting on you.'} Give an order in words, act on a recommendation, or acknowledge it.</small>`
        : tab === 'brief' ? 'Intelligence brief' : `The world<small>${E.dateLabel(world.date)}</small>`;
}

function renderPanel(force = false) {
  const side = $('side');
  side.hidden = !drawerOpen;
  $('app').classList.toggle('drawer', drawerOpen);
  if (!drawerOpen) return;
  const panel = $('panel');
  const active = document.activeElement;
  // Leave the panel alone while someone is dragging a slider or choosing from a list.
  if (!force && active && panel.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'SELECT' || active.tagName === 'TEXTAREA')) return;
  const key = `${tab}:${sub[tab] ?? ''}:${selected}`;
  const scroll = key === lastPanelKey ? panel.scrollTop : 0;
  const joinValue = $('joinSel')?.value;
  if (tab === 'brief' && world.intel.briefs.length) briefSeen = world.intel.briefs.at(-1).t;
  panel.innerHTML = tab === 'agenda' ? agendaPanel() : tab === 'nation' ? nationPanel() : tab === 'country' ? countryPanel(selected) : tab === 'brief' ? briefPanel() : worldPanel();
  if (joinValue && $('joinSel')) $('joinSel').value = joinValue;
  panel.scrollTop = scroll;
  lastPanelKey = key;
}

function render(force = false) {
  if (!world) return;
  refreshAgenda();
  renderTop();
  renderModes();
  renderMap();
  renderMoveBar();
  renderTabs();
  renderPanel(force);
  renderFeed();
}

function pick(id) {
  selected = id;
  tab = id === world.player ? 'nation' : 'country';
  drawerOpen = true;
  render(true);
}

// Open the drawer on a section, optionally a sub-tab: "nation:military", "world:markets", "brief".
function goTo(target) {
  const [section, part] = target.split(':');
  tab = section;
  if (part) sub[section] = part;
  drawerOpen = true;
  render(true);
}

// ---------- modal ----------
function showModal(html, onClick) {
  const m = $('modal');
  m.innerHTML = html;
  m.hidden = false;
  m.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (b) onClick(b, ev);
  };
  m.querySelector('button.primary, .options button')?.focus();
}
const closeModal = () => { $('modal').hidden = true; $('modal').innerHTML = ''; };

function showPending() {
  if (world.over) return showGameOver();
  const p = world.pending[0];
  if (!p) return closeModal();
  setSpeed(0);
  showModal(`<div class="card"><span class="lbl">Decision · ${E.dateLabel(world.date)}</span><h2>${esc(p.title)}</h2><p>${esc(p.text)}</p>
    <div class="options">${p.options.map((o, i) => `<button class="act" data-opt="${i}"><b>${esc(o.label)}</b><small>${esc(o.hint)}</small></button>`).join('')}</div></div>`, (b) => {
    if (b.dataset.opt == null) return;
    E.decide(world, 0, Number(b.dataset.opt));
    autosave();
    render(true);
    showPending();
  });
}

function showGameOver() {
  setSpeed(0);
  const years = (world.turn / 12).toFixed(1);
  const rank = E.ranking(world).findIndex((r) => r.id === world.player) + 1;
  showModal(`<div class="card"><span class="lbl">${E.dateLabel(world.date)} · ${years} years in office</span><h2>Your time in power is over</h2><p>${esc(world.over.reason)}</p>
    <p class="sub">${nm(world.player)} ends your tenure ranked #${rank} in the world, with an economy of ${money(world.C[world.player].gdp)}.</p>
    <div class="inline"><button class="primary" data-go="watch">Keep watching the world</button><button class="ghost" data-go="new">New game</button></div></div>`, (b) => {
    if (b.dataset.go === 'watch') {
      world.player = null;
      world.over = null;
      world.pending = [];
      closeModal();
      autosave();
      render(true);
    } else if (b.dataset.go === 'new') showStart();
  });
}

function confirmWar(target) {
  const p = world.player;
  const r = E.check(world, p, { type: 'war', target });
  const T = world.C[target];
  const defenders = world.ids.filter((o) => o !== target && o !== p && E.allied(world, o, target) && !E.allied(world, o, p)).sort((a, b) => world.C[b].forces - world.C[a].forces);
  showModal(`<div class="card"><span class="lbl">Declaration of war</span><h2>War with ${nm(target)}?</h2>
    <p>Your staff put the odds of winning at <b>${Math.round(r.odds * 100)}%</b>. ${defenders.length ? `Expect ${defenders.slice(0, 5).map(nm).join(', ')}${defenders.length > 5 ? ` and ${defenders.length - 5} more` : ''} to come to its defence.` : 'It has no treaty allies.'}</p>
    ${r.nuclear ? `<p style="color:var(--foe)"><b>${T.nukes ? `${nm(target)} has nuclear weapons.` : `${nm(target)} is under a nuclear umbrella.`}</b> Pushing it toward defeat risks a nuclear strike on your country.</p>` : ''}
    <p class="sub">Unprovoked wars cost you standing everywhere and, in a democracy, stability at home. Choose your aim:</p>
    <div class="options">
      <button class="act danger" data-goal="reparations"><b>Reparations</b><small>Break their army, take 5% of their economy. The easiest peace to win.</small></button>
      <button class="act danger" data-goal="regime"><b>Regime change</b><small>Install a friendly government. Needs total victory.</small></button>
      <button class="act danger" data-goal="subjugate"><b>Subjugation</b><small>Make them a client state that follows your foreign policy. Needs total victory.</small></button>
      <button class="ghost" data-goal="">Stand down</button>
    </div></div>`, (b) => {
    if (b.dataset.goal == null) return;
    closeModal();
    if (!b.dataset.goal) return;
    const res = E.act(world, p, { type: 'war', target, goal: b.dataset.goal });
    toast(res.ok ? res.text : res.reason);
    autosave();
    render(true);
    showPending();
  });
}

function showStart() {
  setSpeed(0);
  const saved = readSave();
  let choice = 'FRA';
  const all = [...data.countries].filter((c) => data.geo.centroids[c.id]).sort((a, b) => a.name.localeCompare(b.name));
  const byId = Object.fromEntries(data.countries.map((c) => [c.id, c]));
  const draw = () => `<div class="card wide start"><div class="lockup"><svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><ellipse cx="12" cy="12" rx="4.2" ry="10"></ellipse><path d="M2 12h20M4.2 6.5h15.6M4.2 17.5h15.6"></path></svg><div><h1>Meridian</h1><p class="sub">The world as it stands in late 2026, then whatever you make of it.</p></div></div>
    <p>Every country starts from real figures: World Bank GDP, population, military spending and governance scores, today's alliances, sanctions and wars. From there the simulation runs month by month. Other governments pursue their own interests. Pick a state and try to leave it stronger than you found it.</p>
    <div><span class="lbl">Choose your country</span><div class="picks" style="margin-top:6px">${FEATURED.filter(([id]) => byId[id]).map(([id, hint]) => `<button class="act" data-c="${id}" aria-pressed="${id === choice}"><b>${esc(byId[id].name)}</b><small>${hint}</small><span class="pickstat num">${money(byId[id].gdp)} · ${people(byId[id].pop)}</span></button>`).join('')}</div></div>
    <div class="inline"><label for="allSel" class="sub">or any of ${all.length}:</label><select id="allSel">${all.map((c) => `<option value="${c.id}" ${c.id === choice ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <label for="seedIn" class="sub" title="The same number replays the same history">World seed</label><input id="seedIn" type="number" min="1" max="999999" value="${$('seedIn')?.value ?? Math.floor(Math.random() * 99999) + 1}" style="width:7em"></div>
    <div><div class="inline"><label for="scenSel" class="sub">Scenario</label><select id="scenSel">${E.SCENARIOS.map((s) => `<option value="${s.id}" ${s.id === scenarioChoice ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div><div class="sub" style="margin-top:4px">${esc(E.SCENARIOS.find((s) => s.id === scenarioChoice).text)}</div></div>
    <div class="inline"><button class="primary" data-go="play">Take office in ${esc(byId[choice].name)}</button><button class="ghost" data-go="watch">Just watch the world</button>${saved ? '<button class="ghost" data-go="continue">Continue saved game</button>' : ''}</div></div>`;
  const handler = (b) => {
    if (b.dataset.c) { choice = b.dataset.c; redraw(); return; }
    const go = b.dataset.go;
    if (!go) return;
    if (go === 'continue') {
      try { world = E.load(saved, data.geo, data.flows); } catch { toast('That save could not be read.'); return; }
    } else {
      world = E.createWorld(data, { seed: Number($('seedIn').value) || 1, player: go === 'play' ? choice : null, scenario: scenarioChoice });
    }
    selected = world.player;
    cabinetPlan = null;
    cabinetNote = '';
    orderDraft = '';
    briefIndex = 0;
    briefProse = {};
    briefSeen = 0;
    moveSel = null;
    logOpen = false;
    drawerOpen = true;
    sub.nation = 'overview';
    sub.country = 'overview';
    sub.world = 'powers';
    showAcked = false;
    tab = world.player ? 'agenda' : 'world';
    mode = 'relations';
    renderModes();
    closeModal();
    render(true);
    showPending();
  };
  const redraw = () => {
    showModal(draw(), handler);
    $('allSel').onchange = (ev) => { choice = ev.target.value; redraw(); };
    $('scenSel').onchange = (ev) => { scenarioChoice = ev.target.value; redraw(); };
  };
  redraw();
}

// ---------- clock ----------
function setSpeed(s) {
  speed = s;
  clearInterval(timer);
  timer = null;
  for (const b of document.querySelectorAll('.speed button[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === s));
  if (s > 0) timer = setInterval(frame, FRAME_MS);
}

const blocked = () => !world || councilBusy || cabinetBusy || !$('modal').hidden;

// Ten times a second: move the day forward, and step the simulation when the month runs out.
function frame() {
  if (blocked()) return;
  world.day = (world.day ?? 0) + (DAYS_PER_SEC[speed] * FRAME_MS) / 1000;
  const dim = daysIn(world.date);
  if (world.day >= dim) {
    world.day = Math.min(world.day - dim, 27);
    return step();
  }
  renderClock();
}

function skipMonth() {
  if (blocked()) return;
  world.day = 0;
  step();
}

function step() {
  if (blocked()) return;
  const had = world.intel.briefs.length ? world.intel.briefs.at(-1).t : 0;
  const before = new Set(agendaItems.open.filter((i) => i.stars === 3).map((i) => i.key));
  const ok = E.tick(world);
  if (world.player && world.intel.briefs.length && world.intel.briefs.at(-1).t > had) briefIndex = 0; // the ticker shows a New brief alert
  if (world.turn % 6 === 0) autosave();
  render();
  if (!ok || world.pending.length || world.over) return showPending();
  // Something new and grave on the agenda stops the clock, unless the player has switched that off.
  const fresh = agendaItems.open.find((i) => i.stars === 3 && !before.has(i.key));
  if (fresh && world.pauseOn3 !== false && speed > 0) {
    setSpeed(0);
    toast(`Paused: ${fresh.title}`);
  }
  // Language-model governments set their plans each January; the clock holds while they deliberate.
  if (world.council?.on && world.date.m === 1 && Council.available()) runCouncil();
  else if (world.cabinetAuto && world.mandate && world.player && world.date.m === 1 && Council.available()) briefCabinet(world.mandate, true);
}

async function runCouncil() {
  if (councilBusy || !world || world.over) return;
  councilBusy = true;
  const box = $('council');
  const show = (done, total, label) => {
    box.hidden = false;
    box.innerHTML = `<span class="lbl">Governments deliberating</span><div class="meter"><i style="width:${(done / total) * 100}%"></i></div><span class="sub">${done} of ${total} regional desks${label ? ` · ${esc(label)} in` : ''}</span>`;
  };
  show(0, E.DESKS.length, '');
  const forWorld = world;
  let res = { applied: 0, failed: 0, total: 0, stop: null };
  try {
    res = await Council.convene(world, { tier: world.council.tier ?? 'quick', onProgress: show });
  } catch {
    res.failed = 1;
  }
  box.hidden = true;
  councilBusy = false;
  if (world !== forWorld) return; // a new game started while the desks were out
  councilNote = `${E.dateLabel(world.date)}: ${res.applied} of ${res.total} governments set a plan${res.failed ? `, ${res.failed} desk${res.failed > 1 ? 's' : ''} failed` : ''}.`;
  if (res.stop) {
    world.council.on = false;
    toast(res.stop);
  } else toast(`${res.applied} governments set their strategy for ${world.date.y}.`);
  autosave();
  render(true);
  if (world.cabinetAuto && world.mandate && world.player && world.date.m === 1) briefCabinet(world.mandate, true);
}

function renderModes() {
  $('modes').innerHTML = Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}" aria-pressed="${k === mode}"><i class="sw sw-${k}"></i>${m.label}</button>`).join('');
  $('overlays').innerHTML = `<button data-forces="1" aria-pressed="${forcesOn}" title="Armies, fleets and straits. Click one of your own to give it orders."><i class="sw sw-forces"></i>Forces</button>` +
    (world?.trade ? `<button data-flows="1" aria-pressed="${flowsOn}" title="Real trade flows; red means disrupted"><i class="sw sw-flows"></i>Trade flows</button>${flowsOn ? `<select id="flowSel" aria-label="Which goods to show">${Object.entries(E.FLOW_GROUPS).map(([k, g]) => `<option value="${k}" ${k === flowGroup ? 'selected' : ''}>${g.label}</option>`).join('')}</select>` : ''}` : '');
}

// ---------- events ----------
function wire() {
  document.querySelector('.speed').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !world) return;
    if (b.dataset.skip) return skipMonth();
    setSpeed(Number(b.dataset.speed));
  });
  $('rail').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.flows) flowsOn = !flowsOn;
    else if (b.dataset.forces) { forcesOn = !forcesOn; if (!forcesOn) moveSel = null; } else mode = b.dataset.mode;
    render(true);
  });
  $('rail').addEventListener('change', (ev) => {
    if (ev.target.id !== 'flowSel') return;
    flowGroup = ev.target.value;
    renderMap();
  });
  $('sections').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    // Clicking the open section closes the drawer and gives the map back.
    if (drawerOpen && tab === b.dataset.section) drawerOpen = false;
    else { tab = b.dataset.section; drawerOpen = true; }
    render(true);
  });
  $('sideClose').addEventListener('click', () => { drawerOpen = false; render(true); });
  $('tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    sub[tab] = b.dataset.tab;
    render(true);
  });
  $('ticker').addEventListener('click', (ev) => {
    const go = ev.target.closest('[data-goto]');
    if (go) return goTo(go.dataset.goto);
    const f = ev.target.closest('[data-log]');
    if (f) { logFilter = f.dataset.log; return renderFeed(); }
    if (ev.target.closest('#tickHead')) { logOpen = !logOpen; renderFeed(); }
  });
  $('movebar').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-mv]');
    if (!b) return;
    if (b.dataset.mv === 'home') return moveTo(world.player);
    cancelMove();
  });
  $('popover').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pm]');
    if (!b) return;
    const loc = `cp:${b.dataset.cp}`;
    if (moveSel?.kind === 'fleet') return moveTo(loc, b.dataset.pm);
    const res = E.act(world, world.player, { type: 'deploy', kind: 'fleet', to: loc, mission: b.dataset.pm });
    toast(res.ok ? res.text : res.reason);
    if (res.ok) forcesOn = true;
    hidePopover();
    autosave();
    render(true);
  });
  // The top bar floats; everything below it hangs from its bottom edge.
  new ResizeObserver(() => $('app').style.setProperty('--top', `${Math.round($('top').getBoundingClientRect().bottom)}px`)).observe($('top'));
  $('panel').addEventListener('input', (ev) => {
    if (ev.target.id === 'orderText') { orderDraft = ev.target.value; return; }
    const key = ev.target.dataset.budget;
    if (!key) return;
    const c = me();
    E.act(world, world.player, { type: 'budget', budget: { [key]: Number(ev.target.value) } });
    $(`bv_${key}`).textContent = `${c.budget[key].toFixed(1)}%`;
    const def = E.deficitPct(c, world);
    $('bv_def').textContent = `${def.toFixed(1)}%`;
    $('bv_def').style.color = `var(--${def > 4 ? 'foe' : 'ink'})`;
  });
  $('panel').addEventListener('change', (ev) => {
    if (ev.target.dataset.budget) { ev.target.blur(); autosave(); }
    if (ev.target.dataset.unitmission) {
      const res = E.act(world, world.player, { type: 'mission', unit: Number(ev.target.dataset.unitmission), mission: ev.target.value });
      toast(res.ok ? res.text : res.reason);
      ev.target.blur();
      autosave();
      return render(true);
    }
    if (ev.target.id === 'cpSel' || ev.target.id === 'cpMission') return;
    if (ev.target.dataset.lab) { lab[ev.target.dataset.lab] = ev.target.value; ev.target.blur(); return renderPanel(true); }
    if (ev.target.id === 'pause3') { world.pauseOn3 = ev.target.checked; ev.target.blur(); autosave(); }
    if (ev.target.id === 'autoCab') { world.cabinetAuto = ev.target.checked; ev.target.blur(); autosave(); }
    if (ev.target.id === 'councilTier') { world.council = { on: !!world.council?.on, tier: ev.target.value }; ev.target.blur(); autosave(); }
  });
  $('panel').addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-pick],[data-act],[data-sub],[data-ui],[data-agenda],[data-goto]');
    if (!el || el.disabled) return;
    if (el.dataset.goto) return goTo(el.dataset.goto);
    if (el.dataset.agenda) {
      const list = el.closest('.acked') ? agendaItems.acked : agendaItems.open;
      const it = list[Number(el.dataset.i)];
      if (el.dataset.agenda === 'toggle') showAcked = !showAcked;
      else if (!it) return;
      else if (el.dataset.agenda === 'ack') E.acknowledge(world, it.key);
      else if (el.dataset.agenda === 'restore') E.unacknowledge(world, it.key);
      else if (el.dataset.agenda === 'act') {
        const res = E.act(world, world.player, it.action);
        toast(res.ok ? res.text : res.reason);
        if (res.ok && !res.rejected) E.acknowledge(world, it.key);
      }
      autosave();
      render(true);
      return showPending();
    }
    if (el.dataset.pick) return pick(el.dataset.pick);
    if (el.dataset.sub) { sub[tab] = el.dataset.sub; return render(true); }
    if (el.dataset.ui === 'new') return showStart();
    if (el.dataset.ui === 'labFire') return confirmShock();
    if (el.dataset.ui === 'forces') { forcesOn = !forcesOn; return render(true); }
    if (el.dataset.ui === 'sendFleet') {
      const res = E.act(world, world.player, { type: 'deploy', kind: 'fleet', to: $('cpSel').value, mission: $('cpMission').value });
      toast(res.ok ? res.text : res.reason);
      if (res.ok) forcesOn = true;
      autosave();
      renderModes();
      return render(true);
    }
    if (el.dataset.ui === 'briefPrev') { briefIndex++; return renderPanel(true); }
    if (el.dataset.ui === 'briefNext') { briefIndex--; return renderPanel(true); }
    if (el.dataset.ui === 'briefWrite') return writeBrief();
    if (el.dataset.ui === 'brief') return briefCabinet($('orderText')?.value ?? orderDraft);
    if (el.dataset.ui === 'drop') { cabinetPlan = null; return renderPanel(true); }
    if (el.dataset.ui === 'carry') {
      const res = E.executePlan(world, cabinetPlan);
      cabinetPlan = null;
      orderDraft = '';
      cabinetNote = `${res.done.length ? `Done: ${res.done.join('; ')}.` : 'Nothing could be carried out.'}${res.failed.length ? ` Not done: ${res.failed.join('; ')}.` : ''}`;
      toast(res.done.length ? `${res.done.length} step${res.done.length > 1 ? 's' : ''} carried out.` : 'Nothing could be carried out.');
      autosave();
      render(true);
      return showPending();
    }
    if (el.dataset.ui === 'flows') { flowsOn = !flowsOn; renderModes(); return render(true); }
    if (el.dataset.ui === 'council') {
      world.council = { on: !world.council?.on, tier: $('councilTier')?.value ?? 'quick' };
      autosave();
      render(true);
      if (world.council.on) runCouncil();
      return;
    }
    if (el.dataset.ui === 'convene') return runCouncil();
    const d = el.dataset;
    if (d.act === 'war') return confirmWar(d.target);
    if (d.act === 'strike') return confirmStrike(d.target);
    const action = { type: d.act, target: d.target, sev: d.sev ? Number(d.sev) : undefined, war: d.war ? Number(d.war) : undefined, side: d.side, terms: d.terms, commodity: d.commodity, stance: d.stance, kind: d.kind, to: d.to, unit: d.unit ? Number(d.unit) : undefined, alliance: d.alliance ?? (d.act === 'join' ? $('joinSel')?.value : undefined) };
    const res = E.act(world, world.player, action);
    toast(res.ok ? res.text : res.reason);
    autosave();
    render(true);
    showPending();
  });
  document.addEventListener('keydown', (ev) => {
    if (!world || !$('modal').hidden || /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
    if (ev.key === 'Escape') { if (!$('popover').hidden) { hidePopover(); if (!moveSel) return; } if (moveSel) return cancelMove(); if (logOpen) { logOpen = false; return renderFeed(); } if (drawerOpen) { drawerOpen = false; return render(true); } return; }
    if (ev.code === 'Space') { ev.preventDefault(); setSpeed(speed ? 0 : 1); }
    else if (['1', '2', '3'].includes(ev.key)) setSpeed(Number(ev.key));
    else if (ev.key === 'n' || ev.key === 'N') skipMonth();
    else if (ev.key === '/' && world.player) { ev.preventDefault(); goTo('agenda'); $('orderText')?.focus(); }
  });
}

async function start(hot = {}) {
  data = await (await fetch('world.json')).json();
  drawMap();
  renderModes();
  wire();
  Council.init().then(() => world && renderPanel());
  window.claude?.hot?.snapshot?.(() => ({ save: world ? E.save(world) : null, selected, tab, mode }));
  if (hot.save) {
    try {
      world = E.load(hot.save, data.geo, data.flows);
      ({ selected = world.player, tab = 'world', mode = 'relations' } = hot);
      drawerOpen = true;
      renderModes();
      render(true);
      showPending();
      return;
    } catch { /* fall through to the start screen */ }
  }
  // A world to look at behind the start screen.
  world = E.createWorld(data, { seed: 1, player: null });
  render(true);
  showStart();
}

if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
