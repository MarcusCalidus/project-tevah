import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The window: the work is at the top of the walls now, where the game draws a gap for light. A piece to plan and
 * work to, a little over two and a half minutes, played once.
 *
 * It is the lightest of the play pieces. Its home is C, as the clearing's, but nothing in it is low except the
 * harp's bass: there are no horns, no men and no drum, the strings never go below the F under middle C, and the
 * harp sets single high notes above its own figure. Its tune comes down from the top, from the pipe's highest note through the chord of C, as light falls
 * in; the second time the women sing it and the pipe plays round them. The main theme's opening passes by in
 * the middle, where the piece darkens for a moment.
 *
 *   dawn     bars 1-4     the harp alone, with single high notes above its figure; high strings in the fourth bar
 *   a        bars 5-12    the pipe: the tune, falling from the top; high strings from the fifth bar of it
 *   a2       bars 13-20   the women sing the tune, the pipe plays round them
 *   b        bars 21-28   darker for a moment: a line of the strings; the main theme passes by; then up again
 *   a3       bars 29-40   everyone there is: the tune with the women under it, and four bars more
 *   close    bars 41-52   the harp has the tune; the pipe looks back three times, and it comes to rest on C
 */
const DAWN: readonly Bar[] = [
  bar('dawn', { chord: 'C', bass: 'C3:4', shape: 'rise', level: { harp: 0.64 } }),
  bar('dawn', { chord: 'C', bass: 'C3:4', shape: 'rock', more: ['*0.9 -:2 G5:1 C6:1'], level: { harp: 0.64 } }),
  bar('dawn', { chord: 'F', bass: 'F2:4', shape: 'rock', more: ['*0.9 -:2 A5:1 C6:1'], level: { harp: 0.64 } }),
  bar('dawn', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', more: ['*0.9 -:1 E5:1 G5:1 -:1'], strings: ['*0.8 [E5+G5]:4<'], level: { harp: 0.64, strings: 0.32 } }),
];

const A: readonly Bar[] = [
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'C6:1.5~ G5:.5 E5:2', level: { harp: 0.54, pipe: 0.64 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'A5:1 F5:.5~ E5:.5 C5:1.5 -:.5', level: { harp: 0.54, pipe: 0.64 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'D5:1 E5:1 G5:2~', level: { harp: 0.54, pipe: 0.64 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', pipe: 'G5:2.5 -:1.5', level: { harp: 0.54, pipe: 0.62 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'C6:2~ A5:1 F5:1', strings: ['*0.85 [A4+C5]:4'], level: { harp: 0.56, pipe: 0.66, strings: 0.36 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'E5:1 G5:1 D5:1.5 -:.5', strings: ['*0.85 [G4+C5]:4'], level: { harp: 0.56, pipe: 0.66, strings: 0.36 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'Bb4:.5~ C5:.5 D5:1 F5:2~', strings: ['*0.85 [Bb4+D5]:4<'], level: { harp: 0.56, pipe: 0.66, strings: 0.38 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', pipe: 'F5:1 E5:2 -:1', strings: ['*0.85 [G4+C5]:3 -:1'], level: { harp: 0.56, pipe: 0.64, strings: 0.36 } }),
];

const A2: readonly Bar[] = [
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', women: ['C5:1.5 G4:.5 E4:2'], pipe: '-:2 E5:1~ G5:1', strings: ['*0.85 [E4+G4]:4'], level: { harp: 0.56, voices: 0.5, pipe: 0.6, strings: 0.38 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', women: ['A4:1 F4:.5 E4:.5 C4:2'], pipe: 'A5:2~ F5:1.5 -:.5', strings: ['*0.85 [F4+A4]:4'], level: { harp: 0.56, voices: 0.5, pipe: 0.62, strings: 0.38 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', women: ['D4:1 E4:1 G4:2'], pipe: '-:2 G5:.5~ A5:.5 G5:1', strings: ['*0.85 [E4+G4]:4'], level: { harp: 0.56, voices: 0.5, pipe: 0.6, strings: 0.38 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', women: ['G4:3 -:1'], pipe: 'E5:2.5 -:1.5', strings: ['*0.85 [E4+G4]:3 -:1'], level: { harp: 0.56, voices: 0.5, pipe: 0.6, strings: 0.38 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', women: ['C5:2 A4:1 F4:1'], pipe: '-:2 A5:1~ C6:1', strings: ['*0.85 [F4+A4]:4'], level: { harp: 0.58, voices: 0.52, pipe: 0.62, strings: 0.4 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', women: ['E4:1 G4:1 D4:2'], pipe: 'C6:1~ G5:1 E5:1.5 -:.5', strings: ['*0.85 [E4+G4]:4'], level: { harp: 0.58, voices: 0.52, pipe: 0.64, strings: 0.4 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', women: ['Bb3:.5 C4:.5 D4:1 F4:2'], pipe: '-:2 D5:.5~ F5:.5 Bb5:1~', strings: ['*0.85 [D4+F4]:4<'], level: { harp: 0.58, voices: 0.52, pipe: 0.64, strings: 0.42 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', women: ['F4:1 E4:2 -:1'], pipe: 'Bb5:1~ G5:2 -:1', strings: ['*0.85 [E4+G4]:3 -:1'], level: { harp: 0.58, voices: 0.5, pipe: 0.64, strings: 0.4 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'Am', bass: 'A2:2 E3:2', shape: 'rock', strings: ['[A3+E4]:4', 'C5:2 E5:1 A5:1'], women: ['E4:4'], level: { harp: 0.5, strings: 0.46, voices: 0.4 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', strings: ['[F3+C4]:4', 'A5:2 G5:1 F5:1'], women: ['F4:4'], level: { harp: 0.5, strings: 0.46, voices: 0.4 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', strings: ['[Bb3+F4]:4', 'F5:2 D5:1 Bb4:1'], women: ['D4:4'], level: { harp: 0.5, strings: 0.46, voices: 0.4 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', strings: ['[F3+C4]:4', 'C5:3 -:1'], women: ['C4:3 -:1'], level: { harp: 0.5, strings: 0.46, voices: 0.4 } }),
  // The main theme's opening, passing by.
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G4:1.5~ Bb4:.5~ D5:1 E5:1', strings: ['[G3+D4]:4', '*0.85 [Bb4+D5]:4'], women: ['D4:4'], level: { harp: 0.52, pipe: 0.62, strings: 0.42, voices: 0.4 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'F5:1.5~ E5:.5 D5:1 A4:.6 -:.4', strings: ['[A3+D4]:4', '*0.85 [F4+A4]:4'], women: ['F4:3 -:1'], level: { harp: 0.52, pipe: 0.62, strings: 0.42, voices: 0.4 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'A4:1 C5:1 F5:1~ A5:1', strings: ['[F3+C4]:4<', '*0.85 [A4+C5]:4<'], women: ['C4:2 F4:2'], level: { harp: 0.54, pipe: 0.66, strings: 0.44, voices: 0.42 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', pipe: 'G5:2~ E5:1.5 -:.5', strings: ['[G3+C4]:4<', '*0.85 [E5+G5]:4<'], women: ['E4:3 -:1'], level: { harp: 0.56, pipe: 0.66, strings: 0.46, voices: 0.42 } }),
];

/** The tune with everyone: the pipe as at first, the women an octave lower in its long notes. */
const A3: readonly Bar[] = [
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'C6:1.5~ G5:.5 E5:2', women: ['C5:2 E4:2'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:4'], level: { harp: 0.6, pipe: 0.72, voices: 0.5, strings: 0.46 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'A5:1 F5:.5~ E5:.5 C5:1.5 -:.5', women: ['A4:2 C4:2'], strings: ['[F3+C4]:4', '*0.85 [A4+C5]:4'], level: { harp: 0.6, pipe: 0.72, voices: 0.5, strings: 0.46 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'D5:1 E5:1 G5:2~', women: ['D4:2 G4:2'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:4'], level: { harp: 0.6, pipe: 0.72, voices: 0.5, strings: 0.46 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:2.5 -:1.5', women: ['G4:3 -:1'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:3 -:1'], level: { harp: 0.6, pipe: 0.7, voices: 0.5, strings: 0.46 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'C6:2~ A5:1 F5:1', women: ['C5:2 A4:2'], strings: ['[F3+C4]:4', '*0.85 [A4+C5]:4'], level: { harp: 0.62, pipe: 0.74, voices: 0.52, strings: 0.48 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'E5:1 G5:1 D5:1.5 -:.5', women: ['E4:2 D4:2'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:4'], level: { harp: 0.62, pipe: 0.74, voices: 0.52, strings: 0.48 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'Bb4:.5~ C5:.5 D5:1 F5:2~', women: ['Bb3:2 F4:2'], strings: ['[Bb3+F4]:4', '*0.85 [Bb4+D5]:4<'], level: { harp: 0.62, pipe: 0.74, voices: 0.52, strings: 0.48 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'F5:1 E5:2 -:1', women: ['F4:1 E4:2 -:1'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:3 -:1'], level: { harp: 0.62, pipe: 0.72, voices: 0.52, strings: 0.48 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'A5:1 C6:1 A5:.5~ G5:.5 F5:1', women: ['[A4+C5]:4'], strings: ['[F3+C4]:4', '*0.85 [A4+C5]:4'], level: { harp: 0.64, pipe: 0.76, voices: 0.52, strings: 0.5 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:1.5~ E5:.5 C5:1.5 -:.5', women: ['[G4+C5]:4'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:4'], level: { harp: 0.64, pipe: 0.76, voices: 0.52, strings: 0.5 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'F5:1 Bb5:1 A5:.5~ G5:.5 F5:1', women: ['[F4+Bb4]:4<'], strings: ['[Bb3+F4]:4<', '*0.85 [Bb4+D5]:4<'], level: { harp: 0.64, pipe: 0.76, voices: 0.52, strings: 0.5 } }),
  bar('a3', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wave', pipe: 'G5:1~ C6:2.5 -:.5', women: ['[G4+C5]:3.5 -:.5'], strings: ['[G3+C4]:4', '*0.85 [E5+G5]:3.5 -:.5'], level: { harp: 0.62, pipe: 0.74, voices: 0.5, strings: 0.48 } }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'C', bass: 'C3:4', shape: 'rock', more: ['*1.2 C6:1.5 G5:.5 E5:2'], level: { harp: 0.54 } }),
  bar('close', { chord: 'F', bass: 'F2:4', shape: 'rock', more: ['*1.2 A5:1 F5:.5 E5:.5 C5:2'], level: { harp: 0.54 } }),
  bar('close', { chord: 'C', bass: 'C3:4', shape: 'rock', more: ['*1.2 D5:1 E5:1 G5:2'], strings: ['*0.8 [E5+G5]:4<'], level: { harp: 0.54, strings: 0.32 } }),
  bar('close', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'G5:1.5~ E5:.5 C5:1.5 -:.5', strings: ['*0.8 [E5+G5]:4'], level: { harp: 0.52, pipe: 0.6, strings: 0.32 } }),
  bar('close', { chord: 'F', bass: 'F2:4', shape: 'rock', women: ['[A4+C5]:4'], strings: ['*0.8 [A4+C5]:4'], level: { harp: 0.52, voices: 0.4, strings: 0.32 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:4', shape: 'rock', pipe: 'F5:1.5~ D5:.5 Bb4:1.5 -:.5', women: ['[F4+Bb4]:4'], strings: ['*0.8 [Bb4+D5]:4'], level: { harp: 0.52, pipe: 0.6, voices: 0.4, strings: 0.32 } }),
  bar('close', { chord: 'C', bass: 'C3:4', shape: 'rock', more: ['*1.1 -:2 E5:1 G5:1'], women: ['[G4+C5]:4'], level: { harp: 0.52, voices: 0.4 } }),
  bar('close', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'E5:2~ C5:1.5 -:.5', women: ['[E4+G4]:3 -:1'], level: { harp: 0.52, pipe: 0.58, voices: 0.38 } }),
  bar('close', { chord: 'F', bass: 'F2:4', shape: 'rock', more: ['*1.1 -:2 A5:1 C6:1'], level: { harp: 0.52 } }),
  bar('close', { chord: 'C', bass: 'C3:4', shape: 'walk', strings: ['*0.8 [E5+G5]:4'], level: { harp: 0.52, strings: 0.3 } }),
  bar('close', { chord: 'C', bass: 'C3:4', shape: 'walk', strings: ['*0.8 [E5+G5]:3 -:1'], level: { harp: 0.5, strings: 0.3 }, pace: 0.92 }),
  bar('close', { chord: 'C', bass: '[C3+G3+C4]:4', shape: '-:1 [E4+G4+C5]:3', more: ['*0.9 -:2 G5:1 C6:1'], level: { harp: 0.54 }, pace: 0.8 }),
];

export const WINDOW: Piece = { id: 'music.window', tempo: 80, meter: 4, bars: [...DAWN, ...A, ...A2, ...B, ...A3, ...CLOSE], tail: 5, seed: 4139 };
