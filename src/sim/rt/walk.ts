import { HEX_MM, SIGHT_MM } from '../data/rt.ts';
import { axialQ, axialR, HEX_COUNT } from '../hex.ts';
import { momentLeft, paceMm, stateAt } from './clock.ts';
import type { RegionId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { markExplored, networkOf } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { escape, holds, holdsOnLine } from './escape.ts';
import type { Escape } from './escape.ts';
import { wayBetween } from './network.ts';
import type { Network } from './network.ts';
import type { RtMember, RtWhere } from './types.ts';
import { lineAhead, lineHexAt, lineLength, nextCrossing, offLength } from './line.ts';
import { hexOfMember, stretchLength } from './zones.ts';

/*
 * Rules sections 2 and 3: walking along the network of ways, exploring on the way. A member's place on
 * a way is the stretch and the whole millimetres gone along it; every step is whole millimetres, so a
 * walk comes out the same on every machine (rules section 16).
 */

/**
 * Whole millimetres walked in one tick on a stretch into `hex`, at its terrain's pace and, with a load,
 * the loaded pace; hurrying after a recall (step 21), HURRY_PACE on top of the land's pace.
 */
const speeds = new Map<string, number>();
export function speedInto(hex: number, loaded: boolean, hurry = false): number {
  const terrain = getMap().hexes[hex]?.terrain ?? 'water';
  const key = `${terrain}:${loaded ? 1 : 0}:${hurry ? 1 : 0}`;
  let speed = speeds.get(key);
  if (speed === undefined) {
    const pace = paceMm(terrain, loaded, hurry);
    if (pace === null) throw new Error('walk_into_water');
    speed = pace;
    speeds.set(key, speed);
  }
  return speed;
}

/**
 * Rules section 2: the hexes in sight from a hex's centre: those whose centre lies within SIGHT_MM of
 * it. Measured on the hex lattice itself (two centres `dq`, `dr` apart in axial steps lie
 * HEX_MM × √(dq² + dq·dr + dr²) apart), so that the rounding of the centres to whole millimetres
 * cannot leave out a hex that lies exactly at the edge in one direction and not in another.
 */
let sight: readonly (readonly number[])[] | null = null;
export function sightFrom(hex: number): readonly number[] {
  if (!sight) {
    const reach = SIGHT_MM * SIGHT_MM;
    const out: number[][] = [];
    for (let a = 0; a < HEX_COUNT; a++) {
      const list: number[] = [];
      for (let b = 0; b < HEX_COUNT; b++) {
        const dq = axialQ(b) - axialQ(a);
        const dr = axialR(b) - axialR(a);
        if (HEX_MM * HEX_MM * (dq * dq + dq * dr + dr * dr) <= reach) list.push(b);
      }
      out.push(list);
    }
    sight = out;
  }
  return sight[hex] ?? [];
}

/** Rules section 2: a member who reaches a hex's centre explores the land in sight of it. */
export function exploreFrom(w: Working, hex: number): void {
  for (const h of sightFrom(hex)) markExplored(w, h);
}

/**
 * Rules sections 3 and 5: the `threatened` regions opened for a member: their own region (the one of
 * the hex they are in) while it is threatened, so that they can come out, and every threatened region
 * the player sent them into after being asked (step 21): with the role or zone (`consent`), and with
 * the order while it is under way (its own `consent`; not while it waits and the member works the
 * role: the lead's decision of 2026-12-08). In the order of the regions' ids.
 */
export function openFor(w: Pick<Working, 'status'>, m: Pick<RtMember, 'where' | 'consent' | 'order'>): RegionId[] {
  const out: RegionId[] = [];
  const own = getMap().hexes[hexOfMember(m)]?.region;
  if (own !== undefined && w.status[own] === 'threatened') out.push(own);
  const order = m.order !== null && m.order.stage !== 'waiting' ? m.order.consent : [];
  for (const r of [...m.consent, ...order]) if (w.status[r] === 'threatened' && !out.includes(r)) out.push(r);
  return out.sort();
}

/**
 * Step 21: every `threatened` region the player has said yes to for a member, with the role or zone and
 * with the order (also one that waits), in the order of the regions' ids. The member is in danger from
 * each of them (danger.ts); the view shows them.
 */
export function consentOf(m: Pick<RtMember, 'consent' | 'order'>): RegionId[] {
  const out = new Set<RegionId>(m.consent);
  for (const r of m.order?.consent ?? []) out.add(r);
  return [...out].sort();
}

/**
 * Step 21: a member as their order sees them once it is under way, with its yes in effect: for the
 * ways of an order that waits (errands.ts, danger.ts). A copy; the member is not changed.
 */
export function asBegun<T extends Pick<RtMember, 'order'>>(m: T): T {
  return m.order !== null && m.order.stage === 'waiting' ? { ...m, order: { ...m.order, stage: 'going' } } : m;
}

/** Step 21: a member as a new order for them is checked: without the order they have (a new one replaces it, and its yes with it). A copy. */
export function withoutOrder<T extends Pick<RtMember, 'order'>>(m: T): T {
  return m.order === null ? m : { ...m, order: null };
}

/**
 * Step 21: a member as a new role or zone for them is checked (act.ts `findRole`): without the yes they
 * have and without their order (a role or zone given ends the order, and the yes covered what it was
 * given with: the review of step 21, second pass). A copy.
 */
export function withoutYes<T extends Pick<RtMember, 'consent' | 'order'>>(m: T): T {
  return m.consent.length === 0 && m.order === null ? m : { ...m, consent: [], order: null };
}

/** Rules sections 3 and 5: the network of ways a member uses from where they stand. */
export function networkFor(w: Working, m: WorkingMember): Network {
  return networkOf(w, openFor(w, m));
}

/**
 * Whether the land of a hex is closed to a member: an `unsafe` region, or a `threatened` one not opened
 * for them. To a recalled member only `unsafe` land is closed: their way out may cross threatened land
 * in time (escape.ts, the lead's decision of 2026-12-08).
 */
export function closedFor(w: Working, m: WorkingMember, hex: number): boolean {
  const region = getMap().hexes[hex]?.region;
  if (region === undefined) return true;
  const status = w.status[region];
  if (status === 'unsafe') return true;
  return status === 'threatened' && m.recall === null && !openFor(w, m).includes(region);
}

/**
 * Rules section 11, "Cut off": whether a member cannot come home without crossing land that is
 * `threatened` (and not opened for them) or `unsafe`: no way of their network reaches where they are;
 * on a way, neither end of the stretch (a member turns round where the stretch ahead is closed). A
 * recalled member is cut off when their way out does not lead home (escape.ts): they wait in safe land,
 * or where they are. The one test for every walk that has no way home (priority.ts, routine.ts).
 */
export function cutOff(w: Working, m: WorkingMember): boolean {
  if (m.recall !== null) return !(escape(w, m)?.home ?? false);
  const net = networkFor(w, m);
  if (m.where.kind === 'place') return (net.cost[m.where.hex] as number) < 0;
  if (m.where.kind === 'line') {
    // Decision 193: on a line, an end is reached when the part of the line to it is open to them.
    const { from, to, mm } = m.where;
    const on = (net.cost[to] as number) >= 0 && !lineClosed(w, m, from, to, mm);
    const back = (net.cost[from] as number) >= 0 && !lineClosed(w, m, to, from, lineLength(from, to) - mm);
    return !on && !back;
  }
  // Step 22e: on the walk off a line to the middle of the land under it, that land is where they are.
  if (m.where.kind === 'off_line') return (net.cost[hexOfMember(m)] as number) < 0;
  return (net.cost[m.where.to] as number) < 0 && (net.cost[m.where.from] as number) < 0;
}

/**
 * Decision 193: whether the part of a line ahead of the point `mm` along it, from the next hex it
 * enters down to `to`, crosses land closed to the member (`closedFor`); on a way's stretch the end ahead.
 */
export function lineClosed(w: Working, m: WorkingMember, from: number, to: number, mm: number): boolean {
  return lineAhead(from, to, mm)
    .slice(1)
    .some((h) => closedFor(w, m, h));
}

/** The point of a line or a way's stretch walked the other way: the same point, from `to` towards `from`. */
function turned(where: Extract<RtMember['where'], { kind: 'way' | 'line' }>): Extract<RtMember['where'], { kind: 'way' | 'line' }> {
  return { kind: where.kind, from: where.to, to: where.from, mm: stretchLength(where.from, where.to) - where.mm };
}

/** Whether the end ahead of a member on a way or a line is closed to them: the stretch's end, or any hex of the line ahead. */
function closedAhead(w: Working, m: WorkingMember, where: Extract<RtMember['where'], { kind: 'way' | 'line' }>): boolean {
  return where.kind === 'line' ? lineClosed(w, m, where.from, where.to, where.mm) : closedFor(w, m, where.to);
}

/**
 * Decision 193: a walk along a line from the point `mm` along it to its end `to`, as `walkTick` walks
 * it: each tick at the pace of the hex the point is in at the tick's start (with a load, the loaded
 * pace; recalled, the hurrying pace on top). The ticks it takes (the end is reached in the last), and
 * what is left of that last tick's millimetres with the speed they were walked at, which carries into
 * a way taken on from the end.
 */
export function lineWalk(from: number, to: number, mm: number, loaded: boolean, hurry = false): { readonly ticks: number; readonly avail: number; readonly speed: number } {
  if (mm !== 0) return walkLine(from, to, mm, loaded, hurry);
  const key = ((from * HEX_COUNT + to) * 2 + (loaded ? 1 : 0)) * 2 + (hurry ? 1 : 0);
  const found = wholeLines.get(key);
  // An entry is used only for the very walk it was made for: a key that mixed two walks could cost a new working out, never a wrong walk.
  if (found && found.from === from && found.to === to && found.loaded === loaded && found.hurry === hurry) return found.walk;
  const walk = Object.freeze(walkLine(from, to, 0, loaded, hurry));
  wholeLines.set(key, Object.freeze({ from, to, loaded, hurry, walk }));
  return walk;
}

/**
 * Step 22j: the walk of a whole line (from its start), by its two hexes, the load and the hurry: worked
 * out once, as the line's own shape is (line.ts `shapeOf`). It depends on the map's terrain and nothing
 * else, so what is found here is what `walkLine` gives; each entry names the walk it holds. A farmer who
 * waits weighs the line to every field of the zone on every tick; walked step by step each time, that
 * was most of a waiting tick.
 */
const wholeLines = new Map<number, { readonly from: number; readonly to: number; readonly loaded: boolean; readonly hurry: boolean; readonly walk: { readonly ticks: number; readonly avail: number; readonly speed: number } }>();

function walkLine(from: number, to: number, mm: number, loaded: boolean, hurry: boolean): { readonly ticks: number; readonly avail: number; readonly speed: number } {
  const length = lineLength(from, to);
  let at = mm;
  for (let ticks = 1; ; ticks++) {
    const speed = speedInto(lineHexAt(from, to, at), loaded, hurry);
    if (at + speed >= length) return { ticks, avail: speed - (length - at), speed };
    at += speed;
  }
}

/** The ticks a walk along a line from `mm` to its end and then along `way` (which begins at the line's end) takes, with `walkTick`'s arithmetic. */
export function ticksLineThen(from: number, to: number, mm: number, way: readonly number[], loaded: boolean, hurry = false): number {
  const line = lineWalk(from, to, mm, loaded, hurry);
  if (way.length < 2) return line.ticks;
  return ticksAlong(way, 0, loaded, hurry, line);
}

/**
 * Step 22e: the walk off a line from the point `at` along it to the middle of the land under that point
 * (line.ts `offLength`), `gone` millimetres of it behind, as `offTick` walks it: every tick at the pace
 * of that land. The ticks it takes and what is left of the last, as `lineWalk` gives them.
 */
export function offWalk(lineFrom: number, lineTo: number, at: number, gone: number, loaded: boolean, hurry = false): { readonly ticks: number; readonly avail: number; readonly speed: number } {
  const speed = speedInto(lineHexAt(lineFrom, lineTo, at), loaded, hurry);
  const rest = offLength(lineFrom, lineTo, at) - gone;
  const ticks = Math.max(1, Math.ceil(rest / speed));
  return { ticks, avail: ticks * speed - rest, speed };
}

/** The ticks a member on a way or a line takes from the point they are at to the end ahead and then along `way` from it. */
function ticksOnThen(where: Extract<RtMember['where'], { kind: 'way' | 'line' }>, way: readonly number[], loaded: boolean, hurry: boolean): number {
  if (where.kind === 'line') return ticksLineThen(where.from, where.to, where.mm, way, loaded, hurry);
  return ticksAlong([where.from, ...way], where.mm, loaded, hurry);
}

/**
 * Step 21: sets a recalled member on a way onto their way out (escape.ts), setting off at `start`: on
 * along the stretch or turned round on it, the route to its end. Where there is none in time (false),
 * they never walk on into land under threat (the review of step 21, second pass): they turn towards the
 * end of the stretch that is `safe`; where neither is, towards the one whose region's window ends later
 * (they can be nearer it when the other's ends), never towards `unsafe` land; on equal terms towards the
 * end they are nearer to. The route is emptied: they wait at that end. On a line the land under their
 * point counts (`planLine`, the review of step 22b).
 */
export function planRecalled(w: Working, m: WorkingMember, start?: number): boolean {
  if (m.where.kind === 'place') return false;
  const out = escape(w, m, start);
  if (m.where.kind === 'off_line') {
    // Step 22e: they walk on to the middle of the land under them, and on from there.
    m.route = out ? out.way.slice(1) : [];
    return out !== null;
  }
  if (m.where.kind === 'line') {
    planLine(m, out);
    // A walk off the line of no length (the point is the land's middle): at that place, they set off from
    // it on the next tick, as anybody at a place.
    if ((m.where as RtWhere).kind === 'place') m.route = [];
    return out !== null;
  }
  const from = m.where.from;
  if (!out) {
    if (towardsSafer(w, m) === from) m.where = turned(m.where);
    m.route = [];
    return false;
  }
  if (out.turn) m.where = turned(m.where);
  m.route = out.way.slice(1);
  return true;
}

/**
 * Decision 193 with rules section 11 (the review of step 22b): a recalled member on a line set onto
 * their way out (`escape`): home where a way leads there in time, along the line to its end and on;
 * otherwise to the nearest `safe` land they reach in time: where they stand when the land under them is
 * `safe` (they never walk on from it into land under threat), a point of the line in either direction,
 * or land beyond an end; where there is none, they wait where they are. Step 22e: where the line leads
 * home in time through neither end, they leave it where they stand (`Escape.off`): `m.where` becomes the
 * walk to the middle of the land under their point (a place there, where the point is that middle), and
 * the route the way on from it. Returns the millimetres along the line, as `m.where` now stands, at
 * which they stop and wait, or null where they walk on.
 */
function planLine(m: WorkingMember, out: Escape | null): number | null {
  if (m.where.kind !== 'line') throw new Error('plan_line_off_a_line');
  if (!out) {
    m.route = [];
    return m.where.mm;
  }
  if (out.off && out.stop !== null) {
    // Step 22e: they leave the line further along it: they walk to that point first, and leave it from
    // there at the next tick (the way out is taken anew there, `recalledOnLine`).
    if (out.turn) m.where = turned(m.where);
    m.route = [];
    return out.stop;
  }
  if (out.off) {
    const { from, to, mm } = m.where;
    m.where = offLength(from, to, mm) > 0 ? { kind: 'off_line', lineFrom: from, lineTo: to, at: mm, gone: 0 } : { kind: 'place', hex: lineHexAt(from, to, mm) };
    m.route = out.way.slice(1);
    return null;
  }
  if (out.turn) m.where = turned(m.where);
  m.route = out.stop === null ? out.way.slice(1) : [];
  return out.stop;
}

/**
 * Decision 193 (the review of step 22b): on every tick, a recalled member on a line keeps the way home
 * they set out on while it holds (`holdsOnLine`, as at a stretch's end on the ways); otherwise their way
 * out is taken anew (`planLine`), so that they stop on reaching `safe` land, wait there, and set off
 * home unasked once a way opens. Returns where they stop (`planLine`), or null.
 */
function recalledOnLine(w: Working, m: WorkingMember): number | null {
  if (targetOf(m) === getMap().home && holdsOnLine(w, m)) return null;
  return planLine(m, escape(w, m));
}

/** Of the two ends of a member's stretch on a way, the one a recalled member with no way out turns towards (`planRecalled`). */
function towardsSafer(w: Working, m: WorkingMember): number {
  if (m.where.kind !== 'way') throw new Error('towards_off_a_way');
  const { from, to } = m.where;
  const regions = getMap().hexes;
  const status = (h: number) => w.status[regions[h]?.region as RegionId];
  const rank = (h: number): number => (status(h) === 'safe' ? 0 : status(h) === 'threatened' ? 1 : 2);
  if (rank(from) !== rank(to)) return rank(from) < rank(to) ? from : to;
  if (rank(from) === 1) {
    const ends = (h: number): number => w.base.regions.find((r) => r.id === regions[h]?.region)?.changeAt ?? -1;
    if (ends(from) !== ends(to)) return ends(from) > ends(to) ? from : to;
  }
  return hexOfMember(m);
}

/** The hex a walk leads to: the end of the route, or the end of the stretch when the route is empty. */
export function targetOf(m: WorkingMember): number {
  if (m.where.kind === 'place') return m.where.hex;
  if (m.route.length > 0) return m.route[m.route.length - 1] as number;
  return m.where.kind === 'off_line' ? hexOfMember(m) : m.where.to;
}

/**
 * Sets a member at a place off towards `target` along the network: `where` becomes the first stretch
 * at 0 mm, `route` the hexes after it. `here` when they stand there already, `none` when no way leads
 * there (they stay where they are).
 */
export function setOff(w: Working, m: WorkingMember, target: number): 'here' | 'set' | 'none' {
  if (m.where.kind !== 'place') throw new Error('set_off_on_a_way');
  const here = m.where.hex;
  if (target === here) return 'here';
  // Step 21: a recalled member walks their way out (escape.ts), which `nextStep` set the target by.
  const out = m.recall !== null ? escape(w, m) : null;
  const way = out && out.way[out.way.length - 1] === target ? [...out.way] : wayBetween(networkFor(w, m), here, target);
  if (!way || way.length < 2) return 'none';
  m.where = { kind: 'way', from: here, to: way[1] as number, mm: 0 };
  m.route = way.slice(2);
  return 'set';
}

/**
 * The ticks a walk along `hexes` takes (rules section 3), counted with the arithmetic of `walkTick`:
 * the first stretch from `hexes[0]` to `hexes[1]`, `mm` already gone along it, each stretch at the pace
 * of the hex it enters (with a load, the loaded pace), and what is left of a tick at a stretch's end
 * carried into the next one. A member who sets off at tick T with this many ticks stands at the end in
 * the state of tick T + ticks, if the network does not change on the way. 0 for a walk of one hex.
 * `hurry`: at the pace of a recalled member.
 */
export function ticksAlong(hexes: readonly number[], mm: number, loaded: boolean, hurry = false, carry?: { readonly ticks: number; readonly avail: number; readonly speed: number }): number {
  if (hexes.length < 2) return carry?.ticks ?? 0;
  let speed = speedInto(hexes[1] as number, loaded, hurry);
  // Decision 193: a walk that goes on from a line's end within the tick it reaches it (`ticksLineThen`).
  let avail = carry ? Math.floor((carry.avail * speed) / carry.speed) : speed;
  let ticks = carry ? carry.ticks : 1;
  let gone = mm;
  for (let k = 1; ; k++) {
    const left = stretchLength(hexes[k - 1] as number, hexes[k] as number) - gone;
    if (avail < left) {
      // `walkTick` stays on this stretch for as many more ticks as it takes, each giving `speed`.
      const rest = left - avail;
      const more = Math.ceil(rest / speed);
      ticks += more;
      avail = more * speed - rest;
    } else {
      avail -= left;
    }
    if (k === hexes.length - 1) return ticks;
    const nextSpeed = speedInto(hexes[k + 1] as number, loaded, hurry);
    avail = Math.floor((avail * nextSpeed) / speed);
    speed = nextSpeed;
    gone = 0;
  }
}

/**
 * The ticks a member takes from where they are to `target` along their network (`ticksAlong`): from
 * a place, the way from it; on a way, the rest of the stretch and the way on from its end, as a
 * member who is sent elsewhere walks it. `loaded`: at the loaded pace; a recalled member hurries.
 * Null where no way leads there.
 */
export function ticksTo(w: Working, m: WorkingMember, target: number, loaded: boolean): number | null {
  const net = networkFor(w, m);
  const hurry = m.recall !== null;
  // Step 21: a recalled member's way home is their way out (escape.ts).
  if (hurry && target === getMap().home && !(m.where.kind === 'place' && m.where.hex === target)) {
    const out = escape(w, m, undefined, loaded);
    if (!out?.home) return null;
    // The way out is counted on the walk's own clock (clock.ts), so its arrival is the walk's.
    return stateAt(out.arrives) - w.base.tick;
  }
  if (m.where.kind === 'place') {
    if (m.where.hex === target) return 0;
    const way = wayBetween(net, m.where.hex, target);
    return way ? ticksAlong(way, 0, loaded, hurry) : null;
  }
  if (m.where.kind === 'off_line') {
    // Step 22e: to the middle of the land under them, and on from there.
    const { lineFrom, lineTo, at, gone } = m.where;
    const way = wayBetween(net, hexOfMember(m), target);
    if (!way) return null;
    const off = offWalk(lineFrom, lineTo, at, gone, loaded, hurry);
    return way.length < 2 ? off.ticks : ticksAlong(way, 0, loaded, hurry, off);
  }
  let where = m.where;
  // Where the stretch ahead is closed to them they turn round on it (`walkTick`), and walk from `from`.
  if (closedAhead(w, m, where) && !closedAhead(w, m, turned(where))) where = turned(where);
  const way = wayBetween(net, where.to, target);
  return way ? ticksOnThen(where, way, loaded, hurry) : null;
}

/**
 * Step 21 (rules section 4: the player's actions take effect at once; section 8: a farmer's work
 * belongs to its season): a member on a way, past its start, who has a new target walks towards it
 * from the next tick: on along the stretch and the way from its end, or, where that takes fewer ticks,
 * back along the stretch (turning round on it, as at a closed border) and the way from the hex they
 * came from; on equal ticks, on. A stretch into land closed to them is not taken. `none` where no way
 * leads to the target from either end: the walk is left as it is.
 */
export function redirect(w: Working, m: WorkingMember, target: number): 'set' | 'none' {
  if (m.where.kind === 'place') throw new Error('redirect_at_a_place');
  const net = networkFor(w, m);
  if (m.where.kind === 'off_line') {
    // Step 22e: the walk off a line goes on to the middle of the land under it; the way on from there.
    const way = wayBetween(net, hexOfMember(m), target);
    if (!way) return 'none';
    m.route = way.slice(1);
    return 'set';
  }
  const loaded = m.load !== null;
  const hurry = m.recall !== null;
  const ahead = m.where;
  const behind = turned(ahead);
  // Decision 193: on a line, its end and the way from there, as on a way's stretch.
  const on = closedAhead(w, m, ahead) ? null : wayBetween(net, ahead.to, target);
  const back = closedAhead(w, m, behind) ? null : wayBetween(net, behind.to, target);
  const onTicks = on ? ticksOnThen(ahead, on, loaded, hurry) : Infinity;
  const backTicks = back ? ticksOnThen(behind, back, loaded, hurry) : Infinity;
  if (on && onTicks <= backTicks) {
    m.route = on.slice(1);
    return 'set';
  }
  if (back) {
    m.where = behind;
    m.route = back.slice(1);
    return 'set';
  }
  return 'none';
}

/**
 * One tick of walking for a member on a way (rules section 3).
 * - Where the stretch ahead leads into land that is closed to them (a region that has just become
 *   `unsafe`, or `threatened` and not theirs), they turn round at once, on the stretch, and take the
 *   way to their target from the hex they came from.
 * - They advance by the pace of the hex being entered (with a load, the loaded pace; recalled, the
 *   hurrying pace on top of the land's, step 21). At a stretch's
 *   end they explore what is in sight and take the way on from there in the network as it is now, so
 *   that a network made anew is followed from the next point; what is left of the tick carries into
 *   the next stretch, as time (the millimetres scaled by the two paces).
 * Returns `arrived` at the target (they stand at a place now; the rest of the tick is not used),
 * `stopped` where no way leads on (they stand at the hex just reached), `held` where the land at both
 * ends of the stretch is closed to them (they stand where they are), or `walking`.
 */
export function walkTick(w: Working, m: WorkingMember): 'walking' | 'arrived' | 'stopped' | 'held' {
  if (m.where.kind === 'place') throw new Error('walk_at_a_place');
  const loaded = m.load !== null;
  const hurry = m.recall !== null;
  if (m.where.kind === 'line') return lineTick(w, m);
  if (m.where.kind === 'off_line') return offTick(w, m);
  let { from, to, mm } = m.where;
  // Both ends closed: a member who was inside a region when it became threatened and is still inside
  // now that it is unsafe. Turning round would only turn them back again on the next tick, so they
  // stand where they are until a way opens (cut off). Step 21's safety check (member_in_danger)
  // fails the season at which the region becomes unsafe with a member inside, so only a state built
  // by a test reaches this.
  if (closedFor(w, m, to) && closedFor(w, m, from)) return 'held';
  if (closedFor(w, m, to)) {
    const target = targetOf(m);
    const length = stretchLength(from, to);
    [from, to, mm] = [to, from, length - mm];
    m.where = { kind: 'way', from, to, mm };
    if (m.recall !== null) {
      // Step 21: a recalled member takes their way out anew from here (escape.ts).
      planRecalled(w, m);
      ({ from, to, mm } = m.where);
    } else {
      // The way on from the hex they turn back to, in the network as it is for them now.
      const way = wayBetween(networkFor(w, m), to, target);
      m.route = way ? way.slice(1) : [];
    }
  }
  return walkWays(w, m, from, to, mm, speedInto(to, loaded, hurry));
}

/**
 * Decision 193: one tick of walking for a member on a line, as on a way's stretch (`walkTick`): where
 * the line ahead crosses land closed to them they turn round on it, where it does both ways they are
 * held; they advance at the pace of the hex the point is in at the tick's start, exploring each hex
 * they enter; at the line's end they explore and walk on along their route (`walkWays`) with what is
 * left of the tick. A recalled member walks their way out instead (`recalledOnLine`): on to an end and
 * home, or to a stop on the line, where they are held.
 */
function lineTick(w: Working, m: WorkingMember): 'walking' | 'arrived' | 'stopped' | 'held' {
  if (m.where.kind !== 'line') throw new Error('line_tick_off_a_line');
  const loaded = m.load !== null;
  const hurry = m.recall !== null;
  // The review of step 22b: a recalled member walks their way out, which may stop on the line (in safe
  // land, or where they stand when none is reached in time): there they are held.
  let stop: number | null = null;
  if (m.recall !== null) {
    stop = recalledOnLine(w, m);
    // Step 22e: leaving the line where they stand, to the middle of the land under them.
    const now = m.where as RtWhere;
    if (now.kind === 'off_line') return offTick(w, m);
    if (now.kind === 'place') {
      const speed = speedInto(now.hex, loaded, hurry);
      return walkWays(w, m, now.hex, now.hex, 0, speed, speed);
    }
    if (stop !== null && stop <= m.where.mm) return 'held';
  } else {
    if (closedAhead(w, m, m.where) && closedAhead(w, m, turned(m.where))) return 'held';
    if (closedAhead(w, m, m.where)) {
      const target = targetOf(m);
      m.where = turned(m.where);
      const way = wayBetween(networkFor(w, m), m.where.to, target);
      m.route = way ? way.slice(1) : [];
    }
  }
  if (m.where.kind !== 'line') throw new Error('line_tick_off_a_line');
  const { from, to } = m.where;
  const length = lineLength(from, to);
  let at = m.where.mm;
  const speed = speedInto(lineHexAt(from, to, at), loaded, hurry);
  let avail = speed;
  for (;;) {
    const cross = nextCrossing(from, to, at);
    // A stop on the line is reached at its millimetre, and the rest of the tick is not used.
    if (stop !== null && at + avail >= stop && stop <= cross) {
      m.where = { kind: 'line', from, to, mm: stop };
      if (stop === cross) exploreFrom(w, lineHexAt(from, to, stop));
      return 'walking';
    }
    if (at + avail < cross) {
      m.where = { kind: 'line', from, to, mm: at + avail };
      return 'walking';
    }
    avail -= cross - at;
    at = cross;
    if (at >= length) break;
    exploreFrom(w, lineHexAt(from, to, at));
  }
  // At the line's end: on as at a stretch's end, with what is left of the tick.
  return walkWays(w, m, to, to, 0, speed, avail);
}

/**
 * Step 22e (the second review of step 22b, points 2 and 3): one tick of the walk off a line, from the
 * point a recalled member left it at straight to the middle of the land under it, at the pace of that
 * land (with a load, the loaded pace; hurrying while recalled): the land they are in throughout, so
 * nothing on it is closed to them and they never turn back. At the middle they explore what is in sight
 * and walk on along their route with what is left of the tick (`walkWays`), as at a line's end.
 */
function offTick(w: Working, m: WorkingMember): 'walking' | 'arrived' | 'stopped' | 'held' {
  if (m.where.kind !== 'off_line') throw new Error('off_tick_on_no_line');
  const hex = hexOfMember(m);
  const speed = speedInto(hex, m.load !== null, m.recall !== null);
  const { lineFrom, lineTo, at, gone } = m.where;
  const length = offLength(lineFrom, lineTo, at);
  if (gone + speed < length) {
    m.where = { kind: 'off_line', lineFrom, lineTo, at, gone: gone + speed };
    return 'walking';
  }
  return walkWays(w, m, hex, hex, 0, speed, speed - (length - gone));
}

/**
 * The walk along the ways for the rest of a tick (`walkTick`): from the point `mm` along the stretch
 * from `from` to `to` (both `to` at a line's end, with nothing left of that stretch), `avail`
 * millimetres left of the tick at `speed`.
 */
function walkWays(w: Working, m: WorkingMember, startFrom: number, startTo: number, startMm: number, startSpeed: number, startAvail = startSpeed): 'walking' | 'arrived' | 'stopped' | 'held' {
  const loaded = m.load !== null;
  const hurry = m.recall !== null;
  let [from, to, mm, speed, avail] = [startFrom, startTo, startMm, startSpeed, startAvail];
  for (;;) {
    const left = stretchLength(from, to) - mm;
    if (avail < left) {
      m.where = { kind: 'way', from, to, mm: mm + avail };
      return 'walking';
    }
    avail -= left;
    exploreFrom(w, to);
    if (m.route.length === 0) {
      m.where = { kind: 'place', hex: to };
      return 'arrived';
    }
    const target = m.route[m.route.length - 1] as number;
    m.where = { kind: 'place', hex: to };
    let way: readonly number[] | null;
    if (m.recall !== null) {
      // Step 21: at every stretch's end a recalled member keeps the way out they set out on while it
      // holds, and otherwise takes it anew (escape.ts), from the moment they reach the stretch's end
      // within this tick, on the walk's clock (clock.ts).
      const start = momentLeft(w.base.tick, avail, speed);
      const ahead = [to, ...m.route];
      const keep = holds(w, m, ahead, start);
      const out = keep ? null : escape(w, m, start);
      if (out && out.way.length < 2) {
        m.route = [];
        return 'arrived';
      }
      way = keep ? ahead : out ? out.way : null;
    } else {
      way = wayBetween(networkFor(w, m), to, target);
    }
    if (!way || way.length < 2) {
      m.route = [];
      return 'stopped';
    }
    const next = way[1] as number;
    m.route = way.slice(2);
    const nextSpeed = speedInto(next, loaded, hurry);
    avail = Math.floor((avail * nextSpeed) / speed);
    speed = nextSpeed;
    from = to;
    to = next;
    mm = 0;
  }
}
