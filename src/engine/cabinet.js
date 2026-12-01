// The player's own government. The player says what they want in plain words; a language model
// playing the cabinet answers with what is feasible, who will push back, and a concrete plan in
// the game's own moves. The plan is untrusted input: every step is checked against the rules
// before it is shown, and nothing happens until the player approves it.
import { clamp } from './util.js';
import { opinion, sanctionOn, nameOf, log } from './world.js';
import { act, check, COST, LABEL } from './actions.js';
import { GOALS } from './wars.js';
import { COMMODITIES } from './markets.js';
import { briefing } from './agents.js';

const TARGETED = ['improve', 'aid', 'trade', 'alliance', 'denounce', 'sanction', 'lift', 'destabilize', 'war', 'chipban', 'chiplift', 'release', 'spy', 'strike'];
const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

export function cabinetPrompt(world, directive, mandate = '') {
  const id = world.player;
  const c = world.C[id];
  const blocs = world.alliances.filter((a) => !a.bilateral).map((a) => `${a.id} (${a.name}${a.members.includes(id) ? ', member' : a.closed ? ', closed' : ''})`).join(', ');
  const wars = world.wars.map((w) => `${w.name}: ${w.attackers.join('+')} vs ${w.defenders.join('+')}, front ${Math.round(w.score)}`).join('; ') || 'none';
  const hot = [...world.flashpoints].sort((a, b) => b.tension - a.tension).slice(0, 8).map((f) => `${f.name} ${Math.round(f.tension)}`).join('; ');
  return `You are the cabinet of ${c.name} in a geopolitical simulation game: chief of staff, finance, foreign and defence ministers speaking with one voice. It is ${world.date.y}. The head of government (the player) has given an order. Tell them plainly what can be done now, who will resist and why, and turn it into concrete moves. Be candid: if the order is unwise or costly, say so in pushback, but you serve the leader: when the order names a move that is on the list and legal, that exact move is the first step, not a milder substitute. Only when it is impossible or unaffordable do you offer the nearest workable course. Do not flatter.

The order: """${text(directive, 1200)}"""
${mandate ? `Standing instructions from earlier: """${text(mandate, 600)}"""\n` : ''}
Your country (relations run -100 to 100; "front" is war progress in your favour; codes are ISO alpha-3):
${JSON.stringify(briefing(world, id))}

The world: tension ${Math.round(world.global.tension)}/100; oil $${Math.round(world.global.oil)}; food index ${Math.round(world.markets.food)}, minerals ${Math.round(world.markets.minerals)}, chips ${Math.round(world.markets.chips)} (100 is normal); AI frontier ${Math.round(world.ai.frontier)}/100.
Wars: ${wars}
Hottest flashpoints (tension): ${hot}
Recent secret intelligence: ${(world.intel?.reports ?? []).slice(-5).map((r) => `${r.text} (${r.conf.toLowerCase()} confidence)`).join(' ') || 'none'}
Blocs: ${blocs}

Moves you can order, with their cost in influence (you have ${Math.floor(c.influence)}, and earn a few points a month):
- {"type":"improve","target":ISO} ${COST.improve} · {"type":"aid","target":ISO} ${COST.aid} plus money · {"type":"trade","target":ISO} ${COST.trade} (needs relations of 5+) · {"type":"alliance","target":ISO} ${COST.alliance} (they must agree)
- {"type":"denounce","target":ISO} ${COST.denounce} · {"type":"sanction","target":ISO,"sev":1|2|3} ${COST.sanction} · {"type":"lift","target":ISO} ${COST.lift} · {"type":"destabilize","target":ISO} ${COST.destabilize} (covert, may be exposed)
- {"type":"join","alliance":BLOC_ID} ${COST.join} · {"type":"leave","alliance":BLOC_ID} ${COST.leave}
- {"type":"arm","target":ISO of a country leading one side of a war} ${COST.arm} · {"type":"war","target":ISO,"goal":"reparations"|"regime"|"subjugate"} ${COST.war} · {"type":"peace","target":ISO of the enemy leader,"terms":"white"|"demand"|"concede"}
- {"type":"restrict","commodity":"food"|"minerals"|"chips"} ${COST.restrict} (only if you are a major supplier) · {"type":"unrestrict","commodity":...} · {"type":"chipban","target":ISO} ${COST.chipban} (only with real chip or tool production) · {"type":"chiplift","target":ISO}
- {"type":"spy","target":ISO} ${COST.spy} (build or reinforce a spy network there; reports follow over months) · {"type":"aipush"} ${COST.aipush} plus 0.5% of GDP · {"type":"nuke"} ${COST.nuke} (secret weapons programme, about four years)
- {"type":"deploy","kind":"army"|"fleet","to":ISO or "cp:"+chokepoint id,"mission":"defend"|"escort"|"blockade"} ${COST.deploy} (station a formation with an ally to deter attack, send it to a war front, or put a fleet on a strait to escort shipping or blockade it; chokepoint ids: ${world.chokepoints.map((c) => c.id).join(', ')})
- {"type":"faith","stance":"appeal"|"secular"|"favour"} ${COST.faith} (appeal to co-religionists abroad; curb religion's role in the state; or privilege the majority faith, which steadies a uniform country and divides a mixed one)
- {"type":"strike","target":ISO,"level":"tactical"|"limited"|"full"} (nuclear weapons, only if you have them; expect retaliation in kind, worldwide isolation and, beyond tactical use, years of failed harvests. Never propose it unasked. If the leader orders it, include it at the scale they named, tactical if they named none, and spell out those consequences in pushback; the leader confirms it personally)
- budget: change military, social or investment spending by up to 2 points of GDP each

Reply with JSON only:
{"reading":"what you understand the leader to want, one sentence","assessment":"two to four sentences on feasibility and the best route","pushback":[{"from":"who objects: a ministry, the army, parliament, the public, an ally or a rival","concern":"one sentence"}],"steps":[{"move":{...one move from the list...},"why":"a few words"}],"budget":{"mil":0,"social":0,"invest":0},"later":["what cannot be done yet and what would have to change first"],"risks":"one sentence"}
Give at most six steps, in the order to carry them out, and keep their total cost within the influence available unless you say in "later" what must wait.`;
}

// Names people actually type for countries, beyond the official one.
const ALIASES = { USA: ['america', 'the us', 'the usa', 'usa', 'the states'], GBR: ['britain', 'uk', 'the uk', 'england'], RUS: ['moscow', 'russians'], CHN: ['beijing', 'prc'], PRK: ['dprk', 'pyongyang'], IRN: ['tehran', 'iranians'], KOR: ['seoul'], ARE: ['uae', 'the emirates'], COD: ['drc', 'congo'], TUR: ['turkiye', 'ankara'], ISR: ['tel aviv'], PAK: ['islamabad'], IND: ['delhi'] };
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The country a line of text names: the earliest mention, longest name winning a tie.
export function countryIn(world, textIn) {
  const t = ` ${String(textIn).toLowerCase().replace(/[^a-z0-9' -]+/g, ' ')} `;
  let best = null;
  for (const id of world.ids) {
    if (id === world.player) continue;
    for (const n of [world.C[id].name.toLowerCase(), ...(ALIASES[id] ?? [])]) {
      const m = new RegExp(`[ -]${esc(n)}(?:'s|s)?[ -]`).exec(t);
      if (m && (!best || m.index < best.at || (m.index === best.at && n.length > best.len))) best = { id, at: m.index, len: n.length };
    }
  }
  return best?.id ?? null;
}

// An order that needs no interpreting: the leader has said to use nuclear weapons on someone.
// Returns { type: 'strike', target, level } (level null when no scale was named), or null.
// Orders about building a bomb, or about not using one, are left to the cabinet.
export function directOrder(world, textIn) {
  const t = String(textIn).toLowerCase();
  if (!/\bnuk(e|es|ed|ing)\b|\bnuclear (strike|attack|weapons? (on|against))|\batom(ic)? bomb|\bglass\b|\blaunch (the |our )?(missiles|warheads|nukes)/.test(t)) return null;
  if (/\b(don'?t|do not|never|avoid|without|should (we|i)|what if|can we|could we|program(me)?|build|develop|acquire|get (a |the )?nuke|deter|prevent|stop .* from)\b/.test(t)) return null;
  const target = countryIn(world, t);
  if (!target) return null;
  const level = /\btactical|battlefield|their (army|forces|troops)\b/.test(t) ? 'tactical'
    : /\b(total|full|full-scale|all[- ]out|everything|annihilat\w*|wipe\w*|obliterat\w*|destroy the country|whole arsenal|entire arsenal)\b/.test(t) ? 'full'
    : /\b(limited|cities|city|capital|a few|some)\b/.test(t) ? 'limited' : null;
  return { type: 'strike', target, level };
}

function describeMove(world, a) {
  const T = a.target ? nameOf(world, a.target) : '';
  switch (a.type) {
    case 'sanction': return `${['', 'Targeted', 'Broad', 'Sweeping'][a.sev]} sanctions on ${T}`;
    case 'war': return `Declare war on ${T} (${GOALS[a.goal].toLowerCase()})`;
    case 'strike': return `${{ tactical: 'Tactical', limited: 'Limited', full: 'Total' }[a.level]} nuclear strike on ${T}`;
    case 'peace': return `${{ white: 'Offer a ceasefire to', demand: 'Demand reparations from', concede: 'Concede to' }[a.terms]} ${T}`;
    case 'join': return `Apply to join ${world.alliances.find((x) => x.id === a.alliance)?.name ?? a.alliance}`;
    case 'leave': return `Leave ${world.alliances.find((x) => x.id === a.alliance)?.name ?? a.alliance}`;
    case 'restrict': return `Restrict ${COMMODITIES[a.commodity]?.label.toLowerCase()} exports`;
    case 'unrestrict': return `Reopen ${COMMODITIES[a.commodity]?.label.toLowerCase()} exports`;
    case 'arm': return `Send weapons to ${T}`;
    case 'aipush': return 'Launch a national AI programme';
    case 'faith': return { appeal: 'Appeal to co-religionists abroad', secular: 'Curb the role of religion in the state', favour: 'Favour the majority faith' }[a.stance];
    case 'deploy': return `Send ${a.kind === 'fleet' ? 'a fleet' : 'an army'} to ${a.to.startsWith('cp:') ? (world.chokepoints.find((c) => `cp:${c.id}` === a.to)?.name ?? a.to) : nameOf(world, a.to)}${a.mission === 'blockade' ? ' (blockade)' : a.mission === 'escort' ? ' (escort)' : ''}`;
    case 'nuke': return 'Start a nuclear weapons programme';
    default: return `${LABEL[a.type]}${T ? `: ${T}` : ''}`;
  }
}

// Turns one proposed move into a legal action object, or null.
function normalise(world, m) {
  if (!m || typeof m !== 'object' || typeof m.type !== 'string') return null;
  const id = world.player;
  const known = (x) => typeof x === 'string' && world.C[x] && x !== id;
  if (TARGETED.includes(m.type)) {
    if (!known(m.target)) return null;
    const a = { type: m.type, target: m.target };
    if (m.type === 'sanction') a.sev = clamp(Math.round(Number(m.sev) || sanctionOn(world, id, m.target) + 1), 1, 3);
    if (m.type === 'war') a.goal = GOALS[m.goal] ? m.goal : 'reparations';
    if (m.type === 'strike') a.level = ['tactical', 'limited', 'full'].includes(m.level) ? m.level : 'tactical';
    return a;
  }
  if (m.type === 'arm' && known(m.target)) {
    const w = world.wars.find((x) => x.attackers[0] === m.target || x.defenders[0] === m.target);
    return w ? { type: 'arm', war: w.id, side: w.attackers[0] === m.target ? 'a' : 'd', target: m.target } : null;
  }
  if (m.type === 'peace' && known(m.target)) {
    const w = world.wars.find((x) => (x.attackers[0] === id && x.defenders[0] === m.target) || (x.defenders[0] === id && x.attackers[0] === m.target));
    return w ? { type: 'peace', war: w.id, terms: ['white', 'demand', 'concede'].includes(m.terms) ? m.terms : 'white', target: m.target } : null;
  }
  if ((m.type === 'join' || m.type === 'leave') && world.alliances.some((x) => x.id === m.alliance)) return { type: m.type, alliance: m.alliance };
  if ((m.type === 'restrict' || m.type === 'unrestrict') && COMMODITIES[m.commodity]) return { type: m.type, commodity: m.commodity };
  if (m.type === 'aipush' || m.type === 'nuke') return { type: m.type };
  if (m.type === 'faith' && ['appeal', 'secular', 'favour'].includes(m.stance)) return { type: 'faith', stance: m.stance };
  if (m.type === 'deploy' && typeof m.to === 'string') return { type: 'deploy', kind: m.kind === 'fleet' ? 'fleet' : 'army', to: m.to, mission: ['defend', 'escort', 'blockade', 'patrol'].includes(m.mission) ? m.mission : undefined };
  return null;
}

// Cleans a model reply into something safe to show: each step checked against the rules now.
export function reviewPlan(world, reply) {
  const r = reply && typeof reply === 'object' ? reply : {};
  const id = world.player;
  let budgetLeft = world.C[id].influence;
  const steps = [];
  for (const s of Array.isArray(r.steps) ? r.steps.slice(0, 6) : []) {
    const action = normalise(world, s?.move);
    if (!action) continue;
    const res = check(world, id, action);
    let ok = res.ok;
    let reason = res.ok ? '' : res.reason;
    const cost = COST[action.type] ?? 0;
    if (ok && cost > budgetLeft) { ok = false; reason = `Needs ${cost} influence; only ${Math.floor(budgetLeft)} left after the steps above`; }
    if (ok && action.type === 'peace' && !res.accept) reason = 'They are likely to refuse';
    if (ok) budgetLeft -= cost;
    steps.push({ action, label: describeMove(world, action), why: text(s.why, 120), ok, reason, cost, grave: action.type === 'war' || action.type === 'nuke' || action.type === 'strike' });
  }
  const b = r.budget && typeof r.budget === 'object' ? r.budget : {};
  const d = (k) => (Number.isFinite(Number(b[k])) ? Math.round(clamp(Number(b[k]), -2, 2) * 10) / 10 : 0);
  return {
    reading: text(r.reading, 240),
    assessment: text(r.assessment, 700),
    pushback: (Array.isArray(r.pushback) ? r.pushback : []).slice(0, 5).map((p) => ({ from: text(p?.from, 50), concern: text(p?.concern, 240) })).filter((p) => p.from && p.concern),
    steps,
    budget: { mil: d('mil'), social: d('social'), invest: d('invest') },
    later: (Array.isArray(r.later) ? r.later : []).slice(0, 4).map((x) => text(x, 220)).filter(Boolean),
    risks: text(r.risks, 300),
  };
}

// Carries out an approved plan. `allowGrave` must be true for wars and weapons programmes.
export function executePlan(world, plan, { allowGrave = true } = {}) {
  const id = world.player;
  const c = world.C[id];
  const done = [];
  const failed = [];
  const b = plan.budget ?? {};
  if (b.mil || b.social || b.invest) {
    act(world, id, { type: 'budget', budget: { mil: c.budget.mil + (b.mil ?? 0), social: c.budget.social + (b.social ?? 0), invest: c.budget.invest + (b.invest ?? 0) } });
    done.push('Budget adjusted');
  }
  for (const s of plan.steps ?? []) {
    if (!s.ok || (s.grave && !allowGrave)) { if (s.grave && s.ok) failed.push(`${s.label}: needs your personal order`); continue; }
    const res = act(world, id, s.action); // re-checked here: the world may have moved since the review
    if (res.ok && !res.rejected) done.push(s.label);
    else failed.push(`${s.label}: ${res.reason ?? res.text}`);
  }
  if (done.length) log(world, 'diplo', `The cabinet of ${c.name} carries out the leader's orders: ${done.join('; ')}.`, [id], false);
  return { done, failed };
}

export { opinion };
