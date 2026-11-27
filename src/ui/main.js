// Browser front end: map, panels, clock. All game rules live in src/engine.
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom } from 'd3-zoom';
import { feature } from 'topojson-client';
import * as E from '../engine/index.js';
import * as Council from './council.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const SAVE_KEY = 'meridian.save.v1';
const SPEED_MS = [0, 1000, 400, 120];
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
let newsFilter = 'major';
let paths;
let centroidXY = {};
let projection;
let markerLayer;
let lastPanelKey = '';
let councilBusy = false;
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
  // Fit the projection to the space the map actually has, leaving room for the view switcher.
  const box = $('mapwrap').getBoundingClientRect();
  const W = Math.max(320, Math.round(box.width));
  const H = Math.max(200, Math.round(box.height));
  const svg = select('#map').attr('viewBox', `0 0 ${W} ${H}`).attr('preserveAspectRatio', 'xMidYMid meet');
  const feats = feature(data.geo.topo, data.geo.topo.objects.countries).features;
  projection = geoNaturalEarth1().fitExtent([[6, 48], [W - 6, H - 8]], { type: 'FeatureCollection', features: feats });
  const path = geoPath(projection);
  const root = svg.append('g');
  paths = root.append('g').selectAll('path').data(feats).join('path')
    .attr('d', path)
    .attr('class', 'c nodata')
    .on('click', (ev, f) => { if (f.properties.id && world?.C[f.properties.id]) pick(f.properties.id); })
    .on('pointermove', (ev, f) => showTip(ev, f))
    .on('pointerleave', () => ($('tip').hidden = true));
  markerLayer = root.append('g');
  for (const [id, ll] of Object.entries(data.geo.centroids)) centroidXY[id] = projection(ll);
  svg.call(zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, H]]).on('zoom', (ev) => {
    root.attr('transform', ev.transform);
    markerLayer.selectAll('circle').attr('r', function () { return this.dataset.r / Math.sqrt(ev.transform.k); });
  }));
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
  conflict: {
    label: 'Conflict',
    style(id) {
      const wars = E.warsOf(world, id);
      if (wars.length) return ['neg', wars.some((w) => w.attackers[0] === id || w.defenders[0] === id) ? 1 : 0.55];
      if (world.C[id].civilWar) return ['warn', 0.5 + world.C[id].civilWar / 200];
      return ['', 0];
    },
    tip: (id) => E.warsOf(world, id).map((w) => w.name).join(', ') || (world.C[id].civilWar ? 'Civil war' : 'At peace'),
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
  markerLayer.html(marks.join(''));
  $('legend').innerHTML = m.legend();
}

// ---------- top bar ----------
function stat(label, value, cls = '', title = '') {
  return `<div class="stat" title="${esc(title)}"><span class="lbl">${label}</span><b class="${cls}">${value}</b></div>`;
}

function renderTop() {
  $('date').textContent = E.dateLabel(world.date);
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
  html += stat('Tension', Math.round(g.tension), g.tension > 60 ? 'down' : '', 'Global tension, 0 to 100') + stat('Oil', `$${Math.round(g.oil)}`, '', 'Brent crude, dollars a barrel');
  $('stats').innerHTML = html;
}

// ---------- feed ----------
function renderFeed() {
  const items = world.log.filter((l) => l.major || (world.player && l.ids.includes(world.player))).slice(-40).reverse();
  $('feedList').innerHTML = items.map((l) => `<li class="k-${l.kind}${l.major ? ' major' : ''}"><time>${l.date}</time><span>${esc(l.text)}</span></li>`).join('');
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
  return `<div class="grid">
    ${stat('GDP', money(c.gdp))}${stat('Growth', pct(c.growth), c.growth >= 0 ? 'up' : 'down')}${stat('People', people(c.pop))}
    ${stat('Stability', Math.round(c.stability), c.stability < 35 ? 'down' : '')}${stat('Debt', `${Math.round(c.debt)}%`)}${stat('Inflation', `${c.inflation.toFixed(1)}%`)}
    ${stat('Forces', c.forces.toFixed(1))}${stat('Warheads', c.nukes ? c.nukes.toLocaleString('en') : 'None')}${stat('Tech', Math.round(c.tech))}
    ${stat('Power rank', `#${rank}`)}${stat('Military', `${c.budget.mil.toFixed(1)}%`, '', 'Share of GDP')}${stat('Per head', money(c.gdp / c.pop))}
  </div>`;
}

function statusChips(id) {
  const c = world.C[id];
  const chips = [`<span class="chip">${regime(c)}</span>`];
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

function countryPanel(id) {
  const c = world.C[id];
  const p = world.player;
  let html = `<div><h2>${nm(id)}</h2><div class="sub">${esc(c.region)}</div></div>${statusChips(id)}${statGrid(c)}`;

  if (p && p !== id) {
    const v = E.opinion(world, p, id);
    const status = [];
    if (E.atWar(world, p, id)) status.push('<span class="chip bad">At war with you</span>');
    else if (E.allied(world, p, id)) status.push('<span class="chip good">Your ally</span>');
    if (E.hasTradeDeal(world, p, id)) status.push('<span class="chip good">Trade deal</span>');
    if (E.sanctionOn(world, p, id)) status.push('<span class="chip me">Under your sanctions</span>');
    if (E.sanctionOn(world, id, p)) status.push('<span class="chip bad">Sanctions you</span>');
    html += `<div><div class="row"><span class="lbl">Relations with you</span><b class="num">${relWord(v)} ${Math.round(v)}</b></div>
      <div class="meter rel ${v < 0 ? 'neg' : ''}"><i style="width:${Math.abs(v) / 2}%"></i></div>
      ${status.length ? `<div class="chips" style="margin-top:6px">${status.join('')}</div>` : ''}</div>`;

    html += `<div><h3 class="lbl">Diplomacy</h3><div class="actions">
      ${actionButton('improve', { type: 'improve', target: id })}
      ${actionButton('aid', { type: 'aid', target: id }, { extra: (r) => `costs ${money(r.money)}` })}
      ${actionButton('trade', { type: 'trade', target: id })}
      ${actionButton('alliance', { type: 'alliance', target: id })}
      ${actionButton('denounce', { type: 'denounce', target: id })}
      ${E.sanctionOn(world, p, id) ? actionButton('lift', { type: 'lift', target: id }) : ''}
      ${actionButton('sanction', { type: 'sanction', target: id, sev: Math.min(3, E.sanctionOn(world, p, id) + 1) }, { label: E.sanctionOn(world, p, id) ? 'Tighten sanctions' : 'Impose sanctions' })}
      ${actionButton('destabilize', { type: 'destabilize', target: id }, { extra: (r) => `${Math.round(r.odds * 100)}% odds`, danger: true })}
      ${c.overlord === p ? actionButton('release', { type: 'release', target: id }) : ''}
      ${actionButton('war', { type: 'war', target: id }, { danger: true, wide: true, extra: (r) => `${Math.round(r.odds * 100)}% odds of winning${r.nuclear ? ' · nuclear umbrella' : ''}` })}
    </div></div>`;
  }

  const wars = E.warsOf(world, id);
  if (wars.length) html += `<div><h3 class="lbl">Wars</h3><div class="list" style="gap:8px">${wars.map(warCard).join('')}</div></div>`;

  const others = world.ids.filter((o) => o !== id).map((o) => [o, E.opinion(world, id, o)]).sort((a, b) => b[1] - a[1]);
  const big = others.filter(([o]) => world.C[o].gdp > 2e11);
  const row = ([o, v]) => `<button class="link" data-pick="${o}"><span>${nm(o)}</span><span class="num" style="color:var(--${v >= 0 ? 'friend' : 'foe'})">${Math.round(v)}</span></button>`;
  html += `<div><h3 class="lbl">Closest partners</h3><div class="list">${big.slice(0, 4).map(row).join('')}</div></div>
    <div><h3 class="lbl">Worst relations</h3><div class="list">${big.slice(-4).reverse().map(row).join('')}</div></div>`;
  return html;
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

function nationPanel() {
  const c = me();
  const p = world.player;
  const hist = world.history.player.map((h) => h[5]);
  const blocs = E.alliancesOf(world, p);
  const joinable = world.alliances.filter((a) => !a.closed && !a.bilateral && !a.members.includes(p));
  const clients = E.sphereOf(world, p);
  const wars = E.warsOf(world, p);
  const nuke = E.check(world, p, { type: 'nuke' });
  return `<div><h2>${nm(p)}</h2><div class="sub">You lead the government. ${c.democracy > 55 ? `Next election ${E.dateLabel(addMonths(world.date, 48 - (world.turn - c.lastElection)))}.` : 'There are no elections to lose, only coups and revolutions.'}</div></div>
    ${statusChips(p)}${statGrid(c)}
    ${hist.length > 2 ? `<div><div class="row"><span class="lbl">Your power over time</span><span class="num sub">${hist.at(-1).toFixed(2)}</span></div>${sparkline(hist)}</div>` : ''}
    ${budgetBlock(c)}
    ${wars.length ? `<div><h3 class="lbl">Your wars</h3><div class="list" style="gap:8px">${wars.map(warCard).join('')}</div></div>` : ''}
    <div><h3 class="lbl">Blocs and pacts</h3><div class="list">
      ${blocs.map((a) => `<div class="row"><span>${esc(a.name)} <span class="sub">${a.defense ? 'defence' : a.econ ? 'economic' : 'forum'} · ${a.members.length}</span></span><button class="ghost" data-act="leave" data-alliance="${a.id}" title="${E.COST.leave} influence">Leave</button></div>`).join('') || '<span class="sub">You belong to no bloc.</span>'}
    </div>
    ${joinable.length ? `<div class="inline" style="margin-top:8px"><select id="joinSel" aria-label="Bloc to join">${joinable.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select><button class="ghost" data-act="join">Apply to join</button></div>` : ''}</div>
    ${clients.length ? `<div><h3 class="lbl">Client states</h3><div class="list">${clients.map((o) => `<button class="link" data-pick="${o}"><span>${nm(o)}</span><span class="num sub">${money(world.C[o].gdp)}</span></button>`).join('')}</div></div>` : ''}
    <div><h3 class="lbl">Strategic programmes</h3><div class="actions">
      ${c.nukes ? `<div class="sub">You hold ${c.nukes.toLocaleString('en')} warheads.</div>` : c.nukeProgress != null ? `<div class="sub">Weapons programme ${Math.round((c.nukeProgress / 48) * 100)}% complete${c.nukeExposed ? ', and the world knows' : ', still secret'}.</div>` : `<button class="act danger wide" data-act="nuke" ${nuke.ok ? '' : 'disabled'}><b>Start a nuclear weapons programme</b><small>${nuke.ok ? `${nuke.cost} influence · about four years · expect sanctions if discovered` : esc(nuke.reason)}</small></button>`}
    </div></div>
    <div class="inline"><button class="ghost" data-ui="new">New game</button><span class="sub">The game saves itself in this browser.</span></div>`;
}

function addMonths(d, n) {
  const t = d.y * 12 + d.m - 1 + Math.max(0, n);
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
}

function worldPanel() {
  const rank = E.ranking(world).slice(0, 20);
  const years = world.history.years;
  return `<div><h2>The world, ${E.dateLabel(world.date)}</h2><div class="sub">${world.ids.length} states · ${world.wars.length} interstate wars · ${world.ids.filter((id) => world.C[id].civilWar).length} civil wars</div></div>
    ${years.length > 2 ? `<div><div class="row"><span class="lbl">Global tension</span><span class="num sub">${Math.round(world.global.tension)} / 100</span></div>${sparkline(years.map((y) => y.tension))}</div>` : ''}
    <div><h3 class="lbl">Power ranking</h3><table><thead><tr><th></th><th>State</th><th class="r">Power</th><th class="r">GDP</th><th class="r">Forces</th></tr></thead><tbody>
      ${rank.map((r, i) => { const c = world.C[r.id]; return `<tr class="pick${r.id === world.player ? ' mine' : ''}" data-pick="${r.id}"><td class="num">${i + 1}</td><td>${nm(r.id)}</td><td class="r num">${r.power.toFixed(1)}</td><td class="r num">${money(c.gdp)}</td><td class="r num">${c.forces.toFixed(0)}</td></tr>`; }).join('')}
    </tbody></table></div>
    <div><h3 class="lbl">Wars</h3><div class="list" style="gap:8px">${world.wars.map(warCard).join('') || '<span class="sub">No interstate wars. Enjoy it.</span>'}</div></div>
    <div><h3 class="lbl">Blocs</h3><div class="list">${world.alliances.filter((a) => !a.bilateral).map((a) => `<div class="row"><span>${esc(a.name)}</span><span class="sub">${a.defense ? 'defence' : a.econ ? 'economic' : 'forum'} · ${a.members.length} members</span></div>`).join('')}</div></div>
    ${councilBlock()}
    ${world.player ? '' : '<div class="inline"><button class="ghost" data-ui="new">New game</button></div>'}`;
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

function newsPanel() {
  const filters = [['major', 'Headlines'], ['mine', 'About you'], ['all', 'Everything']].filter(([k]) => k !== 'mine' || world.player);
  const items = world.log.filter((l) => (newsFilter === 'all' ? true : newsFilter === 'mine' ? l.ids.includes(world.player) : l.major)).slice(-150).reverse();
  return `<div class="inline">${filters.map(([k, label]) => `<button class="ghost" data-news="${k}" aria-pressed="${k === newsFilter}" style="${k === newsFilter ? 'border-color:var(--accent);color:var(--accent)' : ''}">${label}</button>`).join('')}</div>
    <ol class="news">${items.map((l) => `<li class="k-${l.kind}${l.major ? ' major' : ''}"><time>${l.date}</time>${esc(l.text)}</li>`).join('') || '<li class="sub">Nothing yet. Press play.</li>'}</ol>`;
}

function renderTabs() {
  const tabs = [['nation', world.player ? 'Your state' : null], ['country', selected ? 'Selected' : null], ['world', 'World'], ['news', 'News']].filter(([, l]) => l);
  if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
  $('tabs').innerHTML = tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join('');
}

function renderPanel(force = false) {
  const panel = $('panel');
  const active = document.activeElement;
  // Leave the panel alone while someone is dragging a slider or choosing from a list.
  if (!force && active && panel.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'SELECT')) return;
  const key = `${tab}:${selected}`;
  const scroll = key === lastPanelKey ? panel.scrollTop : 0;
  const joinValue = $('joinSel')?.value;
  panel.innerHTML = tab === 'nation' ? nationPanel() : tab === 'country' ? countryPanel(selected) : tab === 'news' ? newsPanel() : worldPanel();
  if (joinValue && $('joinSel')) $('joinSel').value = joinValue;
  panel.scrollTop = scroll;
  lastPanelKey = key;
}

function render(force = false) {
  if (!world) return;
  renderTop();
  renderMap();
  renderFeed();
  renderTabs();
  renderPanel(force);
}

function pick(id) {
  selected = id;
  tab = id === world.player ? 'nation' : 'country';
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
  const draw = () => `<div class="card wide"><div><h1>Meridian</h1><p class="sub">The world as it stands in late 2026, then whatever you make of it.</p></div>
    <p>Every country starts from real figures: World Bank GDP, population, military spending and governance scores, today's alliances, sanctions and wars. From there the simulation runs month by month. Other governments pursue their own interests. Pick a state and try to leave it stronger than you found it.</p>
    <div><span class="lbl">Choose your country</span><div class="picks" style="margin-top:6px">${FEATURED.filter(([id]) => byId[id]).map(([id, hint]) => `<button class="act" data-c="${id}" aria-pressed="${id === choice}"><b>${esc(byId[id].name)}</b><small>${hint}</small></button>`).join('')}</div></div>
    <div class="inline"><label for="allSel" class="sub">or any of ${all.length}:</label><select id="allSel">${all.map((c) => `<option value="${c.id}" ${c.id === choice ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <label for="seedIn" class="sub" title="The same number replays the same history">World seed</label><input id="seedIn" type="number" min="1" max="999999" value="${$('seedIn')?.value ?? Math.floor(Math.random() * 99999) + 1}" style="width:7em"></div>
    <div class="inline"><button class="primary" data-go="play">Take office in ${esc(byId[choice].name)}</button><button class="ghost" data-go="watch">Just watch the world</button>${saved ? '<button class="ghost" data-go="continue">Continue saved game</button>' : ''}</div></div>`;
  const handler = (b) => {
    if (b.dataset.c) { choice = b.dataset.c; redraw(); return; }
    const go = b.dataset.go;
    if (!go) return;
    if (go === 'continue') {
      try { world = E.load(saved, data.geo); } catch { toast('That save could not be read.'); return; }
    } else {
      world = E.createWorld(data, { seed: Number($('seedIn').value) || 1, player: go === 'play' ? choice : null });
    }
    selected = world.player;
    tab = world.player ? 'nation' : 'world';
    mode = 'relations';
    renderModes();
    closeModal();
    render(true);
    showPending();
  };
  const redraw = () => {
    showModal(draw(), handler);
    $('allSel').onchange = (ev) => { choice = ev.target.value; redraw(); };
  };
  redraw();
}

// ---------- clock ----------
function setSpeed(s) {
  speed = s;
  clearInterval(timer);
  timer = null;
  for (const b of document.querySelectorAll('.speed button')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === s));
  if (s > 0) timer = setInterval(step, SPEED_MS[s]);
}

function step() {
  if (!world || councilBusy || !$('modal').hidden) return;
  const ok = E.tick(world);
  if (world.turn % 6 === 0) autosave();
  render();
  if (!ok || world.pending.length || world.over) return showPending();
  // Language-model governments set their plans each January; the clock holds while they deliberate.
  if (world.council?.on && world.date.m === 1 && Council.available()) runCouncil();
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
}

function renderModes() {
  $('modes').innerHTML = Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${m.label}</button>`).join('');
}

// ---------- events ----------
function wire() {
  document.querySelector('.speed').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b && world) setSpeed(Number(b.dataset.speed));
  });
  $('modes').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    mode = b.dataset.mode;
    renderModes();
    renderMap();
  });
  $('tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    tab = b.dataset.tab;
    render(true);
  });
  $('feedToggle').addEventListener('click', () => {
    const closed = $('feed').classList.toggle('closed');
    $('feedToggle').textContent = closed ? 'Show' : 'Hide';
  });
  $('panel').addEventListener('input', (ev) => {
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
    if (ev.target.id === 'councilTier') { world.council = { on: !!world.council?.on, tier: ev.target.value }; ev.target.blur(); autosave(); }
  });
  $('panel').addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-pick],[data-act],[data-news],[data-ui]');
    if (!el || el.disabled) return;
    if (el.dataset.pick) return pick(el.dataset.pick);
    if (el.dataset.news) { newsFilter = el.dataset.news; return renderPanel(true); }
    if (el.dataset.ui === 'new') return showStart();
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
    const action = { type: d.act, target: d.target, sev: d.sev ? Number(d.sev) : undefined, war: d.war ? Number(d.war) : undefined, side: d.side, terms: d.terms, alliance: d.alliance ?? (d.act === 'join' ? $('joinSel')?.value : undefined) };
    const res = E.act(world, world.player, action);
    toast(res.ok ? res.text : res.reason);
    autosave();
    render(true);
    showPending();
  });
  document.addEventListener('keydown', (ev) => {
    if (!world || !$('modal').hidden || /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
    if (ev.code === 'Space') { ev.preventDefault(); setSpeed(speed ? 0 : 1); }
    else if (['1', '2', '3'].includes(ev.key)) setSpeed(Number(ev.key));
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
      world = E.load(hot.save, data.geo);
      ({ selected = world.player, tab = 'world', mode = 'relations' } = hot);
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
