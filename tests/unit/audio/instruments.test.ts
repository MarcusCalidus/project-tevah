import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Which strings the harp lets ring and which it stops, and that the harp and the drums compute their sounds once.
 * The instruments build Web Audio nodes; here stand-ins take their place and write down what is asked of them, so
 * that this can be seen without a browser.
 */

/** What the test uses of the harp (`Harp` in src/audio/engine/harp.ts). */
interface Harp {
  pluck(stroke: { midi: number; time: number; velocity: number; bass: boolean; rolled: boolean }): void;
  dispose(): void;
}

/** One request to bring a loudness to a value: who, to what, from when, and how fast. */
interface Asked {
  readonly pluck: number;
  readonly target: number;
  readonly at: number;
  readonly within: number;
}

let asked: Asked[] = [];
let plucks = 0;
/** How many sounds were computed and handed to the audio context as buffers. */
let buffers = 0;

class Node {
  connect(): void {}
  disconnect(): void {}
}
class Source extends Node {
  addEventListener(): void {}
  start(): void {}
  stop(): void {}
}
/** The harp makes one of these for every pluck and for nothing else: its loudness is what a damping turns down. */
class Loudness extends Node {
  readonly gain: { setTargetAtTime(target: number, at: number, within: number): void };
  constructor() {
    super();
    const pluck = plucks++;
    this.gain = { setTargetAtTime: (target, at, within) => asked.push({ pluck, target, at, within }) };
  }
}

const makeContext = () => ({
  sampleRate: 22050,
  createBuffer: (_channels: number, length: number) => {
    buffers++;
    return { getChannelData: () => new Float32Array(length) };
  },
});
const context = makeContext();

const G2 = 43;
const A2 = 45;
const D3 = 50;
const G3 = 55;
const D5 = 74;

/** Loaded by its path: the module's types need the browser's library, which the tests are checked without. */
const load = async <M>(file: string): Promise<M> => (await import(pathToFileURL(join(process.cwd(), 'src', 'audio', 'engine', file)).href)) as M;

beforeAll(() => {
  vi.stubGlobal('BiquadFilterNode', Node);
  vi.stubGlobal('StereoPannerNode', Node);
  vi.stubGlobal('AudioBufferSourceNode', Source);
  vi.stubGlobal('GainNode', Loudness);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the harp', () => {
  let createHarp: (context: unknown, output: unknown) => Harp;
  let harp: Harp;

  beforeAll(async () => {
    createHarp = (await load<{ createHarp: typeof createHarp }>('harp.ts')).createHarp;
  });
  beforeEach(() => {
    asked = [];
    plucks = 0;
    harp = createHarp(context, new Node());
  });

  const bass = (midi: number, time: number, rolled = false): void => harp.pluck({ midi, time, velocity: 0.6, bass: true, rolled });
  const upper = (midi: number, time: number): void => harp.pluck({ midi, time, velocity: 0.6, bass: false, rolled: false });

  it('lets the strings of a rolled bass chord ring together', () => {
    bass(G2, 1);
    bass(D3, 1.03, true);
    bass(G3, 1.06, true);
    expect(asked).toEqual([]);
  });

  it('stops every string of that chord when the next bass note is plucked, and not before', () => {
    bass(G2, 1);
    bass(D3, 1.03, true);
    bass(G3, 1.06, true);
    upper(D5, 2);
    expect(asked).toEqual([]);
    bass(A2, 4);
    expect(asked).toEqual([
      { pluck: 0, target: 0, at: 4, within: 0.07 },
      { pluck: 1, target: 0, at: 4, within: 0.07 },
      { pluck: 2, target: 0, at: 4, within: 0.07 },
    ]);
  });

  it('stops a single bass note at the next one, as a harpist damps the low strings', () => {
    bass(G2, 1);
    bass(D3, 3);
    bass(A2, 5);
    expect(asked).toEqual([
      { pluck: 0, target: 0, at: 3, within: 0.07 },
      { pluck: 1, target: 0, at: 5, within: 0.07 },
    ]);
  });

  it('stops a string that is plucked again, quickly and once', () => {
    upper(D5, 1);
    upper(D5, 2);
    bass(G2, 3);
    bass(G2, 4);
    expect(asked).toEqual([
      { pluck: 0, target: 0, at: 2, within: 0.012 },
      { pluck: 2, target: 0, at: 4, within: 0.012 },
    ]);
  });

  it('leaves the upper strings ringing over a new bass note', () => {
    upper(D5, 1);
    bass(G2, 2);
    bass(A2, 3);
    expect(asked.filter((request) => request.pluck === 0)).toEqual([]);
  });
});

describe('sounds that are computed', () => {
  it('a string of the harp is computed once for an audio context, however many pieces pluck it', async () => {
    const { createHarp } = await load<{ createHarp(context: unknown, output: unknown): Harp }>('harp.ts');
    const own = makeContext();
    const pluck = (harp: Harp, midi: number): void => harp.pluck({ midi, time: 1, velocity: 0.6, bass: false, rolled: false });
    buffers = 0;
    const first = createHarp(own, new Node());
    pluck(first, G3);
    pluck(first, G3);
    pluck(first, D5);
    expect(buffers).toBe(2);
    first.dispose();
    const second = createHarp(own, new Node());
    pluck(second, G3);
    pluck(second, D5);
    expect(buffers).toBe(2);
    pluck(second, G2);
    expect(buffers).toBe(3);
    // Another context may have another sample rate: it gets strings of its own.
    pluck(createHarp(makeContext(), new Node()), G3);
    expect(buffers).toBe(4);
  });

  it('the strokes of the drums are computed once for an audio context: four strokes in three takes each', async () => {
    const { createHandDrum } = await load<{ createHandDrum(context: unknown, output: unknown): { dispose(): void } }>('hand-drum.ts');
    const own = makeContext();
    buffers = 0;
    createHandDrum(own, new Node()).dispose();
    expect(buffers).toBe(12);
    createHandDrum(own, new Node()).dispose();
    expect(buffers).toBe(12);
    createHandDrum(makeContext(), new Node()).dispose();
    expect(buffers).toBe(24);
  });
});
