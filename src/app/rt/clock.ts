import { rt } from '../../sim/index.ts';

/*
 * The clock of the game in real time (docs/rtwp-rules.md section 1). Pure: it is handed the time and
 * answers how many ticks are due; it reads no clock itself. A tick is one tenth of a second of game
 * time (rt.TICKS_PER_SECOND), so 10, 20 or 40 ticks are due a real second at 1×, 2× and 4×.
 *
 * The ticks due are counted from an anchor, never summed frame by frame: from the moment the clock
 * last started (`anchor`) the ticks due are floor(real time since then × ticks a second) minus those
 * already taken. So uneven frames lose nothing over a long run and no rounding error builds up.
 */

/** The speeds the player can choose: 1×, 2× and 4× (rules section 1). */
export const SPEEDS = Object.freeze([1, 2, 4] as const);
export type Speed = (typeof SPEEDS)[number];

/**
 * The most ticks one frame may ask for. What is due beyond it is forgotten: time runs slower instead
 * of the game running a burst of ticks after a stall (a busy machine, a debugger, a frame that came
 * late), and no rule is ever skipped to keep up (docs/rtwp-plan.md section 4, "Cost"). Eight ticks are
 * a fifth of a second of real time at 4×: down to five frames a second the game keeps its pace at
 * every speed; below that it runs slower. Measured under Node on a desktop Mac under heavy load
 * (2026-12-08, `tickCampaign` alone, 2000 ticks each from a new campaign and from carried-over
 * campaigns early, in the middle and late): a tick costs 24 to 42 µs in the median, 33 to 60 µs on
 * average, up to about 0.5 ms at the 99th percentile, and a few milliseconds, once 13 ms, at worst (a
 * garbage collection); a late campaign costs no more than an early one. Eight ticks are then about
 * 0.3 to 0.5 ms of a frame's 16 ms, and a frame that meets a collection is late once; the cap holds that
 * to eight ticks. A save at a save moment costs more (rules section 18, measured with the saves).
 */
export const MAX_TICKS_PER_FRAME = 8;

/** Where the clock stands: the moment it last started counting (null: not yet; the next frame starts it) and the ticks taken since. */
export interface ClockState {
  readonly anchor: number | null;
  readonly taken: number;
}

/** A clock that has forgotten everything: the next frame starts it, and no tick is due on that frame. */
export const STOPPED: ClockState = Object.freeze({ anchor: null, taken: 0 });

/** The ticks a real second asks for at a speed. */
export function ticksPerSecond(speed: Speed): number {
  return rt.TICKS_PER_SECOND * speed;
}

/**
 * One frame at real time `now` (milliseconds, from the injected time source): the ticks due, and the
 * clock after them. The first frame after `STOPPED` only starts counting. A time source that went
 * backwards starts counting anew. When more than MAX_TICKS_PER_FRAME are due, that many are given and
 * the rest is forgotten, fractions included: counting starts anew at `now`.
 */
export function clockFrame(clock: ClockState, now: number, speed: Speed): { readonly clock: ClockState; readonly ticks: number } {
  if (clock.anchor === null || !Number.isFinite(now) || now < clock.anchor) return { clock: { anchor: now, taken: 0 }, ticks: 0 };
  const due = Math.floor(((now - clock.anchor) * ticksPerSecond(speed)) / 1000) - clock.taken;
  if (due <= 0) return { clock, ticks: 0 };
  if (due > MAX_TICKS_PER_FRAME) return { clock: { anchor: now, taken: 0 }, ticks: MAX_TICKS_PER_FRAME };
  return { clock: { anchor: clock.anchor, taken: clock.taken + due }, ticks: due };
}

/** Whether a value is one of the speeds. */
export function isSpeed(value: unknown): value is Speed {
  return (SPEEDS as readonly unknown[]).includes(value);
}
