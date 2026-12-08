import { SEASON_TICKS } from '../data/rt.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import type { RegionId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Working, WorkingMember } from './draft.ts';
import { entryCost, wayBetween } from './network.ts';
import type { RtRegion } from './types.ts';
import { lineHexAt, lineLength, nextCrossing } from './line.ts';
import { networkFor, speedInto } from './walk.ts';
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
 * Times are counted in whole thousandths of a tick from tick 0, so that every sum is exact. A stretch
 * costs its length at the hurrying pace of the hex it enters, rounded up, and one millimetre's time more
 * for what `walkTick` loses when it carries what is left of a tick into the next stretch; so the walk
 * itself is never later than its count. A member is out of the region of the end they walk away from
 * once they are counted in the other end, past the stretch's middle: the safety check's own test
 * (`hexOfMember`), on the stretch they stand on when the way is planned (the review of step 21, second
 * pass) and, since the review of step 22b, on every stretch after it, where until then they had to
 * reach the next hex's centre (which lost a member recalled late who could still step across a border).
 */

const MILLI = 1000;

/** The tick by which a member must be out of a `threatened` region: the end of season `changeAt`, at which it turns `unsafe`. */
export function windowEnd(region: Pick<RtRegion, 'changeAt'>): number {
  return (region.changeAt + 1) * SEASON_TICKS;
}

/** A recalled member's way out (`escape`). */
export interface Escape {
  /** The hexes from where the walk starts (the place, or the end of the stretch walked to first) to the target. */
  readonly way: readonly number[];
  /** Whether it leads home; otherwise to the nearest `safe` land reached in time, where the member waits (cut off). */
  readonly home: boolean;
  /** On a way: whether the member turns round on the stretch first (`way[0]` is then the hex they came from). */
  readonly turn: boolean;
  /** The time the walk reaches the target, in thousandths of a tick from tick 0 (an upper bound of the walk itself). */
  readonly arrives: number;
  /** The time the walk is out of every `threatened` region it crosses, in thousandths of a tick (its start when it crosses none). */
  readonly out: number;
  /**
   * Decision 193 with rules section 11: on a line, where no way leads home, the millimetres along it
   * (counted from the end walked away from, after `turn`) at which the member stands in `safe` land and
   * waits: where they are when the land under them is `safe`, otherwise the first point of it they reach
   * in time in that direction (`way` is then the hex of that point alone). Null for a walk on to the
   * line's end and along `way`, and off a line.
   */
  readonly stop: number | null;
}

/** The time a stretch from `from` into `to` takes at the hurrying pace, in thousandths of a tick, rounded up with what a tick's carry may lose. */
export function stretchMilli(from: number, to: number, loaded: boolean, mm = stretchLength(from, to)): number {
  const speed = speedInto(to, loaded, true);
  return Math.ceil((mm * MILLI) / speed) + Math.ceil(MILLI / speed);
}

/**
 * The review of step 22b (point 2): the time from `from`'s centre until a member walking the stretch to
 * `to` is counted in `to` by the safety check (`hexOfMember`: past the middle, or the middle itself
 * where it falls to `to`), at the hurrying pace, rounded up as `stretchMilli` is. A member is out of
 * `from`'s region from then on, though they reach `to`'s centre later.
 */
const counts = new Map<number, number>();
function countedMilli(from: number, to: number, loaded: boolean): number {
  const key = (from * HEX_COUNT + to) * 2 + (loaded ? 1 : 0);
  let milli = counts.get(key);
  if (milli === undefined) {
    const length = stretchLength(from, to);
    const first = length % 2 === 0 && hexOfMember({ where: { kind: 'way', from, to, mm: length / 2 } }) === to ? length / 2 : Math.floor(length / 2) + 1;
    milli = stretchMilli(from, to, loaded, first);
    counts.set(key, milli);
  }
  return milli;
}

/** The deadline of each region for a member in it, in thousandths of a tick: a `threatened` region's window end, otherwise none. */
function deadlines(w: Working): Readonly<Partial<Record<RegionId, number>>> {
  const out: Partial<Record<RegionId, number>> = {};
  for (const r of w.base.regions) if (w.status[r.id] === 'threatened') out[r.id] = windowEnd(r) * MILLI;
  return out;
}

/** A start of the search: a hex reached at a time, and the latest time allowed for it (−Infinity: the member cannot be out of the region of the stretch's other end in time). */
interface Source {
  readonly hex: number;
  readonly milli: number;
  readonly latest: number;
}

/**
 * The time a member walking from `from` towards `to`, `mm` along, is first counted in `to` by
 * `hexOfMember` (the safety check's own test), in thousandths of a tick from `start`: they walk
 * `speedInto(to)` a tick on the stretch. `start` itself where they are counted there already.
 */
function counted(from: number, to: number, mm: number, loaded: boolean, start: number): number {
  const length = stretchLength(from, to);
  const at = (x: number): number => hexOfMember({ where: { kind: 'way', from, to, mm: x } });
  if (at(mm) === to) return start;
  // The first millimetre counted in `to`: past the middle, or the middle itself where it falls to `to`.
  const first = length % 2 === 0 && at(length / 2) === to ? length / 2 : Math.floor(length / 2) + 1;
  return start + Math.ceil((first - mm) / speedInto(to, loaded, true)) * MILLI;
}

/**
 * The sources of a member's walk: the place they stand at; on a way, both ends of the stretch (on along
 * it, or turned round). On a way, an end is a source only where the member is counted in it before the
 * window of the other end's region ends (the safety check's own test); from then on they are out of that
 * region.
 */
function sourcesOf(w: Working, m: WorkingMember, start: number, due: Readonly<Partial<Record<RegionId, number>>>): Source[] {
  const hexes = getMap().hexes;
  const loaded = m.load !== null;
  const leave = (h: number): number => due[hexes[h]?.region as RegionId] ?? Infinity;
  if (m.where.kind === 'place') return [{ hex: m.where.hex, milli: start, latest: Infinity }];
  if (m.where.kind === 'line') {
    const { from, to, mm } = m.where;
    return [lineSource(w, from, to, mm, loaded, start, due), lineSource(w, to, from, lineLength(from, to) - mm, loaded, start, due)];
  }
  const { from, to, mm } = m.where;
  const length = stretchLength(from, to);
  const inTime = (a: number, b: number, along: number): number => (counted(a, b, along, loaded, start) <= leave(a) ? Infinity : -Infinity);
  return [
    { hex: to, milli: start + stretchMilli(from, to, loaded, length - mm), latest: inTime(from, to, mm) },
    { hex: from, milli: start + stretchMilli(to, from, loaded, mm), latest: inTime(to, from, length - mm) },
  ];
}

/**
 * Decision 193: an end of the line a recalled member is on as a source (`sourcesOf`): reached within the
 * tick in which the hurried walk along the line gets there, from `mm` along it towards `to`, at the part
 * of that tick it uses (the review of step 22b; until then at the tick's end). It
 * is a source only where the line on the way there crosses no `unsafe` land and the member leaves every
 * hex of a `threatened` region on it (by the end of the tick in which they cross out of it) before that
 * region's window ends; otherwise its latest time is −Infinity.
 */
function lineSource(w: Working, from: number, to: number, mm: number, loaded: boolean, start: number, due: Readonly<Partial<Record<RegionId, number>>>): Source {
  const hexes = getMap().hexes;
  const length = lineLength(from, to);
  let at = mm;
  let ok = true;
  let ticks = 0;
  // The end is reached within the last tick; what is left of it carries into the way on (walk.ts
  // `lineTick`), so the time is the part of that tick used, rounded up (the review of step 22b).
  let reached = start;
  while (at < length) {
    const here = lineHexAt(from, to, at);
    const speed = speedInto(here, loaded, true);
    ticks++;
    const end = Math.min(length, at + speed);
    if (end === length) reached = start + (ticks - 1) * MILLI + Math.ceil(((length - at) * MILLI) / speed);
    // Every hex left in this tick is left by its end.
    for (let x = at; x < end; ) {
      const cross = nextCrossing(from, to, x);
      if (cross > end || cross >= length) break;
      const left = lineHexAt(from, to, x);
      const deadline = due[hexes[left]?.region as RegionId];
      if (deadline !== undefined && start + ticks * MILLI > deadline) ok = false;
      if (!walkable(w, lineHexAt(from, to, cross))) ok = false;
      x = cross;
    }
    at = end;
  }
  return { hex: to, milli: reached, latest: ok ? Infinity : -Infinity };
}

/**
 * Decision 193 with rules section 11 ("they hurry to the nearest `safe` land they can reach in time and
 * wait there"; the review of step 22b): the nearest point of a line, from `mm` along it towards `to`, at
 * which a recalled member stands in `safe` land, with the time they are there (the end of the tick in
 * which the hurried walk reaches it, as `lineSource` counts it). `mm` itself where the land under it is
 * `safe`. Null where the line on the way crosses land that cannot be walked (`unsafe`) first, where a
 * `threatened` hex on it is not left before its region's window ends (by the end of the tick in which
 * they cross out of it), or where no point up to `to` lies in `safe` land.
 */
function lineStop(w: Working, from: number, to: number, mm: number, start: number, due: Readonly<Partial<Record<RegionId, number>>>): { readonly mm: number; readonly milli: number } | null {
  const hexes = getMap().hexes;
  const safe = (h: number): boolean => w.status[hexes[h]?.region as RegionId] === 'safe';
  if (safe(lineHexAt(from, to, mm))) return { mm, milli: start };
  const length = lineLength(from, to);
  let at = mm;
  let ticks = 0;
  while (at < length) {
    const speed = speedInto(lineHexAt(from, to, at), false, true);
    ticks++;
    const end = Math.min(length, at + speed);
    for (let x = at; x < end; ) {
      const cross = nextCrossing(from, to, x);
      if (cross > end || cross >= length) break;
      const deadline = due[hexes[lineHexAt(from, to, x)]?.region as RegionId];
      if (deadline !== undefined && start + ticks * MILLI > deadline) return null;
      const next = lineHexAt(from, to, cross);
      if (!walkable(w, next)) return null;
      if (safe(next)) return { mm: cross, milli: start + ticks * MILLI };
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
export function holdsOnLine(w: Working, m: WorkingMember, start = w.base.tick * MILLI): boolean {
  if (m.where.kind !== 'line') return false;
  const due = deadlines(w);
  const loaded = m.load !== null;
  const { from, to, mm } = m.where;
  const source = lineSource(w, from, to, mm, loaded, start, due);
  return walkable(w, to) && timed(w, [to, ...m.route], source.milli, source.latest, loaded, due) !== null;
}

/** Whether a recalled member can walk a hex: explored land that is not water, in a region that is not `unsafe`. */
function walkable(w: Working, hex: number): boolean {
  const h = getMap().hexes[hex];
  return h !== undefined && w.explored[hex] === 1 && entryCost(hex) !== null && w.status[h.region] !== 'unsafe';
}

/**
 * The checks of a way: the time it reaches each of its hexes from `first` (the time at `way[0]`), and
 * whether it is out of every `threatened` region in time; null when it is not. `latest`: the latest time
 * for `way[0]` (on a way: leaving the region of the stretch's other end).
 */
function timed(w: Working, way: readonly number[], first: number, latest: number, loaded: boolean, due: Readonly<Partial<Record<RegionId, number>>>): { readonly arrives: number; readonly out: number } | null {
  const hexes = getMap().hexes;
  if (first > latest) return null;
  let t = first;
  let out = first;
  for (let k = 1; k < way.length; k++) {
    const h = way[k - 1] as number;
    const n = way[k] as number;
    if (!walkable(w, n)) return null;
    const deadline = due[hexes[h]?.region as RegionId];
    // Out of `h`'s region once counted in `n` (past the stretch's middle); `out` stays the later time
    // at which `n`'s centre is reached.
    if (deadline !== undefined && t + countedMilli(h, n, loaded) > deadline) return null;
    t += stretchMilli(h, n, loaded);
    if (deadline !== undefined) out = t;
  }
  return { arrives: t, out };
}

/**
 * Whether a recalled member standing at `way[0]` at `start` (thousandths of a tick) still makes their
 * way in time: every hex of it walkable, and out of every `threatened` region before its window ends.
 * A member keeps the way they set out on while it holds (walk.ts), so that a walk out never changes for
 * a slower one on the way.
 */
export function holds(w: Working, m: WorkingMember, way: readonly number[], start: number): boolean {
  return walkable(w, way[0] as number) && timed(w, way, start, Infinity, m.load !== null, deadlines(w)) !== null;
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
 * leaves each `threatened` region before its window ends (reaching the next hex by then): the time each
 * hex is reached (Infinity where none) and the hex before it on that walk (−1 at a source). On equal
 * times the lower hex is settled first and the way through the lower hex is kept, so that the walk is
 * the same on every machine. Earlier is never worse, so the quickest arrival is the one to keep.
 */
function search(w: Working, sources: readonly Source[], loaded: boolean, due: Readonly<Partial<Record<RegionId, number>>>): { readonly at: number[]; readonly prev: number[] } {
  const hexes = getMap().hexes;
  const at = new Array<number>(HEX_COUNT).fill(Infinity);
  const prev = new Array<number>(HEX_COUNT).fill(-1);
  const done = new Array<boolean>(HEX_COUNT).fill(false);
  const queue = new Queue();
  for (const s of sources) {
    if (!walkable(w, s.hex) || s.milli > s.latest || s.milli >= (at[s.hex] as number)) continue;
    at[s.hex] = s.milli;
    queue.push([s.milli, s.hex]);
  }
  while (queue.size > 0) {
    const [t, h] = queue.pop();
    if (done[h] || t !== at[h]) continue;
    done[h] = true;
    const deadline = due[hexes[h]?.region as RegionId] ?? Infinity;
    for (const n of neighbours(h)) {
      if (done[n] || !walkable(w, n)) continue;
      // Out of `h`'s region once counted in `n` (the review of step 22b): past the stretch's middle.
      if (t + countedMilli(h, n, loaded) > deadline) continue;
      const next = t + stretchMilli(h, n, loaded);
      const known = at[n] as number;
      if (next < known || (next === known && h < (prev[n] as number))) {
        at[n] = next;
        prev[n] = h;
        queue.push([next, n]);
      }
    }
  }
  return { at, prev };
}

/** The way to `target` in a search: from the source it started at, both included. */
function wayTo(prev: readonly number[], target: number): number[] {
  const way: number[] = [];
  for (let i = target; i !== -1; i = prev[i] as number) way.push(i);
  return way.reverse();
}

/**
 * A recalled member's way out from where they are, setting off at `start` (thousandths of a tick; by
 * default the start of this tick): home if a way leads there in time, else to the nearest `safe` land
 * reached in time (`home: false`; standing in safe land already, they stay: a way of one hex); null
 * where neither exists (they wait where they are). `loaded`: at the loaded pace (by default with the
 * member's load). First the way of the member's own network (as for
 * anybody: from a place, or from the end of the stretch they are on), if it is out of every threatened
 * region in time; otherwise the quickest over all land that is not `unsafe`, on along the stretch or
 * turned round. On a line (decision 193, the review of step 22b) the land under the member's point counts
 * as a place's does: with no way home, the nearest `safe` land may be where they stand or a point of the
 * line (`stop`); null only where none is reached in time, and then they wait where they are.
 */
export function escape(w: Working, m: WorkingMember, start = w.base.tick * MILLI, loaded = m.load !== null): Escape | null {
  const home = getMap().home;
  const due = deadlines(w);
  const sources = sourcesOf(w, m, start, due);
  // The member's own way home, if it is out in time (from a place, or from the end of the stretch).
  const own = sources[0] as Source;
  if (walkable(w, own.hex)) {
    const way = wayBetween(networkFor(w, m), own.hex, home);
    const times = way ? timed(w, way, own.milli, own.latest, loaded, due) : null;
    if (way && times) return { way, home: true, turn: false, ...times, stop: null };
  }
  const { at, prev } = search(w, sources, loaded, due);
  const result = (target: number): Escape => {
    const way = wayTo(prev, target);
    const first = way[0] as number;
    const source = sources.find((s) => s.hex === first) as Source;
    const times = timed(w, way, source.milli, source.latest, loaded, due) as { readonly arrives: number; readonly out: number };
    return { way, home: target === home, turn: m.where.kind !== 'place' && first === m.where.from && first !== m.where.to, ...times, stop: null };
  };
  if ((at[home] as number) < Infinity) return result(home);
  const hexes = getMap().hexes;
  let best = -1;
  for (let h = 0; h < HEX_COUNT; h++) {
    const region = hexes[h]?.region;
    if (region === undefined || w.status[region] !== 'safe' || (at[h] as number) === Infinity) continue;
    if (best === -1 || (at[h] as number) < (at[best] as number)) best = h;
  }
  // Decision 193 (the review of step 22b): on a line the land under the member's point counts, and so
  // does every point of the line. The nearest `safe` land is where they stand when it is `safe`, or the
  // first point of the line in `safe` land in either direction, where that is reached no later than the
  // nearest `safe` hex by an end (on equal times the point of the line, and on along it before back).
  if (m.where.kind === 'line') {
    const { from, to, mm } = m.where;
    const length = lineLength(from, to);
    const on = lineStop(w, from, to, mm, start, due);
    const back = lineStop(w, to, from, length - mm, start, due);
    const pick = on && (!back || on.milli <= back.milli) ? { stop: on, turn: false, a: from, b: to } : back ? { stop: back, turn: true, a: to, b: from } : null;
    if (pick && (best === -1 || pick.stop.milli <= (at[best] as number))) {
      // Out of threatened land when they reach the point (at once where they stand in safe land).
      return { way: [lineHexAt(pick.a, pick.b, pick.stop.mm)], home: false, turn: pick.turn, arrives: pick.stop.milli, out: pick.stop.milli, stop: pick.stop.mm };
    }
  }
  return best === -1 ? null : result(best);
}
