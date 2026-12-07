import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The decks: the frame stands, and floor is laid above floor inside it. A piece to plan and work to, a little
 * over two minutes, played once.
 *
 * It is the one play piece in three beats, and its home is Bb, which no other piece has: with the E of the
 * seven notes above it, a bright home that leans upward. Its tune leaps a fifth from Bb and touches that E. It
 * is laid down three times, each time with more under it: by the pipe, by the women with the pipe answering,
 * and by everyone. Between the second and the third the work is quiet for a while, and there the main theme's
 * opening passes by once.
 *
 *   floor    bars 1-8     the harp lays the ground alone; low strings and the hand drum join
 *   a        bars 9-24    the pipe: the tune, and its answer
 *   second   bars 25-40   the women sing it, the pipe answers above them; then the men join, and it rolls in two
 *   between  bars 41-52   quiet: a line of the strings over the men; the pipe comes back; the main theme passes
 *   third    bars 53-68   everything: the tune with the women, and higher than before
 *   rest     bars 69-80   the harp alone has the tune; the pipe looks back, and it comes to rest on Bb
 */
const SET = 'D.....';
const LAY = 'D...t.';
const LAY_ON = 'D..kt.';
const ROLL = 'D.kt.k';
const ROLL_ON = 'D.ktkk';
const BIG = 'B...t.';
const BIG_ROLL = 'B.kt.k';
const BIG_ON = 'B.ktkk';

const FLOOR: readonly Bar[] = [
  bar('floor', { chord: 'Bb', bass: 'Bb2:3', shape: 'lay', level: { harp: 0.54 } }),
  bar('floor', { chord: 'C', bass: 'Bb2:3', shape: 'lay', level: { harp: 0.54 } }),
  bar('floor', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', level: { harp: 0.54 } }),
  bar('floor', { chord: 'F', bass: 'F2:3', shape: 'cradle', more: ['*0.8 -:2 C5:.5 D5:.5'], level: { harp: 0.54 } }),
  bar('floor', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', strings: ['Bb2:3<'], drum: SET, level: { harp: 0.56, strings: 0.34, drum: 0.3 } }),
  bar('floor', { chord: 'C', bass: 'Bb2:3', shape: 'cradle', strings: ['Bb2:3'], drum: SET, level: { harp: 0.56, strings: 0.36, drum: 0.3 } }),
  bar('floor', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', strings: ['G2:3', '*0.8 D4:3<'], drum: LAY, level: { harp: 0.56, strings: 0.38, drum: 0.32 } }),
  bar('floor', { chord: 'F', bass: 'F2:3', shape: 'climb', strings: ['F2:3<', '*0.8 C4:3<'], drum: 'D...dd', level: { harp: 0.58, strings: 0.4, drum: 0.34 } }),
];

const A: readonly Bar[] = [
  bar('a', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'Bb4:1 F5:1.5~ E5:.5', strings: ['[Bb2+F3]:3'], drum: LAY, level: { harp: 0.5, pipe: 0.62, strings: 0.36, drum: 0.36 } }),
  bar('a', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'G5:2 E5:1', strings: ['[C3+G3]:3'], drum: LAY, level: { harp: 0.5, pipe: 0.62, strings: 0.36, drum: 0.36 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:2 F3:1', shape: 'cradle', pipe: 'F5:1 D5:1 F5:.5~ G5:.5', strings: ['[Bb2+F3]:3'], drum: LAY_ON, level: { harp: 0.52, pipe: 0.64, strings: 0.36, drum: 0.38 } }),
  bar('a', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'A5:2 -:1', strings: ['[F2+C3]:3'], drum: LAY, level: { harp: 0.52, pipe: 0.64, strings: 0.36, drum: 0.36 } }),
  bar('a', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: 'G5:1 Bb5:1.5~ A5:.5', strings: ['[G2+D3]:3'], drum: LAY, level: { harp: 0.52, pipe: 0.66, strings: 0.38, drum: 0.38 } }),
  bar('a', { chord: 'Dm', bass: 'D3:2 A2:1', shape: 'cradle', pipe: 'F5:1 D5:1 A4:1', strings: ['[D3+A3]:3'], drum: LAY_ON, level: { harp: 0.52, pipe: 0.64, strings: 0.38, drum: 0.38 } }),
  bar('a', { chord: 'C', bass: 'C3:3', shape: 'climb', pipe: 'E5:1 C5:1 G5:1', strings: ['[C3+G3]:3<'], drum: LAY, level: { harp: 0.54, pipe: 0.64, strings: 0.4, drum: 0.38 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'F5:2.5 -:.5', strings: ['[Bb2+F3]:3'], drum: 'D...dd', level: { harp: 0.52, pipe: 0.62, strings: 0.38, drum: 0.38 } }),

  bar('a', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'Bb4:1 F5:1 E5:.5~ F5:.5', strings: ['[Bb2+F3]:3', '*0.8 D4:3'], drum: LAY, level: { harp: 0.52, pipe: 0.64, strings: 0.4, drum: 0.38 } }),
  bar('a', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'G5:1.5~ A5:.5 G5:.5~ E5:.5', strings: ['[C3+G3]:3', '*0.8 E4:3'], drum: LAY_ON, level: { harp: 0.52, pipe: 0.66, strings: 0.4, drum: 0.38 } }),
  bar('a', { chord: 'Dm', bass: 'D3:2 A2:1', shape: 'cradle', pipe: 'F5:1 A5:1.5 -:.5', strings: ['[D3+A3]:3', '*0.8 F4:3'], drum: LAY, level: { harp: 0.54, pipe: 0.66, strings: 0.4, drum: 0.38 } }),
  bar('a', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: 'Bb5:1.5~ A5:.5 G5:1', strings: ['[G2+D3]:3', '*0.8 D4:3'], drum: LAY_ON, level: { harp: 0.54, pipe: 0.68, strings: 0.42, drum: 0.4 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:1', shape: 'cradle', pipe: 'A5:1 F5:1 C5:1', strings: ['[F2+C3]:3', '*0.8 C4:3'], drum: LAY, level: { harp: 0.54, pipe: 0.66, strings: 0.42, drum: 0.4 } }),
  bar('a', { chord: 'Am', bass: 'A2:3', shape: 'climb', pipe: 'E5:.5~ A5:.5 C6:2', strings: ['[A2+E3]:3', '*0.8 E4:3<'], drum: LAY_ON, level: { harp: 0.56, pipe: 0.7, strings: 0.44, drum: 0.42 } }),
  bar('a', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'G5:1~ E5:1 D5:.5 -:.5', strings: ['[C3+G3]:3', '*0.8 E4:3'], drum: LAY, level: { harp: 0.54, pipe: 0.66, strings: 0.42, drum: 0.4 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:3', shape: 'lay', pipe: 'D5:1~ Bb4:1.5 -:.5', strings: ['[Bb2+F3]:3', '*0.8 D4:2.5 -:.5'], drum: 'D...t.', level: { harp: 0.52, pipe: 0.6, strings: 0.4, drum: 0.36 } }),
];

const SECOND: readonly Bar[] = [
  bar('second', { chord: 'Bb', bass: 'Bb2:3', shape: 'lilt', women: ['Bb3:1 F4:2'], strings: ['[Bb2+F3]:3'], drum: ROLL, level: { harp: 0.52, voices: 0.46, strings: 0.36, drum: 0.4 } }),
  bar('second', { chord: 'C', bass: 'C3:3', shape: 'lilt', women: ['G4:2 E4:1'], strings: ['[C3+G3]:3'], drum: ROLL, level: { harp: 0.52, voices: 0.46, strings: 0.36, drum: 0.4 } }),
  bar('second', { chord: 'Bb', bass: 'Bb2:3', shape: 'lilt', women: ['F4:3'], pipe: '-:1 D5:.5~ F5:.5 Bb5:1', strings: ['[Bb2+F3]:3'], drum: ROLL_ON, level: { harp: 0.52, voices: 0.44, pipe: 0.6, strings: 0.36, drum: 0.4 } }),
  bar('second', { chord: 'F', bass: 'F2:3', shape: 'lilt', women: ['A4:2 -:1'], pipe: 'A5:1.5~ G5:.5 F5:.5 -:.5', strings: ['[F2+C3]:3'], drum: ROLL, level: { harp: 0.52, voices: 0.44, pipe: 0.6, strings: 0.36, drum: 0.4 } }),
  bar('second', { chord: 'Gm', bass: 'G2:3', shape: 'lilt', women: ['G4:1 Bb4:2'], strings: ['[G2+D3]:3'], drum: ROLL, level: { harp: 0.52, voices: 0.48, strings: 0.38, drum: 0.4 } }),
  bar('second', { chord: 'Dm', bass: 'D3:3', shape: 'lilt', women: ['A4:2 F4:1'], strings: ['[D3+A3]:3'], drum: ROLL, level: { harp: 0.52, voices: 0.48, strings: 0.38, drum: 0.4 } }),
  bar('second', { chord: 'C', bass: 'C3:3', shape: 'lilt', women: ['G4:3'], pipe: '-:1 E5:.5~ G5:.5 C6:1', strings: ['[C3+G3]:3'], drum: ROLL_ON, level: { harp: 0.54, voices: 0.46, pipe: 0.62, strings: 0.38, drum: 0.42 } }),
  bar('second', { chord: 'Bb', bass: 'Bb2:3', shape: 'lilt', women: ['F4:2 -:1'], pipe: 'Bb5:1~ A5:.5~ G5:.5 F5:.5 -:.5', strings: ['[Bb2+F3]:3'], drum: ROLL, level: { harp: 0.54, voices: 0.46, pipe: 0.62, strings: 0.38, drum: 0.42 } }),

  bar('second', { chord: 'Bb', bass: 'Bb2:3', shape: 'lilt', women: ['D4:1 F4:2'], men: ['Bb2:3'], pipe: 'D5:.5~ F5:.5 Bb5:1.5~ A5:.5', strings: ['[Bb2+F3]:3', '*0.8 D4:3'], drum: ROLL, level: { harp: 0.56, voices: 0.48, pipe: 0.66, strings: 0.42, drum: 0.44 } }),
  bar('second', { chord: 'C', bass: 'C3:3', shape: 'lilt', women: ['E4:1 G4:2'], men: ['C3:3'], pipe: 'G5:1 E5:1 G5:1', strings: ['[C3+G3]:3', '*0.8 E4:3'], drum: ROLL_ON, level: { harp: 0.56, voices: 0.48, pipe: 0.66, strings: 0.42, drum: 0.44 } }),
  bar('second', { chord: 'Dm', bass: 'D3:3', shape: 'lilt', women: ['F4:1 A4:2'], men: ['D3:3'], pipe: 'A5:1 F5:.5~ E5:.5 D5:.5 -:.5', strings: ['[D3+A3]:3', '*0.8 F4:3'], drum: ROLL, level: { harp: 0.56, voices: 0.5, pipe: 0.68, strings: 0.42, drum: 0.44 } }),
  bar('second', { chord: 'F', bass: 'F2:3', shape: 'lilt', women: ['A4:3'], men: ['F3:3'], pipe: '-:1 C5:1 F5:1', strings: ['[F2+C3]:3', '*0.8 C4:3'], drum: ROLL_ON, level: { harp: 0.56, voices: 0.5, pipe: 0.66, strings: 0.42, drum: 0.44 } }),
  bar('second', { chord: 'Gm', bass: 'G2:3', shape: 'lilt', women: ['Bb4:2 A4:1'], men: ['G3:3'], pipe: 'G5:.5~ A5:.5 Bb5:1 G5:1', strings: ['[G2+D3]:3', '*0.8 D4:3'], drum: ROLL, level: { harp: 0.58, voices: 0.52, pipe: 0.7, strings: 0.44, drum: 0.46 } }),
  bar('second', { chord: 'Am', bass: 'A2:3', shape: 'lilt', women: ['A4:2 E4:1'], men: ['A2:3'], pipe: 'C6:1.5~ A5:.5 E5:1', strings: ['[A2+E3]:3', '*0.8 E4:3'], drum: ROLL_ON, level: { harp: 0.58, voices: 0.52, pipe: 0.72, strings: 0.44, drum: 0.46 } }),
  bar('second', { chord: 'C', bass: 'C3:3', shape: 'lilt', women: ['G4:2 E4:1'], men: ['C3:3'], pipe: 'G5:1~ E5:1 -:1', strings: ['[C3+G3]:3', '*0.8 E4:3'], drum: ROLL, level: { harp: 0.56, voices: 0.5, pipe: 0.68, strings: 0.42, drum: 0.44 } }),
  bar('second', { chord: 'F', bass: 'F2:3', shape: 'lay', women: ['F4:2.5 -:.5'], men: ['F2:2.5 -:.5'], pipe: 'F5:1~ C5:1.5 -:.5', strings: ['[F2+C3]:2.5 -:.5'], drum: 'D...d.', level: { harp: 0.54, voices: 0.46, pipe: 0.62, strings: 0.4, drum: 0.38 } }),
];

const BETWEEN: readonly Bar[] = [
  bar('between', { chord: 'Gm', bass: 'G2:3', shape: 'lay', strings: ['[G2+D3]:3', 'D4:2 Bb3:1'], men: ['G3:3'], level: { harp: 0.48, strings: 0.44, voices: 0.36 } }),
  bar('between', { chord: 'Dm', bass: 'D3:3', shape: 'lay', strings: ['[D3+A3]:3', 'F4:2 D4:1'], men: ['F3:3'], level: { harp: 0.48, strings: 0.44, voices: 0.36 } }),
  bar('between', { chord: 'Gm', bass: 'G2:3', shape: 'lay', strings: ['[G2+D3]:3', 'G4:2 D4:1'], men: ['G3:3'], level: { harp: 0.48, strings: 0.46, voices: 0.36 } }),
  bar('between', { chord: 'C', bass: 'C3:3', shape: 'lay', strings: ['[C3+G3]:3', 'E4:2.5 -:.5'], men: ['G3:2.5 -:.5'], level: { harp: 0.48, strings: 0.46, voices: 0.36 } }),
  bar('between', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: '-:1 D5:1~ G5:1', strings: ['[G2+D3]:3'], men: ['D3:3'], level: { harp: 0.5, pipe: 0.58, strings: 0.38, voices: 0.36 } }),
  bar('between', { chord: 'Dm', bass: 'D3:3', shape: 'cradle', pipe: 'F5:1.5~ E5:.5 D5:.5 -:.5', strings: ['[D3+A3]:3'], men: ['D3:3'], level: { harp: 0.5, pipe: 0.58, strings: 0.38, voices: 0.36 } }),
  // The main theme's opening, passing by.
  bar('between', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: 'G4:1.5~ Bb4:.5~ D5:.5~ F5:.5', strings: ['[G2+D3]:3', '*0.85 G3:1.5 Bb3:.5 D4:1'], men: ['G3:3'], drum: SET, level: { harp: 0.52, pipe: 0.62, strings: 0.42, voices: 0.38, drum: 0.3 } }),
  bar('between', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'E5:2 -:1', strings: ['[C3+G3]:3', '*0.85 E4:3'], men: ['G3:3'], drum: SET, level: { harp: 0.52, pipe: 0.62, strings: 0.42, voices: 0.38, drum: 0.3 } }),
  bar('between', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: 'C5:1 F5:1.5~ A5:.5', strings: ['[F2+C3]:3', '*0.85 C4:3'], men: ['F3:3'], drum: LAY, level: { harp: 0.54, pipe: 0.64, strings: 0.44, voices: 0.4, drum: 0.34 } }),
  bar('between', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: 'Bb5:2 A5:.5~ G5:.5', strings: ['[G2+D3]:3', '*0.85 D4:3'], men: ['G3:3'], drum: LAY, level: { harp: 0.54, pipe: 0.66, strings: 0.44, voices: 0.4, drum: 0.36 } }),
  bar('between', { chord: 'C', bass: 'C3:3', shape: 'climb', pipe: 'G5:1 E5:1 C5:.5 -:.5', strings: ['[C3+G3]:3', '*0.85 E4:3'], men: ['C3:3'], drum: LAY_ON, level: { harp: 0.56, pipe: 0.66, strings: 0.46, voices: 0.4, drum: 0.38 } }),
  bar('between', { chord: 'F', bass: 'F2:3', shape: 'climb', pipe: 'C5:.5~ F5:.5 A5:1.5 -:.5', strings: ['[F2+C3]:3<', '*0.85 [C4+F4]:3<'], men: ['F3:3<'], drum: 'D...t...dddd', level: { harp: 0.58, pipe: 0.68, strings: 0.5, voices: 0.42, drum: 0.44 } }),
];

const THIRD: readonly Bar[] = [
  bar('third', { chord: 'Bb', bass: 'Bb2:2 F3:1', shape: 'lilt', pipe: 'Bb4:1 F5:1.5~ E5:.5', women: ['Bb3:1 F4:2'], strings: ['[Bb2+F3]:3', '*0.85 [D4+F4]:3'], drum: BIG, level: { harp: 0.62, pipe: 0.76, voices: 0.5, strings: 0.5, drum: 0.52 } }),
  bar('third', { chord: 'C', bass: 'C3:2 G2:1', shape: 'lilt', pipe: 'G5:2 E5:1', women: ['G4:2 E4:1'], strings: ['[C3+G3]:3', '*0.85 [E4+G4]:3'], drum: BIG_ROLL, level: { harp: 0.62, pipe: 0.76, voices: 0.5, strings: 0.5, drum: 0.52 } }),
  bar('third', { chord: 'Bb', bass: 'Bb2:2 F3:1', shape: 'lilt', pipe: 'F5:1 D5:1 F5:.5~ G5:.5', women: ['F4:1 D4:1 F4:1'], strings: ['[Bb2+F3]:3', '*0.85 [D4+F4]:3'], drum: BIG, level: { harp: 0.62, pipe: 0.78, voices: 0.5, strings: 0.5, drum: 0.52 } }),
  bar('third', { chord: 'F', bass: 'F2:2 C3:1', shape: 'lilt', pipe: 'A5:2 -:1', women: ['A4:2 -:1'], strings: ['[F2+C3]:3', '*0.85 [C4+F4]:3'], drum: BIG_ON, level: { harp: 0.62, pipe: 0.78, voices: 0.5, strings: 0.5, drum: 0.52 } }),
  bar('third', { chord: 'Gm', bass: 'G2:2 D3:1', shape: 'lilt', pipe: 'G5:1 Bb5:1.5~ A5:.5', women: ['G4:1 Bb4:2'], strings: ['[G2+D3]:3', '*0.85 [D4+G4]:3'], drum: BIG, level: { harp: 0.64, pipe: 0.8, voices: 0.52, strings: 0.52, drum: 0.54 } }),
  bar('third', { chord: 'Dm', bass: 'D3:2 A2:1', shape: 'lilt', pipe: 'F5:1 A5:1 D5:1', women: ['F4:1 A4:2'], strings: ['[D3+A3]:3', '*0.85 [F4+A4]:3'], drum: BIG_ROLL, level: { harp: 0.64, pipe: 0.8, voices: 0.52, strings: 0.52, drum: 0.54 } }),
  bar('third', { chord: 'C', bass: 'C3:2 G2:1', shape: 'lilt', pipe: 'E5:1 G5:.5~ A5:.5 C6:1', women: ['E4:1 G4:2'], strings: ['[C3+G3]:3', '*0.85 [E4+G4]:3'], drum: BIG, level: { harp: 0.64, pipe: 0.8, voices: 0.52, strings: 0.52, drum: 0.54 } }),
  bar('third', { chord: 'F', bass: 'F2:2 C3:1', shape: 'lilt', pipe: 'A5:1~ C6:1.5 -:.5', women: ['A4:2.5 -:.5'], strings: ['[F2+C3]:3', '*0.85 [C4+F4]:3'], drum: BIG_ON, level: { harp: 0.64, pipe: 0.8, voices: 0.52, strings: 0.52, drum: 0.54 } }),

  bar('third', { chord: 'Bb', bass: 'Bb2:2 F3:1', shape: 'lilt', pipe: 'Bb5:1.5~ A5:.5 F5:1', women: ['D4:1.5 F4:1.5'], men: ['Bb2:3'], strings: ['[Bb2+F3]:3', '*0.85 [F4+Bb4]:3'], drum: BIG_ROLL, level: { harp: 0.66, pipe: 0.8, voices: 0.54, strings: 0.54, drum: 0.56 } }),
  bar('third', { chord: 'C', bass: 'C3:2 G2:1', shape: 'lilt', pipe: 'G5:.5~ A5:.5 G5:1 E5:1', women: ['E4:1.5 G4:1.5'], men: ['C3:3'], strings: ['[C3+G3]:3', '*0.85 [E4+G4]:3'], drum: BIG_ROLL, level: { harp: 0.66, pipe: 0.8, voices: 0.54, strings: 0.54, drum: 0.56 } }),
  bar('third', { chord: 'Dm', bass: 'D3:2 A2:1', shape: 'lilt', pipe: 'F5:.5~ G5:.5 A5:1.5 -:.5', women: ['F4:1.5 A4:1.5'], men: ['D3:3'], strings: ['[D3+A3]:3', '*0.85 [F4+A4]:3'], drum: BIG_ON, level: { harp: 0.66, pipe: 0.8, voices: 0.54, strings: 0.54, drum: 0.56 } }),
  bar('third', { chord: 'Gm', bass: 'G2:2 D3:1', shape: 'lilt', pipe: 'Bb5:1 G5:1 D5:1', women: ['G4:1.5 Bb4:1.5'], men: ['G3:3'], strings: ['[G2+D3]:3', '*0.85 [D4+G4]:3'], drum: BIG_ROLL, level: { harp: 0.66, pipe: 0.8, voices: 0.54, strings: 0.54, drum: 0.56 } }),
  bar('third', { chord: 'F', bass: 'F2:2 C3:1', shape: 'lilt', pipe: 'C5:1 F5:1 A5:.5~ C6:.5', women: ['F4:1.5 A4:1.5'], men: ['F3:3'], strings: ['[F2+C3]:3', '*0.85 [C4+F4]:3'], drum: BIG, level: { harp: 0.66, pipe: 0.8, voices: 0.54, strings: 0.54, drum: 0.56 } }),
  bar('third', { chord: 'Am', bass: 'A2:2 E3:1', shape: 'lilt', pipe: 'A5:1 C6:1 E5:.5 -:.5', women: ['A4:1.5 C5:1.5'], men: ['A2:3'], strings: ['[A2+E3]:3', '*0.85 [E4+A4]:3'], drum: BIG_ROLL, level: { harp: 0.66, pipe: 0.8, voices: 0.54, strings: 0.54, drum: 0.56 } }),
  bar('third', { chord: 'C', bass: 'C3:2 G2:1', shape: 'lilt', pipe: 'G5:1~ E5:1 G5:1', women: ['G4:1.5 E4:1.5'], men: ['C3:3'], strings: ['[C3+G3]:3', '*0.85 [E4+G4]:3'], drum: BIG_ON, level: { harp: 0.64, pipe: 0.78, voices: 0.52, strings: 0.52, drum: 0.54 } }),
  bar('third', { chord: 'Bb', bass: 'Bb2:3', shape: 'lay', pipe: 'F5:2.5 -:.5', women: ['[D4+F4]:2.5 -:.5'], men: ['Bb2:2.5 -:.5'], strings: ['[Bb2+F3]:3', '*0.85 [D4+F4]:2.5 -:.5'], drum: 'B.....', level: { harp: 0.6, pipe: 0.72, voices: 0.48, strings: 0.48, drum: 0.46 } }),
];

const REST: readonly Bar[] = [
  bar('rest', { chord: 'Bb', bass: 'Bb2:3', shape: 'lay', more: ['*0.9 Bb4:1 F5:1.5 E5:.5'], level: { harp: 0.54 } }),
  bar('rest', { chord: 'C', bass: 'Bb2:3', shape: 'lay', more: ['*0.9 G5:2 E5:1'], level: { harp: 0.54 } }),
  bar('rest', { chord: 'Bb', bass: 'Bb2:3', shape: 'lay', more: ['*0.9 F5:1 D5:1 F5:1'], level: { harp: 0.54 } }),
  bar('rest', { chord: 'F', bass: 'F2:3', shape: 'lay', more: ['*0.9 A5:2 -:1'], strings: ['*0.8 [F2+C3]:3<'], level: { harp: 0.54, strings: 0.34 } }),
  bar('rest', { chord: 'Gm', bass: 'G2:3', shape: 'cradle', pipe: '-:1 Bb4:1~ D5:1', strings: ['*0.8 [G2+D3]:3'], level: { harp: 0.52, pipe: 0.56, strings: 0.36 } }),
  bar('rest', { chord: 'Dm', bass: 'D3:3', shape: 'cradle', pipe: 'F5:1.5~ D5:.5 A4:.5 -:.5', strings: ['*0.8 [D3+A3]:3'], level: { harp: 0.52, pipe: 0.58, strings: 0.36 } }),
  bar('rest', { chord: 'C', bass: 'C3:3', shape: 'cradle', pipe: 'C5:1 E5:1.5 -:.5', strings: ['*0.8 [C3+G3]:3'], level: { harp: 0.52, pipe: 0.58, strings: 0.36 } }),
  bar('rest', { chord: 'F', bass: 'F2:3', shape: 'cradle', pipe: '-:1 A4:1~ C5:1', strings: ['[F2+C3]:3', '*0.85 A3:3'], level: { harp: 0.52, pipe: 0.58, strings: 0.38 } }),
  bar('rest', { chord: 'Bb', bass: 'Bb2:3', shape: 'cradle', pipe: 'D5:1 F5:1.5~ E5:.5', strings: ['[Bb2+F3]:3', '*0.85 D4:3'], drum: SET, level: { harp: 0.54, pipe: 0.62, strings: 0.4, drum: 0.3 } }),
  bar('rest', { chord: 'C', bass: 'Bb2:3', shape: 'cradle', pipe: 'E5:1~ G5:1.5 -:.5', strings: ['[Bb2+F3]:3', '*0.85 E4:3'], drum: SET, level: { harp: 0.54, pipe: 0.62, strings: 0.4, drum: 0.3 } }),
  bar('rest', { chord: 'F', bass: 'F2:3', shape: 'lay', pipe: 'C5:1 D5:1 C5:.5 -:.5', strings: ['[F2+C3]:3', '*0.85 A3:3'], level: { harp: 0.52, pipe: 0.58, strings: 0.38 }, pace: 0.92 }),
  bar('rest', { chord: 'Bb', bass: '[Bb2+F3+Bb3+D4]:3', shape: '-:1 [F4+Bb4+D5]:2', pipe: 'Bb4:2.5 -:.5', strings: ['[Bb2+F3]:2.5 -:.5', '*0.85 [D4+F4]:2.5 -:.5'], level: { harp: 0.56, pipe: 0.54, strings: 0.38 }, pace: 0.8 }),
];

export const DECKS: Piece = { id: 'music.decks', tempo: 104, meter: 3, bars: [...FLOOR, ...A, ...SECOND, ...BETWEEN, ...THIRD, ...REST], tail: 5, seed: 4079 };
