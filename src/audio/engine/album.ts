import type { Timeline } from '../music/timeline.ts';
import type { Prepared, Recordings } from './recorded.ts';
import { segmentTimes } from './segment.ts';
import type { Segment } from './segment.ts';
import { segmentsFor } from './spool.ts';
import type { Strip } from './spool.ts';
import type { Tape, TapePiece } from './tape.ts';

/**
 * The album's recordings of the pieces, as the engine makes them ready (step 33). The controller hands in what it fetches
 * (`MusicFiles`): what is known of each recording, and its bytes as they arrive. The bytes stay as they came; a recording
 * is unpacked a segment at a time (`segment.ts`, about fifteen seconds), only what is needed now, one segment at a time,
 * the most urgent first, and every segment that is no longer needed is let go at once. What is needed:
 *
 * - for every playing (`spool.ts`), the segment it plays and the next two;
 * - for every piece the program expects (`keep`), the segment it is to begin with (`cue`: its top, or where it was set
 *   aside), and the next one if that begin lies near the segment's end; with the first segment of its loop cut, if it has
 *   one and is to begin at its top.
 *
 * So letting go of a piece is cheap, and a piece that is about to begin needs one segment, which every browser unpacks
 * within the wait of a piece (WebKit in tens of milliseconds). Nothing here touches the Web Audio API or makes a request:
 * the unpacking is handed in (`segment.ts` and `decode.ts` in the game).
 *
 * The states, as the readiness of `recorded.ts` reads them: `idle` while a piece is not asked for, or while its bytes
 * have not arrived (they are on their way, which is nobody's failure: decision 112 has the music synthesized until
 * then); `preparing` while the segment it begins with is unpacked; `ready` once that is unpacked; `failed` when its bytes
 * could not be had, or that segment could not be unpacked (for the session).
 */

/** The recordings as the controller hands them in. */
export interface MusicFiles {
  /** Every recording there is, from the index. */
  readonly pieces: readonly TapePiece[];
  /** Whether the bytes of a piece (with its loop cut, if it has one) have arrived. */
  has(id: string): boolean;
  /** Resolves when they have arrived, and rejects if they cannot be had. */
  arrived(id: string): Promise<void>;
  /** Some bytes of a piece, or of its loop cut, from `from` up to `to`: a buffer of their own, since unpacking uses it up. */
  read(id: string, cut: 'whole' | 'loop', from: number, to: number): Promise<ArrayBuffer>;
}

/** Unpacks the bytes of segment `k` of `count`; nothing if they cannot be unpacked. */
export type Unpack<Sound> = (bytes: ArrayBuffer, segment: Segment, k: number, count: number) => Promise<Sound | undefined>;

export interface Album<Sound> extends Recordings<Tape<Sound>> {
  /** Whether the album has a recording of this piece. A piece without one is never asked for here. */
  knows(id: string): boolean;
  /** Where the piece is to begin when it is next begun (seconds into its recording): its segment is kept ready. */
  cue(id: string, seconds: number): void;
  /** What is unpacked now (`id whole 3`): for measuring. */
  unpacked(): readonly string[];
}

type Cut = 'whole' | 'loop';

/** One cut of a recording: its segments, which of them are unpacked, and who needs which. */
interface Held<Sound> {
  readonly id: string;
  readonly cut: Cut;
  readonly segments: readonly Segment[];
  readonly ready: Map<number, Sound>;
  readonly failed: Set<number>;
  /** Who needs which segments, the most urgent first: a playing, by its token. */
  readonly owners: Map<object, readonly number[]>;
  readonly strip: Strip<Sound>;
  /** Set when the cut is lost (`loseLoop`): it is asked for no more, and holds nothing. */
  readonly gone: { value: boolean };
}

export function createAlbum<Sound>(files: MusicFiles, unpack: Unpack<Sound>): Album<Sound> {
  const known = new Map(files.pieces.map((piece) => [piece.id, piece]));
  /** The cuts of each piece, made when the piece is first asked for. */
  const held = new Map<string, { whole: Held<Sound>; loop?: Held<Sound>; tape: Tape<Sound> }>();
  /** Where each piece is to begin next, in seconds; its top if not named. */
  const cues = new Map<string, number>();
  /** The pieces the program expects, the most urgent first. */
  let kept: string[] = [];
  const bytesFailed = new Set<string>();
  /** The pieces whose arrival is watched: when the bytes come, the next segment is unpacked. */
  const watched = new Set<string>();
  /** The segment that is being unpacked. */
  let working: { readonly one: Held<Sound>; readonly k: number } | undefined;

  /**
   * A loop cut whose bytes cannot be had or one of whose segments cannot be unpacked is let go: the piece is whole from
   * then on and loops by beginning again (`tape.ts`), and nothing of it counts against the recordings. What was unpacked
   * of the cut is let go, and a playing that runs on it is told so by its strip (`lost`): it plays what it had planned
   * and goes on with the whole piece from there (`spool.ts`, `tape.ts`).
   */
  const loseLoop = (id: string): void => {
    const there = held.get(id);
    if (!there?.loop) return;
    there.loop.gone.value = true;
    there.loop.ready.clear();
    there.loop.owners.clear();
    const whole = Object.fromEntries(Object.entries(there.tape.piece).filter(([key]) => key !== 'loop')) as unknown as TapePiece;
    held.set(id, { whole: there.whole, tape: { piece: whole, whole: there.whole.strip, cue: there.tape.cue } });
  };

  const cutOf = (piece: TapePiece, cut: Cut): Held<Sound> => {
    const segments = cut === 'loop' ? (piece.loop as { segments: readonly Segment[] }).segments : piece.segments;
    const ready = new Map<number, Sound>();
    const failed = new Set<number>();
    const owners = new Map<object, readonly number[]>();
    const gone = { value: false };
    const times = segmentTimes(segments);
    const strip: Strip<Sound> = {
      ...times,
      get: (k) => ready.get(k) ?? (failed.has(k) ? 'failed' : undefined),
      lost: () => gone.value,
      want(owner, ks) {
        if (gone.value) return;
        const before = owners.get(owner);
        if (before && before.length === ks.length && before.every((k, i) => ks[i] === k)) return;
        owners.set(owner, ks);
        settle();
      },
      release(owner) {
        if (owners.delete(owner)) settle();
      },
    };
    return { id: piece.id, cut, segments, ready, failed, owners, strip, gone };
  };
  const heldOf = (id: string): { whole: Held<Sound>; loop?: Held<Sound>; tape: Tape<Sound> } => {
    const there = held.get(id);
    if (there) return there;
    const piece = known.get(id) as TapePiece;
    const whole = cutOf(piece, 'whole');
    const loop = piece.loop ? cutOf(piece, 'loop') : undefined;
    const tape: Tape<Sound> = {
      piece,
      whole: whole.strip,
      ...(loop ? { loop: loop.strip } : {}),
      cue: (seconds) => album.cue(id, seconds),
    };
    const made = loop ? { whole, loop, tape } : { whole, tape };
    held.set(id, made);
    return made;
  };

  /** The segments a piece is to begin with: in its whole recording, and the top of its loop cut where it begins at its top. */
  const beginning = (id: string): { one: Held<Sound>; k: number }[] => {
    const { whole, loop } = heldOf(id);
    const at = cues.get(id) ?? 0;
    const list = segmentsFor(whole.strip, at).map((k) => ({ one: whole, k }));
    return loop && at === 0 ? [...list, { one: loop, k: 0 }] : list;
  };

  /** Everything that is needed now, the most urgent first: what plays, then what is expected. */
  const needed = (): { one: Held<Sound>; k: number }[] => {
    const list: { one: Held<Sound>; k: number }[] = [];
    for (const { whole, loop } of held.values()) {
      for (const one of loop ? [whole, loop] : [whole]) for (const ks of one.owners.values()) for (const k of ks) list.push({ one, k });
    }
    for (const id of kept) if (!bytesFailed.has(id)) list.push(...beginning(id));
    return list;
  };

  const failed = (one: Held<Sound>, k: number): void => {
    one.failed.add(k);
    if (one.cut === 'loop') loseLoop(one.id);
  };

  /** Lets go of what is not needed, and unpacks the next segment that is. */
  const settle = (): void => {
    const list = needed();
    const wanted = new Set(list.map(({ one, k }) => `${one.id} ${one.cut} ${k}`));
    for (const { whole, loop } of held.values()) {
      for (const one of loop ? [whole, loop] : [whole]) for (const k of [...one.ready.keys()]) if (!wanted.has(`${one.id} ${one.cut} ${k}`)) one.ready.delete(k);
    }
    if (working) return;
    const job = list.find(({ one, k }) => !one.ready.has(k) && !one.failed.has(k) && files.has(one.id));
    if (!job) return;
    working = job;
    const { one, k } = job;
    const segment = one.segments[k] as Segment;
    files
      .read(one.id, one.cut, segment.from, segment.to)
      .then((bytes) => unpack(bytes, segment, k, one.segments.length))
      .then(
        (sound) => {
          if (sound === undefined) failed(one, k);
          // Let go of while it was unpacked: it is not held.
          else if (needed().some((need) => need.one === one && need.k === k)) one.ready.set(k, sound);
        },
        () => failed(one, k),
      )
      .finally(() => {
        working = undefined;
        settle();
      });
  };

  const album: Album<Sound> = {
    knows: (id) => known.has(id),
    unpacked: () => [...held.values()].flatMap(({ whole, loop }) => (loop ? [whole, loop] : [whole]).flatMap((one) => [...one.ready.keys()].map((k) => `${one.id} ${one.cut} ${k}`))),
    cue(id, seconds) {
      if (!known.has(id)) return;
      const at = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      if ((cues.get(id) ?? 0) === at) return;
      if (at === 0) cues.delete(id);
      else cues.set(id, at);
      settle();
    },
    prepare(timeline: Timeline, urgent: boolean) {
      const id = timeline.piece.id;
      if (!known.has(id) || bytesFailed.has(id)) return;
      heldOf(id);
      const rest = kept.filter((one) => one !== id);
      kept = urgent ? [id, ...rest] : kept.includes(id) ? kept : [...kept, id];
      if (!watched.has(id)) {
        watched.add(id);
        // A piece whose bytes cannot be had has failed, for the session.
        files.arrived(id).then(settle, () => {
          bytesFailed.add(id);
          settle();
        });
      }
      settle();
    },
    state(id): Prepared {
      if (!known.has(id)) return 'idle';
      if (bytesFailed.has(id)) return 'failed';
      const first = beginning(id);
      if (first.some(({ one, k }) => one.failed.has(k))) return 'failed';
      if (first.every(({ one, k }) => one.ready.has(k))) return 'ready';
      if (working && first.some(({ one, k }) => working?.one === one && working.k === k)) return 'preparing';
      return 'idle';
    },
    bank: (id) => (known.has(id) ? heldOf(id).tape : undefined),
    keep(ids) {
      // Only what is named may be held; what is to be made ready is asked for with `prepare`.
      kept = kept.filter((id) => ids.includes(id));
      settle();
    },
  };
  return album;
}
