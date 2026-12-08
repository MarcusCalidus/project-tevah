import { describe, expect, it } from 'vitest';
import { rt } from '../../../../src/sim/index.ts';
import { MAX_TICKS_PER_FRAME, SPEEDS, STOPPED, clockFrame, ticksPerSecond } from '../../../../src/app/rt/index.ts';
import type { ClockState, Speed } from '../../../../src/app/rt/index.ts';
import { harness, started } from './helpers.ts';

/** Uneven frame lengths in milliseconds (each exact in binary), none over the cap at any speed: 8 ticks at 4× are 200 ms. */
const UNEVEN = [16.5, 17, 33.25, 8, 50, 16.75, 4.5, 120, 16, 0.25, 66, 16.5, 190, 17.25, 1];

/** Runs frames of `UNEVEN` lengths, round and round, for `seconds` of real time; returns the ticks given. */
function run(speed: Speed, seconds: number): number {
  let clock: ClockState = STOPPED;
  let now = 5000;
  clock = clockFrame(clock, now, speed).clock;
  let ticks = 0;
  let left = seconds * 1000;
  for (let i = 0; left > 0; i++) {
    const dt = Math.min(UNEVEN[i % UNEVEN.length] as number, left);
    left -= dt;
    now += dt;
    const next = clockFrame(clock, now, speed);
    expect(next.ticks).toBeLessThanOrEqual(MAX_TICKS_PER_FRAME);
    ticks += next.ticks;
    clock = next.clock;
  }
  return ticks;
}

describe('the clock in ticks (rules section 1)', () => {
  it('gives exactly 10, 20 and 40 ticks a second at 1×, 2× and 4× over a long run of uneven frames', () => {
    expect(SPEEDS).toEqual([1, 2, 4]);
    expect(rt.TICKS_PER_SECOND).toBe(10);
    for (const speed of SPEEDS) {
      expect(ticksPerSecond(speed)).toBe(10 * speed);
      expect(run(speed, 600)).toBe(600 * 10 * speed);
      expect(run(speed, 61)).toBe(61 * 10 * speed);
    }
  });

  it('starts counting on its first frame and gives nothing for it', () => {
    const first = clockFrame(STOPPED, 1234, 4);
    expect(first.ticks).toBe(0);
    expect(first.clock).toEqual({ anchor: 1234, taken: 0 });
    // A quarter of a tick's time at 1× gives nothing yet, and nothing is lost: the rest comes with the next frame.
    const a = clockFrame(first.clock, 1234 + 25, 1);
    expect(a.ticks).toBe(0);
    const b = clockFrame(a.clock, 1234 + 100, 1);
    expect(b.ticks).toBe(1);
  });

  it('never gives more than the cap in one frame, and forgets the rest, fractions included', () => {
    const start = clockFrame(STOPPED, 0, 1).clock;
    // Ten seconds in one frame at 1× would be 100 ticks: eight are given, the other 92 are forgotten.
    const stalled = clockFrame(start, 10_000, 1);
    expect(stalled.ticks).toBe(MAX_TICKS_PER_FRAME);
    expect(stalled.clock).toEqual({ anchor: 10_000, taken: 0 });
    // Counting goes on from the stall: a tenth of a second later, one tick.
    expect(clockFrame(stalled.clock, 10_100, 1).ticks).toBe(1);
    // 8 ticks at 4× is 200 ms: a frame of 200 ms keeps the pace, one of 225 ms (9 ticks) loses one.
    expect(clockFrame(clockFrame(STOPPED, 0, 4).clock, 200, 4).ticks).toBe(8);
    const over = clockFrame(clockFrame(STOPPED, 0, 4).clock, 225, 4);
    expect(over.ticks).toBe(8);
    expect(clockFrame(over.clock, 250, 4).ticks).toBe(1);
  });

  it('on a slow machine time runs slower: at three frames a second at 4× it gives 24 ticks a second, never 40', () => {
    let clock = clockFrame(STOPPED, 0, 4).clock;
    let ticks = 0;
    for (let i = 1; i <= 30; i++) {
      const next = clockFrame(clock, (i * 1000) / 3, 4);
      ticks += next.ticks;
      clock = next.clock;
    }
    expect(ticks).toBe(30 * MAX_TICKS_PER_FRAME);
  });

  it('starts anew when the time source goes backwards', () => {
    const clock = clockFrame(STOPPED, 500, 1).clock;
    const back = clockFrame(clock, 100, 1);
    expect(back).toEqual({ clock: { anchor: 100, taken: 0 }, ticks: 0 });
  });
});

describe('the clock in the controller', () => {
  it('asks for no tick while paused: no frame loop runs, and frames that come anyway change nothing', async () => {
    const h = harness();
    const c = await started(h);
    expect(c.clock()).toMatchObject({ running: false, speed: 1 });
    expect(h.frameLoops()).toBe(0);
    for (let i = 0; i < 100; i++) h.advance(100);
    expect(c.view()?.tick).toBe(0);
  });

  it('runs at the speed chosen, and a change of speed or a pause empties the clock', async () => {
    const h = harness();
    const c = await started(h);
    // The first tick of a new campaign tells that the hull's design must be set, which pauses: step over it.
    await c.step(1);
    expect(c.clock().running).toBe(false);
    await c.dispatch({ type: 'resume' });
    expect(h.frameLoops()).toBe(1);
    for (let i = 0; i < 10; i++) h.advance(100);
    expect(c.view()?.tick).toBe(11);
    await c.dispatch({ type: 'set_speed', speed: 4 });
    h.advance(50);
    expect(c.view()?.tick).toBe(13);
    // Half a tick's time is pending at 4× (12.5 ms of 25); the change of speed forgets it.
    h.advance(12.5);
    await c.dispatch({ type: 'set_speed', speed: 2 });
    h.advance(37.5);
    expect(c.view()?.tick).toBe(13);
    h.advance(12.5);
    expect(c.view()?.tick).toBe(14);
    await c.dispatch({ type: 'pause' });
    expect(h.frameLoops()).toBe(0);
    expect(c.clock()).toMatchObject({ running: false, speed: 2 });
    h.now += 60_000;
    await c.dispatch({ type: 'resume' });
    // The minute that passed while paused is not caught up.
    h.advance(50);
    expect(c.view()?.tick).toBe(15);
  });

  it('refuses a speed that is not 1×, 2× or 4×', async () => {
    const c = await started(harness());
    expect(await c.dispatch({ type: 'set_speed', speed: 3 as Speed })).toEqual({ ok: false, reason: 'invalid_speed' });
    expect(c.clock().speed).toBe(1);
  });

  it('carries out the player’s actions at once, also while paused, without a tick', async () => {
    const c = await started(harness());
    expect(await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' })).toEqual({ ok: true });
    expect(c.view()?.members.find((m) => m.id === 'ham')?.role).toBe('farmer');
    expect(c.view()?.tick).toBe(0);
    expect(c.clock().running).toBe(false);
  });
});
