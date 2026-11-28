// The agenda: what is waiting on the player and what their staff recommend, each rated one to
// three stars. Three stars means it can end your government or your country if ignored; two means
// it is costing you now; one is an opportunity. Items carry a stable key so the player can
// acknowledge them: an acknowledged recommendation stays quiet for a year, and an acknowledged
// pending matter stays quiet until its situation changes (the key changes with it).
import { opinion, warsOf, allied, neighborsOf, ranking, deficitPct, nameOf, sideOf, alliancesOf } from './world.js';
import { check, allianceScore } from './actions.js';
import { supplyShare } from './markets.js';
import { network } from './intel.js';
import { holdsElections } from './politics.js';
import { sectarianTension } from './religion.js';
import { unitsOf } from './military.js';

const ACK_MONTHS = 12;

function build(world) {
  const p = world.player;
  const c = world.C[p];
  const items = [];
  const add = (stars, key, title, text, extra = {}) => items.push({ stars, key, title, text, ...extra });
  const can = (action) => check(world, p, action).ok;
  const majors = ranking(world).slice(0, 25).map((r) => r.id).filter((id) => id !== p);

  // ----- pending: things already in motion that need a decision or at least your eye
  for (const w of warsOf(world, p)) {
    const side = sideOf(w, p);
    const pos = Math.round(side === 'a' ? w.score : -w.score);
    const lead = (side === 'a' ? w.attackers[0] : w.defenders[0]) === p;
    const foe = side === 'a' ? w.defenders[0] : w.attackers[0];
    const bucket = pos < -30 ? 'losing' : pos > 40 ? 'winning' : 'even';
    const peace = lead && check(world, p, { type: 'peace', war: w.id, terms: pos > 45 ? 'demand' : 'white' });
    add(pos < -30 ? 3 : 2, `war:${w.id}:${bucket}`, `${w.name}: ${bucket === 'losing' ? 'you are losing' : bucket === 'winning' ? 'you are winning' : 'no decision yet'}`,
      `The front stands at ${Math.abs(pos)}% ${pos >= 0 ? 'in your favour' : 'against you'} after ${Math.max(0, world.turn - w.start)} months.${peace?.ok && peace.accept ? ` ${nameOf(world, foe)} would accept ${pos > 45 ? 'your terms' : 'a ceasefire'} now.` : ''}`,
      { pending: true, goto: 'nation:military', ...(peace?.ok && peace.accept ? { action: { type: 'peace', war: w.id, terms: pos > 45 ? 'demand' : 'white' }, actionLabel: pos > 45 ? 'Demand reparations' : 'Offer ceasefire' } : {}) });
  }
  const due = 48 - (world.turn - c.lastElection);
  if (holdsElections(c) && due > 0 && due <= 9) {
    const shaky = c.stability < 48 || c.growth < 0.5;
    add(shaky && due <= 6 ? 3 : 2, `election:${c.lastElection}:${shaky ? 'shaky' : 'ok'}`, `Election in ${due} month${due > 1 ? 's' : ''}`,
      `Voters judge stability (${Math.round(c.stability)}) and growth (${c.growth.toFixed(1)}%). ${shaky ? 'On these numbers you are likely to lose. Social spending and a quiet few months help most.' : 'On these numbers you should hold on.'}`, { pending: true, goto: 'nation:budget' });
  }
  if (c.nukeProgress != null && !c.nukes) add(c.nukeExposed ? 2 : 1, `nuke:${c.nukeExposed ? 'exposed' : 'secret'}`, 'Weapons programme under way', `${Math.round((c.nukeProgress / 48) * 100)}% complete${c.nukeExposed ? '. The world knows; expect more sanctions' : ', still secret'}.`, { pending: true, goto: 'nation:budget' });
  const moving = unitsOf(world, p).filter((u) => u.dest).length;
  if (moving) add(1, `moving:${moving}`, `${moving} formation${moving > 1 ? 's' : ''} in transit`, 'They count for nothing until they arrive.', { pending: true, goto: 'nation:military' });
  const sanctioners = majors.filter((o) => (world.sanctions[`${o}>${p}`]?.sev ?? 0) >= 2);
  if (sanctioners.length) add(2, `sanctioned:${sanctioners.length}`, `Under sanctions from ${sanctioners.length} major econom${sanctioners.length > 1 ? 'ies' : 'y'}`, `${sanctioners.slice(0, 4).map((o) => nameOf(world, o)).join(', ')}. They ease only when relations recover.`, { pending: true, goto: 'nation:economy' });

  // ----- threats
  for (const o of world.ids) {
    const note = (world.activity[o] ?? []).find(([t, text]) => t > world.turn - 4 && text.includes(`massing troops and equipment near ${c.name}`));
    if (note) add(3, `massing:${o}:${note[0]}`, `${nameOf(world, o)} is massing troops on your border`, 'An attack may be weeks away. Bring armies home, call on allies, or try to talk it down.', { goto: 'nation:military', action: can({ type: 'improve', target: o }) ? { type: 'improve', target: o } : null, actionLabel: 'Open talks' });
  }
  for (const f of world.flashpoints) {
    if (!f.parties.includes(p) || f.tension < 70 || f.tension >= 100) continue;
    const other = f.parties.filter((x) => x !== p).sort((a, b) => opinion(world, p, a) - opinion(world, p, b))[0];
    add(f.tension > 82 ? 3 : 2, `flash:${f.id}:${f.tension > 82 ? 'brink' : 'hot'}`, `${f.name} is ${f.tension > 82 ? 'on the brink' : 'heating up'}`, `Tension ${Math.round(f.tension)} of 100. Talks with ${nameOf(world, other)} lower it; stationing forces there raises it but deters.`,
      { goto: 'world:conflicts', action: can({ type: 'improve', target: other }) ? { type: 'improve', target: other } : null, actionLabel: `Open talks with ${nameOf(world, other)}` });
  }
  const bully = neighborsOf(world, p).filter((n) => world.C[n] && opinion(world, p, n) < -45 && world.C[n].forces > c.forces * 1.2).sort((a, b) => world.C[b].forces - world.C[a].forces)[0];
  if (bully && !alliancesOf(world, p).some((a) => a.defense)) {
    const partner = majors.filter((o) => !allied(world, p, o) && can({ type: 'alliance', target: o })).sort((a, b) => allianceScore(world, p, b) - allianceScore(world, p, a))[0];
    add(2, `exposed:${bully}`, `No ally against ${nameOf(world, bully)}`, `A hostile neighbour outguns you and you have no defence pact.${partner ? ` ${nameOf(world, partner)} would sign one.` : ' Nobody will sign one yet: build relations first.'}`,
      { goto: 'nation:military', action: partner ? { type: 'alliance', target: partner } : null, actionLabel: partner ? `Propose pact with ${nameOf(world, partner)}` : '' });
  }

  // ----- the home front
  if (c.stability < 45) add(c.stability < 35 ? 3 : 2, `stability:${c.stability < 35 ? 'crisis' : 'low'}`, `Stability is ${Math.round(c.stability)}`, `${c.stability < 35 ? 'Below 35 invites coups, revolution and civil war.' : 'It is drifting toward the danger zone.'} Social spending above what people are used to raises it; inflation, war and austerity lower it.`, { goto: 'nation:budget' });
  const limit = Math.max(95, c.debt0 + 25);
  if (c.debt > limit - 10) add(c.debt > limit ? 3 : 2, `debt:${c.debt > limit ? 'over' : 'near'}`, `Debt is ${Math.round(c.debt)}% of GDP`, `${c.debt > limit ? 'Markets can turn on you any month now.' : `A debt crisis becomes likely above about ${Math.round(limit)}%.`} The deficit is ${deficitPct(c, world).toFixed(1)}% of GDP.`, { goto: 'nation:budget' });
  else if (deficitPct(c, world) > 6) add(2, 'deficit', `The deficit is ${deficitPct(c, world).toFixed(1)}% of GDP`, 'At this rate debt and inflation both climb.', { goto: 'nation:budget' });
  if ((c.foodStress ?? 0) > 3) add(c.foodStress > 7 ? 3 : 2, `food:${c.foodStress > 7 ? 'crisis' : 'stress'}`, 'Food prices are hurting', `Food stress is costing ${c.foodStress.toFixed(1)} points of stability. Expect protests.${supplyShare(world, p, 'food') >= 0.03 && can({ type: 'restrict', commodity: 'food' }) ? ' An export ban would shield your own consumers, at a cost abroad.' : ''}`, { goto: 'nation:economy' });
  if ((c.short?.fuels ?? 0) > 0.08) {
    const supplier = Object.entries(world.supply.oil).map(([id]) => id).filter((id) => world.C[id] && id !== p && can({ type: 'trade', target: id })).sort((a, b) => supplyShare(world, b, 'oil') - supplyShare(world, a, 'oil'))[0];
    add(c.short.fuels > 0.2 ? 3 : 2, `fuel:${c.short.fuels > 0.2 ? 'severe' : 'short'}`, `${Math.round(c.short.fuels * 100)}% of your fuel imports are not arriving`, `Blocked straits, wars or sanctions are cutting supply.${supplier ? ` A trade deal with ${nameOf(world, supplier)} would help.` : ''}`,
      { goto: 'nation:economy', action: supplier ? { type: 'trade', target: supplier } : null, actionLabel: supplier ? `Trade deal with ${nameOf(world, supplier)}` : '' });
  }
  if (c.inflation > 9) add(2, 'inflation', `Inflation is ${c.inflation.toFixed(1)}%`, 'It eats stability. Deficits above 4% of GDP feed it.', { goto: 'nation:budget' });
  if (sectarianTension(c) > 42) add(2, 'sectarian', 'Sectarian tension is high', `At ${Math.round(sectarianTension(c))} of 100, communal violence is likely. Curbing religion's role in the state lowers it.`, { goto: 'nation:society' });

  // ----- opportunities
  if (c.influence >= 70) {
    const target = majors.filter((o) => { const v = opinion(world, p, o); return v > -15 && v < 45 && can({ type: 'improve', target: o }); })[0];
    add(1, 'influence', `${Math.floor(c.influence)} influence unspent`, `Political capital does nothing in the bank.${target ? ` Courting ${nameOf(world, target)} is a sound use.` : ''}`, { goto: 'nation:overview', action: target ? { type: 'improve', target } : null, actionLabel: target ? `Court ${nameOf(world, target)}` : '' });
  }
  const deal = majors.filter((o) => can({ type: 'trade', target: o }))[0];
  if (deal) add(1, `trade:${deal}`, `${nameOf(world, deal)} would sign a trade deal`, 'Trade deals add to growth and warm relations.', { action: { type: 'trade', target: deal }, actionLabel: 'Propose it', goto: 'world:powers' });
  const rival = majors.filter((o) => opinion(world, p, o) < -35).sort((a, b) => opinion(world, p, a) - opinion(world, p, b))[0];
  if (rival && network(world, rival) < 20) add(1, `spy:${rival}`, `You are blind in ${nameOf(world, rival)}`, 'No spy network there: you would not see an attack or a weapons programme coming.', { action: can({ type: 'spy', target: rival }) ? { type: 'spy', target: rival } : null, actionLabel: 'Build a network', goto: 'brief' });
  const friendAtWar = world.wars.find((w) => !sideOf(w, p) && allied(world, p, w.defenders[0]) && !w.backers.d.includes(p));
  if (friendAtWar && can({ type: 'arm', war: friendAtWar.id, side: 'd' })) add(2, `arm:${friendAtWar.id}`, `${nameOf(world, friendAtWar.defenders[0])}, your ally, is under attack`, 'You are not in the war. Weapons would help it hold without committing your own forces.', { action: { type: 'arm', war: friendAtWar.id, side: 'd' }, actionLabel: 'Send weapons', goto: 'world:conflicts' });
  if (c.gdp > 5e11 && c.ai < world.ai.frontier - 22 && can({ type: 'aipush' })) add(1, 'ai', 'You are falling behind in AI', `Capability ${Math.round(c.ai)} against a frontier of ${Math.round(world.ai.frontier)}. A national programme narrows the gap.`, { action: { type: 'aipush' }, actionLabel: 'Launch a programme', goto: 'nation:economy' });

  return items;
}

// The current agenda, most important first, with acknowledged items split off.
export function agenda(world) {
  if (!world.player || !world.C[world.player]) return { open: [], acked: [] };
  world.acks ??= {};
  const all = build(world).sort((a, b) => b.stars - a.stars || (b.pending ? 1 : 0) - (a.pending ? 1 : 0));
  const open = [];
  const acked = [];
  for (const it of all) {
    const at = world.acks[it.key];
    const quiet = at != null && (it.pending || world.turn - at < ACK_MONTHS);
    (quiet ? acked : open).push(it);
  }
  // Forget acknowledgements whose item no longer exists, so the list cannot grow without end.
  const live = new Set(all.map((i) => i.key));
  for (const k of Object.keys(world.acks)) if (!live.has(k) && world.turn - world.acks[k] > ACK_MONTHS) delete world.acks[k];
  return { open, acked };
}

export function acknowledge(world, key) {
  (world.acks ??= {})[key] = world.turn;
}
export function unacknowledge(world, key) {
  if (world.acks) delete world.acks[key];
}
