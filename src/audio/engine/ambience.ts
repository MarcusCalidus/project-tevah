import { seamless } from '../dsp/loop.ts';
import { BLOWS, renderBlow, renderBubble } from '../dsp/work.ts';
import type { Blow } from '../dsp/work.ts';
import { seededRandom } from '../rng.ts';
import { decode } from './decode.ts';
import { toBuffer } from './mixer.ts';
import type { Mixer } from './mixer.ts';
import type { Prepared } from './recorded.ts';
import { BLOW_TAKES, BUBBLE_TAKES, RECORDINGS, SILENT, layOut, runAmbience } from './scene.ts';
import type { Ambience, Bed, Mix, Recording, Scene, TimedStrike } from './scene.ts';

/**
 * What is heard around the music, in sound: the air, the leaves, running water, birds, a herd, a market, tar,
 * and the tools of the work. The wind, the tar and the tools are made here, from noise and from the computed
 * sounds of `dsp/work.ts`. The other five are recordings (decisions 110 and 138), one loop each, that are
 * handed in (`AmbientRecordings`): a layer that has no recording is not heard. `scene.ts` says how loud each
 * of them is and when things happen.
 *
 *   noise ─► wind ──────────────────┐
 *   a recording ─► tone ─► level ───┼─► layers ─┐
 *     (for each recorded layer)     ┘           ├─► mixer (sound)
 *   bubbles, blows ───────────────► things ─────┘   and a little of the things into the room
 *
 * Both sums fade with the scene. A recording is played as it is, low under the music: it is only dulled with
 * distance, never made brighter, and no room is added to the one it was recorded in.
 */

/** How loud the synthesized things are at their fullest, before the mixer. Set by measuring renders against the music. */
const LEVEL = { wind: 0.3, bubble: 0.15, far: 0.07, seen: 0.32 } as const;
/**
 * How loud each recording is at its fullest, before the mixer. The files are made alike in loudness (-23 LUFS),
 * so these numbers are what sets one layer against another. Set by measuring renders: with all of a layer in
 * view from near by, it lies about 19 to 21 LU under the music, and a forest with its leaves and its birds too.
 * The leaves were then taken down by 3 dB by ear.
 */
const RECORDED: Readonly<Record<Recording, number>> = { leaves: 0.115, water: 0.23, birds: 0.13, herd: 0.2, market: 0.2 };
/** Where a recording's top is cut, in Hz: far away, and as near as the camera goes. Never the whole of it: it stays soft. */
const DULL = 1500;
const CLEAR = 6500;
/** How much the recorded leaves swell with a gust of the wind, at its strongest. They have their own swells too. */
const LEAVES_SWELL = 0.25;
/** The share of bubbles and blows that goes into the room. */
const ROOM = 0.18;
/** Seconds in which the layers follow a change of the scene (time constants), and in which the whole comes and goes. */
const FOLLOW = 0.5;
const COME = 0.5;
const GO = 0.2;
/** Seconds in which a recording that arrives while the scene is heard comes up, and in which one that is taken away goes. */
const ARRIVE = 1;
const LEAVE = 0.6;
/** Seconds a recording must hold to be a loop: a shorter one is heard to come round, and a scrap of a file only buzzes. */
export const SHORTEST = 4;
const NOISE_SECONDS = 6;

interface Computed {
  readonly noise: AudioBuffer;
  readonly blows: ReadonlyMap<Blow, readonly AudioBuffer[]>;
  readonly bubbles: readonly AudioBuffer[];
}

const computed = new WeakMap<BaseAudioContext, Computed>();

/** The noise and the takes of every blow and bubble, computed once for an audio context. */
function computedFor(context: BaseAudioContext): Computed {
  let all = computed.get(context);
  if (!all) {
    const random = seededRandom(7003);
    const channel = (): Float32Array => Float32Array.from({ length: Math.round(NOISE_SECONDS * context.sampleRate) }, () => random() * 2 - 1);
    const blows = new Map<Blow, AudioBuffer[]>();
    for (const [index, blow] of BLOWS.entries()) {
      blows.set(
        blow,
        Array.from({ length: BLOW_TAKES }, (_take, take) => toBuffer(context, [renderBlow({ blow, sampleRate: context.sampleRate, seed: 700 + 10 * index + take })])),
      );
    }
    const bubbles = Array.from({ length: BUBBLE_TAKES }, (_take, take) => toBuffer(context, [renderBubble({ sampleRate: context.sampleRate, seed: 760 + take, size: take / (BUBBLE_TAKES - 1) })]));
    all = { noise: toBuffer(context, [channel(), channel()]), blows, bubbles };
    computed.set(context, all);
  }
  return all;
}

/** The loop of a recorded layer while it sounds: its run, and the gain it came up on. */
interface Playing {
  readonly run: AudioBufferSourceNode;
  readonly come: GainNode;
}

/** The place of one recorded layer in the sum. */
interface Line {
  readonly tone: BiquadFilterNode;
  readonly level: GainNode;
  readonly random: () => number;
  playing: Playing | undefined;
}

/**
 * The loop of a recording, ready to play: unpacked from the bytes of its file, with its end crossed into its
 * beginning. Nothing if it could not be unpacked, has no channel, or is too short to be a loop (`SHORTEST`).
 * What it holds is not listened to: a file of silence is a loop of silence. While it is made, the recording is
 * in memory more than once (as unpacked, as crossed, as the loop).
 */
export async function makeLoop(context: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer | undefined> {
  const sound = await decode(context, bytes);
  if (!sound || sound.numberOfChannels === 0 || !(sound.duration >= SHORTEST)) return undefined;
  const channels = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_channel, index) => sound.getChannelData(index));
  const loop = seamless(channels, sound.sampleRate);
  return loop[0]?.length ? toBuffer(context, loop) : undefined;
}

/** The bed of a game: the recordings of its layers are handed to it one by one, as they are made ready. */
export interface RecordedBed extends Bed {
  /** The loop of a layer from now on, or none. One that sounded goes quickly and softly. */
  loop(layer: Recording, buffer: AudioBuffer | undefined): void;
}

/** The bed of the ambience on a mixer. */
export function createBed(mixer: Mixer): RecordedBed {
  const { context } = mixer;
  const { noise, blows, bubbles } = computedFor(context);

  const layers = new GainNode(context, { gain: 0 });
  const things = new GainNode(context, { gain: 0 });
  const room = new GainNode(context, { gain: ROOM });
  layers.connect(mixer.sound);
  things.connect(mixer.sound);
  things.connect(room);
  room.connect(mixer.room);

  const source = new AudioBufferSourceNode(context, { buffer: noise, loop: true });

  // Wind: low and soft, with a middle that opens when it swells.
  const windLow = new BiquadFilterNode(context, { type: 'lowpass', frequency: 420, Q: 0.6 });
  const windTone = new BiquadFilterNode(context, { type: 'bandpass', frequency: 480, Q: 0.9 });
  const windSwell = new GainNode(context, { gain: 1 });
  const windLevel = new GainNode(context, { gain: 0 });
  source.connect(windLow);
  windLow.connect(windTone);
  windTone.connect(windSwell);
  windSwell.connect(windLevel);
  windLevel.connect(layers);

  // The recorded layers: each has its place in the sum from the start, and sounds once its loop is handed in.
  const leavesSwell = new GainNode(context, { gain: 1 });
  const lines = new Map<Recording, Line>();
  for (const [index, layer] of RECORDINGS.entries()) {
    const tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: DULL, Q: 0.5 });
    const level = new GainNode(context, { gain: 0 });
    if (layer === 'leaves') {
      tone.connect(leavesSwell);
      leavesSwell.connect(level);
    } else {
      tone.connect(level);
    }
    level.connect(layers);
    // Where in its loop a layer begins is drawn from a seed of its own: no two layers begin at their first sample together.
    lines.set(layer, { tone, level, random: seededRandom(7100 + index), playing: undefined });
  }
  /** Lets the loop of a layer go, softly, and frees it when it is silent. */
  const leave = (playing: Playing, at: number): void => {
    playing.come.gain.setTargetAtTime(0, at, LEAVE / 5);
    playing.run.addEventListener('ended', () => playing.come.disconnect());
    playing.run.stop(at + LEAVE);
  };

  source.start();

  /** Every single sound that was handed over and is not over: when it begins, and how it is freed. */
  const sounding = new Map<AudioBufferSourceNode, { readonly time: number; free(): void }>();
  let seen = 0;

  /** Plays one computed sound through a filter that dulls it with distance. */
  const once = (buffer: AudioBuffer | undefined, time: number, pan: number, open: number, level: number, counted: boolean): void => {
    if (!buffer) return;
    const one = new AudioBufferSourceNode(context, { buffer });
    const tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: open, Q: 0.5 });
    const gain = new GainNode(context, { gain: level });
    const place = new StereoPannerNode(context, { pan: Math.min(1, Math.max(-1, pan)) });
    one.connect(tone);
    tone.connect(gain);
    gain.connect(place);
    place.connect(things);
    if (counted) seen++;
    /** Once, when it is over or when it is taken back: a browser need not say that a sound has ended which never began. */
    const free = (): void => {
      if (!sounding.delete(one)) return;
      place.disconnect();
      if (counted) seen--;
    };
    sounding.set(one, { time, free });
    one.addEventListener('ended', free);
    one.start(time);
  };

  return {
    loop(layer, buffer) {
      const line = lines.get(layer);
      if (!line) return;
      const now = context.currentTime;
      if (line.playing) leave(line.playing, now);
      line.playing = undefined;
      if (!buffer || !(buffer.duration > 0)) return;
      const run = new AudioBufferSourceNode(context, { buffer, loop: true });
      const come = new GainNode(context, { gain: 0 });
      come.gain.setTargetAtTime(1, now, ARRIVE / 5);
      run.connect(come);
      come.connect(line.tone);
      run.start(now, line.random() * buffer.duration);
      line.playing = { run, come };
    },
    apply(mix, at, present) {
      windLevel.gain.setTargetAtTime(LEVEL.wind * mix.wind, at, FOLLOW);
      for (const [layer, line] of lines) {
        line.level.gain.setTargetAtTime(RECORDED[layer] * mix[layer], at, FOLLOW);
        // Without a scene the layers fade as they are: they are not dulled on their way out.
        if (present) line.tone.frequency.setTargetAtTime(DULL + (CLEAR - DULL) * mix.nearness, at, FOLLOW);
      }
      for (const sum of [layers, things]) sum.gain.setTargetAtTime(present ? 1 : 0, at, present ? COME : GO);
      if (present) return;
      // No scene: what sounds fades with the sums, and what has not begun never does. A blow planned for the
      // next second must not fall into the silence of a panel.
      for (const [one, { time, free }] of [...sounding]) {
        if (time <= at) continue;
        one.stop();
        free();
      }
    },
    run(event, nearness) {
      if (event.kind === 'gust') {
        // Up for the first half and down again; the leaves answer a moment later, and only a little.
        const half = event.seconds / 2;
        windSwell.gain.setTargetAtTime(1 + 0.9 * event.strength, event.time, half / 3);
        windSwell.gain.setTargetAtTime(1, event.time + half, half / 3);
        windTone.frequency.setTargetAtTime(480 + 260 * event.strength, event.time, half / 3);
        windTone.frequency.setTargetAtTime(480, event.time + half, half / 3);
        leavesSwell.gain.setTargetAtTime(1 + LEAVES_SWELL * event.strength, event.time + 0.3, half / 3);
        leavesSwell.gain.setTargetAtTime(1, event.time + 0.3 + half, half / 3);
      } else {
        once(bubbles[event.take % BUBBLE_TAKES], event.time, event.pan, 4000, LEVEL.bubble * event.level * (0.4 + 0.6 * nearness), false);
      }
    },
    blow({ blow, take, time, pan, nearness, level, seen: watched }) {
      // Far away a blow is dull and small; one that is watched from near by is clear.
      const open = watched ? 1500 + 9000 * nearness : 900 + 5000 * nearness ** 2;
      const loud = watched ? LEVEL.seen * (0.3 + 0.7 * nearness) : LEVEL.far * (0.5 + 0.5 * nearness);
      once(blows.get(blow)?.[take % BLOW_TAKES], time, pan, open, loud * level, watched);
    },
    seen: () => seen,
    dispose() {
      for (const [one, { free }] of [...sounding]) {
        one.stop();
        free();
      }
      for (const line of lines.values()) {
        line.playing?.run.stop();
        line.playing = undefined;
      }
      source.stop();
      layers.disconnect();
      things.disconnect();
      room.disconnect();
    },
  };
}

/**
 * The recorded layers, as the controller hands them in. Nothing in `src/audio` makes a request, and asking for
 * bytes here starts none: the game's own files arrive in the background from its start and nothing is fetched
 * later (decision 112, CONTRIBUTING section 5), so the controller answers from what has arrived.
 */
export interface AmbientRecordings {
  /** The layers there is a recording of. No other layer is asked for. */
  readonly layers: readonly Recording[];
  /**
   * The bytes of the recording of a layer: at once if its file has arrived, otherwise when it has. They are
   * asked for once for a layer, when that layer is first to be heard, because unpacking is what takes memory:
   * a herd that never comes into view is never unpacked. Several layers may be asked for at the same moment;
   * they are unpacked one after the other, as their bytes come, and bytes that never come hold up nothing else.
   */
  read(layer: Recording): Promise<ArrayBuffer>;
}

/** How far the recording of each layer is. One that has failed is not tried again while the same recordings are in use. */
export type AmbientState = Readonly<Record<Recording, Prepared>>;

/** The ambience of a running game: it follows the scene, and plays the recordings that are handed in. */
export interface RecordedAmbience extends Ambience {
  /** The recordings to play from now on, or none. Layers that sounded go quickly and softly. */
  use(recordings: AmbientRecordings | undefined): void;
  state(): AmbientState;
}

/** The ambience of a running game. */
export function createAmbience(mixer: Mixer): RecordedAmbience {
  const inner = createBed(mixer);
  let recordings: AmbientRecordings | undefined;
  const states = new Map<Recording, Prepared>();
  /** Loops that became ready while there was no scene: they begin with the next one, not in the silence. */
  const waiting = new Map<Recording, AudioBuffer>();
  /** Counts the recordings that were handed in: what was on its way for earlier ones is dropped when it arrives. */
  let round = 0;
  /**
   * One recording is unpacked at a time: unpacking takes memory, and nothing here is in a hurry. Only the
   * unpacking stands in this line. The bytes of every layer are waited for side by side, so that a file that
   * is slow to arrive, or never does, holds up no other layer.
   */
  let line: Promise<void> = Promise.resolve();
  let heard: Mix = SILENT;
  let present = false;
  let disposed = false;

  /**
   * Asks for the recording of every layer that the scene makes heard and that was not asked for yet. Only
   * while there is a scene: under a panel nothing is asked for, and a layer that is wanted then is asked for
   * when the scene is back.
   */
  const ask = (): void => {
    const using = recordings;
    if (!using || !present || disposed) return;
    for (const layer of RECORDINGS) {
      if (!(heard[layer] > 0) || states.has(layer) || !using.layers.includes(layer)) continue;
      states.set(layer, 'preparing');
      const mine = round;
      /** Still the recordings that this layer was asked of. */
      const current = (): boolean => mine === round && !disposed;
      /** The layer has its loop, or has none: a failure leaves it silent. */
      const done = (loop: AudioBuffer | undefined): void => {
        if (!current()) return;
        states.set(layer, loop ? 'ready' : 'failed');
        if (!loop) return;
        if (present) inner.loop(layer, loop);
        else waiting.set(layer, loop);
      };
      const unpack = async (bytes: ArrayBuffer): Promise<void> => {
        // Other recordings were handed in while this one waited its turn: it is not unpacked at all.
        if (!current()) return;
        let loop: AudioBuffer | undefined;
        try {
          loop = await makeLoop(mixer.context, bytes);
        } catch {
          loop = undefined;
        }
        done(loop);
      };
      let bytes: Promise<ArrayBuffer>;
      try {
        bytes = Promise.resolve(using.read(layer));
      } catch {
        done(undefined);
        continue;
      }
      bytes.then(
        (arrived) => {
          line = line.then(() => unpack(arrived)).catch(() => done(undefined));
        },
        () => done(undefined),
      );
    }
  };

  const bed: Bed = {
    apply(mix, at, here) {
      heard = mix;
      present = here;
      inner.apply(mix, at, here);
      if (!here) return;
      for (const [layer, loop] of waiting) inner.loop(layer, loop);
      waiting.clear();
      ask();
    },
    run: inner.run,
    blow: inner.blow,
    seen: inner.seen,
    dispose() {
      disposed = true;
      waiting.clear();
      inner.dispose();
    },
  };
  const ambience = runAmbience(mixer.context, bed);

  return {
    ...ambience,
    use(next) {
      if (next === recordings || disposed) return;
      round++;
      recordings = next;
      for (const layer of states.keys()) inner.loop(layer, undefined);
      states.clear();
      waiting.clear();
      // A new line: nothing of the recordings before stands in the way of these.
      line = Promise.resolve();
      ask();
    },
    state: () => ({
      leaves: states.get('leaves') ?? 'idle',
      water: states.get('water') ?? 'idle',
      birds: states.get('birds') ?? 'idle',
      herd: states.get('herd') ?? 'idle',
      market: states.get('market') ?? 'idle',
    }),
  };
}

/** The loops of the layers that have one, ready to play (`makeLoop`). */
export type Loops = Readonly<Partial<Record<Recording, AudioBuffer>>>;

/**
 * Schedules `seconds` of a scene at once, with the blows that are seen in it: for an offline context. If `until`
 * is given, the scene is taken away at that second. Of the recorded layers, those whose loops are given sound.
 */
export function scheduleAmbience(mixer: Mixer, scene: Scene, seconds: number, strikes: readonly TimedStrike[] = [], until?: number, loops: Loops = {}): void {
  const bed = createBed(mixer);
  for (const layer of RECORDINGS) bed.loop(layer, loops[layer]);
  layOut(bed, scene, seconds, strikes, until);
}
