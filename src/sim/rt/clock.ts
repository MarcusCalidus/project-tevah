import { HURRY_PACE, LOADED_PACE, PACE, RT_TICK_LIMIT, WALK_MM_PER_TICK } from '../data/rt.ts';
import type { TerrainId } from '../ids.ts';

/*
 * Rules sections 3, 11 and 16: the walk's own clock. A member walks whole millimetres a tick, at the pace
 * of the land they enter; at a stretch's end what is left of the tick carries into the next stretch, scaled
 * by the two paces and rounded down to whole millimetres (walk.ts `walkWays`). The way out of a recall
 * (escape.ts) is counted with exactly that arithmetic (the second review of step 22b, point 1: it was
 * rounded up to thousandths of a tick and given one millimetre's time more, and so gave up members the
 * safety check would count out in time).
 *
 * A moment is a whole number of UNITs, UNIT to a tick: the least common multiple of every pace a recalled
 * member can hurry at (loaded or not, on every kind of land). Every moment a hurried walk reaches lies on
 * that grid, so every sum is exact. Tick T begins at T × UNIT; the state of tick T is where the members
 * stand at that moment.
 */

/** Whole millimetres a tick on a terrain (rules section 3), with a load and hurrying as given; null on water. */
export function paceMm(terrain: TerrainId, loaded: boolean, hurry: boolean): number | null {
  const pace = PACE[terrain];
  if (pace === null) return null;
  return Math.round(WALK_MM_PER_TICK * pace * (loaded ? LOADED_PACE : 1) * (hurry ? HURRY_PACE : 1));
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** The units of one tick: the least common multiple of every hurrying pace. */
export const UNIT: number = (() => {
  let unit = 1;
  for (const terrain of Object.keys(PACE) as TerrainId[]) {
    for (const loaded of [false, true]) {
      const speed = paceMm(terrain, loaded, true);
      if (speed !== null) unit = (unit / gcd(unit, speed)) * speed;
    }
  }
  // Every moment of a campaign, and every product the clock forms, stays a whole number below 2^53.
  if (!Number.isSafeInteger(unit * (RT_TICK_LIMIT + 1) * 2)) throw new Error('clock_unit_too_fine');
  return unit;
})();

/** The moment tick `tick` begins: where the members stand in the state of that tick. */
export const atTick = (tick: number): number => tick * UNIT;

/** The tick of the first state at or after a moment: the state in which a member who gets somewhere at `moment` stands there. */
export const stateAt = (moment: number): number => Math.ceil(moment / UNIT);

/**
 * The moment a member who is at a point at `moment` has walked `mm` more along one stretch at `speed`
 * millimetres a tick, as `walkWays` walks it: what is left of the tick in progress (none at a tick's very
 * start) is scaled to `speed` and rounded down, and from then on every tick gives `speed`.
 */
export function walkOn(moment: number, speed: number, mm: number): number {
  const step = UNIT / speed;
  if (!Number.isInteger(step)) throw new Error('clock_pace_off_grid');
  const end = stateAt(moment) * UNIT;
  const left = Math.floor(((end - moment) * speed) / UNIT);
  return end + (mm - left) * step;
}

/** The moment within the tick from state `tick` to the next at which `left` millimetres of it, at `speed`, are still to walk. */
export function momentLeft(tick: number, left: number, speed: number): number {
  const step = UNIT / speed;
  if (!Number.isInteger(step)) throw new Error('clock_pace_off_grid');
  return (tick + 1) * UNIT - left * step;
}
