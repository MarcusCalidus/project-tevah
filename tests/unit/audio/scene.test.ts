import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOWS } from '../../../src/audio/dsp/work.ts';
import { AHEAD, BLOW_TAKES, BUBBLE_TAKES, RECORDINGS, SAME_AGAIN, SEEN_AT_ONCE, SILENT, TICK_MS, createPlanner, layOut, mixOf, runAmbience } from '../../../src/audio/engine/scene.ts';
import type { AmbienceEvent, Bed, BlowSound, Mix, Scene } from '../../../src/audio/engine/scene.ts';

const view = (scene: Partial<Scene>): Scene => ({ land: {}, nearness: 0.5, ...scene });

describe('what a scene sounds like', () => {
  it('is nothing without a scene', () => {
    expect(mixOf(undefined)).toEqual(SILENT);
    expect(Object.values(SILENT.blows).every((pace) => pace === 0)).toBe(true);
  });

  it('always has some air: more over open land, and more from high up', () => {
    const wind = (scene: Partial<Scene>): number => mixOf(view(scene)).wind;
    expect(wind({})).toBeGreaterThan(0);
    expect(wind({ land: { open: 1 } })).toBeGreaterThan(wind({ land: { forest: 1 } }));
    expect(wind({ nearness: 0 })).toBeGreaterThan(wind({ nearness: 1 }));
    expect(wind({ land: { open: 1 }, nearness: 0 })).toBeLessThanOrEqual(1);
  });

  it('has leaves and birds where there is forest and water where there is water, clearer from near by, and none of them where there is none', () => {
    expect(mixOf(view({ land: { open: 1 } }))).toMatchObject({ leaves: 0, water: 0, birds: 0, herd: 0, market: 0, bubbles: 0 });
    for (const [layer, land] of [['leaves', 'forest'], ['birds', 'forest'], ['water', 'water']] as const) {
      const of = (share: number, nearness: number): number => mixOf(view({ land: { [land]: share }, nearness }))[layer];
      expect(of(1, 0.5)).toBeGreaterThan(of(0.3, 0.5));
      expect(of(1, 1)).toBeGreaterThan(of(1, 0));
      expect(of(1, 0)).toBeGreaterThan(0);
      expect(of(1, 1)).toBeLessThanOrEqual(1);
    }
    // Birds carry further than the leaves they sit in.
    const far = mixOf(view({ land: { forest: 1 }, nearness: 0 }));
    expect(far.birds).toBeGreaterThan(far.leaves);
  });

  it('has a herd and a market where they are in view, clearer from near by, and neither from the land alone', () => {
    expect(mixOf(view({ land: { forest: 1, water: 1, open: 1, tarpit: 1 }, nearness: 1 }))).toMatchObject({ herd: 0, market: 0 });
    for (const layer of ['herd', 'market'] as const) {
      const of = (share: number, nearness: number): number => mixOf(view({ [layer]: share, nearness }))[layer];
      expect(of(1, 0.5)).toBeGreaterThan(of(0.3, 0.5));
      expect(of(1, 1)).toBeGreaterThan(of(1, 0));
      expect(of(1, 0)).toBeGreaterThan(0);
      expect(of(1, 1)).toBeLessThanOrEqual(1);
    }
    expect(mixOf(view({ herd: 1 })).market).toBe(0);
    expect(mixOf(view({ market: 1 })).herd).toBe(0);
  });

  it('gives every recorded layer a number, and nothing else is a recording', () => {
    expect([...RECORDINGS].sort()).toEqual(['birds', 'herd', 'leaves', 'market', 'water']);
    const full = mixOf({ land: { forest: 1, water: 1 }, nearness: 1, herd: 1, market: 1 });
    for (const layer of RECORDINGS) {
      expect(full[layer]).toBeGreaterThan(0);
      expect(SILENT[layer]).toBe(0);
    }
  });

  it('lets tar bubble slowly in a pit, more where it is gathered and most where it boils, but never in a flurry', () => {
    const bubbles = (scene: Partial<Scene>): number => mixOf(view({ nearness: 1, ...scene })).bubbles;
    expect(bubbles({ land: { tarpit: 1 } })).toBeGreaterThan(0);
    expect(bubbles({ work: { gather_tar: 1 } })).toBeGreaterThan(bubbles({ land: { tarpit: 1 } }));
    expect(bubbles({ work: { boil_tar: 1 } })).toBeGreaterThan(bubbles({ work: { gather_tar: 1 } }));
    expect(bubbles({ land: { tarpit: 1 }, work: { gather_tar: 1, boil_tar: 1 } })).toBeLessThanOrEqual(3.5);
  });

  it('gives each kind of work its tool: felling the axe, hewing the adze, joining the mallet, and the smith the hammer', () => {
    const blows = (scene: Partial<Scene>): Mix['blows'] => mixOf(view({ nearness: 0, ...scene })).blows;
    expect(blows({ work: { fell: 1 } })).toMatchObject({ adze: 0, mallet: 0, hammer: 0 });
    expect(blows({ work: { fell: 1 } }).axe).toBeGreaterThan(0);
    expect(blows({ work: { hew: 1 } }).adze).toBeGreaterThan(0);
    expect(blows({ work: { join: 1 } }).mallet).toBeGreaterThan(0);
    expect(blows({ smith: 1 }).hammer).toBeGreaterThan(0);
    expect(blows({ work: { haul: 1, coat: 1, farm: 1 }, market: 1, herd: 1 })).toEqual(SILENT.blows);
    // Felling is slow work, hewing quick.
    expect(blows({ work: { fell: 1 } }).axe).toBeLessThan(blows({ work: { hew: 1 } }).adze);
  });

  it('leaves the blows that the player can see to the renderer: near by, hardly any are planned', () => {
    const axe = (nearness: number): number => mixOf(view({ work: { fell: 1 }, nearness })).blows.axe;
    expect(axe(1)).toBeLessThan(0.2 * axe(0));
    expect(axe(0.5)).toBeLessThan(axe(0));
  });

  it('takes a share that is no number as none, and one outside 0 to 1 as the nearer of the two', () => {
    const wild = mixOf({ land: { forest: Number.NaN, water: 7, open: -2, tarpit: Number.POSITIVE_INFINITY }, nearness: Number.NaN, work: { fell: Number.NaN, hew: 9 }, smith: -1, herd: Number.NaN, market: 3 });
    for (const value of [wild.wind, wild.leaves, wild.water, wild.birds, wild.herd, wild.market, wild.bubbles, wild.nearness, ...Object.values(wild.blows)]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
    expect(wild).toMatchObject({ leaves: 0, birds: 0, herd: 0, nearness: 0, bubbles: 0 });
    expect(wild.water).toBe(mixOf({ land: { water: 1 }, nearness: 0 }).water);
    expect(wild.market).toBe(mixOf({ land: {}, nearness: 0, market: 1 }).market);
    expect(wild.blows.adze).toBe(mixOf({ land: {}, nearness: 0, work: { hew: 1 } }).blows.adze);
  });
});

describe('when things happen', () => {
  const busy: Mix = { wind: 0.5, leaves: 0.5, water: 0.5, birds: 0.5, herd: 0.5, market: 0.5, bubbles: 2, blows: { axe: 0.7, adze: 1.3, mallet: 1.1, hammer: 1.2 }, nearness: 0.3 };
  /** A minute of events, asked for a quarter of a second at a time, as the game asks. */
  const minute = (mix: Mix, seed = 1): AmbienceEvent[] => {
    const planner = createPlanner(seed);
    const out: AmbienceEvent[] = [];
    for (let from = 100; from < 160; from += 0.25) out.push(...planner.plan(mix, from, from + 0.25));
    return out;
  };
  const of = <K extends AmbienceEvent['kind']>(events: readonly AmbienceEvent[], kind: K): Extract<AmbienceEvent, { kind: K }>[] =>
    events.filter((event): event is Extract<AmbienceEvent, { kind: K }> => event.kind === kind);

  it('nothing happens when nothing sounds', () => {
    expect(minute(SILENT)).toEqual([]);
  });

  it('every event lies in the stretch that was asked for, and they come in the order of time', () => {
    const planner = createPlanner(5);
    for (let from = 0; from < 20; from += 1.5) {
      const events = planner.plan(busy, from, from + 1.5);
      for (const [index, event] of events.entries()) {
        expect(event.time).toBeGreaterThanOrEqual(from);
        expect(event.time).toBeLessThan(from + 1.5);
        expect(event.time).toBeGreaterThanOrEqual(events[index - 1]?.time ?? from);
      }
    }
    expect(planner.plan(busy, 30, 30)).toEqual([]);
    expect(planner.plan(busy, 30, 29)).toEqual([]);
  });

  it.each(BLOWS)('the %s strikes about as often as the mix says, in a rhythm: never twice in the same moment', (blow) => {
    const blows = of(minute(busy), 'blow').filter((event) => event.blow === blow);
    const pace = busy.blows[blow];
    expect(blows.length).toBeGreaterThan(0.6 * pace * 60);
    expect(blows.length).toBeLessThan(1.3 * pace * 60);
    for (const [index, event] of blows.entries()) {
      if (index > 0) expect(event.time - (blows[index - 1]?.time ?? 0)).toBeGreaterThan(0.7 / pace);
      expect(event.take).toBeGreaterThanOrEqual(0);
      expect(event.take).toBeLessThan(BLOW_TAKES);
      expect(Math.abs(event.pan)).toBeLessThanOrEqual(0.7);
      expect(event.level).toBeGreaterThan(0.5);
      expect(event.level).toBeLessThanOrEqual(1);
    }
    // No two blows are told to sound alike all the time.
    expect(new Set(blows.map((event) => event.take)).size).toBe(BLOW_TAKES);
  });

  it('bubbles rise unevenly, about as many as the mix says, and never two in the same breath', () => {
    const bubbles = of(minute(busy), 'bubble');
    expect(bubbles.length).toBeGreaterThan(0.6 * busy.bubbles * 60);
    expect(bubbles.length).toBeLessThan(1.5 * busy.bubbles * 60);
    const gaps = bubbles.slice(1).map((event, index) => event.time - (bubbles[index]?.time ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.12 - 1e-9);
    expect(Math.max(...gaps)).toBeGreaterThan(2 * Math.min(...gaps));
    expect(new Set(bubbles.map((event) => event.take)).size).toBe(BUBBLE_TAKES);
  });

  it('the wind swells every few seconds, for a few seconds', () => {
    const gusts = of(minute(busy), 'gust');
    expect(gusts.length).toBeGreaterThanOrEqual(6);
    expect(gusts.length).toBeLessThanOrEqual(20);
    for (const gust of gusts) {
      expect(gust.seconds).toBeGreaterThanOrEqual(2);
      expect(gust.seconds).toBeLessThanOrEqual(5);
      expect(gust.strength).toBeGreaterThan(0);
      expect(gust.strength).toBeLessThanOrEqual(1);
    }
  });

  it('plans nothing for a recording: it runs by itself, and only the leaves are told of the gusts', () => {
    // Water, birds, a herd and a market, and no air at all: nothing happens at any moment.
    expect(minute({ ...SILENT, water: 1, birds: 1, herd: 1, market: 1 })).toEqual([]);
    // Leaves alone have the gusts they swell with, and nothing else.
    const leaves = minute({ ...SILENT, leaves: 1 });
    expect(leaves.length).toBeGreaterThan(5);
    expect(leaves.every((event) => event.kind === 'gust')).toBe(true);
    // More of a recording changes nothing that is planned.
    expect(minute({ ...busy, water: 0, birds: 0, herd: 0, market: 0 })).toEqual(minute(busy));
  });

  it('is the same for the same seed, and another course of things for another', () => {
    expect(minute(busy, 3)).toEqual(minute(busy, 3));
    expect(minute(busy, 3)).not.toEqual(minute(busy, 4));
  });

  it('more work of one kind does not move a single blow of another', () => {
    const adze = (mix: Mix): number[] => of(minute(mix), 'blow').filter((event) => event.blow === 'adze').map((event) => event.time);
    expect(adze({ ...busy, blows: { ...busy.blows, axe: 0, mallet: 2 }, bubbles: 0 })).toEqual(adze(busy));
  });

  it('a little work that grows into much is heard at once at the pace of the much, and a pit that begins to boil bubbles at once', () => {
    const axe = (events: readonly AmbienceEvent[]): number[] => of(events, 'blow').filter((event) => event.blow === 'axe').map((event) => event.time);
    const still: Mix = { ...SILENT, wind: 0.2 };
    const felling = (pace: number): Mix => ({ ...still, blows: { ...SILENT.blows, axe: pace } });
    for (const seed of [1, 2, 3, 4, 5]) {
      // A sliver of felling at the edge of the view for one look, then all of it: a camera that pans.
      const planner = createPlanner(seed);
      planner.plan(felling(0.007), 100, 100.25);
      const after = axe(planner.plan(felling(0.7), 100.25, 220.25));
      // The longest wait between two blows at this pace is under four seconds.
      expect(after[0], String(seed)).toBeLessThan(104.25);
      const steady = axe(createPlanner(seed).plan(felling(0.7), 100.25, 220.25));
      expect(after.length, String(seed)).toBeGreaterThan(0.85 * steady.length);
      expect(after.length, String(seed)).toBeLessThan(1.15 * steady.length);

      const pit = createPlanner(seed);
      pit.plan({ ...still, bubbles: 0.002 }, 100, 100.25);
      const boiling = of(pit.plan({ ...still, bubbles: 2.6 }, 100.25, 160.25), 'bubble');
      expect(boiling.length, String(seed)).toBeGreaterThan(100);
      expect(boiling[0]?.time, String(seed)).toBeLessThan(102.25);
    }
  });

  it('much work that shrinks to a little does not go on at the pace of the much, and no change of pace plans a blow into the past', () => {
    const felling = (pace: number): Mix => ({ ...SILENT, wind: 0.2, blows: { ...SILENT.blows, axe: pace } });
    const planner = createPlanner(4);
    planner.plan(felling(0.7), 0, 30);
    const few = of(planner.plan(felling(0.007), 30, 90), 'blow');
    expect(few.length).toBeLessThanOrEqual(2);
    expect(few.every((event) => event.time >= 30)).toBe(true);
    // A pace that changes with every look, as it does while the camera moves.
    const moving = createPlanner(4);
    let last = 0;
    let count = 0;
    for (let from = 0; from < 120; from += 0.25) {
      for (const event of of(moving.plan(felling(0.2 + 0.5 * Math.abs(Math.sin(from))), from, from + 0.25), 'blow')) {
        expect(event.time).toBeGreaterThanOrEqual(from);
        expect(event.time).toBeGreaterThan(last);
        last = event.time;
        count++;
      }
    }
    // Between what the slowest and the quickest of those paces would give in two minutes.
    expect(count).toBeGreaterThan(20);
    expect(count).toBeLessThan(90);
  });

  it('comes to an end whatever is asked of it: a stretch without end is no stretch, and no pace makes a tool strike without pause', () => {
    const planner = createPlanner(3);
    expect(planner.plan(busy, 0, Number.POSITIVE_INFINITY)).toEqual([]);
    expect(planner.plan(busy, Number.NaN, 5)).toEqual([]);
    const frantic = of(planner.plan({ ...SILENT, wind: 0.2, blows: { ...SILENT.blows, axe: 1e9, hammer: Number.POSITIVE_INFINITY } }, 0, 2), 'blow');
    expect(frantic.length).toBeLessThan(60);
    for (const tool of ['axe', 'hammer'] as const) {
      const times = frantic.filter((event) => event.blow === tool).map((event) => event.time);
      expect(times.length).toBeGreaterThan(0);
      for (const [index, time] of times.entries()) if (index > 0) expect(time - (times[index - 1] as number)).toBeGreaterThan(0.05);
    }
    // And the tools are not lost for it: at a pace with a measure they strike on.
    const after = of(planner.plan({ ...SILENT, wind: 0.2, blows: { ...SILENT.blows, axe: 0.7, hammer: 1.2 } }, 2, 32), 'blow');
    for (const tool of ['axe', 'hammer'] as const) expect(after.filter((event) => event.blow === tool).length).toBeGreaterThan(8);
    expect(after.every((event) => Number.isFinite(event.time) && event.time >= 2)).toBe(true);
  });

  it('a tool that falls silent and begins again begins in a rhythm of its own, not on the dot', () => {
    const planner = createPlanner(9);
    planner.plan(busy, 0, 5);
    expect(of(planner.plan({ ...busy, blows: SILENT.blows }, 5, 10), 'blow')).toEqual([]);
    const again = of(planner.plan(busy, 10, 15), 'blow').filter((event) => event.blow === 'axe');
    expect(again.length).toBeGreaterThan(0);
    expect(again[0]?.time).toBeGreaterThan(10);
  });
});

/** The audio clock, moved by hand, and a bed that only writes down what it is told. */
function stand() {
  const clock = { currentTime: 50, state: 'running' };
  const applied: { mix: Mix; at: number; present: boolean }[] = [];
  const events: { kind: string; time: number; nearness: number }[] = [];
  const blows: BlowSound[] = [];
  const state = { seen: 0, disposed: 0 };
  const bed: Bed = {
    apply: (mix, at, present) => applied.push({ mix, at, present }),
    run: (event, nearness) => events.push({ kind: event.kind, time: event.time, nearness }),
    blow: (sound) => blows.push(sound),
    seen: () => state.seen,
    dispose: () => {
      state.disposed++;
    },
  };
  /** Lets the audio clock and the page's timers run on together. */
  const pass = (seconds: number): void => {
    for (let done = 0; done < seconds - 1e-9; done += TICK_MS / 1000) {
      clock.currentTime += TICK_MS / 1000;
      vi.advanceTimersByTime(TICK_MS);
    }
  };
  return { clock, applied, events, blows, state, bed, pass };
}

describe('the ambience follows the scene by the audio clock', () => {
  const forest: Scene = { land: { forest: 0.6, water: 0.2, tarpit: 0.2 }, nearness: 0.2, work: { fell: 0.5, hew: 0.5 } };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is silent until there is a scene, and nothing happens in that silence', () => {
    const { clock, applied, events, blows, bed, pass } = stand();
    const ambience = runAmbience(clock, bed);
    pass(10);
    expect(applied).toEqual([]);
    expect(events).toEqual([]);
    expect(blows).toEqual([]);
    ambience.dispose();
  });

  it('brings the layers to the scene at once, and plans what happens a little ahead and no further', () => {
    const { clock, applied, events, blows, bed, pass } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene(forest);
    expect(applied).toEqual([{ mix: mixOf(forest), at: 50, present: true }]);
    pass(20);
    const times = [...events.map((event) => event.time), ...blows.map((blow) => blow.time)];
    expect(times.length).toBeGreaterThan(10);
    expect(Math.min(...times)).toBeGreaterThan(50);
    expect(Math.max(...times)).toBeLessThan(clock.currentTime + AHEAD);
    expect(Math.max(...times)).toBeGreaterThan(clock.currentTime);
    // The work far away: each tool in the rhythm of the plan, none of them marked as seen.
    expect(new Set(blows.map((blow) => blow.blow))).toEqual(new Set(['axe', 'adze']));
    expect(blows.every((blow) => !blow.seen && blow.nearness === 0.2)).toBe(true);
    expect(new Set(events.map((event) => event.kind))).toEqual(new Set(['gust', 'bubble']));
    ambience.dispose();
  });

  it('plans nothing twice and nothing into the past, however late the page\'s timer comes: the time that was missed stays empty', () => {
    const steady = stand();
    const first = runAmbience(steady.clock, steady.bed);
    first.setScene(forest);
    steady.pass(12);
    first.dispose();

    // The same twelve seconds with a timer that is held up for two seconds, as on a busy page.
    const late = stand();
    const second = runAmbience(late.clock, late.bed);
    second.setScene(forest);
    late.pass(4);
    late.clock.currentTime += 2;
    late.pass(6);
    second.dispose();

    const axe = (blows: readonly BlowSound[]): number[] => blows.filter((blow) => blow.blow === 'axe').map((blow) => blow.time);
    const all = axe(late.blows);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort((a, b) => a - b)).toEqual(all);
    // Nothing was planned into the past while the timer was held up.
    expect(all.filter((time) => time > 54 + AHEAD && time < 56).length).toBe(0);
    expect(axe(steady.blows).length).toBeGreaterThan(all.length - 3);
  });

  it('plans nothing while the audio clock stands still: a hidden page', () => {
    const { clock, events, blows, bed, pass } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene(forest);
    pass(3);
    const before = events.length + blows.length;
    vi.advanceTimersByTime(60_000);
    expect(events.length + blows.length).toBe(before);
    pass(3);
    expect(events.length + blows.length).toBeGreaterThan(before);
    ambience.dispose();
  });

  it('fades to nothing without a scene and plans no more: no map in view, or an instruction panel', () => {
    const { clock, applied, events, blows, bed, pass } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene(forest);
    pass(3);
    ambience.setScene(undefined);
    expect(applied.at(-1)).toEqual({ mix: SILENT, at: clock.currentTime, present: false });
    const before = { events: events.length, blows: blows.length };
    pass(30);
    expect({ events: events.length, blows: blows.length }).toEqual(before);
    ambience.strike('fell');
    expect(blows.filter((blow) => blow.seen)).toEqual([]);
    // It comes back with the next scene, and nothing is planned for the time in between.
    ambience.setScene(forest);
    const back = clock.currentTime;
    pass(12);
    const since = [...events.slice(before.events), ...blows.slice(before.blows)];
    expect(since.length).toBeGreaterThan(5);
    expect(since.every((event) => event.time > back)).toBe(true);
    ambience.dispose();
  });

  it('sounds a blow that is seen at once, with its tool, its place and its nearness', () => {
    const { clock, blows, bed } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene({ land: {}, nearness: 0.7 });
    ambience.strike('fell', { pan: -0.4, nearness: 0.9 });
    clock.currentTime += 0.5;
    ambience.strike('hew');
    ambience.strike('join', { pan: 5, nearness: -2 });
    ambience.strike('smith', { pan: Number.NaN, nearness: Number.NaN });
    expect(blows.map((blow) => blow.blow)).toEqual(['axe', 'adze', 'mallet', 'hammer']);
    expect(blows.every((blow) => blow.seen && blow.level === 1)).toBe(true);
    expect(blows[0]).toMatchObject({ pan: -0.4, nearness: 0.9 });
    expect(blows[0]?.time).toBeGreaterThan(50);
    expect(blows[0]?.time).toBeLessThan(50.05);
    // Nothing said: in the middle, and as near as the scene. Outside the range: the nearer end. No number: as if nothing was said.
    expect(blows[1]).toMatchObject({ pan: 0, nearness: 0.7 });
    expect(blows[2]).toMatchObject({ pan: 1, nearness: 0 });
    expect(blows[3]).toMatchObject({ pan: 0, nearness: 0.7 });
    ambience.dispose();
  });

  it('sounds no blow that is seen while the audio clock stands still, and none of them when it runs again', () => {
    const { clock, blows, bed, pass } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene({ land: {}, nearness: 0.7 });
    // Asleep, cut off by a call, or closed: the picture goes on, and its blows would all sound at the waking.
    for (const state of ['suspended', 'interrupted', 'closed']) {
      clock.state = state;
      for (const kind of ['fell', 'hew', 'join', 'smith'] as const) ambience.strike(kind);
      clock.currentTime += 1;
    }
    expect(blows).toEqual([]);
    clock.state = 'running';
    pass(2);
    expect(blows).toEqual([]);
    ambience.strike('fell');
    expect(blows.map((blow) => blow.blow)).toEqual(['axe']);
    expect(blows[0]?.time).toBeGreaterThan(clock.currentTime);
    ambience.dispose();
  });

  it('takes a clock that tells no state as one that runs', () => {
    const { blows, bed } = stand();
    const ambience = runAmbience({ currentTime: 3 }, bed);
    ambience.setScene({ land: {}, nearness: 0.7 });
    ambience.strike('join');
    expect(blows.map((blow) => blow.blow)).toEqual(['mallet']);
    ambience.dispose();
  });

  it('never sounds the same blow of a tool twice running, and sounds two reports of one blow once', () => {
    const { clock, blows, bed } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene({ land: {}, nearness: 1 });
    ambience.strike('hew');
    ambience.strike('hew');
    clock.currentTime += SAME_AGAIN / 2;
    ambience.strike('hew');
    // Another tool in the same moment is another blow.
    ambience.strike('join');
    expect(blows.map((blow) => blow.blow)).toEqual(['adze', 'mallet']);
    for (let n = 0; n < 5; n++) {
      clock.currentTime += 0.4;
      ambience.strike('hew');
    }
    const takes = blows.filter((blow) => blow.blow === 'adze').map((blow) => blow.take % BLOW_TAKES);
    expect(takes).toHaveLength(6);
    for (const [index, take] of takes.entries()) if (index > 0) expect(take).not.toBe(takes[index - 1]);
    ambience.dispose();
  });

  it('lets no more blows sound at once than a listener can tell apart', () => {
    const { clock, blows, state, bed } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene({ land: {}, nearness: 1 });
    state.seen = SEEN_AT_ONCE;
    ambience.strike('fell');
    expect(blows).toEqual([]);
    state.seen = SEEN_AT_ONCE - 1;
    clock.currentTime += 0.1;
    ambience.strike('fell');
    expect(blows).toHaveLength(1);
    ambience.dispose();
  });

  it('frees everything when it is disposed of or when the context has been closed, once, and does nothing after', () => {
    const { clock, applied, blows, state, bed, pass } = stand();
    const ambience = runAmbience(clock, bed);
    ambience.setScene(forest);
    pass(1);
    clock.state = 'closed';
    ambience.strike('fell');
    expect(blows.filter((blow) => blow.seen)).toEqual([]);
    vi.advanceTimersByTime(TICK_MS);
    expect(state.disposed).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    const told = applied.length;
    ambience.setScene(forest);
    ambience.strike('hew');
    ambience.dispose();
    expect(applied).toHaveLength(told);
    expect(state.disposed).toBe(1);

    const other = stand();
    const second = runAmbience(other.clock, other.bed);
    second.dispose();
    second.dispose();
    expect(other.state.disposed).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a stretch of ambience laid out ahead of time', () => {
  it('has the scene from the start, everything the plan holds up to its end, and the blows that are seen at their times', () => {
    const { applied, events, blows, bed } = stand();
    const scene: Scene = { land: { water: 0.5, tarpit: 0.5 }, nearness: 0.4, work: { join: 1, boil_tar: 1 } };
    layOut(bed, scene, 20, [
      { kind: 'fell', time: 2 },
      { kind: 'fell', time: 3.5, pan: 0.5, nearness: 1 },
    ]);
    expect(applied).toEqual([{ mix: mixOf(scene), at: 0, present: true }]);
    expect(events.length).toBeGreaterThan(20);
    expect(events.every((event) => event.time > 0 && event.time < 20)).toBe(true);
    const seen = blows.filter((blow) => blow.seen);
    expect(seen.map((blow) => [blow.blow, blow.time, blow.pan, blow.nearness])).toEqual([
      ['axe', 2, 0, 0.4],
      ['axe', 3.5, 0.5, 1],
    ]);
    expect(seen[0]?.take).not.toBe(seen[1]?.take);
    expect(blows.filter((blow) => !blow.seen).every((blow) => blow.blow === 'mallet')).toBe(true);
    // The same every time.
    const again = stand();
    layOut(again.bed, scene, 20);
    expect(again.events).toEqual(events);
  });

  it('takes the scene away at a given second if one is named, after everything was handed over, and lays out nothing for a length that is none', () => {
    const { applied, events, bed } = stand();
    const scene: Scene = { land: { water: 0.5, tarpit: 0.5 }, nearness: 0.4, work: { boil_tar: 1 } };
    layOut(bed, scene, 10, [], 4);
    expect(applied).toEqual([
      { mix: mixOf(scene), at: 0, present: true },
      { mix: SILENT, at: 4, present: false },
    ]);
    expect(events.length).toBeGreaterThan(10);

    const endless = stand();
    layOut(endless.bed, scene, Number.POSITIVE_INFINITY, [], Number.NaN);
    expect(endless.events).toEqual([]);
    expect(endless.applied).toHaveLength(1);
  });
});
