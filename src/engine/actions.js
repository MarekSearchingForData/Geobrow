// Everything a government can choose to do. The player and the AI go through the same door:
// check(world, actor, action) says whether it is possible and what it costs,
// act(world, actor, action) does it.
import { clamp, chance, pairKey } from './util.js';
import {
  log, nameOf, opinion, shiftOpinion, allied, atWar, warsOf, sideOf, sanctionOn, hasTradeDeal, addMod,
  power, recomputeOpinions, alliancesOf, isNeighbor,
} from './world.js';
import { declareWar, endWar, joinWar, GOALS, warOdds, nuclearUmbrella } from './wars.js';
import { COMMODITIES, supplyShare } from './markets.js';
import { chipLeverage } from './airace.js';
import { recordActivity, network } from './intel.js';
import { nuclearUse, LEVELS } from './doom.js';
import { setFaithPolicy } from './religion.js';
import { canStation, orderMove, unitName, placeName, travelMonths, isCp, MISSIONS } from './military.js';

export const COST = {
  improve: 8, denounce: 5, trade: 12, aid: 6, alliance: 25, join: 25, leave: 10, sanction: 10, lift: 3,
  destabilize: 20, arm: 10, war: 30, nuke: 30, peace: 0, budget: 0, release: 5,
  restrict: 10, unrestrict: 2, chipban: 12, chiplift: 3, aipush: 15, spy: 12, strike: 0, deploy: 3, move: 3, recall: 0, mission: 0, faith: 10,
};

export const LABEL = {
  improve: 'Improve relations', denounce: 'Denounce', trade: 'Propose trade deal', aid: 'Send aid',
  alliance: 'Propose defence pact', join: 'Apply to join', leave: 'Leave', sanction: 'Impose sanctions',
  lift: 'Lift sanctions', destabilize: 'Back the opposition', arm: 'Send weapons', war: 'Declare war',
  nuke: 'Start weapons programme', peace: 'Offer peace', release: 'Release client',
  restrict: 'Restrict exports', unrestrict: 'Reopen exports', chipban: 'Impose chip controls', chiplift: 'Lift chip controls', aipush: 'National AI programme', spy: 'Build spy network', strike: 'Nuclear strike', deploy: 'Deploy forces', recall: 'Recall', mission: 'Change orders', faith: 'Religious policy',
};

const no = (reason) => ({ ok: false, reason });
const yes = (extra = {}) => ({ ok: true, ...extra });

export function allianceScore(world, actor, target) {
  const T = world.C[target];
  const A = world.C[actor];
  let s = opinion(world, actor, target) - 45;
  // A shared enemy that outguns them is the classic reason to sign.
  const threatened = world.ids.some((o) => o !== actor && opinion(world, target, o) < -40 && world.C[o].forces > T.forces && opinion(world, actor, o) < 0);
  if (threatened) s += 15;
  if (power(world, A) > power(world, T)) s += 8;
  if (warsOf(world, actor).length) s -= 30;
  s -= A.infamy * 0.3;
  return s;
}

export function check(world, actor, action) {
  const A = world.C[actor];
  const { type, target } = action;
  const T = target ? world.C[target] : null;
  const cost = COST[type] ?? 0;
  if (!A) return no('Unknown country');
  if (A.influence < cost) return no(`Needs ${cost} influence`);
  if (target && !T && !['deploy', 'move'].includes(type)) return no('Unknown target');
  if (target === actor) return no('Not on yourself');
  if (A.overlord && ['war', 'alliance', 'join', 'sanction', 'nuke'].includes(type)) return no(`${nameOf(world, A.overlord)} controls your foreign policy`);
  const op = T ? opinion(world, actor, target) : 0;
  const war = T ? atWar(world, actor, target) : false;

  switch (type) {
    case 'improve':
      if (war) return no('You are at war');
      return yes({ cost });
    case 'denounce':
      return yes({ cost });
    case 'trade':
      if (hasTradeDeal(world, actor, target)) return no('Already in place');
      if (war) return no('You are at war');
      if (sanctionOn(world, actor, target) || sanctionOn(world, target, actor)) return no('Sanctions are in force');
      if (op < 5) return no(`They refuse (relations ${Math.round(op)}, needs 5)`);
      return yes({ cost });
    case 'aid':
      if (war) return no('You are at war');
      return yes({ cost, money: A.gdp * 0.002 });
    case 'alliance': {
      if (allied(world, actor, target)) return no('Already allied');
      if (war) return no('You are at war');
      if (T.overlord) return no(`${nameOf(world, T.overlord)} decides for them`);
      const s = allianceScore(world, actor, target);
      if (s < 0) return no(`They refuse (short by ${Math.ceil(-s)})`);
      return yes({ cost });
    }
    case 'join': {
      const al = world.alliances.find((x) => x.id === action.alliance);
      if (!al) return no('Unknown bloc');
      if (al.members.includes(actor)) return no('Already a member');
      if (al.closed) return no('Not open to new members');
      if (al.defense && warsOf(world, actor).length) return no('Not while you are at war');
      const avg = al.members.reduce((s, m) => s + opinion(world, actor, m), 0) / (al.members.length || 1);
      const lead = [...al.members].sort((x, y) => world.C[y].gdp - world.C[x].gdp)[0];
      if (avg < 30) return no(`Members are unconvinced (average relations ${Math.round(avg)}, needs 30)`);
      if (lead && opinion(world, actor, lead) < 35) return no(`${nameOf(world, lead)} blocks the application`);
      return yes({ cost });
    }
    case 'leave': {
      const al = world.alliances.find((x) => x.id === action.alliance);
      if (!al || !al.members.includes(actor)) return no('Not a member');
      return yes({ cost });
    }
    case 'sanction': {
      const sev = action.sev ?? 2;
      if (allied(world, actor, target)) return no('They are your ally');
      if (sanctionOn(world, actor, target) >= sev) return no('Already in force');
      return yes({ cost });
    }
    case 'lift':
      if (!sanctionOn(world, actor, target)) return no('No sanctions to lift');
      return yes({ cost });
    case 'destabilize':
      if (allied(world, actor, target)) return no('They are your ally');
      return yes({ cost, odds: clamp(0.35 + (A.tech - T.tech) / 200 + (60 - T.stability) / 200, 0.1, 0.8) });
    case 'arm': {
      const w = world.wars.find((x) => x.id === action.war);
      if (!w) return no('No such war');
      if (sideOf(w, actor)) return no('You are already fighting');
      if (w.backers[action.side].includes(actor)) return no('Already supplying them');
      return yes({ cost });
    }
    case 'war': {
      if (war) return no('Already at war');
      if (allied(world, actor, target)) return no('They are your ally');
      if (!GOALS[action.goal ?? 'reparations']) return no('Unknown war aim');
      if (T.overlord === actor) return no('They are your client');
      return yes({ cost, odds: warOdds(world, actor, target), nuclear: nuclearUmbrella(world, target) });
    }
    case 'peace': {
      const w = world.wars.find((x) => x.id === action.war);
      if (!w) return no('No such war');
      const side = sideOf(w, actor);
      if (!side || (side === 'a' ? w.attackers[0] : w.defenders[0]) !== actor) return no('Only the war leaders negotiate');
      return yes({ cost, accept: peaceAccept(world, w, side, action.terms ?? 'white') });
    }
    case 'nuke':
      if (A.nukes > 0) return no('Already a nuclear power');
      if (A.nukeProgress != null) return no('Programme under way');
      if (A.tech < 40) return no('Needs technology 40');
      return yes({ cost });
    case 'release':
      if (T.overlord !== actor) return no('Not your client');
      return yes({ cost });
    case 'restrict': {
      const k = action.commodity;
      if (!COMMODITIES[k] || k === 'oil' || k === 'gas') return no('Choose food, minerals or chips');
      if (world.restrictions[`${actor}:${k}`]) return no('Already restricted');
      const share = supplyShare(world, actor, k);
      if (share < 0.03) return no('You are not a significant supplier');
      return yes({ cost, share });
    }
    case 'unrestrict':
      if (!world.restrictions[`${actor}:${action.commodity}`]) return no('No restriction in place');
      return yes({ cost });
    case 'chipban': {
      if (allied(world, actor, target)) return no('They are your ally');
      if ((world.chipControls[`${actor}>${target}`] ?? 0) >= 3) return no('Already at the maximum');
      if (chipLeverage(world, actor) < 0.03) return no('You do not make enough chips or tools to matter');
      return yes({ cost, leverage: chipLeverage(world, actor) });
    }
    case 'chiplift':
      if (!world.chipControls[`${actor}>${target}`]) return no('No controls in place');
      return yes({ cost });
    case 'aipush':
      if (A.mods.some((m) => m.key === 'aipush')) return no('A programme is already running');
      return yes({ cost, money: A.gdp * 0.005 });
    case 'faith':
      if (!['appeal', 'secular', 'favour'].includes(action.stance)) return no('Unknown policy');
      if (action.stance !== 'secular' && A.faith.major === 'unaffiliated') return no('Most of your people follow no religion');
      if (action.stance === 'secular' && A.pol.religious < 4) return no('The state is already secular');
      if (A.mods.some((m) => m.key === 'faith_policy')) return no('You changed course on religion too recently');
      return yes({ cost });
    case 'deploy': {
      const kind = action.kind === 'fleet' ? 'fleet' : 'army';
      const to = action.to;
      const idle = world.units.filter((u) => u.owner === actor && u.kind === kind && u.at === actor && !u.dest);
      if (!world.units.some((u) => u.owner === actor && u.kind === kind)) return no(kind === 'fleet' ? 'You have no fleet' : 'You have no formations');
      if (!idle.length) return no(`No ${kind} is free at home`);
      const where = canStation(world, actor, to, kind);
      if (!where.ok) return no(where.reason);
      if (to === actor) return no('Already at home');
      if (action.mission && !MISSIONS[action.mission]) return no('Unknown orders');
      if (action.mission === 'blockade' && !isCp(to)) return no('A blockade needs a strait');
      return yes({ cost, unit: idle[0], months: travelMonths(world, actor, to), idle: idle.length });
    }
    case 'move': {
      const u = world.units.find((x) => x.id === action.unit && x.owner === actor);
      if (!u) return no('No such formation');
      const to = action.to;
      if (to === (u.dest ?? u.at)) return no(u.dest ? 'Already on its way there' : 'Already there');
      const where = canStation(world, actor, to, u.kind);
      if (!where.ok) return no(where.reason);
      if (action.mission && !MISSIONS[action.mission]) return no('Unknown orders');
      if (action.mission === 'blockade' && !isCp(to)) return no('A blockade needs a strait');
      return yes({ cost: to === actor ? 0 : cost, unit: u, months: travelMonths(world, u.dest ? u.from : u.at, to) });
    }
    case 'recall':
    case 'mission': {
      const u = world.units.find((x) => x.id === action.unit && x.owner === actor);
      if (!u) return no('No such formation');
      if (type === 'recall' && u.at === actor && !u.dest) return no('Already at home');
      if (type === 'mission' && (!MISSIONS[action.mission] || u.kind !== 'fleet' || !isCp(u.dest ?? u.at))) return no('Only a fleet on a strait takes these orders');
      return yes({ cost: 0, unit: u });
    }
    case 'strike': {
      if (!(A.nukes > 0)) return no('You have no nuclear weapons');
      if (!LEVELS[action.level ?? 'tactical']) return no('Unknown scale');
      if (allied(world, actor, target)) return no('They are your ally');
      const patron = world.ids.find((o) => o !== actor && o !== target && world.C[o].nukes > 0 && allied(world, o, target) && !allied(world, o, actor));
      return yes({ cost: 0, theirs: T.nukes, patron: patron ?? null, mine: A.nukes });
    }
    case 'spy':
      if (actor !== world.player) return no('Only your own service reports to you');
      if (network(world, target) >= 95) return no('The network is at full strength');
      return yes({ cost, level: network(world, target) });
    case 'budget':
      return yes({ cost });
    default:
      return no('Unknown action');
  }
}

// Would the other side's leader accept? terms: white | demand (they pay) | concede (we pay)
export function peaceAccept(world, war, side, terms) {
  const pos = side === 'a' ? war.score : -war.score; // proposer's position
  const other = world.C[side === 'a' ? war.defenders[0] : war.attackers[0]];
  if (terms === 'concede') return true;
  if (terms === 'white') return pos > -15 + Math.max(0, 25 - other.weariness) * 0.4 - other.weariness * 0.5;
  return pos >= 50 || (pos >= 30 && other.weariness > 25);
}

export function act(world, actor, action) {
  const res = check(world, actor, action);
  if (!res.ok) return res;
  const A = world.C[actor];
  const { type, target } = action;
  const T = target ? world.C[target] : null;
  A.influence -= res.cost ?? 0;
  const isPlayer = actor === world.player;
  const involvesPlayer = isPlayer || target === world.player;
  const big = (c) => c && c.gdp > 1.5e12;
  const note = (kind, text, ids, major = false) => log(world, kind, text, ids, major || involvesPlayer);
  recordActivity(world, actor, action);

  switch (type) {
    case 'improve': {
      const cur = opinion(world, actor, target);
      const gain = clamp(14 - Math.max(0, cur) * 0.12, 4, 14);
      shiftOpinion(world, actor, target, gain);
      if (involvesPlayer) note('diplo', `${A.name} opens a diplomatic push toward ${T.name}.`, [actor, target]);
      return yes({ text: `Relations with ${T.name} improve by ${Math.round(gain)}.` });
    }
    case 'denounce':
      shiftOpinion(world, actor, target, -15);
      A.stability = clamp(A.stability + 1, 0, 100);
      world.global.tension = clamp(world.global.tension + (big(A) && big(T) ? 2 : 0.3), 0, 100);
      if (involvesPlayer || (big(A) && big(T))) note('diplo', `${A.name} publicly denounces ${T.name}.`, [actor, target]);
      return yes({ text: `You denounce ${T.name}.` });
    case 'trade':
      world.tradeDeals[pairKey(actor, target)] = true;
      shiftOpinion(world, actor, target, 5);
      recomputeOpinions(world);
      if (involvesPlayer || (big(A) && big(T))) note('econ', `${A.name} and ${T.name} sign a trade agreement.`, [actor, target]);
      return yes({ text: `Trade deal signed with ${T.name}.` });
    case 'aid': {
      const money = res.money;
      A.debt += 0.2;
      const rel = money / T.gdp;
      shiftOpinion(world, actor, target, clamp(8 + rel * 200, 8, 30));
      addMod(world, T, { key: `aid_${actor}`, stability: clamp(rel * 120, 1, 8), growth: clamp(rel * 20, 0, 1.5) }, 18);
      if (involvesPlayer) note('diplo', `${A.name} sends an aid package to ${T.name}.`, [actor, target]);
      return yes({ text: `Aid delivered to ${T.name}.` });
    }
    case 'alliance':
      world.alliances.push({ id: `PACT_${++world.warSeq}`, name: `${A.name}–${T.name} Pact`, defense: true, econ: false, members: [actor, target], bilateral: true, closed: true });
      recomputeOpinions(world);
      note('diplo', `${A.name} and ${T.name} sign a mutual defence pact.`, [actor, target], big(A) || big(T));
      return yes({ text: `Defence pact signed with ${T.name}.` });
    case 'join': {
      const al = world.alliances.find((x) => x.id === action.alliance);
      al.members.push(actor);
      recomputeOpinions(world);
      note('diplo', `${A.name} joins ${al.name}.`, [actor], true);
      return yes({ text: `You are now a member of ${al.name}.` });
    }
    case 'leave': {
      const al = world.alliances.find((x) => x.id === action.alliance);
      al.members = al.members.filter((m) => m !== actor);
      for (const m of al.members) shiftOpinion(world, actor, m, -12);
      if (al.members.length < 2) world.alliances = world.alliances.filter((x) => x !== al);
      recomputeOpinions(world);
      note('diplo', `${A.name} withdraws from ${al.name}.`, [actor], true);
      return yes({ text: `You have left ${al.name}.` });
    }
    case 'sanction': {
      const sev = action.sev ?? 2;
      world.sanctions[`${actor}>${target}`] = { sev, since: world.turn };
      shiftOpinion(world, actor, target, -10);
      world.global.tension = clamp(world.global.tension + (big(A) && big(T) ? 3 : 0.5), 0, 100);
      recomputeOpinions(world);
      note('econ', `${A.name} imposes ${['', 'targeted', 'broad', 'sweeping'][sev]} sanctions on ${T.name}.`, [actor, target], big(A) && big(T));
      return yes({ text: `Sanctions imposed on ${T.name}.` });
    }
    case 'lift':
      delete world.sanctions[`${actor}>${target}`];
      shiftOpinion(world, actor, target, 8);
      recomputeOpinions(world);
      note('econ', `${A.name} lifts its sanctions on ${T.name}.`, [actor, target], big(A) && big(T));
      return yes({ text: `Sanctions on ${T.name} lifted.` });
    case 'destabilize': {
      const success = chance(world, res.odds);
      const exposed = chance(world, 0.35);
      if (success) addMod(world, T, { key: `subversion_${actor}`, stability: -10 }, 18);
      if (exposed) {
        shiftOpinion(world, actor, target, -25);
        A.infamy = clamp(A.infamy + 4, 0, 100);
        note('diplo', `${T.name} accuses ${A.name} of funding its opposition and expels diplomats.`, [actor, target]);
      }
      return yes({ text: `${success ? 'The operation unsettles the government' : 'The operation fails'}${exposed ? ', and your hand is exposed.' : ', and stays secret.'}` });
    }
    case 'arm': {
      const w = world.wars.find((x) => x.id === action.war);
      w.backers[action.side].push(actor);
      const friend = action.side === 'a' ? w.attackers[0] : w.defenders[0];
      const foe = action.side === 'a' ? w.defenders[0] : w.attackers[0];
      shiftOpinion(world, actor, friend, 15);
      shiftOpinion(world, actor, foe, -15);
      A.debt += 0.3;
      note('war', `${A.name} begins supplying weapons to ${nameOf(world, friend)}.`, [actor, friend, foe]);
      return yes({ text: `Weapons are flowing to ${nameOf(world, friend)}.` });
    }
    case 'war':
      declareWar(world, actor, target, action.goal ?? 'reparations');
      return yes({ text: `You are at war with ${T.name}.` });
    case 'peace': {
      const w = world.wars.find((x) => x.id === action.war);
      const side = sideOf(w, actor);
      const terms = action.terms ?? 'white';
      if (!res.accept) return yes({ text: 'They reject your terms.', rejected: true });
      const win = side === 'a' ? 'limited_a' : 'limited_d';
      const lose = side === 'a' ? 'limited_d' : 'limited_a';
      endWar(world, w, terms === 'white' ? 'ceasefire' : terms === 'demand' ? win : lose);
      return yes({ text: 'Peace is signed.' });
    }
    case 'nuke':
      A.nukeProgress = 0;
      if (isPlayer) note('event', `${A.name} begins a secret nuclear weapons programme.`, [actor]);
      return yes({ text: 'The programme begins in secret. It will take about four years.' });
    case 'release':
      T.overlord = null;
      shiftOpinion(world, actor, target, 20);
      A.infamy = clamp(A.infamy - 10, 0, 100);
      recomputeOpinions(world);
      note('diplo', `${A.name} restores full sovereignty to ${T.name}.`, [actor, target], true);
      return yes({ text: `${T.name} is independent again.` });
    case 'restrict': {
      const k = action.commodity;
      world.restrictions[`${actor}:${k}`] = { since: world.turn };
      // Buyers who depend on the market resent it; the more of the world's supply, the wider the anger.
      for (const o of world.ids) if (o !== actor && (k === 'food' ? world.C[o].x.foodVuln > 0.3 : world.C[o].tech > 55)) shiftOpinion(world, actor, o, -clamp(res.share * 40, 2, 12));
      A.infamy = clamp(A.infamy + res.share * 20, 0, 100);
      note('econ', `${A.name} restricts exports of ${COMMODITIES[k].label.toLowerCase()}, about ${Math.round(res.share * 100)}% of world supply.`, [actor], true);
      return yes({ text: `Exports restricted. World ${COMMODITIES[k].label.toLowerCase()} prices will climb.` });
    }
    case 'unrestrict':
      world.restrictions[`${actor}:${action.commodity}`] = undefined;
      note('econ', `${A.name} lifts its export restrictions on ${COMMODITIES[action.commodity].label.toLowerCase()}.`, [actor], true);
      return yes({ text: 'Exports reopened.' });
    case 'chipban': {
      const cur = world.chipControls[`${actor}>${target}`] ?? 0;
      world.chipControls[`${actor}>${target}`] = cur + 1;
      shiftOpinion(world, actor, target, -10);
      note('econ', `${A.name} ${cur ? 'tightens' : 'imposes'} controls on chip and AI exports to ${T.name}.`, [actor, target], true);
      return yes({ text: `Chip controls on ${T.name} ${cur ? 'tightened' : 'imposed'}.` });
    }
    case 'chiplift':
      world.chipControls[`${actor}>${target}`] = undefined;
      shiftOpinion(world, actor, target, 6);
      note('econ', `${A.name} lifts its chip export controls on ${T.name}.`, [actor, target], true);
      return yes({ text: `Chip controls on ${T.name} lifted.` });
    case 'aipush':
      A.debt += 0.5;
      A.ai = clamp(A.ai + 1.2, 0, 100);
      addMod(world, A, { key: 'aipush', growth: 0.2 }, 36);
      A.chipSelf = clamp((A.chipSelf ?? 0) + 0.04, 0, 0.6);
      if (isPlayer) note('event', `${A.name} launches a national programme for AI compute, talent and chip-making.`, [actor]);
      return yes({ text: 'Programme launched: data centres, scholarships and fab subsidies.' });
    case 'faith': {
      const text = setFaithPolicy(world, actor, action.stance);
      if (!A.mods.some((m) => m.key === 'faith_policy')) addMod(world, A, { key: 'faith_policy', stability: 0 }, 18);
      recomputeOpinions(world);
      if (isPlayer) note('event', `${A.name} ${action.stance === 'appeal' ? 'appeals to its co-religionists abroad' : action.stance === 'secular' ? 'curbs the role of religion in the state' : 'gives the majority faith a privileged place in the state'}.`, [actor]);
      return yes({ text });
    }
    case 'deploy': {
      const u = res.unit;
      orderMove(world, u, action.to, action.mission);
      if (action.mission === 'blockade') world.global.tension = clamp(world.global.tension + 3, 0, 100);
      if (isPlayer) note('war', `${A.name} orders its ${unitName(u)} to ${placeName(world, action.to)}${action.mission === 'blockade' ? ' to impose a blockade' : action.mission === 'escort' ? ' to escort shipping' : ''}. It arrives in ${res.months} month${res.months > 1 ? 's' : ''}.`, [actor]);
      return yes({ text: `${unitName(u)} under way to ${placeName(world, action.to)}: ${res.months} month${res.months > 1 ? 's' : ''}.` });
    }
    case 'move': {
      const u = res.unit;
      orderMove(world, u, action.to, action.mission);
      if (action.mission === 'blockade') world.global.tension = clamp(world.global.tension + 3, 0, 100);
      return yes({ text: `${unitName(u)} under way to ${placeName(world, action.to)}: ${res.months} month${res.months > 1 ? 's' : ''}.` });
    }
    case 'recall': {
      orderMove(world, res.unit, actor);
      return yes({ text: `${unitName(res.unit)} recalled.` });
    }
    case 'mission': {
      res.unit.mission = action.mission;
      if (action.mission === 'blockade') world.global.tension = clamp(world.global.tension + 3, 0, 100);
      return yes({ text: `${unitName(res.unit)}: ${MISSIONS[action.mission].toLowerCase()}.` });
    }
    case 'strike': {
      const w = world.wars.find((x) => (x.attackers.includes(actor) && x.defenders.includes(target)) || (x.attackers.includes(target) && x.defenders.includes(actor)));
      const out = nuclearUse(world, actor, target, action.level ?? 'tactical', { war: w ?? null });
      const replies = out.fired.filter(([a]) => a !== actor).length;
      return yes({ text: `${out.fired.length} strike${out.fired.length > 1 ? 's' : ''} exchanged${replies ? `, ${replies} of them against you or in answer to you` : ', none in reply'}.${out.winter > 0.08 ? ` World harvests are expected to fall ${Math.round(out.winter * 100)}%.` : ''}`, exchange: out });
    }
    case 'spy': {
      const level = Math.min(100, network(world, target) + 30);
      world.intel.net[target] = level;
      // Recruiting is the riskiest moment.
      if (chance(world, 0.06 + (100 - T.democracy) / 1000)) {
        world.intel.net[target] = Math.max(0, level - 20);
        shiftOpinion(world, actor, target, -8);
        note('diplo', `${T.name} catches one of your recruiters and lodges a protest.`, [actor, target]);
        return yes({ text: `A recruiter was caught. The network in ${T.name} is weaker than planned.` });
      }
      return yes({ text: `Network in ${T.name} now at ${Math.round(level)}. Reports will follow as sources produce.` });
    }
    case 'budget': {
      const b = action.budget;
      A.budget.mil = clamp(b.mil ?? A.budget.mil, 0.2, 30);
      A.budget.social = clamp(b.social ?? A.budget.social, 2, 45);
      A.budget.invest = clamp(b.invest ?? A.budget.invest, 0.5, 15);
      return yes({ text: 'Budget updated.' });
    }
  }
  return no('Unknown action');
}

// Decisions the engine queued for the player.
export function resolvePending(world, index, option) {
  const p = world.pending[index];
  if (!p) return;
  world.pending.splice(index, 1);
  const me = world.C[world.player];
  if (p.type === 'call_to_arms') {
    const war = world.wars.find((w) => w.id === p.war);
    if (!war) return;
    if (option === 0) joinWar(world, war, world.player, 'd');
    else {
      const d = war.defenders[0];
      for (const al of alliancesOf(world, world.player)) {
        if (!al.defense || !al.members.includes(d)) continue;
        al.members = al.members.filter((m) => m !== world.player);
        for (const m of al.members) shiftOpinion(world, world.player, m, -25);
        log(world, 'diplo', `${me.name} refuses to defend ${nameOf(world, d)} and leaves ${al.name}.`, [world.player, d], true);
      }
      world.alliances = world.alliances.filter((al) => al.members.length > 1);
      recomputeOpinions(world);
    }
  } else if (p.type === 'peace_offer') {
    const war = world.wars.find((w) => w.id === p.war);
    if (!war || option !== 0) return;
    const side = sideOf(war, world.player);
    endWar(world, war, p.concede ? (side === 'a' ? 'limited_a' : 'limited_d') : 'ceasefire');
  } else if (p.type === 'event') {
    return p; // handled by events.js, which knows the option effects
  }
  return p;
}

export { isNeighbor };
