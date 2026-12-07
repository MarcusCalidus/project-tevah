import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORDINGS, SILENT, mixOf } from '../../../src/audio/engine/scene.ts';
import type { Ambience, Bed, Recording, Scene } from '../../../src/audio/engine/scene.ts';

/** What a stand-in for a value that is steered has been told. */
interface Told {
  readonly told: { readonly value: number; readonly at: number }[];
}

/** A stand-in node: what it was connected to, and what its gain and its frequency were told. */
interface Wired {
  readonly gain: Told;
  readonly frequency: Told;
  readonly to: Wired[];
  disconnected: number;
}

/** What a stand-in source has written down. */
interface Source extends Wired {
  readonly options: { readonly buffer?: unknown; readonly loop?: boolean };
  started: number | undefined;
  /** Where in its sound it began, in seconds. */
  offset: number | undefined;
  stopped: boolean;
  /** When it was told to stop, if a time was named. */
  stopAt: number | undefined;
  end(): void;
}

/** A stand-in for a sound in memory: only its measures. */
interface Sound {
  readonly length: number;
  readonly duration: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  getChannelData(index: number): Float32Array;
}

/** The recorded layers as the game hands them in. */
interface Recordings {
  readonly layers: readonly Recording[];
  read(layer: Recording): Promise<ArrayBuffer>;
}

interface Game extends Ambience {
  use(recordings: Recordings | undefined): void;
  state(): Readonly<Record<Recording, string>>;
}

type RecordedBed = Bed & { loop(layer: Recording, buffer: Sound | undefined): void };

const RATE = 8000;

/**
 * The bed of the ambience on stand-ins for the browser's audio nodes: they connect to nothing and write down
 * when a source is started and stopped. What the bed sounds like is measured in renders; this is about what it
 * starts, takes back and frees.
 */
async function bench() {
  const sources: Source[] = [];
  const targets: { readonly value: number; readonly at: number }[] = [];
  const param = () => {
    const told: { readonly value: number; readonly at: number }[] = [];
    return {
      told,
      setTargetAtTime: (value: number, at: number) => {
        told.push({ value, at });
        targets.push({ value, at });
      },
    };
  };
  class Node implements Wired {
    readonly gain = param();
    readonly frequency = param();
    readonly to: Wired[] = [];
    disconnected = 0;
    connect(target?: Wired): void {
      if (target) this.to.push(target);
    }
    disconnect(): void {
      this.disconnected++;
    }
  }
  const places: Node[] = [];
  vi.stubGlobal('GainNode', Node);
  vi.stubGlobal('BiquadFilterNode', Node);
  vi.stubGlobal(
    'StereoPannerNode',
    class extends Node {
      constructor() {
        super();
        places.push(this);
      }
    },
  );
  vi.stubGlobal(
    'AudioBufferSourceNode',
    class extends Node implements Source {
      started: number | undefined;
      offset: number | undefined;
      stopped = false;
      stopAt: number | undefined;
      private ended: (() => void) | undefined;
      readonly options: Source['options'];
      constructor(_context: unknown, options: Source['options']) {
        super();
        this.options = options;
        sources.push(this);
      }
      addEventListener(_type: string, listener: () => void): void {
        this.ended = listener;
      }
      start(time = 0, offset = 0): void {
        this.started = time;
        this.offset = offset;
      }
      stop(time?: number): void {
        this.stopped = true;
        this.stopAt = time;
      }
      end(): void {
        this.ended?.();
      }
    },
  );
  /** A sound of so many seconds, with nothing in it. */
  const sound = (seconds: number, channels = 1): Sound => {
    const length = Math.round(seconds * RATE);
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, duration: length / RATE, numberOfChannels: channels, sampleRate: RATE, getChannelData: (index: number) => data[index] as Float32Array };
  };
  /** Every recording whose unpacking was begun, by the seconds it holds. */
  const unpacked: number[] = [];
  /** With `slow`, an unpacking does not end until the test lets it: the next of `held`. */
  const gate = { slow: false };
  const held: (() => void)[] = [];
  const context = {
    sampleRate: RATE,
    currentTime: 0,
    state: 'running',
    createBuffer: (channels: number, length: number) => sound(length / RATE, channels),
    // A file of so many bytes holds so many seconds of sound; one of no bytes cannot be unpacked.
    decodeAudioData: (bytes: ArrayBuffer): Promise<Sound> => {
      const seconds = bytes.byteLength;
      unpacked.push(seconds);
      const answer = (): Promise<Sound> => (seconds === 0 ? Promise.reject(new Error('no sound')) : Promise.resolve(sound(seconds)));
      return gate.slow ? new Promise((resolve, reject) => held.push(() => answer().then(resolve, reject))) : answer();
    },
  };
  vi.resetModules();
  // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
  const module = (await import(pathToFileURL(join(process.cwd(), 'src', 'audio', 'engine', 'ambience.ts')).href)) as {
    createBed(mixer: unknown): RecordedBed;
    createAmbience(mixer: unknown): Game;
    makeLoop(context: unknown, bytes: ArrayBuffer): Promise<Sound | undefined>;
    SHORTEST: number;
  };
  const mixer = { context, sound: new Node(), room: new Node() };
  /** The single sounds: everything that does not run on and on. */
  const single = (): Source[] => sources.filter((source) => !source.options.loop);
  /** The loops of recordings that were started: every run that goes on and on but the noise of the wind, which is the first. */
  const loops = (): Source[] => sources.filter((source) => source.options.loop).slice(1);
  return { module, mixer, context, sources, single, loops, places, targets, sound, unpacked, gate, held };
}

/** The bed alone, on the stand-ins. */
async function bedded() {
  const all = await bench();
  return { ...all, bed: all.module.createBed(all.mixer) };
}

/** The loop of `seconds` of recording, as long as the loop maker leaves it: both margins and the crossing are gone. */
const looped = (seconds: number): number => seconds - 2 * 0.05 - 1.5;
/** Lets everything that waits for a promise go on. */
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 60; turn++) await Promise.resolve();
};

const scene: Scene = { land: { tarpit: 1 }, nearness: 0.5, work: { fell: 1 } };
const blow = (time: number, seen = false) => ({ blow: 'axe', take: 0, time, pan: 0, nearness: 0.5, level: 1, seen }) as const;

describe('the bed of the ambience', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs its noise from the start and starts every single sound at its time', async () => {
    const { bed, sources, single } = await bedded();
    // One run of noise, for the wind: nothing else is made of noise.
    expect(sources.filter((source) => source.options.loop).map((source) => source.started)).toEqual([0]);
    bed.apply(mixOf(scene), 10, true);
    bed.blow(blow(10.4));
    bed.run({ kind: 'bubble', time: 10.9, take: 2, pan: 0.2, level: 0.8 }, 0.5);
    expect(single().map((source) => source.started)).toEqual([10.4, 10.9]);
    expect(single().every((source) => !source.stopped)).toBe(true);
  });

  it('takes back what has not begun when the scene is taken away, and lets what sounds fade: nothing falls into the silence of a panel', async () => {
    const { bed, single, places, targets } = await bedded();
    bed.apply(mixOf(scene), 10, true);
    bed.blow(blow(10.2));
    bed.blow(blow(10.9));
    bed.run({ kind: 'bubble', time: 11.1, take: 1, pan: 0, level: 1 }, 0.5);
    bed.blow(blow(10.95, true));
    expect(bed.seen()).toBe(1);

    // The panel opens at 10.5: the first blow sounds already, the others were planned for later.
    bed.apply(SILENT, 10.5, false);
    expect(single().map((source) => source.stopped)).toEqual([false, true, true, true]);
    expect(places.map((place) => place.disconnected)).toEqual([0, 1, 1, 1]);
    expect(bed.seen()).toBe(0);
    // Both sums go to nothing from that moment on.
    expect(targets.filter((target) => target.at === 10.5 && target.value === 0).length).toBeGreaterThanOrEqual(2);

    // A browser that says "ended" for a sound that was taken back frees nothing a second time.
    for (const source of single()) source.end();
    expect(places.map((place) => place.disconnected)).toEqual([1, 1, 1, 1]);
    expect(bed.seen()).toBe(0);
  });

  it('counts a blow that is seen until it is over, and frees each sound once', async () => {
    const { bed, single, places } = await bedded();
    bed.apply(mixOf(scene), 0, true);
    bed.blow(blow(1, true));
    bed.blow(blow(1.1, true));
    bed.blow(blow(1.2));
    expect(bed.seen()).toBe(2);
    single()[0]?.end();
    single()[0]?.end();
    expect(bed.seen()).toBe(1);
    expect(places.map((place) => place.disconnected)).toEqual([1, 0, 0]);
  });

  it('stops everything when it is disposed of: the noise, and every single sound that was still to come or sounding', async () => {
    const { bed, sources } = await bedded();
    bed.apply(mixOf(scene), 0, true);
    bed.blow(blow(0.5));
    bed.blow(blow(3, true));
    bed.dispose();
    expect(sources.every((source) => source.stopped)).toBe(true);
    expect(bed.seen()).toBe(0);
  });
});

describe('the recorded layers of the bed', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** From the run of a loop to the nodes it sounds through: the gain it comes up on, its tone, and what follows. */
  const chain = (run: Source | undefined): Wired[] => {
    const out: Wired[] = [];
    for (let node = run?.to[0]; node; node = node.to[0]) out.push(node);
    return out;
  };

  it('plays the loop of a layer from when it is handed in, again and again, each layer from another place in its loop', async () => {
    const { bed, context, loops, sound } = await bedded();
    expect(loops()).toEqual([]);
    context.currentTime = 12;
    const water = sound(30);
    const leaves = sound(30);
    bed.loop('water', water);
    bed.loop('leaves', leaves);
    expect(loops().map((run) => [run.options.buffer, run.options.loop, run.started])).toEqual([
      [water, true, 12],
      [leaves, true, 12],
    ]);
    for (const run of loops()) {
      expect(run.offset).toBeGreaterThanOrEqual(0);
      expect(run.offset).toBeLessThan(30);
      expect(run.stopped).toBe(false);
    }
    expect(loops()[0]?.offset).not.toBe(loops()[1]?.offset);
    // It comes up from nothing, so that a recording that arrives late does not jump in.
    expect(chain(loops()[0])[0]?.gain.told).toEqual([{ value: 1, at: 12 }]);
    // A recording that holds no sound is no loop.
    bed.loop('birds', sound(0));
    expect(loops()).toHaveLength(2);
  });

  it('is the same every time: the same layers begin at the same places', async () => {
    // One after the other: each bench puts its own stand-ins in the place of the browser's nodes.
    const first = await bedded();
    for (const layer of RECORDINGS) first.bed.loop(layer, first.sound(40));
    const second = await bedded();
    for (const layer of RECORDINGS) second.bed.loop(layer, second.sound(40));
    expect(first.loops()).toHaveLength(RECORDINGS.length);
    expect(first.loops().map((run) => run.offset)).toEqual(second.loops().map((run) => run.offset));
    expect(new Set(first.loops().map((run) => run.offset)).size).toBe(RECORDINGS.length);
  });

  it('brings each layer to the level of the scene, dull from far away and clearer from near by, and never the whole of it', async () => {
    const { bed, loops, sound } = await bedded();
    bed.loop('water', sound(30));
    bed.loop('birds', sound(30));
    const [, waterTone, waterLevel] = chain(loops()[0]);
    const [, birdsTone, birdsLevel] = chain(loops()[1]);
    const last = (told: Told | undefined): number | undefined => told?.told.at(-1)?.value;

    bed.apply(mixOf({ land: { water: 1 }, nearness: 1 }), 5, true);
    const full = last(waterLevel?.gain) as number;
    const clear = last(waterTone?.frequency) as number;
    expect(full).toBeGreaterThan(0);
    expect(full).toBeLessThan(0.5);
    // No forest in view: the birds are there and are not heard.
    expect(last(birdsLevel?.gain)).toBe(0);

    bed.apply(mixOf({ land: { water: 0.3 }, nearness: 1 }), 6, true);
    expect(last(waterLevel?.gain)).toBeGreaterThan(0);
    expect(last(waterLevel?.gain)).toBeLessThan(full);

    bed.apply(mixOf({ land: { water: 1, forest: 1 }, nearness: 0 }), 7, true);
    const dull = last(waterTone?.frequency) as number;
    expect(dull).toBeLessThan(clear / 2);
    expect(last(birdsTone?.frequency)).toBe(dull);
    expect(last(birdsLevel?.gain)).toBeGreaterThan(0);
    // Its top is cut even at its clearest: a recording is never played with all of its highs.
    expect(clear).toBeLessThan(8000);
    expect(dull).toBeGreaterThan(1000);

    // Without a scene the levels go to nothing, and the tone is left where it was.
    const tones = waterTone?.frequency.told.length;
    bed.apply(SILENT, 8, false);
    expect(last(waterLevel?.gain)).toBe(0);
    expect(waterTone?.frequency.told.length).toBe(tones);
  });

  it('lets only the leaves swell with a gust, and only a little', async () => {
    const { bed, loops, sound } = await bedded();
    bed.loop('leaves', sound(30));
    bed.loop('water', sound(30));
    bed.apply(mixOf({ land: { forest: 1, water: 1 }, nearness: 1 }), 0, true);
    const leaves = chain(loops()[0]);
    const water = chain(loops()[1]);
    // The leaves have one more gain on their way than the water has: the one that swells.
    expect(leaves).toHaveLength(water.length + 1);
    bed.run({ kind: 'gust', time: 3, strength: 1, seconds: 4 }, 1);
    const swell = leaves[2]?.gain.told ?? [];
    expect(swell.map((told) => told.at)).toEqual([3.3, 5.3]);
    expect(swell[0]?.value).toBeGreaterThan(1);
    expect(swell[0]?.value).toBeLessThan(1.5);
    expect(swell[1]?.value).toBe(1);
    // Nothing on the water's way was told anything by the gust.
    expect(water.flatMap((node) => [...node.gain.told, ...node.frequency.told]).filter((told) => told.at >= 3)).toEqual([]);
  });

  it('lets a loop go softly when another takes its place or when it is taken away, and frees it when it is over', async () => {
    const { bed, context, loops, sound } = await bedded();
    context.currentTime = 10;
    const first = sound(30);
    const second = sound(20);
    bed.loop('water', first);
    context.currentTime = 20;
    bed.loop('water', second);
    const [old, next] = loops();
    expect(old?.stopAt).toBeGreaterThan(20);
    expect(old?.stopAt).toBeLessThan(21);
    expect(chain(old)[0]?.gain.told.at(-1)).toEqual({ value: 0, at: 20 });
    expect([next?.options.buffer, next?.started, next?.stopped]).toEqual([second, 20, false]);
    // Freed when the browser says it is over, not before: it still sounds while it goes.
    expect(chain(old)[0]?.disconnected).toBe(0);
    old?.end();
    expect(chain(old)[0]?.disconnected).toBe(1);

    context.currentTime = 30;
    bed.loop('water', undefined);
    expect(next?.stopAt).toBeGreaterThan(30);
    expect(loops()).toHaveLength(2);
    // Taken away twice is taken away once.
    bed.loop('water', undefined);
    expect(loops()).toHaveLength(2);
  });

  it('stops the loops with everything else when it is disposed of', async () => {
    const { bed, sources, sound } = await bedded();
    for (const layer of RECORDINGS) bed.loop(layer, sound(30));
    bed.dispose();
    expect(sources).toHaveLength(1 + RECORDINGS.length);
    expect(sources.every((source) => source.stopped)).toBe(true);
  });
});

describe('a recording made ready to play', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is unpacked and made into a loop: shorter by its margins and its crossing, with the channels it has, two at most', async () => {
    const { module, context, unpacked } = await bench();
    const loop = await module.makeLoop(context, new ArrayBuffer(20));
    expect(unpacked).toEqual([20]);
    expect(loop?.duration).toBeCloseTo(looped(20), 6);
    expect(loop?.numberOfChannels).toBe(1);
    for (const [channels, kept] of [[2, 2], [6, 2]] as const) {
      const wide = { ...context, decodeAudioData: () => Promise.resolve(context.createBuffer(channels, 10 * RATE)) };
      expect((await module.makeLoop(wide, new ArrayBuffer(10)))?.numberOfChannels).toBe(kept);
    }
  });

  it('is nothing if it cannot be unpacked, has no channel, or is too short to be a loop', async () => {
    const { module, context } = await bench();
    await expect(module.makeLoop(context, new ArrayBuffer(0))).resolves.toBeUndefined();
    const empty = { ...context, decodeAudioData: () => Promise.resolve(context.createBuffer(1, 0)) };
    await expect(module.makeLoop(empty, new ArrayBuffer(5))).resolves.toBeUndefined();
    const none = { ...context, decodeAudioData: () => Promise.resolve(context.createBuffer(0, 10 * RATE)) };
    await expect(module.makeLoop(none, new ArrayBuffer(5))).resolves.toBeUndefined();
    // A scrap of a file would only buzz, and a few seconds are heard to come round: four seconds is the least.
    expect(module.SHORTEST).toBe(4);
    await expect(module.makeLoop(context, new ArrayBuffer(3))).resolves.toBeUndefined();
    const scrap = { ...context, decodeAudioData: () => Promise.resolve(context.createBuffer(1, 40)) };
    await expect(module.makeLoop(scrap, new ArrayBuffer(5))).resolves.toBeUndefined();
    expect((await module.makeLoop(context, new ArrayBuffer(4)))?.duration).toBeCloseTo(4 - 2 * 0.05 - (4 - 2 * 0.05) / 4, 6);
  });
});

describe('the ambience of a game and the recordings it is handed', () => {
  /** Seconds of sound in the file of each layer: by its length a loop that plays is known. */
  const SECONDS: Readonly<Record<Recording, number>> = { leaves: 20, water: 24, birds: 28, herd: 32, market: 36 };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A game's ambience on the stand-ins, and recordings that write down what is read of them. */
  async function game() {
    const all = await bench();
    const ambience = all.module.createAmbience(all.mixer);
    /** Which layers sound, by the lengths of the loops that run and were not told to stop. */
    const sounding = (): Recording[] =>
      all
        .loops()
        .filter((run) => !run.stopped)
        .map((run) => RECORDINGS.find((layer) => Math.abs((run.options.buffer as Sound).duration - looped(SECONDS[layer])) < 1e-6) as Recording);
    const recordings = (layers: readonly Recording[], bad: readonly Recording[] = []) => {
      const read: Recording[] = [];
      const of: Recordings = {
        layers,
        read: (layer) => {
          read.push(layer);
          return bad.includes(layer) ? Promise.reject(new Error('gone')) : Promise.resolve(new ArrayBuffer(SECONDS[layer]));
        },
      };
      return { of, read };
    };
    return { ...all, ambience, sounding, recordings };
  }

  const river: Scene = { land: { water: 1 }, nearness: 0.5 };
  const woods: Scene = { land: { forest: 1, water: 0.5 }, nearness: 0.5 };
  const idle = { leaves: 'idle', water: 'idle', birds: 'idle', herd: 'idle', market: 'idle' };

  it('reads a layer when the scene first makes it heard, once, and plays it when it is ready', async () => {
    const { ambience, sounding, recordings } = await game();
    const { of, read } = recordings(RECORDINGS);
    ambience.use(of);
    await settled();
    // No scene: nothing is read, however many recordings there are.
    expect(read).toEqual([]);
    expect(ambience.state()).toEqual(idle);
    ambience.setScene({ land: { open: 1 }, nearness: 0.5 });
    await settled();
    // Open land: none of the recorded layers is heard, and none is read.
    expect(read).toEqual([]);

    ambience.setScene(river);
    expect(ambience.state()).toEqual({ ...idle, water: 'preparing' });
    expect(sounding()).toEqual([]);
    await settled();
    expect(read).toEqual(['water']);
    expect(ambience.state()).toEqual({ ...idle, water: 'ready' });
    expect(sounding()).toEqual(['water']);

    // The view moves on: what is new in it is read, the water is not read again, and a herd that is not in view never is.
    ambience.setScene(woods);
    ambience.setScene(woods);
    await settled();
    expect(read).toEqual(['water', 'leaves', 'birds']);
    expect(sounding()).toEqual(['water', 'leaves', 'birds']);
    ambience.setScene({ land: {}, nearness: 0.5, herd: 0.4, market: 0.2 });
    await settled();
    expect(read).toEqual(['water', 'leaves', 'birds', 'herd', 'market']);
    expect(ambience.state()).toEqual({ leaves: 'ready', water: 'ready', birds: 'ready', herd: 'ready', market: 'ready' });
    ambience.dispose();
  });

  it('asks for the bytes of every layer that is heard at once, and unpacks one recording at a time', async () => {
    const { ambience, sounding, recordings, unpacked, gate, held } = await game();
    const { of, read } = recordings(RECORDINGS);
    gate.slow = true;
    ambience.use(of);
    ambience.setScene(woods);
    await settled();
    // All three are asked for; all their bytes are there; and only the first is being unpacked.
    expect(read).toEqual(['leaves', 'water', 'birds']);
    expect(ambience.state()).toEqual({ ...idle, leaves: 'preparing', water: 'preparing', birds: 'preparing' });
    expect(unpacked).toEqual([SECONDS.leaves]);
    held.shift()?.();
    await settled();
    expect(unpacked).toEqual([SECONDS.leaves, SECONDS.water]);
    expect(ambience.state()).toEqual({ ...idle, leaves: 'ready', water: 'preparing', birds: 'preparing' });
    expect(sounding()).toEqual(['leaves']);
    held.shift()?.();
    await settled();
    expect(unpacked).toEqual([SECONDS.leaves, SECONDS.water, SECONDS.birds]);
    held.shift()?.();
    await settled();
    expect(held).toEqual([]);
    expect(sounding()).toEqual(['leaves', 'water', 'birds']);
    ambience.dispose();
  });

  it('is held up by no file that is slow or never comes: the other layers play, and so do the recordings that follow', async () => {
    const { ambience, sounding, recordings, unpacked, gate, held, loops } = await game();
    const asked: Recording[] = [];
    ambience.use({
      layers: ['leaves', 'water', 'birds'],
      // The file of the leaves never arrives.
      read: (layer) => {
        asked.push(layer);
        return layer === 'leaves' ? new Promise<ArrayBuffer>(() => undefined) : Promise.resolve(new ArrayBuffer(SECONDS[layer]));
      },
    });
    ambience.setScene(woods);
    await settled();
    expect(asked).toEqual(['leaves', 'water', 'birds']);
    expect(ambience.state()).toEqual({ ...idle, leaves: 'preparing', water: 'ready', birds: 'ready' });
    expect(sounding()).toEqual(['water', 'birds']);

    // An unpacking that never ends, of recordings that are then replaced: the new ones do not stand behind it.
    gate.slow = true;
    const stuck = recordings(['water']);
    ambience.use(stuck.of);
    await settled();
    expect(ambience.state()).toEqual({ ...idle, water: 'preparing' });
    gate.slow = false;
    const next = recordings(['water', 'leaves']);
    ambience.use(next.of);
    await settled();
    expect(next.read).toEqual(['leaves', 'water']);
    expect(ambience.state()).toEqual({ ...idle, leaves: 'ready', water: 'ready' });
    expect(sounding()).toEqual(['leaves', 'water']);
    expect(unpacked).toEqual([SECONDS.water, SECONDS.birds, SECONDS.water, SECONDS.leaves, SECONDS.water]);

    // The unpacking that hung ends after all, long after its recordings were replaced: its loop is not played.
    const begun = loops().length;
    held.shift()?.();
    await settled();
    expect(held).toEqual([]);
    expect(loops()).toHaveLength(begun);
    expect(sounding()).toEqual(['leaves', 'water']);
    expect(ambience.state()).toEqual({ ...idle, leaves: 'ready', water: 'ready' });
    ambience.dispose();
  });

  it('asks for nothing and begins nothing under a panel: bytes that come then are unpacked, and the loop begins with the scene that follows', async () => {
    const { ambience, sounding, context, loops } = await game();
    const arriving = new Map<Recording, () => void>();
    const asked: Recording[] = [];
    ambience.use({
      layers: RECORDINGS,
      read: (layer) => {
        asked.push(layer);
        return new Promise((resolve) => arriving.set(layer, () => resolve(new ArrayBuffer(SECONDS[layer]))));
      },
    });
    context.currentTime = 10;
    ambience.setScene(river);
    await settled();
    expect(asked).toEqual(['water']);

    // The panel opens while the water is on its way, and its bytes arrive in the silence.
    context.currentTime = 11;
    ambience.setScene(undefined);
    arriving.get('water')?.();
    await settled();
    expect(ambience.state()).toEqual({ ...idle, water: 'ready' });
    expect(loops()).toEqual([]);
    // Nothing is asked for in the silence, whatever is handed in or wanted.
    ambience.use({ layers: RECORDINGS, read: (layer) => (asked.push(layer), Promise.reject(new Error('not now'))) });
    await settled();
    expect(asked).toEqual(['water']);
    expect(ambience.state()).toEqual(idle);

    // Again with recordings that stay: the loop that waited begins when the scene is back, and what is new in view is asked for then.
    const kept: Recordings = {
      layers: RECORDINGS,
      read: (layer) => {
        asked.push(layer);
        return new Promise((resolve) => arriving.set(layer, () => resolve(new ArrayBuffer(SECONDS[layer]))));
      },
    };
    ambience.use(kept);
    ambience.setScene(river);
    await settled();
    ambience.setScene(undefined);
    arriving.get('water')?.();
    await settled();
    expect(loops()).toEqual([]);
    context.currentTime = 20;
    ambience.setScene(woods);
    expect(sounding()).toEqual(['water']);
    expect(loops()[0]?.started).toBe(20);
    await settled();
    expect(asked).toEqual(['water', 'water', 'leaves', 'birds']);
    // Once begun, it is not begun again by the next scene.
    ambience.setScene(river);
    expect(loops()).toHaveLength(1);
    ambience.dispose();
  });

  it('takes a read that fails at once like one that fails later', async () => {
    const { ambience, sounding } = await game();
    ambience.use({
      layers: ['water', 'leaves'],
      read: (layer) => {
        if (layer === 'water') throw new Error('no such file');
        return Promise.resolve(new ArrayBuffer(SECONDS[layer]));
      },
    });
    ambience.setScene(woods);
    await settled();
    expect(ambience.state()).toEqual({ ...idle, leaves: 'ready', water: 'failed' });
    expect(sounding()).toEqual(['leaves']);
    ambience.dispose();
  });

  it('leaves a layer silent that cannot be read or unpacked, does not try it again, and plays the others', async () => {
    const { ambience, sounding, recordings, unpacked } = await game();
    const read: Recording[] = [];
    const { of } = recordings(['leaves', 'water', 'birds'], ['water']);
    ambience.use({
      layers: of.layers,
      // The file of the birds arrives and holds nothing that can be unpacked.
      read: (layer) => {
        read.push(layer);
        return layer === 'birds' ? Promise.resolve(new ArrayBuffer(0)) : of.read(layer);
      },
    });
    ambience.setScene(woods);
    await settled();
    expect(ambience.state()).toEqual({ ...idle, leaves: 'ready', water: 'failed', birds: 'failed' });
    expect(sounding()).toEqual(['leaves']);
    expect(unpacked).toEqual([SECONDS.leaves, 0]);
    ambience.setScene(river);
    ambience.setScene(woods);
    await settled();
    expect(read).toEqual(['leaves', 'water', 'birds']);
    ambience.dispose();
  });

  it('asks for no layer that there is no recording of', async () => {
    const { ambience, sounding, recordings } = await game();
    const { of, read } = recordings(['water']);
    ambience.use(of);
    ambience.setScene(woods);
    await settled();
    expect(read).toEqual(['water']);
    expect(ambience.state()).toEqual({ ...idle, water: 'ready' });
    expect(sounding()).toEqual(['water']);
    ambience.dispose();
  });

  it('begins anew with other recordings: what sounded goes, what was on its way is dropped, and the scene that is heard asks again', async () => {
    const { ambience, sounding, recordings, loops, unpacked } = await game();
    const first = recordings(RECORDINGS);
    ambience.use(first.of);
    ambience.setScene(river);
    await settled();
    expect(sounding()).toEqual(['water']);

    // Others are handed in while the scene is heard: the old water goes, and the new one is asked for without another scene.
    const arriving: (() => void)[] = [];
    const slow: Recording[] = [];
    const second: Recordings = {
      layers: ['water', 'leaves', 'birds'],
      read: (layer) => {
        slow.push(layer);
        return new Promise((resolve) => arriving.push(() => resolve(new ArrayBuffer(SECONDS[layer] + 1))));
      },
    };
    ambience.use(second);
    expect(sounding()).toEqual([]);
    expect(loops()[0]?.stopped).toBe(true);
    expect(slow).toEqual(['water']);
    expect(ambience.state()).toEqual({ ...idle, water: 'preparing' });
    ambience.setScene(woods);
    await settled();
    expect(slow).toEqual(['water', 'leaves', 'birds']);
    expect(ambience.state()).toEqual({ ...idle, leaves: 'preparing', water: 'preparing', birds: 'preparing' });

    // A third lot is handed in before the bytes of the second have come: when they come, they are not even unpacked.
    const third = recordings(['water']);
    ambience.use(third.of);
    for (const done of arriving) done();
    await settled();
    expect(unpacked).toEqual([SECONDS.water, SECONDS.water]);
    expect(third.read).toEqual(['water']);
    expect(first.read).toEqual(['water']);
    expect(sounding()).toEqual(['water']);
    expect(loops()).toHaveLength(2);
    expect(ambience.state()).toEqual({ ...idle, water: 'ready' });

    // The same recordings handed in again change nothing; none at all, and everything is silent.
    ambience.use(third.of);
    expect(sounding()).toEqual(['water']);
    ambience.use(undefined);
    expect(sounding()).toEqual([]);
    expect(ambience.state()).toEqual(idle);
    await settled();
    expect(third.read).toEqual(['water']);
    ambience.dispose();
  });

  it('reads nothing while there is no scene, as under a panel, and asks when the scene is back', async () => {
    const { ambience, recordings } = await game();
    ambience.setScene(river);
    ambience.setScene(undefined);
    const { of, read } = recordings(RECORDINGS);
    ambience.use(of);
    await settled();
    expect(read).toEqual([]);
    ambience.setScene(river);
    await settled();
    expect(read).toEqual(['water']);
    ambience.dispose();
  });

  it('reads and plays nothing more once it is disposed of', async () => {
    const { ambience, sounding, recordings, loops } = await game();
    const waiting: (() => void)[] = [];
    ambience.use({ layers: ['water'], read: () => new Promise((resolve) => waiting.push(() => resolve(new ArrayBuffer(SECONDS.water)))) });
    ambience.setScene(river);
    await settled();
    ambience.dispose();
    for (const done of waiting) done();
    await settled();
    expect(loops()).toEqual([]);
    const { of, read } = recordings(RECORDINGS);
    ambience.use(of);
    ambience.setScene(woods);
    await settled();
    expect(read).toEqual([]);
    expect(sounding()).toEqual([]);
  });
});
