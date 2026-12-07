import type { AmbientFiles, Recording } from './engine.ts';

/**
 * The five ambient recordings that ship (decisions 138, 140 and 143), as relative addresses into the
 * game's own `assets/audio/ambience/` (the build copies it to the root). One file per layer.
 */
export const AMBIENCE_FILES = {
  water: './audio/ambience/water/water-forest-stream.m4a',
  leaves: './audio/ambience/leaves/leaves-soft-wind.m4a',
  birds: './audio/ambience/birds/birds-forest.m4a',
  herd: './audio/ambience/herd/sheep-herd.m4a',
  market: './audio/ambience/market/market-a.m4a',
} as const satisfies Partial<Record<Recording, string>>;

export const AMBIENCE_LAYERS: readonly Recording[] = Object.keys(AMBIENCE_FILES) as Recording[];
const isLayer = (layer: Recording): layer is keyof typeof AMBIENCE_FILES => Object.hasOwn(AMBIENCE_FILES, layer);

/** What asks for one file and gives its bytes. */
export type Load = (address: string) => Promise<ArrayBuffer>;

/**
 * Asks for all five files at once, now, in the background (decision 112: nothing is fetched later on demand), and
 * hands them to the engine as `read(layer)`. `read` answers from what has arrived, or waits for it; it never starts a
 * request, and it gives every caller a buffer of its own, because unpacking may take the bytes away. A layer that
 * could not be had is a rejected read: the engine leaves that layer silent.
 */
export function createAmbienceFiles(load: Load): AmbientFiles {
  const arriving = new Map<Recording, Promise<ArrayBuffer>>();
  for (const layer of AMBIENCE_LAYERS) {
    if (!isLayer(layer)) continue;
    const answer = load(AMBIENCE_FILES[layer]);
    // The failure is the reader's to see, once it asks; here it is not an unhandled one.
    answer.catch(() => undefined);
    arriving.set(layer, answer);
  }
  return {
    layers: AMBIENCE_LAYERS,
    read: async (layer) => {
      const answer = arriving.get(layer);
      if (!answer) throw new Error(`no recording for ${layer}`);
      return (await answer).slice(0);
    },
  };
}
