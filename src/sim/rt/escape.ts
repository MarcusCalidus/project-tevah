import { SEASON_TICKS } from '../data/rt.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import type { RegionId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Working, WorkingMember } from './draft.ts';
import { entryCost, wayBetween } from './network.ts';
import type { RtRegion } from './types.ts';
import { lineHexAt, lineLength, nextCrossing, offLength } from './line.ts';
import { networkFor, speedInto } from './walk.ts';
import { atTick, UNIT, walkOn } from './clock.ts';
import { hexOfMember, stretchLength } from './zones.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (rules section 5: a member
 * "has a way out at any time"; section 11: "The window is long enough for it"): a recall is the way out.
 * A recalled member may cross `threatened` land, never `unsafe` land: they take the way home over land
 * that is not `unsafe` on which they are out of every `threatened` region before its window ends (the
 * end of the season `changeAt`, when it turns unsafe; no secret: the alert's season end plus
 * THREAT_WINDOW_SEASONS). The way home over the member's own network comes first, as before, when it is
 * out in time (`ordinary`); otherwise the quickest such way over all land that is not `unsafe`
 * (`search`). Where none leads home, they hurry to the nearest land they can reach in time that is
 * `safe`, and wait there (cut off), in safety; only where even that does not exist do they wait where
 * they are. Nobody but a recalled member gets this: everybody else's network stays as it is.
 *
 * Every walk is counted on the walk's own clock (clock.ts), exactly as `walkWays` and `lineTick` walk it:
 * whole ticks, what is left of a tick carried into the next stretch and rounded down, and a member out of
 * a region from the moment the safety check counts them in the next piece of land (`hexOfMember`: on a
 * stretch past its middle, on a line the land under the point). So the planner gives up nobody the
 * safety check would count out in time, and promises nobody it would not (the second review of step
 * 22b, point 1: until then every stretch was rounded up to a thousandth of a tick and given one
 * millimetre's time more, a few thousandths of a tick too strict).
 */

/** The tick by which a member must be out of a `threatened` region: the end of season `changeAt`, at which it turns `unsafe`. */
export function windowEnd(region: Pick<RtRegion, 'changeAt'>): number {
  return (region.changeAt + 1) * SEASON_TICKS;
}

/** A recalled member's way out (`escape`). */
export interface Escape {
  /** The hexes from where the walk on the ways starts (the place, or the end of the stretch or the line walked to first) to the target. */
  readonly way: readonly number[];
  /** Whether it leads home; otherwise to the nearest `safe` land reached in time, where the member waits (cut off). */
  readonly home: boolean;
  /** On a way or a line: whether the member turns round on it first (`way[0]` is then the hex they came from). */
  readonly turn: boolean;
  /**
   * Step 22e (the second review of step 22b, points 2 and 3): on a line, whether the member leaves it
   * and walks straight to the middle of the land under their point (`way[0]` is that hex), counted in
   * that land throughout: where they stand, or (with `stop`) at the first point of a piece of land the
   * line enters further along it, after `turn`.
   */
  readonly off: boolean;
  /** The moment the walk reaches the target, on the walk's clock (clock.ts). */
  readonly arrives: number;
  /**
   * The moment the safety check counts the member out of the last `threatened` region the walk leaves
   * (in the next piece of land: past a stretch's middle, or the point of a line in it), on the walk's
   * clock; the start where they stand in no threatened region.
   */
  readonly out: number;
  /**
   * Decision 193 with rules section 11: on a line, where no way leads home, the millimetres along it
   * (counted from the end walked away from, after `turn`) at which the member stands in `safe` land and
   * waits: where they are when the land under them is `safe`, otherwise the first point of it they reach
   * in time in that direction (`way` is then the hex of that point alone). With `off`, the point at
   * which they leave the line, null where they leave it where they stand. Null for a walk on to the
   * line's end and along `way`, and off a line.
   */
  readonly stop: number | null;
}

/**
 * The first millimetre of the stretch from `from` to `to` at which the safety check counts a member in
 * `to` (`hexOfMember`): past the middle, or the middle itself where it falls to `to`.
 */
const firsts = new Map<number, number>();
function firstCounted(from: number, to: number): number {
  const key = from * HEX_COUNT + to;
  let mm = firsts.get(key);
  if (mm === undefined) {
    const length = stretchLength(from, to);
    mm = length % 2 === 0 && hexOfMember({ where: { kind: 'way', from, to, mm: length / 2 } }) === to ? length / 2 : Math.floor(length / 2) + 1;
    firsts.set(key, mm);
  }
  return mm;
}

/** The deadline of each region for a member in it, on the walk's clock: a `threatened` region's window end, otherwise none. */
function deadlines(w: Working): Readonly<Partial<Record<RegionId, number>>> {
  const out: Partial<Record<RegionId, number>> = {};
  for (const r of w.base.regions) if (w.status[r.id] === 'threatened') out[r.id] = atTick(windowEnd(r));
  return out;
}

/**
 * Where a source of the search lies: the place the member stands at, the end ahead of their stretch or
 * line, the end behind (turned round), or the middle of the land under their point on a line (step 22e).
 */
type Origin = 'place' | 'on' | 'back' | 'off';

/**
 * A start of the search: a hex reached at a moment, whether the walk to it is out of every threatened
 * region in time (`ok`), and the moment the walk to it was last counted out of one (`out`; its start
 * where it left none).
 */
interface Source {
  readonly hex: number;
  readonly time: number;
  readonly ok: boolean;
  readonly out: number;
  readonly origin: Origin;
  /** Off a line (step 22e): the point, in millimetres from the end walked away from, at which the member leaves it; null where they stand. */
  readonly at?: number | null;
  /** Off a line: whether they walk along it turned round to that point first. */
  readonly turned?: boolean;
}

/**
 * The sources of a member's walk, setting off at `start` (a tick's start): the place they stand at; on a
 * way, both ends of the stretch (on along it, or turned round); on a line, both its ends. On a way, an end
 * is a source in time only where the member is counted in it before the window of the other end's region
 * ends (the safety check's own test); from then on they are out of that region.
 */
function sourcesOf(w: Working, m: WorkingMember, start: number, due: Readonly<Partial<Record<RegionId, number>>>): Source[] {
  const loaded = m.load !== null;
  if (m.where.kind === 'place') return [{ hex: m.where.hex, time: start, ok: true, out: start, origin: 'place' }];
  if (m.where.kind === 'off_line') return [offSource(m.where.lineFrom, m.where.lineTo, m.where.at, m.where.gone, loaded, start)];
  if (m.where.kind === 'line') {
    const { from, to, mm } = m.where;
    return [lineSource(w, from, to, mm, loaded, start, due, 'on'), lineSource(w, to, from, lineLength(from, to) - mm, loaded, start, due, 'back')];
  }
  const { from, to, mm } = m.where;
  const length = stretchLength(from, to);
  return [stretchSource(from, to, mm, loaded, start, due, 'on'), stretchSource(to, from, length - mm, loaded, start, due, 'back')];
}

/**
 * Step 22e (the second review of step 22b, points 2 and 3; the lead's reading of decision 194 and rules
 * section 3, U61 (j)): the middle of the land under the point `at` along the line from `from` to `to`
 * as a source, for a recalled member who leaves the line there, `gone` millimetres of the straight walk
 * to it behind them (line.ts `offLength`), at the hurrying pace of that land. They are counted in that
 * land throughout, which is where they are already, so the walk leaves no region.
 */
function offSource(from: number, to: number, at: number, gone: number, loaded: boolean, start: number): Source {
  const hex = lineHexAt(from, to, at);
  const rest = offLength(from, to, at) - gone;
  return { hex, time: rest > 0 ? walkOn(start, speedInto(hex, loaded, true), rest) : start, ok: true, out: start, origin: 'off', at: null, turned: false };
}

/**
 * Step 22e: the walks off a line further along it. From `mm` along the line from `from` to `to`, the
 * member walks along it (as `lineStop`: tick by tick at the pace of the hex the point is in at the
 * tick's start, out of every `threatened` hex in time, over nothing `unsafe`) to the first point of
 * each piece of land it enters, stops there (the rest of the tick is not used, as at a stop), and from
 * the next tick walks straight to the middle of that land at its hurrying pace: a source at that middle
 * for each such point, in the order they are reached.
 */
function offSources(w: Working, from: number, to: number, mm: number, loaded: boolean, start: number, due: Readonly<Partial<Record<RegionId, number>>>, turned: boolean): Source[] {
  const hexes = getMap().hexes;
  const length = lineLength(from, to);
  const out: Source[] = [];
  let at = mm;
  let ticks = 0;
  let left = start;
  while (at < length) {
    const speed = speedInto(lineHexAt(from, to, at), loaded, true);
    const begins = start + ticks * UNIT;
    ticks++;
    const end = Math.min(length, at + speed);
    for (let x = at; x < end; ) {
      const cross = nextCrossing(from, to, x);
      if (cross > end || cross >= length) break;
      const counted = begins + (cross - at) * (UNIT / speed);
      const deadline = due[hexes[lineHexAt(from, to, x)]?.region as RegionId];
      if (deadline !== undefined) {
        if (counted > deadline) return out;
        left = counted;
      }
      const hex = lineHexAt(from, to, cross);
      if (!walkable(w, hex)) return out;
      const time = walkOn(start + ticks * UNIT, speedInto(hex, loaded, true), offLength(from, to, cross));
      out.push({ hex, time, ok: true, out: left, origin: 'off', at: cross, turned });
      x = cross;
    }
    at = end;
  }
  return out;
}

/** The end `to` of a member's stretch from `from`, `mm` along it, as a source (`sourcesOf`). */
function stretchSource(from: number, to: number, mm: number, loaded: boolean, start: number, due: Readonly<Partial<Record<RegionId, number>>>, origin: Origin): Source {
  const hexes = getMap().hexes;
  const speed = speedInto(to, loaded, true);
  const time = walkOn(start, speed, stretchLength(from, to) - mm);
  const first = firstCounted(from, to);
  if (mm >= first) return { hex: to, time, ok: true, out: start, origin };
  // Counted in `from` until they are past `first`: out of its region then, if it is threatened.
  const deadline = due[hexes[from]?.region as RegionId];
  if (deadline === undefined) return { hex: to, time, ok: true, out: start, origin };
  const counted = walkOn(start, speed, first - mm);
  return { hex: to, time, ok: counted <= deadline, out: counted, origin };
}

/**
 * Decision 193: an end of the line a recalled member is on as a source (`sourcesOf`), reached at the
 * moment the hurried walk along the line gets there, from `mm` along it towards `to` (each tick at the
 * pace of the hex the point is in at the tick's start, as `lineTick` walks; what is left of the last tick
 * carries on). It is in time only where the line on the way there crosses no `unsafe` land and the
 * member leaves every hex of a `threatened` region on it (counted in the next hex of the line) before
 * that region's window ends.
 */
function lineSource(w: Working, from: number, to: number, mm: number, loaded: boolean, start: number, due: Readonly<Partial<Record<RegionId, number>>>, origin: Origin): Source {
  const hexes = getMap().hexes;
  const length = lineLength(from, to);
  let at = mm;
  let ok = true;
  let ticks = 0;
  let reached = start;
  let out = start;
  while (at < length) {
    const speed = speedInto(lineHexAt(from, to, at), loaded, true);
    const step = UNIT / speed;
    const begins = start + ticks * UNIT;
    ticks++;
    const end = Math.min(length, at + speed);
    if (end === length) reached = begins + (length - at) * step;
    for (let x = at; x < end; ) {
      const cross = nextCrossing(from, to, x);
      if (cross > end || cross >= length) break;
      const deadline = due[hexes[lineHexAt(from, to, x)]?.region as RegionId];
      if (deadline !== undefined) {
        out = begins + (cross - at) * step;
        if (out > deadline) ok = false;
      }
      if (!walkable(w, lineHexAt(from, to, cross))) ok = false;
      x = cross;
    }
    at = end;
  }
  return { hex: to, time: reached, ok, out, origin };
}

/**
 * Decision 193 with rules section 11 ("they hurry to the nearest `safe` land they can reach in time and
 * wait there"; the review of step 22b): the nearest point of a line, from `mm` along it towards `to`, at
 * which a recalled member stands in `safe` land, with the moment they are counted in it (`out`) and the
 * state from which they stand there (`time`: the walk stops at that point, and the rest of the tick is
 * not used). `mm` itself where the land under it is `safe`. Null where the line on the way crosses land
 * that cannot be walked (`unsafe`) first, where a `threatened` hex on it is not left before its region's
 * window ends, or where no point up to `to` lies in `safe` land.
 */
function lineStop(w: Working, from: number, to: number, mm: number, start: number, due: Readonly<Partial<Record<RegionId, number>>>): { readonly mm: number; readonly time: number; readonly out: number } | null {
  const hexes = getMap().hexes;
  const safe = (h: number): boolean => w.status[hexes[h]?.region as RegionId] === 'safe';
  if (safe(lineHexAt(from, to, mm))) return { mm, time: start, out: start };
  const length = lineLength(from, to);
  let at = mm;
  let ticks = 0;
  while (at < length) {
    const speed = speedInto(lineHexAt(from, to, at), false, true);
    const begins = start + ticks * UNIT;
    ticks++;
    const end = Math.min(length, at + speed);
    for (let x = at; x < end; ) {
      const cross = nextCrossing(from, to, x);
      if (cross > end || cross >= length) break;
      const counted = begins + (cross - at) * (UNIT / speed);
      const deadline = due[hexes[lineHexAt(from, to, x)]?.region as RegionId];
      if (deadline !== undefined && counted > deadline) return null;
      const next = lineHexAt(from, to, cross);
      if (!walkable(w, next)) return null;
      if (safe(next)) return { mm: cross, time: start + ticks * UNIT, out: counted };
      x = cross;
    }
    at = end;
  }
  return null;
}

/**
 * Decision 193: whether a recalled member on a line still makes the walk they set out on in time (as
 * `holds` for a way): the line on to its end, out of every `threatened` hex on it in time and over
 * nothing `unsafe`, and the route from that end.
 */
export function holdsOnLine(w: Working, m: WorkingMember, start = atTick(w.base.tick)): boolean {
  if (m.where.kind !== 'line') return false;
  const due = deadlines(w);
  const loaded = m.load !== null;
  const { from, to, mm } = m.where;
  const source = lineSource(w, from, to, mm, loaded, start, due, 'on');
  return walkable(w, to) && timed(w, [to, ...m.route], source, loaded, due, true) !== null;
}

/**
 * Whether a recalled member can walk a hex: land that is not water (a ford is land), in a region that
 * is not `unsafe`, and explored, or (decision 206, `anyLand`) explored or not.
 */
function walkable(w: Working, hex: number, anyLand = false): boolean {
  const h = getMap().hexes[hex];
  return h !== undefined && (anyLand || w.explored[hex] === 1) && entryCost(hex) !== null && w.status[h.region] !== 'unsafe';
}

/**
 * The checks of a way from a source (`way[0]` its hex): the moment it reaches its last hex, and the
 * moment it is last counted out of a `threatened` region; null where it is not out of every one in time
 * (also where the walk to the source was not) or crosses land that cannot be walked.
 */
function timed(w: Working, way: readonly number[], source: Pick<Source, 'time' | 'ok' | 'out'>, loaded: boolean, due: Readonly<Partial<Record<RegionId, number>>>, anyLand = false): { readonly arrives: number; readonly out: number } | null {
  const hexes = getMap().hexes;
  if (!source.ok) return null;
  let t = source.time;
  let out = source.out;
  for (let k = 1; k < way.length; k++) {
    const h = way[k - 1] as number;
    const n = way[k] as number;
    if (!walkable(w, n, anyLand)) return null;
    const speed = speedInto(n, loaded, true);
    const deadline = due[hexes[h]?.region as RegionId];
    if (deadline !== undefined) {
      // Out of `h`'s region once counted in `n`, past the stretch's middle.
      out = walkOn(t, speed, firstCounted(h, n));
      if (out > deadline) return null;
    }
    t = walkOn(t, speed, stretchLength(h, n));
  }
  return { arrives: t, out };
}

/**
 * Whether a recalled member standing at `way[0]` at `start` (on the walk's clock) still makes their way
 * in time: every hex of it walkable, and out of every `threatened` region before its window ends.
 * A member keeps the way they set out on while it holds (walk.ts), so that a walk out never changes for
 * a slower one on the way.
 */
export function holds(w: Working, m: WorkingMember, way: readonly number[], start: number): boolean {
  return walkable(w, way[0] as number, true) && timed(w, way, { time: start, ok: true, out: start }, m.load !== null, deadlines(w), true) !== null;
}

/** A small binary heap of [time, hex], the least time first and, on equal times, the lower hex. */
class Queue {
  private readonly items: [number, number][] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: [number, number]): void {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(a[i] as [number, number], a[p] as [number, number])) break;
      [a[i], a[p]] = [a[p] as [number, number], a[i] as [number, number]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.items;
    const top = a[0] as [number, number];
    const last = a.pop() as [number, number];
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let s = i;
        if (l < a.length && before(a[l] as [number, number], a[s] as [number, number])) s = l;
        if (r < a.length && before(a[r] as [number, number], a[s] as [number, number])) s = r;
        if (s === i) break;
        [a[i], a[s]] = [a[s] as [number, number], a[i] as [number, number]];
        i = s;
      }
    }
    return top;
  }
}
const before = (a: readonly [number, number], b: readonly [number, number]): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

/**
 * The quickest walk from the sources to every hex over land that is not `unsafe`, on which the member
 * leaves each `threatened` region before its window ends (counted in the next hex by then): the moment
 * each hex's centre is reached (Infinity where none), the hex before it on that walk (−1 at a source), and
 * at a source the index of the source it was reached from (−1 elsewhere). On equal times the lower hex is
 * settled first and the way through the lower hex is kept, and of two sources at one hex the earlier in
 * `sources`, so that the walk is the same on every machine. Earlier is never worse (the walk's clock
 * never lets a later start arrive sooner), so the quickest arrival is the one to keep.
 */
function search(w: Working, sources: readonly Source[], loaded: boolean, due: Readonly<Partial<Record<RegionId, number>>>, anyLand = false): { readonly at: number[]; readonly prev: number[]; readonly from: number[] } {
  const hexes = getMap().hexes;
  const at = new Array<number>(HEX_COUNT).fill(Infinity);
  const prev = new Array<number>(HEX_COUNT).fill(-1);
  const from = new Array<number>(HEX_COUNT).fill(-1);
  const done = new Array<boolean>(HEX_COUNT).fill(false);
  const queue = new Queue();
  for (const [k, s] of sources.entries()) {
    if (!walkable(w, s.hex, anyLand) || !s.ok || s.time >= (at[s.hex] as number)) continue;
    at[s.hex] = s.time;
    from[s.hex] = k;
    queue.push([s.time, s.hex]);
  }
  while (queue.size > 0) {
    const [t, h] = queue.pop();
    if (done[h] || t !== at[h]) continue;
    done[h] = true;
    const deadline = due[hexes[h]?.region as RegionId] ?? Infinity;
    for (const n of neighbours(h)) {
      if (done[n] || !walkable(w, n, anyLand)) continue;
      const speed = speedInto(n, loaded, true);
      // Out of `h`'s region once counted in `n`, past the stretch's middle.
      if (deadline < Infinity && walkOn(t, speed, firstCounted(h, n)) > deadline) continue;
      const next = walkOn(t, speed, stretchLength(h, n));
      const known = at[n] as number;
      if (next < known || (next === known && h < (prev[n] as number))) {
        at[n] = next;
        prev[n] = h;
        from[n] = -1;
        queue.push([next, n]);
      }
    }
  }
  return { at, prev, from };
}

/** The way to `target` in a search: from the source it started at, both included. */
function wayTo(prev: readonly number[], target: number): number[] {
  const way: number[] = [];
  for (let i = target; i !== -1; i = prev[i] as number) way.push(i);
  return way.reverse();
}

/**
 * A recalled member's way out from where they are, setting off at `start` (on the walk's clock; by
 * default the start of this tick): home if a way leads there in time, else to the nearest `safe` land
 * reached in time (`home: false`; standing in safe land already, they stay: a way of one hex); null
 * where neither exists (they wait where they are). `loaded`: at the loaded pace (by default with the
 * member's load). First the way of the member's own network (as for anybody: from a place, or from the
 * end of the stretch or line they are on), if it is out of every threatened region in time; otherwise the
 * quickest over explored land that is not `unsafe`, on along the stretch or line or turned round, and on
 * a line (step 22e) also leaving it for the middle of the land under a point of it; otherwise (decision
 * 206) the quickest such way over all land, explored or not. On a line (decision 193, the review of step
 * 22b) the land under the member's point counts as a place's does: with no way home, the nearest `safe`
 * land may be where they stand or a point of the line (`stop`). The nearest `safe` land is sought over
 * explored land first, and over all land only where none is reached in time.
 */
export function escape(w: Working, m: WorkingMember, start = atTick(w.base.tick), loaded = m.load !== null): Escape | null {
  const home = getMap().home;
  const due = deadlines(w);
  const sources: Source[] = sourcesOf(w, m, start, due);
  // The member's own way home, if it is out in time (from a place, or from the end of the stretch).
  const own = sources[0] as Source;
  if (walkable(w, own.hex)) {
    const way = wayBetween(networkFor(w, m), own.hex, home);
    const times = way ? timed(w, way, own, loaded, due) : null;
    if (way && times) return { way, home: true, turn: false, off: false, ...times, stop: null };
  }
  type Found = ReturnType<typeof search>;
  const result = (found: Found, target: number, anyLand: boolean): Escape => {
    const way = wayTo(found.prev, target);
    const source = sources[found.from[way[0] as number] as number] as Source;
    const times = timed(w, way, source, loaded, due, anyLand) as { readonly arrives: number; readonly out: number };
    const off = source.origin === 'off';
    return { way, home: target === home, turn: source.origin === 'back' || (off && source.turned === true), off, ...times, stop: off ? (source.at ?? null) : null };
  };
  let found = search(w, sources, loaded, due);
  if ((found.at[home] as number) < Infinity) return result(found, home, false);
  // Step 22e (the second review of step 22b, points 2 and 3): where the line leads home in time through
  // neither end, a member on a line is as anybody at a place on the land under their point: they may
  // walk straight to its middle and take the ways from there, home where a way is in time, otherwise to
  // the nearest safe land, of which the line's own points stay candidates (below).
  if (m.where.kind === 'line') {
    const { from, to, mm } = m.where;
    sources.push(offSource(from, to, mm, 0, loaded, start));
    // Or further along the line, in either direction, from the first point of any land it enters.
    sources.push(...offSources(w, from, to, mm, loaded, start, due, false), ...offSources(w, to, from, lineLength(from, to) - mm, loaded, start, due, true));
    found = search(w, sources, loaded, due);
    if ((found.at[home] as number) < Infinity) return result(found, home, false);
  }
  // Decision 206: where no way over explored land leads home in time, the quickest way home over all the
  // map's land, explored or not, on the same terms (never `unsafe`, water only at a ford, out of every
  // threatened region in time). They explore it as they walk.
  const all = search(w, sources, loaded, due, true);
  if ((all.at[home] as number) < Infinity) return result(all, home, true);
  const best = nearestSafe(w, found);
  // Decision 193 (the review of step 22b): on a line the land under the member's point counts, and so
  // does every point of the line. The nearest `safe` land is where they stand when it is `safe`, or the
  // first point of the line in `safe` land in either direction, where they stand there no later than
  // they reach the nearest `safe` hex by an end (on equal times the point of the line, and on along it
  // before back).
  if (m.where.kind === 'line') {
    const { from, to, mm } = m.where;
    const length = lineLength(from, to);
    const on = lineStop(w, from, to, mm, start, due);
    const back = lineStop(w, to, from, length - mm, start, due);
    const pick = on && (!back || on.time <= back.time) ? { stop: on, turn: false, a: from, b: to } : back ? { stop: back, turn: true, a: to, b: from } : null;
    if (pick && (best === -1 || pick.stop.time <= (found.at[best] as number))) {
      return { way: [lineHexAt(pick.a, pick.b, pick.stop.mm)], home: false, turn: pick.turn, off: false, arrives: pick.stop.time, out: pick.stop.out, stop: pick.stop.mm };
    }
  }
  if (best !== -1) return result(found, best, false);
  // Decision 206: the nearest `safe` land over explored land first; where none is reached in time, the
  // nearest over all land, explored or not, so that nobody waits where they are while safe land lies
  // within reach.
  const anyBest = nearestSafe(w, all);
  return anyBest === -1 ? null : result(all, anyBest, true);
}

/** The `safe` hex a search reaches first (on equal times the lower hex), or −1. */
function nearestSafe(w: Working, found: { readonly at: readonly number[] }): number {
  const hexes = getMap().hexes;
  let best = -1;
  for (let h = 0; h < HEX_COUNT; h++) {
    const region = hexes[h]?.region;
    if (region === undefined || w.status[region] !== 'safe' || (found.at[h] as number) === Infinity) continue;
    if (best === -1 || (found.at[h] as number) < (found.at[best] as number)) best = h;
  }
  return best;
}
