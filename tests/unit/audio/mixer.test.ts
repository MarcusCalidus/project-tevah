import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const file = (...parts: string[]): string => join(process.cwd(), 'src', 'audio', ...parts);

/** A node that only knows what it is, how loud it passes sound on and where to. */
class Node {
  readonly to: Node[] = [];
  /** What its loudness was told to go to, in order. */
  readonly targets: number[] = [];
  readonly gain: { value: number; setTargetAtTime(level: number): void };
  readonly kind: string;
  constructor(kind: string, level = 1) {
    this.kind = kind;
    this.gain = { value: level, setTargetAtTime: (target) => void this.targets.push(target) };
  }
  connect(node: Node): void {
    this.to.push(node);
  }
}

/** What the test uses of the mixer (`Mixer` in src/audio/engine/mixer.ts). */
interface Desk {
  readonly music: Node;
  readonly musicRoom: Node;
  readonly sound: Node;
  readonly room: Node;
  readonly limiter: Node;
  readonly output: Node;
  setVolume(volume: number): void;
  setRoom(level: number): void;
}

/** The mixer on stand-ins, with the loudspeakers it was connected to. */
async function desk() {
  vi.stubGlobal(
    'GainNode',
    class extends Node {
      constructor(_context: unknown, options?: { gain?: number }) {
        super('gain', options?.gain ?? 1);
      }
    },
  );
  vi.stubGlobal(
    'ConvolverNode',
    class extends Node {
      constructor() {
        super('room');
      }
    },
  );
  vi.stubGlobal(
    'DynamicsCompressorNode',
    class extends Node {
      constructor() {
        super('limiter');
      }
    },
  );
  const loudspeakers = new Node('loudspeakers');
  const context = {
    // A low rate: the room is computed for it, and the test does not listen.
    sampleRate: 8000,
    currentTime: 0,
    createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
  };
  // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
  const module = (await import(pathToFileURL(file('engine', 'mixer.ts')).href)) as { createMixer(context: unknown, destination: unknown): Desk };
  return { mixer: module.createMixer(context, loudspeakers), loudspeakers };
}

/** Every way from a node to the loudspeakers, as the nodes that are passed, the first and the last among them. */
function ways(from: Node, loudspeakers: Node): Node[][] {
  if (from === loudspeakers) return [[from]];
  return from.to.flatMap((next) => ways(next, loudspeakers).map((way) => [from, ...way]));
}

describe('the mixer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('brings every input to the loudspeakers by one way, at the same headroom, through the limiter and then the volume', async () => {
    const { mixer, loudspeakers } = await desk();
    for (const input of [mixer.music, mixer.musicRoom, mixer.sound, mixer.room]) {
      const found = ways(input, loudspeakers);
      // One way only: a second one would make it louder.
      expect(found).toHaveLength(1);
      const way = found[0] ?? [];
      expect(way.reduce((level, node) => level * node.gain.value, 1)).toBeCloseTo(0.55, 12);
      expect(way.slice(-3)).toEqual([mixer.limiter, mixer.output, loudspeakers]);
      expect(way.filter((node) => node.kind === 'limiter')).toHaveLength(1);
    }
  });

  it('sends what is dry past the room and what is for the room through it once', async () => {
    const { mixer, loudspeakers } = await desk();
    const rooms = (input: Node): number => (ways(input, loudspeakers)[0] ?? []).filter((node) => node.kind === 'room').length;
    expect([mixer.music, mixer.sound].map(rooms)).toEqual([0, 0]);
    expect([mixer.musicRoom, mixer.room].map(rooms)).toEqual([1, 1]);
  });

  it('keeps the music and the single sounds apart until the limiter', async () => {
    const { mixer, loudspeakers } = await desk();
    const music = ways(mixer.music, loudspeakers)[0] ?? [];
    const sounds = ways(mixer.sound, loudspeakers)[0] ?? [];
    expect(music.filter((node) => sounds.includes(node))).toEqual([mixer.limiter, mixer.output, loudspeakers]);
  });

  it('sets the volume between nothing and full, and the room from dry to as mixed and beyond', async () => {
    const { mixer, loudspeakers } = await desk();
    for (const volume of [0.4, 2, -1]) mixer.setVolume(volume);
    expect(mixer.output.targets).toEqual([0.4, 1, 0]);
    // What comes back from the room is the node behind it.
    const back = (ways(mixer.room, loudspeakers)[0] ?? []).find((node, index, way) => way[index - 1]?.kind === 'room');
    for (const level of [0, 0.5, -1]) mixer.setRoom(level);
    expect(back?.targets).toEqual([0, 0.5, 0]);
  });
});
