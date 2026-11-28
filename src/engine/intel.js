// Intelligence. Other governments do things the public never sees: weapons programmes, plans of
// attack, whom they mean to court or isolate, money for another country's opposition. The player
// learns of them only through spy networks, whose reports arrive late, carry a confidence level,
// and are sometimes wrong. Every quarter the service writes a brief on what matters to the player.
import { clamp, chance, rand, pick } from './util.js';
import { log, nameOf, opinion, shiftOpinion, allied, warsOf, ranking, neighborsOf } from './world.js';

export function initIntel(world) {
  world.intel = { net: {}, reports: [], briefs: [], seen: {}, lastBrief: 0 };
  world.activity = {}; // ISO -> recent acts: [turn, text, secret]
}

const PAST = {
  improve: (w, a) => `opened a diplomatic push toward ${nameOf(w, a.target)}`,
  denounce: (w, a) => `denounced ${nameOf(w, a.target)}`,
  trade: (w, a) => `signed a trade agreement with ${nameOf(w, a.target)}`,
  aid: (w, a) => `sent an aid package to ${nameOf(w, a.target)}`,
  alliance: (w, a) => `signed a defence pact with ${nameOf(w, a.target)}`,
  join: (w, a) => `joined ${w.alliances.find((x) => x.id === a.alliance)?.name ?? 'a bloc'}`,
  leave: (w, a) => `left ${w.alliances.find((x) => x.id === a.alliance)?.name ?? 'a bloc'}`,
  sanction: (w, a) => `imposed sanctions on ${nameOf(w, a.target)}`,
  lift: (w, a) => `lifted sanctions on ${nameOf(w, a.target)}`,
  destabilize: (w, a) => `funded opposition groups in ${nameOf(w, a.target)}`,
  arm: (w, a) => { const war = w.wars.find((x) => x.id === a.war); return war ? `began supplying weapons to ${nameOf(w, a.side === 'a' ? war.attackers[0] : war.defenders[0])}` : 'began supplying weapons to a belligerent'; },
  war: (w, a) => `declared war on ${nameOf(w, a.target)}`,
  nuke: () => 'began a secret nuclear weapons programme',
  restrict: (w, a) => `restricted ${a.commodity} exports`,
  unrestrict: (w, a) => `reopened ${a.commodity} exports`,
  chipban: (w, a) => `tightened chip export controls on ${nameOf(w, a.target)}`,
  chiplift: (w, a) => `lifted chip export controls on ${nameOf(w, a.target)}`,
  aipush: () => 'launched a national AI programme',
  release: (w, a) => `restored sovereignty to ${nameOf(w, a.target)}`,
  spy: (w, a) => `expanded its espionage against ${nameOf(w, a.target)}`,
  move: (w, a) => `moved a formation to ${a.to?.startsWith('cp:') ? (w.chokepoints.find((c) => `cp:${c.id}` === a.to)?.name ?? 'a strait') : nameOf(w, a.to)}${a.mission === 'blockade' ? ' to impose a blockade' : ''}`,
  faith: (w, a) => (a.stance === 'appeal' ? 'appealed to its co-religionists abroad' : a.stance === 'secular' ? 'curbed the role of religion in the state' : 'gave the majority faith a privileged place in the state'),
  strike: (w, a) => `used nuclear weapons against ${nameOf(w, a.target)}`,
  deploy: (w, a) => `sent ${a.kind === 'fleet' ? 'a fleet' : 'an army'} to ${a.to?.startsWith('cp:') ? (w.chokepoints.find((c) => `cp:${c.id}` === a.to)?.name ?? 'a strait') : nameOf(w, a.to)}${a.mission === 'blockade' ? ' to impose a blockade' : ''}`,
};
const SECRET = new Set(['destabilize', 'nuke', 'spy']);
// How much each kind of act matters to a reader of the brief.
const WEIGHT = { strike: 6, deploy: 3, move: 3, war: 5, alliance: 4, sanction: 4, chipban: 4, restrict: 4, join: 4, leave: 4, arm: 3, release: 3, denounce: 2, trade: 2, lift: 2, chiplift: 2, unrestrict: 2, aipush: 2, aid: 1, improve: 1 };

// Called for every act a government carries out, logged or not.
export function recordActivity(world, actor, action) {
  const f = PAST[action.type];
  if (!f || !world.activity) return;
  const list = (world.activity[actor] ??= []);
  list.push([world.turn, f(world, action), SECRET.has(action.type) ? 1 : 0, action.target ?? null, WEIGHT[action.type] ?? 1]);
  if (list.length > 14) list.shift();
}
export function recordNote(world, actor, text, secret = false) {
  if (!world.activity) return;
  const list = (world.activity[actor] ??= []);
  list.push([world.turn, text, secret ? 1 : 0, null, 3]);
  if (list.length > 14) list.shift();
}

// How much the player can see of a country without spies: allies share, open societies leak.
export function openness(world, id) {
  const p = world.player;
  const c = world.C[id];
  if (!p || id === p) return 100;
  if (c.overlord === p) return 90;
  if (allied(world, p, id)) return 65;
  return clamp(12 + c.democracy * 0.38, 12, 50);
}
export const network = (world, id) => world.intel?.net[id] ?? 0;
export const knowledge = (world, id) => Math.max(openness(world, id), network(world, id));
export const confidence = (level) => (level >= 70 ? 'High' : level >= 40 ? 'Moderate' : 'Low');

// What the player's analysts believe a hidden number to be. The error shrinks with knowledge and
// is stable within a year, so the estimate does not flicker month to month.
export function estimate(world, id, value, salt = 1) {
  const k = knowledge(world, id);
  if (k >= 90) return { value, exact: true };
  let h = (world.seed * 31 + world.date.y * 131 + salt * 17) >>> 0;
  for (const ch of id) h = (Math.imul(h, 33) + ch.charCodeAt(0)) >>> 0;
  const noise = ((h % 2001) / 1000 - 1) * ((100 - k) / 100) * 0.3;
  return { value: value * (1 + noise), exact: false, band: Math.round(((100 - k) / 100) * 30) };
}

// A government's resistance to being spied on.
const counterIntel = (c) => 0.5 + c.tech / 120 + (100 - c.democracy) / 140;

// Things a government is hiding right now: [key, sentence, weight].
function secrets(world, id) {
  const c = world.C[id];
  const p = world.player;
  const out = [];
  if (c.nukeProgress != null && !c.nukes && !c.nukeExposed) out.push([`nuke:${id}`, `${c.name} is running a secret nuclear weapons programme, roughly ${Math.round((c.nukeProgress / 48) * 100)}% of the way to a first device.`, 3]);
  if (c.warPlan) out.push([`war:${id}:${c.warPlan.target}:${c.warPlan.at}`, `${c.name}'s general staff has orders to attack ${nameOf(world, c.warPlan.target)} within about ${Math.max(1, c.warPlan.at - world.turn)} month${c.warPlan.at - world.turn > 1 ? 's' : ''}. Stated aim: ${c.warPlan.goal === 'subjugate' ? 'subjugation' : c.warPlan.goal === 'regime' ? 'regime change' : 'reparations'}.`, 4]);
  if (c.focus && c.focus.until > world.turn && (c.focus.court.length || c.focus.pressure.length)) {
    const parts = [];
    if (c.focus.court.length) parts.push(`draw ${c.focus.court.map((x) => nameOf(world, x)).join(' and ')} closer`);
    if (c.focus.pressure.length) parts.push(`isolate ${c.focus.pressure.map((x) => nameOf(world, x)).join(' and ')}`);
    out.push([`focus:${id}:${c.focus.until}`, `${c.name}'s foreign ministry has instructions for the year: ${parts.join(' and ')}.`, c.focus.pressure.includes(p) || c.focus.court.includes(p) ? 3 : 1]);
  }
  if (p && world.C[p].mods.some((m) => m.key === `subversion_${id}`)) out.push([`subv:${id}:${world.date.y}`, `${c.name} is paying opposition groups and media outlets inside ${nameOf(world, p)}.`, 4]);
  if (c.aggr0 != null && c.aggression > c.aggr0 * 1.2) out.push([`hawk:${id}:${world.date.y}`, `Hardliners have won the argument in ${c.name}'s leadership: expect a more aggressive line this year.`, 1]);
  if (c.stability < 32 && c.democracy < 60 && !c.overlord) out.push([`coup:${id}:${world.date.y}`, `Officers in ${c.name} are sounding out colleagues about removing the government. Stability is near ${Math.round(c.stability)}.`, 2]);
  for (const w of warsOf(world, id)) {
    const lead = w.attackers[0] === id || w.defenders[0] === id;
    if (lead && c.weariness > 22) out.push([`peace:${id}:${w.id}:${world.date.y}`, `${c.name}'s leadership is privately looking for a way out of the ${w.name}.`, 2]);
  }
  // A standing assessment twice a year: the real numbers behind the public ones, and who the leadership fears.
  const foe = world.ids.filter((o) => o !== id).reduce((a, b) => (opinion(world, id, a) <= opinion(world, id, b) ? a : b));
  const half = world.date.y * 2 + (world.date.m > 6 ? 1 : 0);
  out.push([`assess:${id}:${half}`, `Assessment of ${c.name}: real military strength about ${c.forces.toFixed(1)}, stability ${Math.round(c.stability)}, arms spending ${c.budget.mil.toFixed(1)}% of GDP${c.budget.mil > (c.milLast ?? c.budget.mil) + 0.1 ? ' and rising' : ''}. The leadership sees ${nameOf(world, foe)} as its main adversary${c.warPlan ? '' : ' and has no attack order in force'}.`, 1]);
  const acts = (world.activity[id] ?? []).filter(([t, , secret]) => secret && t > world.turn - 6);
  for (const [t, text, , target] of acts) out.push([`act:${id}:${t}:${text.length}`, `${c.name} ${text}.`, target === p ? 4 : 1]);
  return out;
}

function addReport(world, about, text, level, extra = {}) {
  world.intel.reports.push({ t: world.turn, date: `${world.date.y}-${String(world.date.m).padStart(2, '0')}`, about, text, conf: confidence(level), ...extra });
  if (world.intel.reports.length > 60) world.intel.reports.shift();
}

export function stepIntel(world) {
  const p = world.player;
  if (!p || !world.intel) return;
  const I = world.intel;
  for (const id of Object.keys(I.net)) {
    const c = world.C[id];
    let n = I.net[id];
    if (!c || !(n > 0)) { delete I.net[id]; continue; }
    n = Math.max(0, n - 0.15); // agents retire, sources go quiet
    // Counter-intelligence sometimes rolls a network up.
    if (chance(world, 0.005 * counterIntel(c) * (0.5 + n / 100))) {
      n = Math.max(0, n - 30);
      shiftOpinion(world, p, id, -12);
      world.global.tension = clamp(world.global.tension + 0.5, 0, 100);
      log(world, 'diplo', `${c.name} announces the arrest of a spy ring working for ${nameOf(world, p)} and expels diplomats.`, [p, id], true);
    }
    I.net[id] = n;
    if (n < 5) continue;

    // True reports: each hidden fact has a monthly chance of reaching you that grows with the network.
    for (const [key, text, weight] of secrets(world, id)) {
      if (I.seen[key]) continue;
      if (chance(world, clamp((n / 100) * 0.22 * (0.6 + weight * 0.25), 0, 0.6))) {
        I.seen[key] = world.turn;
        addReport(world, id, text, n, { grave: weight >= 3 });
        if (weight >= 3) log(world, 'intel', `Intelligence report on ${c.name} (${confidence(n).toLowerCase()} confidence): ${text}`, [p, id], true);
      }
    }
    // Thin networks also pass on rumour. The report reads like any other.
    if (chance(world, 0.012 * (1 - n / 100))) {
      const rival = world.ids.filter((o) => o !== id && opinion(world, id, o) < -40);
      const kind = Math.floor(rand(world) * 3);
      const text = kind === 0 && rival.length
        ? `${c.name}'s general staff has orders to attack ${nameOf(world, pick(world, rival))} within about ${2 + Math.floor(rand(world) * 4)} months.`
        : kind === 1 && !c.nukes
          ? `${c.name} is running a secret nuclear weapons programme, roughly ${10 + Math.floor(rand(world) * 50)}% of the way to a first device.`
          : `Officers in ${c.name} are sounding out colleagues about removing the government.`;
      addReport(world, id, text, Math.min(n, 55), { unfounded: true });
    }
  }
  if (world.turn - I.lastBrief >= 3) {
    I.briefs.push(composeBrief(world));
    if (I.briefs.length > 12) I.briefs.shift();
    I.lastBrief = world.turn;
  }
}

// The quarterly brief: a plain-language digest of what other governments did and what it means.
export function composeBrief(world) {
  const p = world.player;
  const me = world.C[p];
  const since = world.intel.lastBrief;
  const recent = (id) => (world.activity[id] ?? []).filter(([t, , secret]) => t > since && !secret);
  const sections = [];

  const aimed = [];
  for (const id of world.ids) for (const [, text, , target] of recent(id)) if (target === p) aimed.push(`${world.C[id].name} ${text.replace(nameOf(world, p), 'us')}.`);
  for (const f of world.flashpoints) if (f.parties.includes(p) && f.tension > 55 && f.tension < 100) aimed.push(`${f.name} is ${f.tension > 78 ? 'close to open conflict' : 'tense'} (tension ${Math.round(f.tension)}).`);
  for (const w of warsOf(world, p)) aimed.push(`${w.name}: the front stands at ${Math.round(Math.abs(w.score))}% ${(w.attackers.includes(p) ? w.score : -w.score) >= 0 ? 'in our favour' : 'against us'}.`);
  if ((me.short?.fuels ?? 0) > 0.06) aimed.push(`About ${Math.round(me.short.fuels * 100)}% of our normal fuel imports are not arriving.`);
  if ((me.short?.food ?? 0) > 0.06) aimed.push(`About ${Math.round(me.short.food * 100)}% of our normal food imports are not arriving.`);
  sections.push({ title: 'Directed at us', items: aimed.slice(0, 8), empty: 'Nothing aimed at us this quarter.' });

  const powers = ranking(world).map((r) => r.id).filter((id) => id !== p).slice(0, 7);
  const near = neighborsOf(world, p).filter((id) => world.C[id] && !powers.includes(id));
  const doing = [];
  const big = new Set(ranking(world).slice(0, 12).map((r) => r.id));
  for (const id of [...powers, ...near]) {
    // Keep what matters: weighty acts, or anything aimed at us, a neighbour of ours or a major power.
    const acts = recent(id)
      .filter(([, , , target, w]) => (w ?? 1) >= 3 || ((w ?? 1) >= 2 && (powers.includes(id) || !target || big.has(target) || near.includes(target))))
      .sort((a, b) => (b[4] ?? 1) - (a[4] ?? 1))
      .map(([, text]) => text);
    if (!acts.length) continue;
    doing.push(`${world.C[id].name} ${[...new Set(acts)].slice(0, 3).join('; ')}.`);
  }
  sections.push({ title: 'What the powers and our neighbours did', items: doing.slice(0, 9), empty: 'A quiet quarter in the major capitals.' });

  const secret = world.intel.reports.filter((r) => r.t > since).map((r) => `${r.text} (${r.conf.toLowerCase()} confidence)`);
  const nets = Object.keys(world.intel.net).filter((id) => world.intel.net[id] > 5).length;
  sections.push({ title: 'From our sources', items: secret.slice(-6), empty: nets ? 'Our networks reported nothing new.' : 'We have no spy networks abroad. Build one from a country\'s panel.' });

  const watch = [];
  const m = world.markets;
  if (world.global.oil > 105) watch.push(`Oil is at $${Math.round(world.global.oil)} a barrel.`);
  if (m.food > 122) watch.push(`World food prices are ${Math.round(m.food - 100)}% above normal; expect unrest in import-dependent states.`);
  if (m.chips > 125) watch.push(`Chips are scarce (${Math.round(m.chips - 100)}% above normal).`);
  if (m.minerals > 125) watch.push(`Critical minerals are ${Math.round(m.minerals - 100)}% above normal.`);
  for (const cp of world.chokepoints) if (cp.flow < 0.7) watch.push(`${cp.name} is carrying ${Math.round(cp.flow * 100)}% of normal traffic.`);
  const hot = world.flashpoints.filter((f) => !f.parties.includes(p) && f.tension > 78 && f.tension < 100).sort((a, b) => b.tension - a.tension).slice(0, 3);
  for (const f of hot) watch.push(`${f.name} is close to open conflict (tension ${Math.round(f.tension)}).`);
  for (const id of powers) {
    const c = world.C[id];
    const due = 48 - (world.turn - c.lastElection);
    if (c.pol && due > 0 && due <= 6 && c.democracy > 45) watch.push(`${c.name} votes within ${due} month${due > 1 ? 's' : ''}.`);
  }
  sections.push({ title: 'Watch list', items: watch.slice(0, 8), empty: 'No market or flashpoint alarms.' });

  return { t: world.turn, date: `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][world.date.m - 1]} ${world.date.y}`, sections };
}

// Prompt for a prose version of a brief, written by a language model from the facts above.
export function briefPrompt(world, brief) {
  const me = world.C[world.player];
  return `Write an intelligence brief for the head of government of ${me.name} in a geopolitical simulation game, dated ${brief.date}. Use only the facts below; do not invent events, names or numbers. Lead with what most needs a decision, say what each development means for ${me.name}, and end with one or two things to watch. Where a source report carries a confidence level, keep it. Plain prose, no headings or lists, under 220 words.

Facts:
${brief.sections.map((s) => `${s.title}:\n${s.items.length ? s.items.map((x) => `- ${x}`).join('\n') : `- ${s.empty}`}`).join('\n\n')}`;
}

export function recentActivity(world, id, limit = 6) {
  return (world.activity?.[id] ?? []).filter(([, , secret]) => !secret).slice(-limit).reverse();
}
export const reportsOn = (world, id, limit = 4) => (world.intel?.reports ?? []).filter((r) => r.about === id).slice(-limit).reverse();
