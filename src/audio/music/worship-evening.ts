import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The worship evening: the family together at home when the day's work is done. Quiet, warm and unhurried, in
 * three beats, with no drum.
 *
 * Its home is F, the gentlest of the homes the seven notes offer. The tune is a simple one of its own: it begins
 * on a long note and comes down, climbs in even steps, and closes each time a little differently. The voices are
 * the family's own: they hum, the men close together in the middle, the women above them, and when the tune
 * comes back the women take it and the pipe goes along above them, the way people sing together who have sung
 * together for years. Nothing in it is meant to sound like a rite: no solemn chords, no single voice set apart
 * from the others.
 *
 *   a         bars 1-4     harp and pipe
 *   a closed  bars 5-8     the tune again, turned another way; the men begin to hum
 *   b         bars 9-12    a middle part that runs up and holds; the women join
 *   together  bars 13-16   the women sing the tune, the pipe above them
 *   b again   bars 17-20   everyone, at its warmest
 *   close     bars 21-24   the tune once more, as quietly as it began, and home
 */

/** The bar in which the harmony moves from Bb to C: the figure is written out. */
const TURNING = '*0.8 F3:.5 D4:.5 F4:.5 Bb4:.5 E4:.5 G4:.5';

const A: readonly Bar[] = [
  bar('a', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'C5:2 A4:1', level: { harp: 0.56, pipe: 0.5 } }),
  bar('a', { chord: 'Dm', bass: 'D3:3', shape: 'cradle', pipe: 'F4:1 A4:1 D5:.7 -:.3', level: { harp: 0.56, pipe: 0.5 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'D5:1.5~ C5:.5 Bb4:1', level: { harp: 0.56, pipe: 0.52 } }),
  bar('a', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'G4:2 -:1', level: { harp: 0.56, pipe: 0.5 } }),
];

const A_CLOSED: readonly Bar[] = [
  bar('a_closed', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'C5:1.5~ Bb4:.5~ A4:1', men: ['[F3+A3]:3<'], level: { harp: 0.58, pipe: 0.52, voices: 0.36 } }),
  bar('a_closed', { chord: 'Dm', bass: 'D3:3', shape: 'cradle', pipe: 'F4:.5~ A4:.5~ D5:1 F5:.7 -:.3', men: ['[F3+A3]:3'], level: { harp: 0.58, pipe: 0.54, voices: 0.36 } }),
  bar('a_closed', { chord: 'Bb', bass: 'Bb2:2 C3:1', shape: TURNING, pipe: 'D5:1~ Bb4:1 G4:.5~ Bb4:.5', men: ['[D3+F3]:2 [E3+G3]:1'], level: { harp: 0.58, pipe: 0.52, voices: 0.36 } }),
  bar('a_closed', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'A4:2.5 -:.5', men: ['[F3+A3]:3'], level: { harp: 0.58, pipe: 0.5, voices: 0.36 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'Bb4:.5~ D5:.5~ F5:2', men: ['[D3+F3]:3'], women: ['D4:3<'], level: { harp: 0.6, pipe: 0.56, voices: 0.42 } }),
  // The bass goes down by steps here: Bb, A, G, and then C.
  bar('b', { chord: 'F', bass: 'A2:3', shape: 'cradle', pipe: 'E5:.5~ F5:.5~ A5:1.5 -:.5', men: ['[F3+A3]:3'], women: ['C4:3'], level: { harp: 0.6, pipe: 0.6, voices: 0.42 } }),
  bar('b', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: 'G5:1.5~ F5:.5 D5:1', men: ['[D3+G3]:3'], women: ['Bb3:3'], level: { harp: 0.6, pipe: 0.58, voices: 0.42 } }),
  bar('b', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'E5:1~ D5:.5~ C5:1 -:.5', men: ['[E3+G3]:3'], women: ['C4:3'], level: { harp: 0.6, pipe: 0.54, voices: 0.42 } }),
];

const TOGETHER: readonly Bar[] = [
  bar('together', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'A5:2~ F5:1', men: ['[F3+A3]:3'], women: ['C5:2 A4:1'], level: { harp: 0.6, pipe: 0.44, voices: 0.62 } }),
  bar('together', { chord: 'Dm', bass: 'D3:3', shape: 'cradle', pipe: 'A4:1~ C5:1~ F5:.7 -:.3', men: ['[F3+A3]:3'], women: ['F4:1 A4:1 D5:1'], level: { harp: 0.6, pipe: 0.44, voices: 0.62 } }),
  bar('together', { chord: 'Bb', bass: 'Bb2:2 C3:1', shape: TURNING, pipe: 'F5:1~ D5:1 Bb4:1', men: ['[D3+F3]:2 [E3+G3]:1'], women: ['D5:1 Bb4:1 G4:1'], level: { harp: 0.6, pipe: 0.44, voices: 0.62 } }),
  bar('together', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'A4:2.5 -:.5', men: ['[F3+A3]:3'], women: ['F4:2.5 -:.5'], level: { harp: 0.6, pipe: 0.44, voices: 0.62 } }),
];

const B_AGAIN: readonly Bar[] = [
  bar('b_again', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'Bb4:.5~ D5:.5~ F5:2', men: ['[D3+F3]:3'], women: ['Bb4:1 D5:2'], level: { harp: 0.64, pipe: 0.6, voices: 0.6 } }),
  bar('b_again', { chord: 'F', bass: 'A2:3', shape: 'cradle', pipe: 'E5:.5~ F5:.5~ A5:1.5 -:.5', men: ['[F3+A3]:3'], women: ['C5:2.5 -:.5'], level: { harp: 0.64, pipe: 0.62, voices: 0.6 } }),
  bar('b_again', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: 'G5:1.5~ F5:.5 D5:1', men: ['[D3+G3]:3'], women: ['Bb4:1.5 A4:.5 G4:1'], level: { harp: 0.64, pipe: 0.6, voices: 0.6 } }),
  bar('b_again', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'E5:1~ D5:.5~ C5:1 -:.5', men: ['[E3+G3]:3'], women: ['G4:1.5 E4:1 -:.5'], level: { harp: 0.62, pipe: 0.56, voices: 0.48 } }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'C5:2 A4:1', men: ['[F3+A3]:3'], women: ['C4:3'], level: { harp: 0.58, pipe: 0.5, voices: 0.42 } }),
  bar('close', { chord: 'Dm', bass: 'D3:3', shape: 'cradle', pipe: 'F4:1 A4:1 D5:.7 -:.3', men: ['[F3+A3]:3'], women: ['D4:3'], level: { harp: 0.58, pipe: 0.5, voices: 0.42 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:2 C3:1', shape: TURNING, pipe: 'D5:1.5~ C5:.5~ Bb4:.5~ G4:.5', men: ['[D3+F3]:2 [E3+G3]:1'], women: ['D4:2 C4:1'], level: { harp: 0.56, pipe: 0.48, voices: 0.36 } }),
  bar('close', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'F4:2.5 -:.5', men: ['[F3+A3]:2.5 -:.5'], women: ['C4:2.5 -:.5'], level: { harp: 0.56, pipe: 0.46, voices: 0.34 } }),
];

export const WORSHIP_EVENING: Piece = {
  id: 'music.worship_evening',
  tempo: 78,
  meter: 3,
  bars: [...A, ...A_CLOSED, ...B, ...TOGETHER, ...B_AGAIN, ...CLOSE],
  tail: 4,
  seed: 4023,
};
