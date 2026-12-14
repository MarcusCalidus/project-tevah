import type { Timeline } from '../music/timeline.ts';
import type { Prepared, Recordings } from './recorded.ts';
import type { Tape, TapePiece } from './tape.ts';

/**
 * The album's recordings of the pieces, as the engine makes them ready (step 33). The controller hands in what it fetches
 * (`MusicFiles`): what is known of each recording, and its bytes as they arrive. Here the bytes of a piece are unpacked
 * only when the program is about to need it (the piece that plays and the next: `keep`), one piece at a time, and what is
 * no longer needed is let go, so that only two or three pieces are ever held unpacked. Nothing here touches the Web Audio
 * API or makes a request: the unpacking is handed in (`decode.ts` in the game).
 *
 * The states, as the readiness of `recorded.ts` reads them: `idle` while a piece is not asked for, or while its bytes
 * have not arrived (they are on their way, which is nobody's failure: decision 112 has the music synthesized until
 * then); `preparing` while it is unpacked; `ready`; `failed` when its bytes could not be had or not be unpacked (for the
 * session).
 */

/** The recordings as the controller hands them in. */
export interface MusicFiles {
  /** Every recording there is, from the index. */
  readonly pieces: readonly TapePiece[];
  /** Whether the bytes of a piece (with its loop cut, if it has one) have arrived. */
  has(id: string): boolean;
  /** Resolves when they have arrived, and rejects if they cannot be had. */
  arrived(id: string): Promise<void>;
  /** The bytes of a piece, or of its loop cut: a buffer of its own for every call, since unpacking uses it up. */
  read(id: string, cut: 'whole' | 'loop'): Promise<ArrayBuffer>;
}

/** Unpacks bytes; nothing if they cannot be unpacked. */
export type Unpack<Sound> = (bytes: ArrayBuffer) => Promise<Sound | undefined>;

export interface Album<Sound> extends Recordings<Tape<Sound>> {
  /** Whether the album has a recording of this piece. A piece without one is never asked for here. */
  knows(id: string): boolean;
  /** What is unpacked now, by id: for measuring. */
  unpacked(): readonly string[];
}

export function createAlbum<Sound>(files: MusicFiles, unpack: Unpack<Sound>): Album<Sound> {
  const known = new Map(files.pieces.map((piece) => [piece.id, piece]));
  const ready = new Map<string, Tape<Sound>>();
  const failed = new Set<string>();
  /** The pieces to unpack, in the order they are wanted: the most urgent first. */
  let queue: string[] = [];
  /** What may be held: what was named in the last `keep`, and what was asked for since. */
  let kept = new Set<string>();
  /** The piece that is being unpacked. */
  let working: string | undefined;
  /** The pieces whose arrival is watched: when the bytes come, the next piece is unpacked. */
  const watched = new Set<string>();

  const unpackPiece = async (piece: TapePiece): Promise<Tape<Sound> | undefined> => {
    const whole = await unpack(await files.read(piece.id, 'whole'));
    if (whole === undefined) return undefined;
    if (!piece.loop) return { piece, whole };
    // A loop cut that cannot be had leaves the piece as it is: it loops by beginning again.
    const loop = await files.read(piece.id, 'loop').then(unpack, () => undefined);
    return loop === undefined ? { piece, whole } : { piece, whole, loop };
  };

  const next = (): void => {
    if (working !== undefined) return;
    // The first piece that is wanted and has arrived; if none has, the arrival of one calls this again.
    const id = queue.find((one) => files.has(one));
    if (id === undefined) return;
    queue = queue.filter((one) => one !== id);
    working = id;
    const piece = known.get(id) as TapePiece;
    unpackPiece(piece)
      .then(
        (tape) => {
          if (tape === undefined) failed.add(id);
          // Let go of while it was unpacked: it is not held.
          else if (kept.has(id)) ready.set(id, tape);
        },
        () => failed.add(id),
      )
      .finally(() => {
        working = undefined;
        next();
      });
  };
  const fail = (id: string): void => {
    failed.add(id);
    queue = queue.filter((one) => one !== id);
  };

  return {
    knows: (id) => known.has(id),
    unpacked: () => [...ready.keys()],
    prepare(timeline: Timeline, urgent: boolean) {
      const id = timeline.piece.id;
      if (!known.has(id) || ready.has(id) || failed.has(id)) return;
      kept.add(id);
      if (!watched.has(id)) {
        watched.add(id);
        // A piece whose bytes cannot be had has failed, for the session.
        files.arrived(id).then(next, () => {
          fail(id);
          next();
        });
      }
      if (working === id) return;
      const rest = queue.filter((one) => one !== id);
      queue = urgent ? [id, ...rest] : queue.includes(id) ? queue : [...queue, id];
      next();
    },
    state(id): Prepared {
      if (failed.has(id)) return 'failed';
      if (ready.has(id)) return 'ready';
      if (working === id) return 'preparing';
      return 'idle';
    },
    bank: (id) => ready.get(id),
    keep(ids) {
      kept = new Set(ids);
      queue = queue.filter((id) => kept.has(id));
      for (const id of [...ready.keys()]) if (!kept.has(id)) ready.delete(id);
    },
  };
}
