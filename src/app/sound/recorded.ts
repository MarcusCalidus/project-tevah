import { entryOf } from '../../audio/catalog.ts';
import type { Load } from './ambience.ts';
import { FRAME_SAMPLES, SEGMENT_RATE } from './engine.ts';
import type { Engine, MusicFiles, RecordedState, Segment, TapePiece } from './engine.ts';
import { PIECES } from './situation.ts';

/**
 * The album's recordings of the pieces (step 33; decisions 112, 113 and 115). Where the build has them (a music index
 * beside the game: `MUSIC_IN_BUILD`), the index is fetched at the start, handed to the engine at once, and the
 * recordings follow in the background, one after the other, in the order in which the game is likely to need them;
 * until a piece's recording has arrived and is unpacked, its synthesized score plays. Nothing is fetched later on
 * demand, and a build without them asks for nothing. Every address is relative and goes through the game's own loader
 * (the lint rule `tevah/no-network`). A phone (decision 113) and a device that reports little memory (the lead's reading
 * (b) of decision 115) get no source, and fetch nothing.
 */

/** Where the music lies, beside the game. */
export const MUSIC_DIR = './audio/music/';
export const MUSIC_INDEX = `${MUSIC_DIR}index.json`;

/**
 * The order in which the recordings are fetched: the title's, the opening's under the commission, the building music
 * and the first stage's piece, the pieces in between, the other stages' pieces, and the pieces of the end. The intro
 * plays nowhere for now (decision 97) and comes last. A piece the index has and this list does not comes after them.
 */
export const FETCH_ORDER: readonly string[] = [
  PIECES.title,
  PIECES.opening,
  PIECES.building,
  'music.clearing',
  PIECES.worship,
  PIECES.warning,
  PIECES.market,
  PIECES.danger,
  PIECES.mourning,
  'music.frame',
  'music.decks',
  'music.compartments',
  'music.coating',
  'music.window',
  'music.stores',
  PIECES.notYet,
  PIECES.finishedArk,
  PIECES.intro,
];

/** Below this many gigabytes that a browser reports (`navigator.deviceMemory`), a device starts synthesized. */
export const LITTLE_MEMORY_GB = 4;

/** Where the recordings come from: the game's loader. */
export interface MusicSource {
  readonly load: Load;
}

/**
 * The source of the recordings for this build and device: none where the build has no music, and none on a device
 * that reports less than `LITTLE_MEMORY_GB` (a browser that reports nothing counts as having enough). A phone is left
 * out by `createSound` itself.
 */
export function musicSource(inBuild: boolean, memoryGb: number | undefined, load: Load): MusicSource | undefined {
  if (!inBuild) return undefined;
  if (memoryGb !== undefined && memoryGb > 0 && memoryGb < LITTLE_MEMORY_GB) return undefined;
  return { load };
}

/** A recording that the index names: what the engine knows of it, and its files. */
export interface IndexedPiece {
  readonly piece: TapePiece;
  readonly file: string;
  readonly loopFile?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const PIECE_ID = /^music\.[a-z0-9_]+$/;
const WHOLE_FILE = /^[a-z0-9_]+\.aac$/;
const LOOP_FILE = /^[a-z0-9_]+\.loop\.aac$/;

/**
 * The segments of a recording of `seconds`, as the index lists them (`tools/music/segments.ts`); nothing if they are not a
 * list that the album can unpack: whole numbers, each segment within the frames it decodes, together the recording.
 */
function segmentsOf(value: unknown, seconds: number): Segment[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const segments: Segment[] = [];
  let total = 0;
  for (const one of value) {
    if (!isObject(one)) return undefined;
    const { from, to, frames, lead, length } = one;
    if (![from, to, frames, lead, length].every((n) => Number.isInteger(n) && (n as number) >= 0)) return undefined;
    const segment = { from, to, frames, lead, length } as Segment;
    if (segment.to <= segment.from || segment.length < 1 || segment.lead + segment.length > segment.frames * FRAME_SAMPLES) return undefined;
    segments.push(segment);
    total += segment.length;
  }
  return total === Math.round(seconds * SEGMENT_RATE) ? segments : undefined;
}

/**
 * The recordings of a music index (`tools/music/music-index.ts`, format 2), in the order of `FETCH_ORDER`. A piece that
 * is not as expected is passed over, as is one the game has no piece of music for (an id not in the catalogue, or not
 * music there): it could never play, so it is not fetched. An index that is not one gives none.
 */
export function readMusicIndex(value: unknown): IndexedPiece[] {
  if (!isObject(value) || value['format'] !== 2 || !isObject(value['pieces'])) return [];
  const found: IndexedPiece[] = [];
  for (const [id, entry] of Object.entries(value['pieces'])) {
    if (!PIECE_ID.test(id) || entryOf(id)?.kind !== 'music' || !isObject(entry)) continue;
    const { file, seconds, music, gain, bars, loop } = entry;
    if (typeof file !== 'string' || !WHOLE_FILE.test(file) || !finite(seconds) || !finite(music) || !finite(gain) || music <= 0 || music > seconds) continue;
    const segments = segmentsOf(entry['segments'], seconds);
    if (!segments) continue;
    const rising = Array.isArray(bars) && bars.length > 0 && bars.every((time, i) => finite(time) && time < music && (i === 0 ? time >= 0 : time > (bars[i - 1] as number)));
    const loopSegments = isObject(loop) && finite(loop['seconds']) && loop['seconds'] > 0 ? segmentsOf(loop['segments'], loop['seconds']) : undefined;
    const cut = isObject(loop) && typeof loop['file'] === 'string' && LOOP_FILE.test(loop['file']) && finite(loop['seconds']) && loopSegments ? { file: loop['file'], seconds: loop['seconds'], segments: loopSegments } : undefined;
    const piece: TapePiece = { id, seconds, music, gain, ...(rising ? { bars: bars as number[] } : {}), segments, ...(cut ? { loop: { seconds: cut.seconds, segments: cut.segments } } : {}) };
    found.push({ piece, file, ...(cut ? { loopFile: cut.file } : {}) });
  }
  const rank = (id: string): number => {
    const at = FETCH_ORDER.indexOf(id);
    return at < 0 ? FETCH_ORDER.length : at;
  };
  return found.sort((a, b) => rank(a.piece.id) - rank(b.piece.id) || (a.piece.id < b.piece.id ? -1 : 1));
}

/** The recordings as the engine reads them, and the background fetch that fills them, one file after the other. */
export function createMusicFiles(pieces: readonly IndexedPiece[], load: Load): MusicFiles & { readonly fetched: Promise<void> } {
  const bytes = new Map<string, { whole: ArrayBuffer; loop?: ArrayBuffer }>();
  const waits = new Map<string, { promise: Promise<void>; resolve: () => void; reject: (error: unknown) => void }>();
  for (const { piece } of pieces) {
    let resolve: () => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // A wait that nobody reads is no unhandled failure.
    promise.catch(() => undefined);
    waits.set(piece.id, { promise, resolve, reject });
  }
  const fetched = (async () => {
    for (const { piece, file, loopFile } of pieces) {
      const wait = waits.get(piece.id);
      try {
        const whole = await load(`${MUSIC_DIR}${file}`);
        // A loop cut that cannot be had leaves the piece whole: it loops by beginning again.
        const loop = loopFile ? await load(`${MUSIC_DIR}${loopFile}`).catch(() => undefined) : undefined;
        bytes.set(piece.id, loop ? { whole, loop } : { whole });
        wait?.resolve();
      } catch (error) {
        wait?.reject(error);
      }
    }
  })();
  return {
    pieces: pieces.map(({ piece }) => piece),
    has: (id) => bytes.has(id),
    arrived: (id) => waits.get(id)?.promise ?? Promise.reject(new Error(`no recording of ${id}`)),
    async read(id, cut, from, to) {
      await (waits.get(id)?.promise ?? Promise.reject(new Error(`no recording of ${id}`)));
      const held = bytes.get(id);
      const one = cut === 'loop' ? held?.loop : held?.whole;
      if (!one) throw new Error(`no ${cut} recording of ${id}`);
      if (!(from >= 0 && to > from && to <= one.byteLength)) throw new Error(`bytes ${from} to ${to} are not within the ${cut} recording of ${id}`);
      // A buffer of its own for every read: unpacking uses it up.
      return one.slice(from, to);
    },
    fetched,
  };
}

/** The seam between the controller and the engine for the recordings of the music. */
export interface Seam {
  /** Starts the background fetch of the music index and the recordings, where there is a source. */
  start(): void;
  /** Names what the buttons of the screen lead to (the title: the opening), `[]` on leaving. One or two ids at most. */
  prepare(ids: readonly string[]): void;
  /** Whether recordings are in use: read where a switch for them is drawn. */
  state(): RecordedState;
}

export function createSeam(audio: Pick<Engine, 'prepare' | 'recorded' | 'useRecorded' | 'expectRecordings'>, source?: MusicSource): Seam {
  let started = false;
  // Said at once, before any tap: the game's context is made at the recordings' rate only where there are recordings to play.
  if (source) audio.expectRecordings();
  return {
    start() {
      if (!source || started) return;
      started = true;
      source
        .load(MUSIC_INDEX)
        .then((raw) => {
          const pieces = readMusicIndex(JSON.parse(new TextDecoder().decode(raw)));
          if (pieces.length > 0) audio.useRecorded(createMusicFiles(pieces, source.load));
        })
        // Without an index that can be read, the music stays synthesized.
        .catch(() => undefined);
    },
    prepare: (ids) => audio.prepare(ids),
    state: () => audio.recorded(),
  };
}
