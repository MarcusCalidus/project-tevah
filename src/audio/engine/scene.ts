import type { Blow } from '../dsp/work.ts';
import { seededRandom } from '../rng.ts';
import type { Random } from '../rng.ts';
import type { Clock } from './transport.ts';

/**
 * From what the player sees to what is heard around the music: how loud the wind and each recorded layer are,
 * how often a bubble of tar rises and a tool strikes, and when. Nothing here touches the Web Audio API: the
 * sound is made by a `Bed` that is handed in (`ambience.ts` builds it), so that all of this can be tested
 * without a browser.
 *
 * Wind, tar and the tools are synthesized. The leaves, running water, birds, a herd and the murmur of a market
 * are recordings (decisions 110 and 138): this file says how loud each of them is, and a layer that has no
 * recording is not heard.
 */

/** The kinds of work the family does on the map (the tasks of the simulation that can be heard). */
export type Work = 'fell' | 'hew' | 'join' | 'haul' | 'gather_tar' | 'boil_tar' | 'coat' | 'farm';

/**
 * What is in view, as the controller reports it a few times a second. Every number is a share from 0, none, to
 * 1, all of it; what is left out counts as 0.
 */
export interface Scene {
  /** How much of the view is forest, water, open land and tar pit. */
  readonly land: { readonly forest?: number; readonly water?: number; readonly open?: number; readonly tarpit?: number };
  /** 0 is the farthest view, where the map lies flat; 1 is as near as the camera goes. */
  readonly nearness: number;
  /**
   * How much of each kind of work goes on in view. Its blows are planned here (`Mix.blows`); a blow that the
   * renderer shows is reported with `strike` besides.
   */
  readonly work?: Readonly<Partial<Record<Work, number>>>;
  /** A smith at work in view. */
  readonly smith?: number;
  /** A market and a herd of the household's animals in view. */
  readonly market?: number;
  readonly herd?: number;
  /** The turn of the year; not heard yet. */
  readonly season?: string;
}

/** The layers that are recordings, each one loop that runs without a break. */
export type Recording = 'leaves' | 'water' | 'birds' | 'herd' | 'market';
export const RECORDINGS: readonly Recording[] = ['leaves', 'water', 'birds', 'herd', 'market'];

/** What sounds, in numbers. */
export interface Mix {
  /** The layers that sound without a break, each from 0 to 1: the synthesized wind, and the recordings. */
  readonly wind: number;
  readonly leaves: number;
  readonly water: number;
  readonly birds: number;
  readonly herd: number;
  readonly market: number;
  /** Bubbles of tar in a second. */
  readonly bubbles: number;
  /**
   * Blows of each tool in a second that are planned here, for hands too far away to be seen moving: the whole
   * pace of the work from the farthest view, and less the nearer the view is, down to 15 in 100 of it at the
   * nearest. A blow that the renderer shows is not among them: it is reported when the tool lands (`strike`)
   * and sounds besides.
   */
  readonly blows: Readonly<Record<Blow, number>>;
  /** How near all of it sounds: 0 far and dull, 1 near and clear. */
  readonly nearness: number;
}

export const SILENT: Mix = { wind: 0, leaves: 0, water: 0, birds: 0, herd: 0, market: 0, bubbles: 0, blows: { axe: 0, adze: 0, mallet: 0, hammer: 0 }, nearness: 0 };

const share = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Blows in a second when the whole view is full of one kind of work, seen from far away. */
const PACE: Readonly<Record<Blow, number>> = { axe: 0.7, adze: 1.3, mallet: 1.1, hammer: 1.2 };
/** Bubbles in a second: a tar pit lying by itself, tar being gathered, tar on the boil. */
const PIT = 0.5;
const GATHERING = 1.2;
const BOILING = 2.6;
const MOST_BUBBLES = 3.5;

/** What a scene sounds like. No scene, no sound. */
export function mixOf(scene: Scene | undefined): Mix {
  if (!scene) return SILENT;
  const near = share(scene.nearness);
  const work = (kind: Work): number => share(scene.work?.[kind]);
  // From far away the single blow is lost in the air; close by, the renderer reports each blow that is seen.
  const unseen = 1 - 0.85 * near;
  return {
    // There is always some air. Open land has more of it than a forest, and so has a view from high up.
    wind: Math.min(1, 0.2 + 0.4 * share(scene.land.open) + 0.25 * (1 - near)),
    leaves: share(scene.land.forest) * (0.35 + 0.65 * near),
    water: share(scene.land.water) * (0.3 + 0.7 * near),
    // Birds carry further than the leaves they sit in. A herd and a market are heard where they are in view.
    birds: share(scene.land.forest) * (0.45 + 0.55 * near),
    herd: share(scene.herd) * (0.3 + 0.7 * near),
    market: share(scene.market) * (0.3 + 0.7 * near),
    bubbles: Math.min(MOST_BUBBLES, (PIT * share(scene.land.tarpit) + GATHERING * work('gather_tar') + BOILING * work('boil_tar')) * (0.4 + 0.6 * near)),
    blows: {
      axe: PACE.axe * work('fell') * unseen,
      adze: PACE.adze * work('hew') * unseen,
      mallet: PACE.mallet * work('join') * unseen,
      hammer: PACE.hammer * share(scene.smith) * unseen,
    },
    nearness: near,
  };
}

/** Something that happens at a moment of the audio clock. */
export type AmbienceEvent =
  /** The wind swells and sinks again over `seconds`; the leaves follow it. */
  | { readonly kind: 'gust'; readonly time: number; readonly strength: number; readonly seconds: number }
  | { readonly kind: 'bubble'; readonly time: number; readonly take: number; readonly pan: number; readonly level: number }
  | { readonly kind: 'blow'; readonly time: number; readonly blow: Blow; readonly take: number; readonly pan: number; readonly level: number };

/** How many takes of each blow and of the bubble there are to choose from. */
export const BLOW_TAKES = 3;
export const BUBBLE_TAKES = 6;

export interface Planner {
  /**
   * What happens from `from` up to, not including, `until`, in the order of time. Called again and again with
   * times that follow each other; the rhythm of each tool goes on across the calls.
   */
  plan(mix: Mix, from: number, until: number): AmbienceEvent[];
}

/** One line of events that follow each other: its own draws, when its next event is due, and at which pace that was drawn. */
interface Line {
  readonly random: Random;
  next: number | undefined;
  /** The mean seconds between two events when `next` was drawn. */
  drawn: number;
}

/** The shortest time between two blows of one tool, and between two bubbles, whatever pace is asked for. */
const QUICKEST = 0.08;
const SOONEST = 0.12;

const BLOW_ORDER: readonly Blow[] = ['axe', 'adze', 'mallet', 'hammer'];

/**
 * Plans the events of the ambience. Every draw comes from the seed, each line of events from draws of its own,
 * so that more work of one kind does not move a single blow of another.
 */
export function createPlanner(seed: number): Planner {
  const line = (index: number): Line => ({ random: seededRandom(seed + 97 * index), next: undefined, drawn: 1 });
  const gusts = line(0);
  const bubbles = line(1);
  const blows = BLOW_ORDER.map((_blow, index) => line(20 + index));

  /**
   * Walks one line through the window: `gap` draws the seconds to the next event, `make` the event itself.
   * `mean` is the mean of those gaps at the pace of now, no shorter than the shortest gap there can be, or
   * nothing if the line is silent.
   */
  const walk = (out: AmbienceEvent[], of: Line, mean: number | undefined, from: number, until: number, gap: () => number, make: (time: number) => AmbienceEvent): void => {
    if (mean === undefined) {
      of.next = undefined;
      return;
    }
    if (of.next !== undefined && of.next >= from && mean !== of.drawn) {
      // The pace has changed since the next event was drawn, and what is left of the wait changes with it: a
      // little work that grows into much is heard now, not after the long wait of the little.
      of.next = from + ((of.next - from) * mean) / of.drawn;
    }
    // A line that begins, or was asleep, or whose wait has come to be no number (a pace without measure), begins
    // somewhere in its first gap and not on the dot.
    if (of.next === undefined || !(of.next >= from) || !Number.isFinite(of.next)) of.next = from + gap() * of.random();
    of.drawn = mean;
    while (of.next < until) {
      out.push(make(of.next));
      of.next += gap();
    }
  };

  return {
    plan(mix, from, until) {
      const out: AmbienceEvent[] = [];
      if (!(until > from) || !Number.isFinite(until - from)) return out;

      walk(out, gusts, mix.wind > 0 || mix.leaves > 0 ? 1 : undefined, from, until, () => 3 + 6 * gusts.random(), (time) => ({ kind: 'gust', time, strength: 0.4 + 0.6 * gusts.random(), seconds: 2 + 3 * gusts.random() }));

      // A bubble comes when it comes: unevenly, but never two in the same breath.
      walk(out, bubbles, mix.bubbles > 0 ? Math.max(SOONEST, 1 / mix.bubbles) : undefined, from, until, () => Math.max(SOONEST, (0.3 + 1.4 * bubbles.random()) / mix.bubbles), (time) => ({
        kind: 'bubble',
        time,
        take: Math.floor(bubbles.random() * BUBBLE_TAKES),
        pan: 0.8 * (bubbles.random() * 2 - 1),
        level: 0.5 + 0.5 * bubbles.random(),
      }));

      blows.forEach((of, index) => {
        const blow = BLOW_ORDER[index] as Blow;
        const pace = mix.blows[blow];
        // A worker keeps a rhythm, a little unevenly, and now and then straightens up for a moment.
        const gap = (): number => Math.max(QUICKEST, ((0.75 + 0.5 * of.random()) * (of.random() < 0.12 ? 2.2 : 1)) / pace);
        walk(out, of, pace > 0 ? Math.max(QUICKEST, 1 / pace) : undefined, from, until, gap, (time) => ({
          kind: 'blow',
          time,
          blow,
          take: Math.floor(of.random() * BLOW_TAKES),
          pan: 0.7 * (of.random() * 2 - 1),
          level: 0.55 + 0.45 * of.random(),
        }));
      });

      return out.sort((a, b) => a.time - b.time);
    },
  };
}

/** A blow that the player sees, named by the work it belongs to. */
export type Strike = 'fell' | 'hew' | 'join' | 'smith';

export interface StrikeOptions {
  /** Where on the screen it happens, from -1, the left edge, to 1, the right. In the middle if nothing is said. */
  readonly pan?: number;
  /** 0 far away, 1 as near as the camera goes. The nearness of the scene if nothing is said. */
  readonly nearness?: number;
}

export const TOOL: Readonly<Record<Strike, Blow>> = { fell: 'axe', hew: 'adze', join: 'mallet', smith: 'hammer' };

export interface Ambience {
  /** What is in view now. Without a scene the ambience fades to nothing: no map in view, or an instruction panel. */
  setScene(scene: Scene | undefined): void;
  /** A tool lands, now: the renderer calls this when the player sees it. Without a scene it is not heard. */
  strike(kind: Strike, options?: StrikeOptions): void;
  dispose(): void;
}

/** One blow of a tool as it is to sound. */
export interface BlowSound {
  readonly blow: Blow;
  readonly take: number;
  /** Time of the audio clock. */
  readonly time: number;
  readonly pan: number;
  readonly nearness: number;
  readonly level: number;
  /** A blow the player watches; the others are the work far away. */
  readonly seen: boolean;
}

/** The sounding side: the layers that never break off, and the single sounds, on the audio clock. */
export interface Bed {
  /**
   * Brings the layers to the levels of a mix from `at` on; `present` says whether there is a scene at all.
   * Without one everything fades, and a blow or a bubble that was handed over for a time after `at` never begins.
   */
  apply(mix: Mix, at: number, present: boolean): void;
  /** A gust or a bubble at its time; `nearness` is that of the scene. */
  run(event: Exclude<AmbienceEvent, { readonly kind: 'blow' }>, nearness: number): void;
  blow(sound: BlowSound): void;
  /** How many blows that were seen are sounding now. */
  seen(): number;
  dispose(): void;
}

/** Seconds that are planned ahead, and how often more is planned. */
export const AHEAD = 1.2;
export const TICK_MS = 250;
/** How many blows that were seen may sound at once: a crowd of workers is not a wall of noise. */
export const SEEN_AT_ONCE = 12;
/** Seconds within which the same tool does not land twice: two reports of one blow sound once. */
export const SAME_AGAIN = 0.03;
/** Seconds from a report to its sound: just enough for the audio clock to take it. */
const AT_ONCE = 0.01;

const between = (value: number | undefined, low: number, high: number, otherwise: number): number =>
  value !== undefined && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : otherwise;

/** Hands the events of a stretch of time to the bed. */
function hand(bed: Bed, events: readonly AmbienceEvent[], mix: Mix): void {
  for (const event of events) {
    if (event.kind === 'blow') bed.blow({ blow: event.blow, take: event.take, time: event.time, pan: event.pan, nearness: mix.nearness, level: event.level, seen: false });
    else bed.run(event, mix.nearness);
  }
}

/**
 * The ambience of a running game on a bed: it follows the scene and plans a little ahead by the audio clock,
 * as the player of the music does. While the clock stands still (a hidden page, or sound that the browser has
 * not woken), nothing more is planned: what was planned before, on a clock that has not run yet the first
 * moment of the scene, waits with the clock as the music does. A blow that is reported while it stands still
 * is not sounded, then or later.
 */
export function runAmbience(clock: Clock, bed: Bed, seed = 7001): Ambience {
  const planner = createPlanner(seed);
  const turn = new Map<Blow, number>();
  const last = new Map<Blow, number>();
  let mix = SILENT;
  let present = false;
  let planned = clock.currentTime;
  let disposed = false;

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    globalThis.clearInterval(timer);
    bed.dispose();
  }

  // A clock that tells no state is one that runs.
  const running = (): boolean => clock.state === undefined || clock.state === 'running';

  const pump = (): void => {
    // A closed context never sounds again.
    if (clock.state === 'closed') {
      dispose();
      return;
    }
    const until = clock.currentTime + AHEAD;
    if (present) hand(bed, planner.plan(mix, Math.max(planned, clock.currentTime + AT_ONCE), until), mix);
    planned = Math.max(planned, until);
  };

  const timer = globalThis.setInterval(pump, TICK_MS);

  return {
    setScene(scene) {
      if (disposed) return;
      mix = mixOf(scene);
      present = scene !== undefined;
      bed.apply(mix, clock.currentTime, present);
    },
    strike(kind, options) {
      // On a clock that stands still the blow would wait and sound when the clock runs again, long after the
      // tool was seen to land.
      if (disposed || !present || !running()) return;
      const blow = TOOL[kind];
      const now = clock.currentTime;
      if (now - (last.get(blow) ?? Number.NEGATIVE_INFINITY) < SAME_AGAIN || bed.seen() >= SEEN_AT_ONCE) return;
      last.set(blow, now);
      const take = turn.get(blow) ?? 0;
      turn.set(blow, take + 1);
      bed.blow({ blow, take, time: now + AT_ONCE, pan: between(options?.pan, -1, 1, 0), nearness: between(options?.nearness, 0, 1, mix.nearness), level: 1, seen: true });
    },
    dispose,
  };
}

/** A blow that is seen, for a stretch that is laid out ahead of time. */
export interface TimedStrike extends StrikeOptions {
  readonly kind: Strike;
  /** Seconds from the beginning. */
  readonly time: number;
}

/**
 * Lays out `seconds` of a scene on a bed at once, with the blows that are seen in it: for rendering ahead of
 * time, where there is no clock to wait for. If `until` is given, the scene is taken away at that second, as
 * when a panel opens over the map.
 */
export function layOut(bed: Bed, scene: Scene, seconds: number, strikes: readonly TimedStrike[] = [], until?: number, seed = 7001): void {
  const mix = mixOf(scene);
  bed.apply(mix, 0, true);
  hand(bed, createPlanner(seed).plan(mix, 0.05, seconds), mix);
  strikes.forEach((strike, take) =>
    bed.blow({ blow: TOOL[strike.kind], take, time: strike.time, pan: between(strike.pan, -1, 1, 0), nearness: between(strike.nearness, 0, 1, mix.nearness), level: 1, seen: true }),
  );
  if (until !== undefined && Number.isFinite(until)) bed.apply(SILENT, until, false);
}
