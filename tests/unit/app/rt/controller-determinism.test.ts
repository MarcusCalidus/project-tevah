import { describe, expect, it } from 'vitest';
import { rt } from '../../../../src/sim/index.ts';
import type { Pause, RtController, RtControllerAction, Speed } from '../../../../src/app/rt/index.ts';
import { harness, heldText, started, stepThrough } from './helpers.ts';
import type { Harness } from './helpers.ts';

const S = rt.SEASON_TICKS;

/** The player's actions, by the tick they are given at (rules section 16: the same seed and the same actions at the same ticks give the same game). */
const SCRIPT: ReadonlyMap<number, readonly RtControllerAction[]> = new Map([
  [
    0,
    [
      { type: 'set_role', member: 'ham', role: 'farmer' },
      { type: 'set_role', member: 'ham_wife', role: 'farmer' },
      { type: 'set_role', member: 'shem', role: 'farmer' },
    ],
  ],
  [37, [{ type: 'set_role', member: 'noah', role: 'hewer' }]],
  [S + 13, [{ type: 'set_rest', on: false }, { type: 'set_design', section: 'hull', values: { hull_length: 300 } }]],
  [2 * S + 50, [{ type: 'set_rest', on: true }, { type: 'set_role', member: 'japheth', role: 'hauler' }]],
  [3 * S - 1, [{ type: 'set_role', member: 'noah', role: null }]],
]);
const END = 4 * S + 17;
const targets = [...SCRIPT.keys(), END].sort((a, b) => a - b);

async function act(c: RtController, tick: number): Promise<void> {
  for (const action of SCRIPT.get(tick) ?? []) expect(await c.dispatch(action), JSON.stringify(action)).toEqual({ ok: true });
}

/** Plays the script with the test hook's `step` only: the game never runs. */
async function byStep(h: Harness): Promise<string> {
  const c = await started(h);
  for (const target of targets) {
    await stepThrough(c, target - (c.view()?.tick ?? 0));
    expect(c.view()?.tick).toBe(target);
    await act(c, target);
  }
  return heldText(h, c);
}

/** Frame lengths in milliseconds, uneven, each exact in binary and none over the cap at 4×. */
const FRAMES = [16.5, 17, 33.25, 8, 50, 16.75, 4.5, 120, 16, 0.25, 66, 190, 17.25, 1];
const SPEED_CHANGES: readonly Speed[] = [2, 4, 1, 4, 2];

/**
 * Plays the script in real time: uneven frames, the speed changed now and then, the player pausing now
 * and then, and every pause answered with `resume`. Near a tick of the script the frames are one tick
 * long, so that the actions come at exactly their ticks, as a player's would at whatever tick they came.
 */
async function byClock(h: Harness): Promise<string> {
  const c = await started(h);
  let speed: Speed = 1;
  let frame = 0;
  for (const target of targets) {
    for (;;) {
      const tick = c.view()?.tick ?? 0;
      if (tick === target) break;
      expect(tick).toBeLessThan(target);
      if (!c.clock().running) await c.dispatch({ type: 'resume' });
      frame += 1;
      if (frame % 97 === 0) {
        speed = SPEED_CHANGES[(frame / 97) % SPEED_CHANGES.length] as Speed;
        await c.dispatch({ type: 'set_speed', speed });
      }
      if (frame % 131 === 0) {
        await c.dispatch({ type: 'pause' });
        h.now += 5000;
        await c.dispatch({ type: 'resume' });
      }
      h.advance(target - tick <= 8 ? 1000 / (10 * speed) : (FRAMES[frame % FRAMES.length] as number));
    }
    await act(c, target);
  }
  return heldText(h, c);
}

describe('the same seed and the same actions at the same ticks give the same game (rules section 16)', () => {
  it('whatever the frames, the speeds and the pauses were, and with either switch on or off', async () => {
    const reference = await byStep(harness());
    expect(reference.startsWith('{"formatVersion":6,')).toBe(true);
    expect(await byClock(harness())).toBe(reference);
    const switched = harness();
    switched.options = { pauseAtSeasonEnd: true, pauseOnAlert: false };
    expect(await byClock(switched)).toBe(reference);
    const stepSwitched = harness();
    stepSwitched.options = { pauseAtSeasonEnd: true };
    expect(await byStep(stepSwitched)).toBe(reference);
  });

  it('the test hook’s step takes the clock’s path: the same text after 600 ticks of step as after 600 ticks of the clock', async () => {
    const a = harness();
    const stepped = await started(a);
    const stops = await stepThrough(stepped, 600);
    expect(stepped.view()?.tick).toBe(600);
    const b = harness();
    const clocked = await started(b);
    await clocked.dispatch({ type: 'set_speed', speed: 4 });
    const pauses: Pause[] = [];
    for (let i = 0; (clocked.view()?.tick ?? 0) < 600; i++) {
      if (!clocked.clock().running) {
        pauses.push(...clocked.clock().pausedBy.filter((p) => p.cause !== 'start'));
        await clocked.dispatch({ type: 'resume' });
      }
      b.advance(600 - (clocked.view()?.tick ?? 0) <= 8 ? 25 : (FRAMES[i % FRAMES.length] as number));
    }
    expect(clocked.view()?.tick).toBe(600);
    // The same pauses on the way, from the same events, at the same ticks: the steps stopped where the clock did.
    expect(pauses).toEqual(stops);
    expect(stops.length).toBeGreaterThan(0);
    expect(await heldText(b, clocked)).toBe(await heldText(a, stepped));
  });

  it('the campaign text survives a JSON round trip, and the view is plain data', async () => {
    const h = harness();
    const c = await started(h);
    await stepThrough(c, S + 3);
    const text = await heldText(h, c);
    expect(JSON.stringify(JSON.parse(text))).toBe(text);
    const view = c.view();
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    expect(JSON.parse(JSON.stringify(c.clock()))).toEqual(c.clock());
    expect(JSON.parse(JSON.stringify(c.seasonEvents()))).toEqual(c.seasonEvents());
  });
});
