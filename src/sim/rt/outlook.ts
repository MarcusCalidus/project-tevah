import { SOWN_MAX, STORES_TARGET } from '../data/food.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { CROP_LOAD, FELL_MIN_LOGS, SEASON_TICKS, STORE_RESERVE } from '../data/rt.ts';
import { FIELD_CARE_FACTOR } from '../data/skills.ts';
import type { Cargo, MemberId, OutlookResource, RoleId, RoleRefusal, StageId, TaskId } from '../ids.ts';
import { MEMBERS } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze, owned } from '../world.ts';
import { roleFinding } from './act.ts';
import { fieldAt, layDown, pileAmount, working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import type { Point } from './geometry.ts';
import { loadSize, workPerTick, yieldOf } from './labour.ts';
import type { WorkFactors } from './labour.ts';
import { cargoOrder, coatBlocked, cropLeft, joinBlocked, nearestWithTicks, storeAllowed, storeBlocked, straightLand, straightTicks } from './loops.ts';
import type { WorkDoing } from './loops.ts';
import { wayBetween } from './network.ts';
import { seenState } from './seen.ts';
import { currentOf, factsOf } from './stages.ts';
import { seasonOfTick } from './time.ts';
import type { RtState } from './types.ts';
import { networkFor, openFor, ticksAlong } from './walk.ts';
import { hexOfMember, knownZoneLand, zoneKindOf } from './zones.ts';

/*
 * Rules section 17 (step 22c): what a member's role brings in a season at the present pace, which is
 * also where unity's work factor shows, as an effect and never as a number of its own.
 *
 * It is worked out from what the player sees (seen.ts) with the engine's own arithmetic: the work of a
 * tick is `workPerTick` and `yieldOf` (labour.ts), a load `loadSize`, a walk the ticks `ticksAlong` and
 * the line across a zone (`straightTicks`) give it, and the next piece of a zone the loop's own choice
 * (`nearestWithTicks`). The factors are the member's as they are now: the practice level, the team,
 * unity's word, the skills learned and the words of the tools; each word stands for the lowest value of
 * its band, which gives the same factor as any other value in it.
 *
 * Members of one team (`teamOf`) work the same zone side by side, so each is counted with an equal share
 * of what the zone holds (the standing timber, the fields' room, the crop and what lies bundled).
 *
 * A season here is SEASON_TICKS ticks of the role's own loop with nothing else in the way: the walks of
 * the loop are in it (a feller's from piece to piece of the zone, a hauler's round trip between the pile
 * and the site, a farmer's between the fields and home, and to the building ground and back when the
 * fields need nothing); waiting for others is not (no logs to hew, no pile to fetch from, no beams to
 * join), nor the walk out to the zone when the role is given, nor the family's coming home, an errand, a
 * recall or a talk: the view says why a member waits. What a season brings is limited only by what the
 * zone holds as it stands (standing timber, the fields' room, the crop) and by the stores' target.
 */

const S = SEASON_TICKS;

/** One amount a season of the role gives or takes. Plain data: every field is present, `null` where it does not apply. */
export interface RtOutlookAmount {
  readonly resource: OutlookResource;
  /** What a season gives or takes at the present pace; for a hauler the mean of the seasons (see `low` and `high`). */
  readonly amount: number;
  /**
   * The least and the most one season gives or takes at this pace. Equal to `amount` except for a
   * hauler, whose loads come in whole: a season brings in the loads whose round trips end in it.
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
   * to (a joiner who hews while nothing can be joined, a pitch worker who boils, a farmer who hews or
   * stores when the fields need nothing). Empty when the role finds no work it could do (its zone holds
   * none, as it stands, or none of it is open to the member).
   */
  readonly tasks: readonly TaskId[];
  readonly gives: readonly RtOutlookAmount[];
  readonly takes: readonly RtOutlookAmount[];
}

/** The answer of `outlook`: the outlook (null: no role, the member stays at home), or the reason the role or zone is refused (as `checkRole`). */
export type RtOutlookResult = { readonly ok: true; readonly outlook: RtRoleOutlook | null } | { readonly ok: false; readonly reason: RoleRefusal };

/** What one part of a season gives and takes, while it is worked out. */
interface Part {
  tasks: TaskId[];
  gives: RtOutlookAmount[];
  takes: RtOutlookAmount[];
}

const amountOf = (resource: OutlookResource, amount: number, hex: number | null = null, stage: StageId | null = null, low = amount, high = amount): RtOutlookAmount => ({
  resource,
  amount,
  low,
  high,
  hex,
  stage,
});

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

/**
 * The team a member works in at the role's own work: the members whose role and zone are the same as
 * theirs (both without a zone for the roles at the building ground and at home), who are not set aside
 * by an errand under way or a recall, and the member. It is what the view shows of who works with whom;
 * the tick counts the team of the moment (members.ts), which is this one while they are all at work.
 */
function teamOf(w: Working, m: WorkingMember): number {
  const same = (a: Point | null, b: Point | null) => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);
  let n = 1;
  for (const o of w.members) {
    if (o.id === m.id || o.role !== m.role || !same(o.zone, m.zone) || o.recall !== null) continue;
    if (o.order !== null && o.order.stage !== 'waiting') continue;
    n++;
  }
  return n;
}

/** A role at one place with no walk in its loop: a season of SEASON_TICKS ticks of `doing`. */
function atPlace(c: Ctx, doing: WorkDoing, task: TaskId, gives: (n: number) => RtOutlookAmount[], takes: (n: number) => RtOutlookAmount[]): Part {
  const n = perTick(c, doing, task) * S;
  return { tasks: [task], gives: gives(n), takes: takes(n) };
}

/** `hewer`, and a joiner who hews: beams from logs at the site. */
const hewing = (c: Ctx): Part => atPlace(c, 'hew', 'hew', (n) => [amountOf('beams', n)], (n) => [amountOf('logs', n)]);

/** `joiner`: beams into the current stage while it can be joined (beams at hand or not: waiting for them is not counted); otherwise hewing (rules section 5). */
function joiner(c: Ctx): Part {
  const blocked = joinBlocked(c.w);
  const stage = currentOf(c.w.base);
  if ((blocked !== null && blocked !== 'no_beams') || stage === null) return hewing(c);
  return building(c, 'join', stage, 'beams');
}

/**
 * Building into the current stage (`join`, `coat`): a season's work, but never more than is left of the
 * stage (each member of the team a share of it, as members.ts's `room` caps a tick): the work ends there,
 * which is not waiting. What comes after the stage is not counted.
 */
function building(c: Ctx, doing: 'join' | 'coat', stage: StageId, material: 'beams' | 'pitch'): Part {
  const amount = factsOf(c.w.base.design).amount[stage] ?? null;
  const left = amount === null ? 0 : Math.max(0, amount - c.w.built[stage]) / c.team;
  const n = Math.min(perTick(c, doing, doing) * S, left);
  return { tasks: [doing], gives: [amountOf('stage', n, null, stage)], takes: [amountOf(material, n)] };
}

/**
 * What storing may move in a season (members.ts's `store`): never more than the larder holds beyond the
 * reserve kept for the meal and the smith (STORE_RESERVE), nor than the stores lack of their target; a
 * team of storekeepers shares both.
 */
function storable(c: Ctx, n: number, team: number): number {
  const beyond = Math.max(0, c.w.stock.larder - STORE_RESERVE) / team;
  const room = Math.max(0, STORES_TARGET - c.w.stock.stores) / team;
  return Math.min(n, beyond, room);
}

/** `pitch_worker`: pitch onto the coating while it can be coated; otherwise boiling raw tar into pitch. */
function pitchWorker(c: Ctx): Part {
  const blocked = coatBlocked(c.w);
  const stage = currentOf(c.w.base);
  if ((blocked !== null && blocked !== 'no_pitch') || stage === null) return atPlace(c, 'boil_tar', 'boil_tar', (n) => [amountOf('pitch', n)], (n) => [amountOf('raw_tar', n)]);
  return building(c, 'coat', stage, 'pitch');
}

/** `storekeeper`: food from the larder into the ark's stores, as much as the larder holds beyond its reserve and the stores lack of their target (`storable`). */
function storekeeper(c: Ctx): Part {
  const n = storable(c, perTick(c, 'store', 'store') * S, c.team);
  return { tasks: ['store'], gives: [amountOf('stores', n)], takes: [amountOf('larder', n)] };
}

/** `tar_gatherer`: raw tar on a pile at the pit of the zone the member stands at, or else the nearest from where they are; a pit does not run out, and the loop has no walk. */
function tarGatherer(c: Ctx): Part | null {
  const land = landOf(c);
  const at = hexOfMember(c.m);
  const pit = land ? (land.includes(at) ? at : nearest(c, at, land)) : null;
  if (pit === null) return null;
  const n = perTick(c, 'gather_tar', 'gather_tar') * S;
  return { tasks: ['gather_tar'], gives: [amountOf('pile_raw_tar', n, pit)], takes: [] };
}

/**
 * `feller`: from the piece of the zone the member fells now, or else the one the loop goes to first from
 * where they stand (the nearest holding FELL_MIN_LOGS, or else the nearest with any timber; the walk there
 * is not counted), each piece felled bare and then the walk to the next by the same choice, for a
 * season's ticks, within the timber the zone holds as it stands. When the zone is bare the loop hauls
 * from its piles; that line is not counted.
 */
function feller(c: Ctx): Part | null {
  const land = landOf(c);
  if (!land) return null;
  // The team fells the same pieces side by side: each member's share of the standing timber.
  const standing = new Map(land.map((h) => [h, (c.w.timber[h] ?? 0) / c.team]));
  const logs = (h: number): number => standing.get(h) ?? 0;
  const next = (from: number): number | null => {
    const left = [...standing.keys()].filter((h) => logs(h) > PRODUCED_MIN);
    return nearest(c, from, left.filter((h) => logs(h) >= FELL_MIN_LOGS - PRODUCED_MIN)) ?? nearest(c, from, left);
  };
  const fell = perTick(c, 'fell', 'fell');
  // The piece the member fells now, or the first the loop goes to from where they are.
  const at = hexOfMember(c.m);
  let here = logs(at) > PRODUCED_MIN ? at : next(at);
  if (here === null || fell <= 0) return null;
  const pieces: number[] = [];
  let t = 0;
  let felled = 0;
  while (here !== null && t < S) {
    pieces.push(here);
    const piece = logs(here);
    if (t + piece / fell >= S) {
      felled += (S - t) * fell;
      break;
    }
    felled += piece;
    t += Math.ceil(piece / fell);
    standing.set(here, 0);
    const to = next(here);
    const ticks = to === null ? null : walk(c, here, to, false);
    if (to === null || ticks === null) break;
    t += ticks;
    here = to;
  }
  const hex = pieces.length === 1 ? (pieces[0] ?? null) : null;
  return { tasks: ['fell'], gives: [amountOf('pile_logs', felled, hex)], takes: [amountOf('timber', felled, hex)] };
}

/**
 * `hauler`: round trips between the site and one pile, each bringing a full load (`loadSize`): to the
 * pile unloaded, back loaded. The pile is the one the hauler's rule takes from the site (rules section
 * 5): the first cargo of `cargoOrder` that has a pile the hauler can reach (in the zone, if one is set),
 * and of its piles the one that gives the most for the walk, a pile that holds a full load before one
 * that does not. With no pile, the zone's own land the rule could fetch from (a wood, or a tar pit once
 * `tar_boiling` is learned) nearest the site, where the piles will lie. Whole loads come in: a season
 * brings in the loads of the round trips that end in it, so `low` and `high` are the loads of the
 * fewest and the most trips that can end in a season.
 */
function hauler(c: Ctx): Part | null {
  const map = getMap();
  const site = map.ark;
  const w = c.w;
  let within: readonly number[] | null = null;
  if (c.m.zone !== null) {
    within = landOf(c);
    if (within === null) return null;
  }
  const load = loadSize(c.factors, c.m.practice);
  const trip = (hex: number): number | null => {
    const there = walk(c, site, hex, false);
    const back = there === null ? null : walk(c, hex, site, true);
    return there === null || back === null ? null : there + back;
  };
  const cargos = cargoOrder(w);
  let found: { hex: number; cargo: Cargo; time: number } | null = null;
  for (const cargo of cargos) {
    let best: { hex: number; amount: number; full: boolean; time: number } | null = null;
    for (const p of w.piles) {
      if (within && !within.includes(p.hex)) continue;
      const held = pileAmount(w.piles, p.hex, cargo);
      if (held <= PRODUCED_MIN) continue;
      const time = trip(p.hex);
      if (time === null || time <= 0) continue;
      const amount = Math.min(held, load);
      const full = held >= load - PRODUCED_MIN;
      // A full load first; then the most for the walk (amount ÷ time, multiplied out), on equal value the lower hex.
      if (!best || (full && !best.full) || (full === best.full && amount * best.time > best.amount * time)) best = { hex: p.hex, amount, full, time };
    }
    if (best) {
      found = { hex: best.hex, cargo, time: best.time };
      break;
    }
  }
  if (!found && within) {
    for (const cargo of cargos) {
      const terrain = cargo === 'logs' ? 'forest' : 'tarpit';
      let best: { hex: number; time: number } | null = null;
      for (const h of within) {
        if (map.hexes[h]?.terrain !== terrain) continue;
        const time = trip(h);
        if (time !== null && time > 0 && (!best || time < best.time)) best = { hex: h, time };
      }
      if (best) {
        found = { hex: best.hex, cargo, time: best.time };
        break;
      }
    }
  }
  if (!found) return null;
  const trips = S / found.time;
  const carried = found.cargo === 'logs' ? 'logs' : 'raw_tar';
  const pile = found.cargo === 'logs' ? 'pile_logs' : 'pile_raw_tar';
  const low = Math.floor(trips) * load;
  const high = Math.ceil(trips) * load;
  return { tasks: ['haul'], gives: [amountOf(carried, trips * load, null, null, low, high)], takes: [amountOf(pile, trips * load, found.hex, null, low, high)] };
}

/**
 * `farmer` (rules sections 5 and 8): the work of the season that is running, for a whole season, on the
 * zone's fields as they stand. The farmer begins it at the field they stand at, or else the zone's field
 * nearest from where they stand (the walk there is not counted; step 22: farmers are back at the fields
 * when a season begins), and in `fallow` where they stand. Members of a team carry loads in turn: each
 * is counted with a share of each load and of the walks that carry it.
 * - `sowing`, `growing`: sows (up to SOWN_MAX a field) or tends (up to what is sown), field after field,
 *   each the nearest that still needs it; it gives `sown` or `tended` and the crop they add.
 * - `harvest`: reaps the nearest field that still has crop until a load lies bundled, carries it home,
 *   comes back; at the end carries in what is left; it takes `crop` and gives the food home (`larder`).
 * - `fallow`: carries in what lies bundled.
 * - When the fields need nothing: stores at home if that can be done, otherwise hews at the building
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
  const part: Part = { tasks: [], gives: [], takes: [] };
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

  if (season === 'sowing' || season === 'growing') {
    const room = new Map(fields.map((f) => [f.hex, (season === 'sowing' ? Math.max(0, SOWN_MAX - f.sown) : Math.max(0, f.sown - f.tended)) / c.team]));
    const work = perTick(c, season === 'sowing' ? 'sow' : 'tend', 'farm');
    let added = 0;
    let crop = 0;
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
      const done = t + need / work >= S ? (S - t) * work : need;
      added += done;
      crop += done * fertility(here) * care;
      room.set(here, need - done);
      t = done < need ? S : t + Math.ceil(need / work);
    }
    part.tasks.push('farm');
    part.gives.push(amountOf(season === 'sowing' ? 'sown' : 'tended', added), amountOf('crop', crop));
    secondLine(c, part, here, S - t, toFields);
    return part;
  }

  const bundled = new Map(fields.map((f) => [f.hex, f.bundled / c.team]));
  const held = (h: number): number => bundled.get(h) ?? 0;
  // A team carries a load in turn: each member's share of a load, and of the walks that carry it.
  const loadShare = CROP_LOAD / c.team;
  let home = 0;
  let reaped = 0;
  /** Fetches a crop load from `field` and carries it home; false where that does not fit the season. */
  const carryIn = (field: number, back: boolean): boolean => {
    const there = walk(c, here, field, false);
    const loaded = walk(c, field, map.home, true);
    const after = back ? (toFields(map.home) ?? Infinity) : 0;
    if (there === null || loaded === null || t + there + loaded + after >= S) return false;
    const load = Math.min(loadShare, held(field));
    bundled.set(field, held(field) - load);
    home += load;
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
  if (season === 'harvest') {
    const crop = new Map(fields.map((f) => [f.hex, cropLeft(c.w, f) / c.team]));
    const left = (h: number): number => crop.get(h) ?? 0;
    const reap = perTick(c, 'reap', 'farm');
    for (let guard = 0; t < S && guard < 1000; guard++) {
      const full = hexes.filter((h) => held(h) >= loadShare - PRODUCED_MIN);
      if (full.length > 0) {
        const to = full.includes(here) ? here : nearest(c, here, full);
        if (to === null || !carryIn(to, false)) break;
        continue;
      }
      const needing = hexes.filter((h) => left(h) > PRODUCED_MIN);
      if (needing.length > 0 && reap > 0) {
        if (!needing.includes(here)) {
          const to = nearest(
            c,
            here,
            needing.filter((h) => (walk(c, here, h, false) ?? Infinity) < S - t),
          );
          if (to === null) break;
          t += walk(c, here, to, false) ?? 0;
          here = to;
          continue;
        }
        const need = Math.min(left(here), Math.max(0, loadShare - held(here)));
        const done = t + need / reap >= S ? (S - t) * reap : need;
        crop.set(here, left(here) - done);
        bundled.set(here, held(here) + done);
        reaped += done;
        if (done < need) break;
        t += Math.ceil(need / reap);
        continue;
      }
      const lying = hexes.filter((h) => held(h) > PRODUCED_MIN);
      const to = nearest(c, here, lying);
      if (to === null || !carryIn(to, false)) break;
    }
    part.tasks.push('farm');
    part.takes.push(amountOf('crop', reaped));
    part.gives.push(amountOf('larder', home));
    if (hexes.every((h) => left(h) <= PRODUCED_MIN && held(h) <= PRODUCED_MIN)) secondLine(c, part, here, S - t, null);
    return part;
  }

  // Fallow: what lies bundled is carried in where the walk to it, home with it and back to the fields fits.
  for (let guard = 0; guard < 100; guard++) {
    const lying = hexes.filter((h) => held(h) > PRODUCED_MIN);
    const to = nearest(c, here, lying);
    if (to === null || !carryIn(to, true)) break;
  }
  if (home > 0) {
    part.tasks.push('farm');
    part.gives.push(amountOf('larder', home));
  }
  secondLine(c, part, here, S - t, toFields);
  return part;
}

/**
 * The farmer's line for when the fields need nothing (rules section 5): store at home if that can be
 * done, otherwise hew at the building ground, from `here` with `left` ticks of the season, for the ticks
 * the walk there and back to the fields (`back`; null in `harvest`, which `fallow` follows) leaves.
 */
function secondLine(c: Ctx, part: Part, here: number, left: number, back: ((from: number) => number | null) | null): void {
  const map = getMap();
  const store = storeAllowed(c.w) && storeBlocked(c.w) === null;
  const place = store ? map.home : map.ark;
  const there = walk(c, here, place, false);
  const after = back === null ? 0 : back(place);
  if (there === null || after === null || there + after >= left) return;
  const ticks = left - there - after;
  if (store) {
    const n = storable(c, perTick(c, 'store', 'store', 1) * ticks, 1);
    part.tasks.push('store');
    part.gives.push(amountOf('stores', n));
    part.takes.push(amountOf('larder', n));
  } else {
    const n = perTick(c, 'hew', 'hew', 1) * ticks;
    part.tasks.push('hew');
    part.gives.push(amountOf('beams', n));
    part.takes.push(amountOf('logs', n));
  }
}

/** The outlook of a member's role in the working copy of a seen state, the member as their role takes them up (no errand, no recall, nothing carried). */
export function roleOutlookOf(w: Working, member: WorkingMember): RtRoleOutlook | null {
  if (member.role === null) return null;
  const m: WorkingMember = { ...member, order: null, recall: null, load: null };
  const c: Ctx = { w, m, factors: { learned: w.base.learned, tools: w.base.tools, unity: w.base.unity }, team: teamOf(w, m), land: straightLand(w, m) };
  const role = m.role as RoleId;
  let part: Part | null;
  switch (role) {
    case 'feller':
      part = feller(c);
      break;
    case 'hauler':
      part = hauler(c);
      break;
    case 'hewer':
      part = hewing(c);
      break;
    case 'joiner':
      part = joiner(c);
      break;
    case 'tar_gatherer':
      part = tarGatherer(c);
      break;
    case 'pitch_worker':
      part = pitchWorker(c);
      break;
    case 'farmer':
      part = farmer(c);
      break;
    case 'storekeeper':
      part = storekeeper(c);
      break;
  }
  return { role, tasks: part?.tasks ?? [], gives: part?.gives ?? [], takes: part?.takes ?? [] };
}

/**
 * Step 22c: what `role` with `zone` would bring `member` in a season at the present pace, before it is
 * given: the answer the view gives (`RtViewMember.brings`) once `set_role` has given it, with the
 * player's yes where the zone lies in a threatened region (`checkRole` says when it is asked). Refused
 * as `checkRole` refuses. Pure; reads only what the view shows (seen.ts).
 */
export function outlook(input: RtState, id: MemberId, role: RoleId | null, zone: Point | null): RtOutlookResult {
  const state = owned(input);
  const found = roleFinding(state, id, role, zone);
  if (!found.ok) return deepFreeze({ ok: false, reason: found.reason });
  if (role === null) return deepFreeze({ ok: true, outlook: null });
  const w = working(seenState(state));
  const m = MEMBERS.includes(id) ? w.members.find((x) => x.id === id) : undefined;
  if (!m) return deepFreeze({ ok: false, reason: 'invalid_value' });
  // As `set_role` leaves them: a load of logs or raw tar laid on a pile where they stand when the task changes, the yes for the zone's threatened regions.
  if (m.role !== role) layDown(w, m);
  return deepFreeze({ ok: true, outlook: roleOutlookOf(w, { ...m, role, zone: found.zone, consent: [...found.threat] }) });
}
