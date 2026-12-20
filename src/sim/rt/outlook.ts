import { PRODUCED_MIN } from '../data/household.ts';
import { STORES_TARGET } from '../data/food.ts';
import { CROP_LOAD, FELL_MIN_LOGS, SEASON_TICKS, STORE_RESERVE, STORE_SLACK_TICKS } from '../data/rt.ts';
import { FIELD_CARE_FACTOR } from '../data/skills.ts';
import type { Cargo, MemberId, OutlookResource, RoleId, RoleRefusal, StageId, TaskId } from '../ids.ts';
import { MEMBERS } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze, owned } from '../world.ts';
import { roleFinding } from './act.ts';
import { fieldAt, layDown, pileAmount, working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { smithPrices } from './food.ts';
import type { Point } from './geometry.ts';
import { loadSize, workPerTick, yieldOf } from './labour.ts';
import type { WorkFactors } from './labour.ts';
import { cargoOrder, coatBlocked, cropLeft, fieldRoom, foodOnTheWay, haulStep, joinBlocked, nearestWithTicks, stageRoom, storeAllowed, storeAlone, storeRoom, storesLoad, straightLand, straightTicks } from './loops.ts';
import type { WorkDoing } from './loops.ts';
import { wayBetween } from './network.ts';
import { seenState } from './seen.ts';
import { currentOf } from './stages.ts';
import { seasonOfTick } from './time.ts';
import type { RtField, RtState } from './types.ts';
import { networkFor, openFor, ticksAlong, ticksTo } from './walk.ts';
import { hexOfMember, knownZoneLand, zoneKindOf } from './zones.ts';

/*
 * Rules section 17 (step 22c): what a member's role brings in a season at the present pace, which is
 * also where unity's work factor shows, as an effect and never as a number of its own.
 *
 * It is worked out from what the player sees (seen.ts) with the engine's own arithmetic: the work of a
 * tick is `workPerTick` and `yieldOf` (labour.ts), a load `loadSize`, a walk the ticks `ticksAlong` and
 * the line across a zone (`straightTicks`) give it, the next piece of a zone the loop's own choice
 * (`nearestWithTicks`), a hauler's pile the loop's own rule (`haulStep`), and the caps of the tick's work
 * the tick's own (`stageRoom`, `storeRoom`, `fieldRoom`). The factors are the member's as they are now:
 * the practice level, the team, unity's word, the skills learned and the words of the tools; each word
 * stands for the lowest value of its band, which gives the same factor as any other value in it.
 *
 * The team (`teamOf`) is the one the tick counts (members.ts: the members at the same work at the same
 * place): at the building ground and at home everybody whose loop does the same work there (a hewer and
 * a joiner who hews, a storekeeper and a farmer who stores), in a zone the members with the same role and
 * zone. Members of one team in a zone work it side by side, so each is counted with an equal share of
 * what the zone holds (the standing timber, the fields' room, the crop and what lies bundled).
 *
 * The step 22c review (F2): what several members draw on in a season is shared among them, so that what
 * all are told together never comes to more than there is. The finite things are the larder beyond its
 * reserve, less the smith's price of every visit under way, and the stores' room to their target (both at
 * once for every unit stored), what is left to build of the stage, the standing timber of each piece of
 * wood, each field's room for sowing and for tending, each field's crop and what can be carried home from
 * it, and each pile with what the members told fell or gather onto it in the season. Each member works it
 * out as if alone, and where the members drawing on a thing want more of it than there is, each gets the
 * share of it the tick gives them: the tick lets every member at work take their tick's work while it
 * lasts, so what each takes is in proportion to their pace (the household's order decides only the last
 * tick's crumbs). A hauler may fetch from every pile they can reach, so their share is counted over all
 * of them. That is less than the engine may give where a member, finding a thing used up, turns to more of
 * the same elsewhere (another piece, another field): the outlook says too little there, never too much.
 *
 * A season here is SEASON_TICKS ticks of the role's own loop with nothing else in the way: the walks of
 * the loop are in it (a feller's from piece to piece of the zone, a hauler's round trip between the pile
 * and the site, a farmer's between the fields and home, and to the building ground and back when the
 * fields need nothing); waiting for others is not (no logs to hew, no beams to join), nor the walk out to
 * the zone when the role is given, nor the family's coming home, an errand, a recall or a talk: the view
 * says why a member waits. What a season brings is limited by what is there as it stands, and by the
 * shares above.
 */

const S = SEASON_TICKS;

/** One amount a season of the role gives or takes. Plain data: every field is present, `null` where it does not apply. */
export interface RtOutlookAmount {
  readonly resource: OutlookResource;
  /** What a season gives or takes at the present pace; for a hauler the mean of the seasons (see `low` and `high`). */
  readonly amount: number;
  /**
   * The least and the most one season gives or takes at this pace. Equal to `amount` except for a
   * hauler, whose loads come in whole: a season brings in the loads whose round trips end in it; never
   * more than the hauler's share of the piles.
   */
  readonly low: number;
  readonly high: number;
  /** The pile, the standing timber, the tar pit; null for a stock at home or the site, and for amounts over several pieces or fields. */
  readonly hex: number | null;
  /** The stage for `stage`. */
  readonly stage: StageId | null;
}

/** What a season of a member's role gives and takes at the present pace (rules section 17). */
export interface RtRoleOutlook {
  readonly role: RoleId;
  /**
   * The tasks the season's work is, in the order they are done: the role's own, or what its loop turns
   * to (a joiner who hews while nothing can be joined, a pitch worker who boils, a feller who hauls from
   * the zone's piles when its wood is bare, a farmer who hews or stores when the fields need nothing).
   * Empty when the role finds no work it could do (its zone holds none, as it stands, or none of it is
   * open to the member, or a hauler finds no pile and nobody adds to one).
   */
  readonly tasks: readonly TaskId[];
  readonly gives: readonly RtOutlookAmount[];
  readonly takes: readonly RtOutlookAmount[];
}

/** The answer of `outlook`: the outlook (null: no role, the member stays at home), or the reason the role or zone is refused (as `checkRole`). */
export type RtOutlookResult = { readonly ok: true; readonly outlook: RtRoleOutlook | null } | { readonly ok: false; readonly reason: RoleRefusal };

/** An amount while it is worked out. */
type Amt = { -readonly [K in keyof RtOutlookAmount]: RtOutlookAmount[K] };

/** What goes onto a pile in the season, evenly from tick `from` to tick `to` of it. */
interface Inflow {
  readonly key: string;
  readonly from: number;
  readonly to: number;
}

/**
 * What a member draws on: `want` of each thing named in `keys` (all of them at once, unit for unit), or
 * with `any` of them together (a hauler's piles). Where less is had (`got`), each amount in `on` is cut
 * by `per` for every unit short. `into`: the pile the units go onto, and when (a feller's logs).
 */
interface Draw {
  readonly keys: readonly string[];
  readonly any: boolean;
  readonly want: number;
  readonly on: readonly { readonly amt: Amt; readonly per: number }[];
  readonly into: Inflow | null;
  got: number;
}

/** What one part of a season gives and takes, while it is worked out. */
interface Part {
  tasks: TaskId[];
  gives: Amt[];
  takes: Amt[];
  draws: Draw[];
  /** What goes onto a pile without a share of anything (a tar gatherer's raw tar). */
  adds: (Inflow & { readonly amount: number })[];
  /** Hauling, worked out once every pile's amount for the season is known: from piles in `within` (null: any). */
  haul: { readonly within: readonly number[] | null } | null;
}

const amountOf = (resource: OutlookResource, amount: number, hex: number | null = null, stage: StageId | null = null, low = amount, high = amount): Amt => ({
  resource,
  amount,
  low,
  high,
  hex,
  stage,
});

const draw = (keys: readonly string[], want: number, on: Draw['on'], into: Inflow | null = null, any = false): Draw => ({ keys, any, want, on, into, got: want });

const partOf = (tasks: TaskId[], gives: Amt[], takes: Amt[], draws: Draw[] = []): Part => ({ tasks, gives, takes, draws, adds: [], haul: null });

/** The keys of the things members draw on. */
const KEY = {
  larder: 'larder',
  stores: 'stores',
  stage: 'stage',
  timber: (h: number) => `timber:${h}`,
  sow: (h: number) => `sow:${h}`,
  tend: (h: number) => `tend:${h}`,
  crop: (h: number) => `crop:${h}`,
  food: (h: number) => `food:${h}`,
  pile: (cargo: Cargo, h: number) => `pile:${cargo}:${h}`,
};

/** The member, the working copy and the factors a season is worked out with. */
interface Ctx {
  readonly w: Working;
  readonly m: WorkingMember;
  readonly factors: WorkFactors;
  /** The team the member works in at the role's own work (`teamOf`). */
  readonly team: number;
  /** The pieces of the zone the member walks straight across (decision 193), or null. */
  readonly land: readonly number[] | null;
}

/** Work a tick for a task: the engine's `workPerTick` with the member's factors. */
const rate = (c: Ctx, task: TaskId, team = c.team): number => workPerTick(c.factors, c.m.practice, task, team);

/** What a tick of a kind of work yields (`yieldOf`), at the role's own team or another. */
const perTick = (c: Ctx, doing: WorkDoing, task: TaskId, team = c.team): number => yieldOf(doing, rate(c, task, team));

/**
 * The ticks of a walk from `a` to `b` as the member walks it (walk.ts): along the way in their network
 * (`ticksAlong`), or straight across their zone where the loop would (`straightTicks`, decision 193;
 * never with a load). Null where no way leads there.
 */
function walk(c: Ctx, a: number, b: number, loaded: boolean): number | null {
  if (a === b) return 0;
  const way = wayBetween(networkFor(c.w, c.m), a, b);
  if (!way) return null;
  const along = ticksAlong(way, 0, loaded);
  const line = loaded ? null : straightTicks(c.w, c.m, a, b, c.land);
  return line === null ? along : Math.min(line, along);
}

/** The nearest of `candidates` from `here`, by the loop's own choice (`nearestWithTicks`), or null. */
const nearest = (c: Ctx, here: number, candidates: readonly number[]): number | null => (candidates.length === 0 ? null : (nearestWithTicks(c.w, c.m, here, candidates)?.hex ?? null));

/** The land of the member's zone as it stands, open to them (rules section 4), as the player can know it (`knownZoneLand`), or null where it takes in none. */
function landOf(c: Ctx): readonly number[] | null {
  const m = c.m;
  if (m.role === null || m.zone === null) return null;
  const kind = zoneKindOf(m.role);
  if (kind === null) return null;
  const w = c.w;
  const zone = knownZoneLand({ timber: w.timber, piles: w.piles, explored: w.explored, regions: w.base.regions }, kind, m.zone, openFor(w, m));
  return zone.shortfall === null ? zone.land : null;
}

/** Whether a member is set aside from the role's work: by an errand under way or a recall. */
const setAside = (o: WorkingMember): boolean => o.recall !== null || (o.order !== null && o.order.stage !== 'waiting');

/** The work a role without a zone does at its place (loops.ts): a joiner hews and a pitch worker boils while their stage cannot take their work (waiting for beams or pitch aside). Null for a role with a zone. */
function placeDoing(w: Working, role: RoleId | null): WorkDoing | null {
  switch (role) {
    case 'hewer':
      return 'hew';
    case 'joiner': {
      const blocked = joinBlocked(w);
      return (blocked !== null && blocked !== 'no_beams') || currentOf(w.base) === null ? 'hew' : 'join';
    }
    case 'pitch_worker': {
      const blocked = coatBlocked(w);
      return (blocked !== null && blocked !== 'no_pitch') || currentOf(w.base) === null ? 'boil_tar' : 'coat';
    }
    case 'storekeeper':
      return 'store';
    default:
      return null;
  }
}

/** The members not set aside, other than `m`, who do `doing` at its place all season (`placeDoing`). */
function atWork(w: Working, m: WorkingMember, doing: WorkDoing): number {
  return w.members.filter((o) => o.id !== m.id && !setAside(o) && placeDoing(w, o.role) === doing).length;
}

/**
 * The team a member works in at the role's own work, as the tick counts it (members.ts: the members at
 * the same work at the same place): for a role at the building ground or at home, the member and every
 * member not set aside whose loop does the same work there (`placeDoing`); in a zone, the member and the
 * members with the same role and zone who are not set aside.
 */
function teamOf(w: Working, m: WorkingMember): number {
  const doing = placeDoing(w, m.role);
  if (doing !== null) return 1 + atWork(w, m, doing);
  const same = (a: Point | null, b: Point | null) => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);
  let n = 1;
  for (const o of w.members) if (o.id !== m.id && !setAside(o) && o.role === m.role && same(o.zone, m.zone)) n++;
  return n;
}

/** A role at one place with no walk in its loop: a season of SEASON_TICKS ticks of `doing`. */
function atPlace(c: Ctx, doing: WorkDoing, task: TaskId, gives: (n: number) => Amt[], takes: (n: number) => Amt[]): Part {
  const n = perTick(c, doing, task) * S;
  return partOf([task], gives(n), takes(n));
}

/** `hewer`, and a joiner who hews: beams from logs at the site. */
const hewing = (c: Ctx): Part => atPlace(c, 'hew', 'hew', (n) => [amountOf('beams', n)], (n) => [amountOf('logs', n)]);

/** `joiner`: beams into the current stage while it can be joined (beams at hand or not: waiting for them is not counted); otherwise hewing (rules section 5). */
function joiner(c: Ctx): Part {
  const stage = currentOf(c.w.base);
  if (placeDoing(c.w, 'joiner') === 'hew' || stage === null) return hewing(c);
  return building(c, 'join', stage, 'beams');
}

/** Building into the current stage (`join`, `coat`): a season's work, drawing on what is left of the stage (`stageRoom`); what comes after the stage is not counted. */
function building(c: Ctx, doing: 'join' | 'coat', stage: StageId, material: 'beams' | 'pitch'): Part {
  const n = perTick(c, doing, doing) * S;
  const gives = amountOf('stage', n, null, stage);
  const takes = amountOf(material, n);
  return partOf([doing], [gives], [takes], [draw([KEY.stage], n, [{ amt: gives, per: 1 }, { amt: takes, per: 1 }])]);
}

/**
 * Whether the loop could store as the outlook takes the household up (decision 203): allowed, and food
 * to take and room for it, with the food on its way to the stores counted as still in the larder
 * (`poolsOf`). The loop's own test (`storeBlocked`) counts that food as in the stores.
 */
function storable(w: Working): boolean {
  if (!storeAllowed(w)) return false;
  return w.stock.stores < STORES_TARGET - PRODUCED_MIN && w.stock.larder + foodOnTheWay(w.members) > STORE_RESERVE + PRODUCED_MIN;
}

/** Storing `n` from the larder into the stores, drawing on the larder beyond its reserve and the stores' room at once. */
function storing(n: number): { gives: Amt; takes: Amt; draw: Draw } {
  const gives = amountOf('stores', n);
  const takes = amountOf('larder', n);
  return { gives, takes, draw: draw([KEY.larder, KEY.stores], n, [{ amt: gives, per: 1 }, { amt: takes, per: 1 }]) };
}

/** `pitch_worker`: pitch onto the coating while it can be coated; otherwise boiling raw tar into pitch. */
function pitchWorker(c: Ctx): Part {
  const stage = currentOf(c.w.base);
  if (placeDoing(c.w, 'pitch_worker') === 'boil_tar' || stage === null) return atPlace(c, 'boil_tar', 'boil_tar', (n) => [amountOf('pitch', n)], (n) => [amountOf('raw_tar', n)]);
  return building(c, 'coat', stage, 'pitch');
}

/**
 * Decision 203: what the loop of storing lays into the stores in `ticks` ticks (loops.ts `storeStep` and
 * `storeLoadStep`), from `from`: the walk home, a load taken from the larder, the walk to the ark at the
 * loaded pace, the load laid in at `perTick`, the walk home for the next, and so on. Each load is
 * CROP_LOAD, or with `back` (the ticks from the ark to where the member must be when the `ticks` are
 * over: a farmer's fields; 0 in `harvest`) what the member can lay in alone before then, as the loop
 * sizes it; without `back` the loop goes on to the end of the ticks, and what is laid in by then counts.
 * How much the larder and the stores hold is not counted here: the shares cap it (`storing`). With
 * `inHand`, a storekeeper's load already on its way: first the rest of its walk to the ark (`ticks`)
 * and its storing, then the loop from the ark.
 */
function storeTrips(c: Ctx, from: number, ticks: number, perTick: number, back: number | null, inHand: { readonly amount: number; readonly ticks: number } | null = null): number {
  const map = getMap();
  const toHome = walk(c, from, map.home, false);
  const carry = walk(c, map.home, map.ark, true);
  const homeAgain = walk(c, map.ark, map.home, false);
  if (toHome === null || carry === null || homeAgain === null || perTick <= 0) return 0;
  const alone = storeAlone(c.w, c.m);
  let stored = 0;
  let t = toHome;
  if (inHand) {
    t = inHand.ticks;
    const need = inHand.amount / perTick;
    if (t + need >= ticks) return Math.max(0, ticks - t) * perTick;
    stored = inHand.amount;
    t += Math.ceil(need) + homeAgain;
  }
  for (let guard = 0; guard < 1000 && t < ticks; guard++) {
    // The slack of the loop (STORE_SLACK_TICKS): the tick of arrival and the last tick of a load.
    const load = back === null ? CROP_LOAD : Math.min(CROP_LOAD, alone * (ticks - t - carry - back - STORE_SLACK_TICKS));
    if (load <= PRODUCED_MIN) break;
    t += carry + 1;
    if (t >= ticks) break;
    const need = load / perTick;
    if (t + need >= ticks) {
      stored += (ticks - t) * perTick;
      break;
    }
    stored += load;
    t += Math.ceil(need) + homeAgain;
  }
  return stored;
}

/**
 * `storekeeper` (decision 203): food from the larder carried to the ark and laid into the stores, load
 * after load, for a season from where the member stands (`storeTrips`, a load in hand first; it is
 * counted as still in the larder), drawing on the larder beyond its reserve and the stores' room (`storing`).
 */
function storekeeper(c: Ctx, member: WorkingMember): Part {
  // A load on its way to the stores is stored from where the member is (counted in the larder's pool all the same).
  const ticks = member.load && storesLoad(member) ? ticksTo(c.w, member, getMap().ark, true) : null;
  const inHand = member.load && ticks !== null ? { amount: member.load.amount, ticks } : null;
  const s = storing(storeTrips(c, hexOfMember(c.m), S, perTick(c, 'store', 'store'), null, inHand));
  return partOf(['store'], [s.gives], [s.takes], [s.draw]);
}

/** `tar_gatherer`: raw tar on a pile at the pit of the zone the member stands at, or else the nearest from where they are; a pit does not run out, and the loop has no walk. */
function tarGatherer(c: Ctx): Part | null {
  const land = landOf(c);
  const at = hexOfMember(c.m);
  const pit = land ? (land.includes(at) ? at : nearest(c, at, land)) : null;
  if (pit === null) return null;
  const n = perTick(c, 'gather_tar', 'gather_tar') * S;
  const part = partOf(['gather_tar'], [amountOf('pile_raw_tar', n, pit)], []);
  part.adds.push({ key: KEY.pile('raw_tar', pit), amount: n, from: 0, to: S });
  return part;
}

/**
 * `feller`: from the piece of the zone the member fells now, or else the one the loop goes to first from
 * where they stand (the nearest holding FELL_MIN_LOGS, or else the nearest with any timber; the walk there
 * is not counted), each piece felled bare and then the walk to the next by the same choice, for a
 * season's ticks, within the timber the zone holds as it stands; each piece's timber is drawn on (other
 * fellers may fell it too), and the logs go onto a pile there. When the zone's wood is bare, the loop
 * hauls from its piles (`haul`); the hauling after a wood felled bare in the season is not counted.
 */
function feller(c: Ctx): Part | null {
  const land = landOf(c);
  if (!land) return null;
  // The team fells the same pieces side by side: each member fells a share of a piece's standing
  // timber (`logs`); which piece comes next is the loop's choice by the whole piece.
  const standing = new Map(land.map((h) => [h, c.w.timber[h] ?? 0]));
  const logs = (h: number): number => (standing.get(h) ?? 0) / c.team;
  const next = (from: number): number | null => {
    const left = [...standing.keys()].filter((h) => (standing.get(h) ?? 0) > PRODUCED_MIN);
    return nearest(c, from, left.filter((h) => (standing.get(h) ?? 0) >= FELL_MIN_LOGS - PRODUCED_MIN)) ?? nearest(c, from, left);
  };
  const fell = perTick(c, 'fell', 'fell');
  // The piece the member fells now, or the first the loop goes to from where they are.
  const at = hexOfMember(c.m);
  let here = logs(at) > PRODUCED_MIN ? at : next(at);
  if (here === null) {
    // No standing timber: the loop hauls from the zone's piles.
    const part = partOf([], [], []);
    part.haul = { within: land };
    return part;
  }
  if (fell <= 0) return null;
  const pieces: number[] = [];
  // Each piece's take, and the ticks of the season it is felled in.
  const taken: { hex: number; logs: number; from: number; to: number }[] = [];
  let t = 0;
  while (here !== null && t < S) {
    pieces.push(here);
    const piece = logs(here);
    if (t + piece / fell >= S) {
      taken.push({ hex: here, logs: (S - t) * fell, from: t, to: S });
      break;
    }
    taken.push({ hex: here, logs: piece, from: t, to: t + piece / fell });
    t += Math.ceil(piece / fell);
    standing.set(here, 0);
    const to = next(here);
    const ticks = to === null ? null : walk(c, here, to, false);
    if (to === null || ticks === null) break;
    t += ticks;
    here = to;
  }
  const felled = taken.reduce((a, x) => a + x.logs, 0);
  const hex = pieces.length === 1 ? (pieces[0] ?? null) : null;
  const gives = amountOf('pile_logs', felled, hex);
  const takes = amountOf('timber', felled, hex);
  const draws = taken.map((x) => draw([KEY.timber(x.hex)], x.logs, [{ amt: gives, per: 1 }, { amt: takes, per: 1 }], { key: KEY.pile('logs', x.hex), from: x.from, to: x.to }));
  return partOf(['fell'], [gives], [takes], draws);
}

/** A hauler's zone, or none (rules section 4); null where a zone is set and takes in no land. */
function hauler(c: Ctx): Part | null {
  let within: readonly number[] | null = null;
  if (c.m.zone !== null) {
    within = landOf(c);
    if (within === null) return null;
  }
  const part = partOf([], [], []);
  part.haul = { within };
  return part;
}

/**
 * Hauling, for a `hauler` and a feller whose wood is bare: round trips between the site and a pile, each
 * bringing a full load (`loadSize`): to the pile unloaded, back loaded. The pile is the one the loop's
 * own rule (`haulStep`) takes from the site; where it takes none now (no pile, or only part-filled ones
 * still being added to), the pile that members are told fell or gather onto in the season that is
 * nearest by the round trip. Whole loads come in: a season brings in the loads of the round trips that
 * end in it, so `low` and `high` are the loads of the fewest and the most trips that can end in a season.
 * The member draws on every pile of the cargo they could fetch from (`piles`: what each holds and what is
 * told to go onto it in the season); with nothing there, the loop finds no work.
 */
function hauling(c: Ctx, within: readonly number[] | null, piles: ReadonlyMap<string, number>): Part | null {
  const map = getMap();
  const site = map.ark;
  const load = loadSize(c.factors, c.m.practice);
  const trip = (hex: number): number | null => {
    const there = walk(c, site, hex, false);
    const back = there === null ? null : walk(c, hex, site, true);
    return there === null || back === null ? null : there + back;
  };
  const reach = (cargo: Cargo): number[] => {
    const out: number[] = [];
    for (const [key, amount] of piles) {
      const [, of, at] = key.split(':');
      const hex = Number(at);
      if (of === cargo && amount > PRODUCED_MIN && (within === null || within.includes(hex))) out.push(hex);
    }
    return out.sort((a, b) => a - b);
  };
  let found: { hex: number; cargo: Cargo; time: number } | null = null;
  const step = haulStep(c.w, c.m, site, within, null);
  if (step?.kind === 'go' && step.claim && step.claim.cargo !== 'food') {
    const time = trip(step.claim.hex);
    if (time !== null && time > 0) found = { hex: step.claim.hex, cargo: step.claim.cargo, time };
  }
  for (const cargo of found ? [] : cargoOrder(c.w)) {
    for (const hex of reach(cargo)) {
      const time = trip(hex);
      if (time !== null && time > 0 && (!found || time < found.time)) found = { hex, cargo, time };
    }
    if (found) break;
  }
  if (!found) return null;
  const cargo = found.cargo;
  const trips = S / found.time;
  const gives = amountOf(cargo === 'logs' ? 'logs' : 'raw_tar', trips * load, null, null, Math.floor(trips) * load, Math.ceil(trips) * load);
  const takes = amountOf(cargo === 'logs' ? 'pile_logs' : 'pile_raw_tar', trips * load, found.hex, null, Math.floor(trips) * load, Math.ceil(trips) * load);
  const keys = reach(cargo)
    .filter((h) => trip(h) !== null)
    .map((h) => KEY.pile(cargo, h));
  return partOf(['haul'], [gives], [takes], [draw(keys, trips * load, [{ amt: gives, per: 1 }, { amt: takes, per: 1 }], null, true)]);
}

/**
 * `farmer` (rules sections 5 and 8): the work of the season that is running, for a whole season, on the
 * zone's fields as they stand. The farmer begins it at the field they stand at, or else the zone's field
 * nearest from where they stand (the walk there is not counted; step 22: farmers are back at the fields
 * when a season begins), and in `fallow` where they stand. Members of a team carry loads in turn: each
 * is counted with a share of each load and of the walks that carry it. Each field's room, crop and what
 * can be carried home from it is drawn on.
 * - `sowing`, `growing`: sows (up to SOWN_MAX a field) or tends (up to what is sown), field after field,
 *   each the nearest that still needs it; it gives `sown` or `tended` and the crop they add.
 * - `harvest`: reaps the nearest field that still has crop until a load lies bundled, carries it home,
 *   comes back; at the end carries in what is left; it takes `crop` and gives the food home (`larder`).
 * - `fallow`: carries in what lies bundled.
 * - When the fields need nothing: stores (loads carried to the ark) if that can be done, otherwise hews at the building
 *   ground (logs at hand: waiting for them is not counted), only for the ticks the walk there and, outside
 *   `harvest`, back to the fields leaves.
 */
function farmer(c: Ctx): Part | null {
  const map = getMap();
  const land = landOf(c);
  if (!land) return null;
  const fields = land.map((h) => fieldAt(c.w, h)).filter((f) => f !== undefined);
  const hexes = fields.map((f) => f.hex);
  const fertility = (h: number): number => map.hexes[h]?.fertility ?? 0;
  const care = c.w.base.learned.includes('field_care') ? FIELD_CARE_FACTOR : 1;
  const season = seasonOfTick(c.w.base.tick);
  const part = partOf([], [], []);
  // Where the member stands: at a field of the zone, or else (outside fallow) at the zone's field nearest from there.
  const at = hexOfMember(c.m);
  const start = hexes.includes(at) ? at : nearest(c, at, hexes);
  if (start === null) return null;
  let here = season === 'fallow' ? at : start;
  let t = 0;
  const toFields = (from: number): number | null => {
    let least: number | null = null;
    for (const h of hexes) {
      const ticks = walk(c, from, h, false);
      if (ticks !== null && (least === null || ticks < least)) least = ticks;
    }
    return least;
  };
  const add = (tally: Map<number, number>, h: number, x: number) => tally.set(h, (tally.get(h) ?? 0) + x);

  if (season === 'sowing' || season === 'growing') {
    const doing = season === 'sowing' ? 'sow' : 'tend';
    const room = new Map(fields.map((f) => [f.hex, Math.max(0, fieldRoom(f, doing)) / c.team]));
    const work = perTick(c, doing, 'farm');
    const done = new Map<number, number>();
    while (t < S && work > 0) {
      const needing = hexes.filter((h) => (room.get(h) ?? 0) > PRODUCED_MIN);
      if (needing.length === 0) break;
      if (!needing.includes(here)) {
        const inTime = needing.filter((h) => (walk(c, here, h, false) ?? Infinity) < S - t);
        const to = nearest(c, here, inTime);
        if (to === null) break;
        t += walk(c, here, to, false) ?? 0;
        here = to;
      }
      const need = room.get(here) ?? 0;
      const x = t + need / work >= S ? (S - t) * work : need;
      add(done, here, x);
      room.set(here, need - x);
      t = x < need ? S : t + Math.ceil(need / work);
    }
    const added = amountOf(season === 'sowing' ? 'sown' : 'tended', [...done.values()].reduce((a, b) => a + b, 0));
    const crop = amountOf('crop', [...done].reduce((sum, [h, x]) => sum + x * fertility(h) * care, 0));
    part.tasks.push('farm');
    part.gives.push(added, crop);
    for (const [h, x] of done) {
      part.draws.push(
        draw([doing === 'sow' ? KEY.sow(h) : KEY.tend(h)], x, [
          { amt: added, per: 1 },
          { amt: crop, per: fertility(h) * care },
        ]),
      );
    }
    secondLine(c, part, here, S - t, toFields);
    return part;
  }

  const bundled = new Map(fields.map((f) => [f.hex, f.bundled / c.team]));
  const held = (h: number): number => bundled.get(h) ?? 0;
  // A team carries a load in turn: each member's share of a load, and of the walks that carry it.
  const loadShare = CROP_LOAD / c.team;
  const home = new Map<number, number>();
  /** Fetches a crop load from `field` and carries it home; false where that does not fit the season. */
  const carryIn = (field: number, back: boolean): boolean => {
    const there = walk(c, here, field, false);
    const loaded = walk(c, field, map.home, true);
    const after = back ? (toFields(map.home) ?? Infinity) : 0;
    if (there === null || loaded === null || t + there + loaded + after >= S) return false;
    const load = Math.min(loadShare, held(field));
    bundled.set(field, held(field) - load);
    add(home, field, load);
    if (c.team === 1) {
      t += there + loaded;
      here = map.home;
    } else {
      // One member of the team carries the load and comes back to the field: a share of that time each.
      t += (there + loaded + (walk(c, map.home, field, false) ?? 0)) / c.team;
      here = field;
    }
    return true;
  };
  const carried = (): void => {
    const larder = amountOf('larder', [...home.values()].reduce((a, b) => a + b, 0));
    part.gives.push(larder);
    for (const [h, x] of home) part.draws.push(draw([KEY.food(h)], x, [{ amt: larder, per: 1 }]));
  };
  if (season === 'harvest') {
    const team = harvest(c, fields, here);
    const taken = amountOf('crop', [...team.reaped.values()].reduce((a, b) => a + b, 0) / c.team);
    part.tasks.push('farm');
    part.takes.push(taken);
    for (const [h, x] of team.reaped) part.draws.push(draw([KEY.crop(h)], x / c.team, [{ amt: taken, per: 1 }]));
    for (const [h, x] of team.home) add(home, h, x / c.team);
    carried();
    if (team.second) {
      const n = team.second.amount / c.team;
      if (team.second.doing === 'store') {
        const s = storing(n);
        part.tasks.push('store');
        part.gives.push(s.gives);
        part.takes.push(s.takes);
        part.draws.push(s.draw);
      } else {
        part.tasks.push('hew');
        part.gives.push(amountOf('beams', n));
        part.takes.push(amountOf('logs', n));
      }
    }
    return part;
  }

  // Fallow: what lies bundled is carried in where the walk to it, home with it and back to the fields fits.
  for (let guard = 0; guard < 100; guard++) {
    const lying = hexes.filter((h) => held(h) > PRODUCED_MIN);
    const to = nearest(c, here, lying);
    if (to === null || !carryIn(to, true)) break;
  }
  if (home.size > 0) {
    part.tasks.push('farm');
    carried();
  }
  secondLine(c, part, here, S - t, toFields);
  return part;
}

/**
 * A season of `harvest` for the farmer's team (the review's F3: a team does not reap and carry as so many
 * farmers alone), played tick by tick as the loop plays it (loops.ts `farmer`), from `start`: every member
 * of the team at a tick, in turn, fetches a load from a field where a full load (CROP_LOAD) lies bundled,
 * or else reaps where crop is left (walking to the nearest such field the walk to which fits the season),
 * or else fetches what lies bundled, a load carried home at the loaded pace; with nothing of that left,
 * goes to store (from home, loads to the ark) if that can be done, otherwise to hew at the building ground. The members
 * reaping at a field, and those storing or hewing at the place together with the members who do that
 * work there all season (`atWork`), are a team as the tick counts it. A fetch is taken from the field when
 * the member sets out for it, so that two never go for one load. Gives the team's totals: what was
 * reaped and what came home from each field, and the second line's work.
 */
function harvest(
  c: Ctx,
  fields: readonly RtField[],
  start: number,
): { readonly reaped: Map<number, number>; readonly home: Map<number, number>; readonly second: { readonly doing: 'store' | 'hew'; readonly amount: number } | null } {
  const map = getMap();
  const hexes = fields.map((f) => f.hex);
  const crop = new Map(fields.map((f) => [f.hex, cropLeft(c.w, f)]));
  const bundled = new Map(fields.map((f) => [f.hex, f.bundled]));
  const reaped = new Map<number, number>();
  const home = new Map<number, number>();
  const add = (tally: Map<number, number>, h: number, x: number) => tally.set(h, (tally.get(h) ?? 0) + x);
  const store = storable(c.w);
  const place = store ? map.home : map.ark;
  const doing = store ? 'store' : 'hew';
  const others = atWork(c.w, c.m, doing);
  const team = Array.from({ length: c.team }, () => ({ here: start, busy: 0, load: 0, from: -1, reaping: false, second: false }));
  let second = 0;
  let seconds = 0;
  // Decision 203: storing is a loop of loads carried to the ark, each one the farmer can lay in before
  // the harvest ends (`storeTrips`); the team is the farmers who have turned to it and the members
  // who store all season.
  let storedByTrips = 0;
  for (let t = 0; t < S; t++) {
    for (const m of team) {
      m.reaping = false;
      if (m.busy > t) continue;
      if (m.load > 0) {
        add(home, m.from, m.load);
        m.load = 0;
      }
      if (m.second) continue;
      const carryFrom = (list: readonly number[]): boolean => {
        const to = list.includes(m.here) ? m.here : nearest(c, m.here, list);
        const there = to === null ? null : walk(c, m.here, to, false);
        const loaded = to === null ? null : walk(c, to, map.home, true);
        if (to === null || there === null || loaded === null) return false;
        const take = Math.min(CROP_LOAD, bundled.get(to) ?? 0);
        bundled.set(to, (bundled.get(to) ?? 0) - take);
        Object.assign(m, { load: take, from: to, here: map.home, busy: t + there + loaded });
        return true;
      };
      if (carryFrom(hexes.filter((h) => (bundled.get(h) ?? 0) >= CROP_LOAD - PRODUCED_MIN))) continue;
      const left = hexes.filter((h) => (crop.get(h) ?? 0) > PRODUCED_MIN);
      if (left.includes(m.here)) {
        m.reaping = true;
        continue;
      }
      const to = nearest(
        c,
        m.here,
        left.filter((h) => (walk(c, m.here, h, false) ?? Infinity) < S - t),
      );
      if (to !== null) {
        Object.assign(m, { here: to, busy: t + (walk(c, m.here, to, false) ?? 0) });
        continue;
      }
      if (carryFrom(hexes.filter((h) => (bundled.get(h) ?? 0) > PRODUCED_MIN))) continue;
      const there = walk(c, m.here, place, false);
      if (there === null) {
        m.second = true;
        m.busy = S;
        continue;
      }
      seconds++;
      if (store) {
        storedByTrips += storeTrips(c, m.here, S - t, perTick(c, 'store', 'store', seconds + others), 0);
        Object.assign(m, { here: place, busy: S, second: true });
        continue;
      }
      Object.assign(m, { here: place, busy: t + there, second: true });
    }
    // The work of the tick: reaping by the team at each field, the second line at its place.
    for (const h of hexes) {
      const k = team.filter((m) => m.reaping && m.here === h).length;
      for (let i = 0; i < k; i++) {
        const x = Math.min(perTick(c, 'reap', 'farm', k), crop.get(h) ?? 0);
        crop.set(h, (crop.get(h) ?? 0) - x);
        add(bundled, h, x);
        add(reaped, h, x);
      }
    }
    const working = team.filter((m) => m.second && m.busy <= t).length;
    if (working > 0 && !store) second += working * perTick(c, 'hew', 'hew', working + others);
  }
  if (store) second = storedByTrips;
  return { reaped, home, second: seconds > 0 && (!store || second > PRODUCED_MIN) ? { doing, amount: second } : null };
}

/**
 * The farmer's line for when the fields need nothing (rules section 5): store (decision 203) if that can be
 * done, otherwise hew at the building ground, from `here` with `left` ticks of the season, for the ticks
 * the walk there and back to the fields (`back`; null in `harvest`, which `fallow` follows) leaves. The
 * team there is the tick's (the review's F3): the farmer's own team, who come to it together, and the
 * members who do that work there all season (`atWork`).
 */
function secondLine(c: Ctx, part: Part, here: number, left: number, back: ((from: number) => number | null) | null): void {
  const map = getMap();
  if (storable(c.w)) {
    // Decision 203: loads carried to the ark, each one the farmer can lay in and still be back at the
    // fields when the next season begins (in `harvest`, before it ends); where none fits, the loop hews.
    const after = back === null ? 0 : back(map.ark);
    const n = after === null ? 0 : storeTrips(c, here, left, perTick(c, 'store', 'store', c.team + atWork(c.w, c.m, 'store')), after);
    if (n > PRODUCED_MIN) {
      const s = storing(n);
      part.tasks.push('store');
      part.gives.push(s.gives);
      part.takes.push(s.takes);
      part.draws.push(s.draw);
      return;
    }
  }
  const there = walk(c, here, map.ark, false);
  const after = back === null ? 0 : back(map.ark);
  if (there === null || after === null || there + after >= left) return;
  const ticks = left - there - after;
  const n = perTick(c, 'hew', 'hew', c.team + atWork(c.w, c.m, 'hew')) * ticks;
  part.tasks.push('hew');
  part.gives.push(amountOf('beams', n));
  part.takes.push(amountOf('logs', n));
}

/** The part of a member's role before the shares (`hauling` comes after), the member as their role takes them up (no errand, no recall, nothing carried). */
function roleOf(w: Working, member: WorkingMember): { readonly c: Ctx; readonly part: Part | null } {
  const m: WorkingMember = { ...member, order: null, recall: null, load: null };
  const c: Ctx = { w, m, factors: { learned: w.base.learned, tools: w.base.tools, unity: w.base.unity }, team: teamOf(w, member), land: straightLand(w, m) };
  switch (m.role as RoleId) {
    case 'feller':
      return { c, part: feller(c) };
    case 'hauler':
      return { c, part: hauler(c) };
    case 'hewer':
      return { c, part: hewing(c) };
    case 'joiner':
      return { c, part: joiner(c) };
    case 'tar_gatherer':
      return { c, part: tarGatherer(c) };
    case 'pitch_worker':
      return { c, part: pitchWorker(c) };
    case 'farmer':
      return { c, part: farmer(c) };
    case 'storekeeper':
      return { c, part: storekeeper(c, member) };
  }
}

/**
 * The shares (F2): for every thing drawn on, where all that the draws want of it is more than there is,
 * each draw gets the part of it in proportion to what it wants; a draw on several things at once gets
 * the least of its parts, one on any of several (`any`) the sum, never more than it wants. So what all the
 * draws on a thing get is never more than there is of it.
 */
function share(draws: readonly Draw[], pools: ReadonlyMap<string, number>): void {
  const wanted = new Map<string, number>();
  for (const d of draws) for (const k of d.keys) wanted.set(k, (wanted.get(k) ?? 0) + d.want);
  for (const d of draws) {
    if (d.want <= 0) continue;
    const parts = d.keys.map((k) => {
      const there = Math.max(0, pools.get(k) ?? 0);
      const all = wanted.get(k) ?? 0;
      return all <= there ? d.want : (there * d.want) / all;
    });
    d.got = Math.min(d.want, d.any ? parts.reduce((a, b) => a + b, 0) : Math.min(...parts));
    const short = d.want - d.got;
    if (short <= 0) continue;
    for (const { amt, per } of d.on) {
      amt.amount = Math.max(0, amt.amount - short * per);
      amt.low = Math.min(amt.low, amt.amount);
      amt.high = Math.min(amt.high, amt.amount);
    }
  }
}

/** What there is of each finite thing the work of a season draws on (but the piles), as it stands. */
function poolsOf(w: Working): Map<string, number> {
  const pools = new Map<string, number>();
  const room = storeRoom(w.stock);
  const prices = smithPrices(w)
    .flat()
    .reduce((a, b) => a + b, 0);
  // Decision 203: food on its way from the larder to the stores is counted as if it were still in the
  // larder (the outlook takes members up as their role does, with nothing carried: `roleOf`), so that what
  // a storekeeper is told does not change as a load is taken up and carried.
  pools.set(KEY.larder, Math.max(0, room.larder + foodOnTheWay(w.members) - prices));
  pools.set(KEY.stores, Math.max(0, room.stores));
  pools.set(KEY.stage, stageRoom(w, currentOf(w.base)));
  const harvest = seasonOfTick(w.base.tick) === 'harvest';
  for (const f of w.fields) {
    pools.set(KEY.sow(f.hex), Math.max(0, fieldRoom(f, 'sow')));
    pools.set(KEY.tend(f.hex), Math.max(0, fieldRoom(f, 'tend')));
    pools.set(KEY.crop(f.hex), cropLeft(w, f));
    pools.set(KEY.food(f.hex), f.bundled + (harvest ? cropLeft(w, f) : 0));
  }
  w.timber.forEach((logs, h) => {
    if (logs > 0) pools.set(KEY.timber(h), logs);
  });
  return pools;
}

/** The outlook of every member's role in the working copy of a seen state, in the household's order, with the shares of what several draw on (F2). */
export function householdOutlook(w: Working): (RtRoleOutlook | null)[] {
  const roles = w.members.map((m) => (m.role === null ? null : roleOf(w, m)));
  share(
    roles.flatMap((r) => r?.part?.draws ?? []),
    poolsOf(w),
  );
  // The piles: what each holds, and what members are told fell or gather onto it in the season.
  const piles = new Map<string, number>();
  for (const p of w.piles) {
    for (const cargo of ['logs', 'raw_tar'] as const) {
      const held = pileAmount(w.piles, p.hex, cargo);
      if (held > PRODUCED_MIN) piles.set(KEY.pile(cargo, p.hex), held);
    }
  }
  // What members are told goes onto each pile in the season, and when.
  const added = new Map<string, { amount: number; from: number; to: number }[]>();
  const onto = (into: Inflow, amount: number) => added.set(into.key, [...(added.get(into.key) ?? []), { amount, from: into.from, to: into.to }]);
  for (const r of roles) {
    for (const d of r?.part?.draws ?? []) if (d.into) onto(d.into, d.got);
    for (const a of r?.part?.adds ?? []) onto(a, a.amount);
  }
  // A pile that is added to in the season is fetched from a full load at a time while it is added to
  // (`haulStep`; a hauler with nothing to fetch waits at home), and a load must be fetched in time to
  // reach the site by the season's end: of what is added, only what lies there by the time a member
  // must set out for it counts (from home or from the site, the longer walk there and the walk back
  // loaded, the longest of the members here), and only whole loads of it while it is still added to (a
  // load the largest a member here carries).
  const haulers = roles.filter((r) => r?.part?.haul).map((r) => r?.c as Ctx);
  const load = Math.max(0, ...haulers.map((c) => loadSize(c.factors, c.m.practice)));
  const map = getMap();
  for (const [key, flows] of added) {
    const hex = Number(key.split(':')[2]);
    const trips = haulers.map((c) => {
      const back = walk(c, hex, map.ark, true);
      const there = Math.max(walk(c, map.home, hex, false) ?? Infinity, walk(c, map.ark, hex, false) ?? Infinity);
      return back === null ? 0 : there + back;
    });
    const by = S - Math.max(0, ...trips);
    const part = (f: { from: number; to: number }): number => (f.to <= f.from ? (by >= f.to ? 1 : 0) : Math.min(1, Math.max(0, (by - f.from) / (f.to - f.from))));
    const lies = (piles.get(key) ?? 0) + flows.reduce((sum, f) => sum + f.amount * part(f), 0);
    const still = flows.some((f) => f.to > by);
    piles.set(key, still && load > 0 ? Math.floor(lies / load + PRODUCED_MIN) * load : lies);
  }
  const hauls = roles.map((r) => (r?.part?.haul ? hauling(r.c, r.part.haul.within, piles) : null));
  share(
    hauls.flatMap((h) => h?.draws ?? []),
    piles,
  );
  return w.members.map((m, k) => {
    if (m.role === null) return null;
    let part = roles[k]?.part ?? null;
    if (part?.haul) {
      const haul = hauls[k] ?? null;
      // Nothing to fetch, and nobody adding to a pile within reach: the loop finds no work.
      part = haul && (haul.draws[0]?.got ?? 0) > PRODUCED_MIN ? haul : null;
    }
    const plain = (a: Amt): RtOutlookAmount => ({ resource: a.resource, amount: a.amount, low: a.low, high: a.high, hex: a.hex, stage: a.stage });
    return { role: m.role, tasks: part?.tasks ?? [], gives: (part?.gives ?? []).map(plain), takes: (part?.takes ?? []).map(plain) };
  });
}

/**
 * Step 22c: what `role` with `zone` would bring `member` in a season at the present pace, before it is
 * given: the answer the view gives (`RtViewMember.brings`) once `set_role` has given it, with the
 * player's yes where the zone lies in a threatened region (`checkRole` says when it is asked), and with
 * the others as they stand, sharing with the member as the view would. Refused as `checkRole` refuses.
 * Pure; reads only what the view shows (seen.ts).
 */
export function outlook(input: RtState, id: MemberId, role: RoleId | null, zone: Point | null): RtOutlookResult {
  const state = owned(input);
  const found = roleFinding(state, id, role, zone);
  if (!found.ok) return deepFreeze({ ok: false, reason: found.reason });
  if (role === null) return deepFreeze({ ok: true, outlook: null });
  const w = working(seenState(state));
  const k = MEMBERS.includes(id) ? w.members.findIndex((x) => x.id === id) : -1;
  const m = w.members[k];
  if (!m) return deepFreeze({ ok: false, reason: 'invalid_value' });
  // As `set_role` leaves them: a load of logs or raw tar laid on a pile where they stand when the task
  // changes, no errand and no recall, the yes for the zone's threatened regions.
  if (m.role !== role) layDown(w, m);
  w.members[k] = { ...m, role, zone: found.zone, consent: [...found.threat], order: null, recall: null, load: null };
  return deepFreeze({ ok: true, outlook: householdOutlook(w)[k] ?? null });
}
