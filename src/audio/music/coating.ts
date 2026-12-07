import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The coating: the phase of the build in which the hull is covered with tar. A piece to plan and work to, a
 * little over two and a half minutes, played once.
 *
 * It is the slow one of the play pieces and the dark one: its home is D, the low strings and the men carry it,
 * and no drum taps in it, for nothing is struck in this work. Its tune goes to and fro like a long stroke of the
 * hand, a step down and back, and its first three strokes begin lower each time. The horns have it first, then
 * the pipe. The middle turns toward F and the light, and there the main theme's opening passes by.
 *
 *   ground   bars 1-4     the harp, rocking; the men hum, the low strings come in under them
 *   a        bars 5-12    the horns: the tune
 *   a2       bars 13-20   the pipe takes it, an octave higher; the women hum
 *   b        bars 21-28   brighter, toward F: a rising line of the strings with the women; the pipe answers
 *   a3       bars 29-38   everyone, broadly: one soft stroke of the big drum to a bar
 *   close    bars 39-46   the harp has the tune; the pipe looks back, and it comes to rest on D
 */
const STROKE = 'B.......';

const GROUND: readonly Bar[] = [
  bar('ground', { chord: 'Dm', bass: 'D3:4', shape: 'rock', level: { harp: 0.58 } }),
  bar('ground', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', men: ['D3:4<'], level: { harp: 0.58, voices: 0.42 } }),
  bar('ground', { chord: 'Bb', bass: 'Bb2:4', shape: 'rock', men: ['D3:2 F3:2'], strings: ['Bb2:4<'], level: { harp: 0.58, voices: 0.42, strings: 0.4 } }),
  bar('ground', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', men: ['E3:2 G3:2'], strings: ['C3:4<', '*0.8 G3:4<'], level: { harp: 0.58, voices: 0.42, strings: 0.42 } }),
];

const A: readonly Bar[] = [
  bar('a', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', horns: ['F4:1.5 E4:.5 F4:2'], strings: ['[D3+A3]:4'], men: ['D3:4'], level: { harp: 0.56, horns: 0.56, strings: 0.44, voices: 0.4 } }),
  bar('a', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', horns: ['D4:1.5 C4:.5 D4:1.5 -:.5'], strings: ['[D3+A3]:4', '*0.8 F4:4'], men: ['A3:4'], level: { harp: 0.56, horns: 0.56, strings: 0.44, voices: 0.4 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', horns: ['Bb3:1.5 A3:.5 Bb3:1 D4:1'], strings: ['[Bb2+F3]:4', '*0.8 D4:4'], men: ['F3:4'], level: { harp: 0.56, horns: 0.58, strings: 0.44, voices: 0.4 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', horns: ['C4:3 -:1'], strings: ['[F2+C3]:4', '*0.8 A3:3 -:1'], men: ['F3:3 -:1'], level: { harp: 0.56, horns: 0.56, strings: 0.44, voices: 0.4 } }),
  bar('a', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', horns: ['G4:1.5 F4:.5 G4:1.5 -:.5'], strings: ['[G2+D3]:4', '*0.8 Bb3:4'], men: ['G3:4'], level: { harp: 0.56, horns: 0.58, strings: 0.46, voices: 0.4 } }),
  bar('a', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', horns: ['F4:1.5 E4:.5 F4:1 A4:1'], strings: ['[D3+A3]:4', '*0.8 F4:4'], men: ['A3:4'], level: { harp: 0.56, horns: 0.58, strings: 0.46, voices: 0.4 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', horns: ['G4:2 E4:1.5 -:.5'], strings: ['[C3+G3]:4', '*0.8 E4:4'], men: ['G3:4'], level: { harp: 0.56, horns: 0.56, strings: 0.46, voices: 0.4 } }),
  bar('a', { chord: 'OpenD', bass: 'D3:2 A2:2', shape: 'walk', horns: ['D4:3 -:1'], strings: ['[D3+A3]:4', '*0.8 [F4+A4]:3 -:1'], men: ['D3:3 -:1'], level: { harp: 0.54, horns: 0.52, strings: 0.44, voices: 0.38 } }),
];

const A2: readonly Bar[] = [
  bar('a2', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'F5:1.5~ E5:.5 F5:2', horns: ['[D3+A3]:4'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['A4:4'], level: { harp: 0.52, pipe: 0.66, horns: 0.38, strings: 0.42, voices: 0.4 } }),
  bar('a2', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'D5:1.5~ C5:.5 D5:1.5 -:.5', horns: ['[D3+A3]:4'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['F4:4'], level: { harp: 0.52, pipe: 0.66, horns: 0.38, strings: 0.42, voices: 0.4 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'Bb4:1.5~ A4:.5 Bb4:1 D5:1', horns: ['[Bb2+F3]:4'], strings: ['[Bb2+F3]:4', '*0.85 [D4+F4]:4'], women: ['D4:4'], level: { harp: 0.52, pipe: 0.66, horns: 0.38, strings: 0.44, voices: 0.4 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'C5:3 -:1', horns: ['[F3+C4]:3 -:1'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:3 -:1'], women: ['[A3+C4]:3 -:1'], level: { harp: 0.52, pipe: 0.64, horns: 0.38, strings: 0.44, voices: 0.4 } }),
  bar('a2', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G5:1.5~ F5:.5 G5:1.5 -:.5', horns: ['[G3+D4]:4'], strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], women: ['Bb4:4'], level: { harp: 0.54, pipe: 0.7, horns: 0.4, strings: 0.46, voices: 0.42 } }),
  bar('a2', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'F5:1.5~ E5:.5 F5:1 A5:1', horns: ['[D3+A3]:4'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['A4:4'], level: { harp: 0.54, pipe: 0.7, horns: 0.4, strings: 0.46, voices: 0.42 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'G5:2~ E5:1.5 -:.5', horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], women: ['G4:4'], level: { harp: 0.54, pipe: 0.68, horns: 0.4, strings: 0.46, voices: 0.42 } }),
  bar('a2', { chord: 'OpenD', bass: 'D3:2 A2:2', shape: 'walk', pipe: 'D5:3 -:1', horns: ['[D3+A3]:3 -:1'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:3 -:1'], women: ['F4:3 -:1'], level: { harp: 0.52, pipe: 0.64, horns: 0.38, strings: 0.44, voices: 0.4 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', strings: ['[F2+C3]:4', 'A3:2 C4:1 F4:1'], women: ['A3:2 C4:2'], level: { harp: 0.5, strings: 0.48, voices: 0.4 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', strings: ['[C3+G3]:4', 'G4:2 E4:1 G4:1'], women: ['G4:2 E4:2'], level: { harp: 0.5, strings: 0.48, voices: 0.4 } }),
  // The main theme's opening, passing by.
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G4:1.5~ Bb4:.5~ D5:1 A4:1', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], women: ['D4:4'], level: { harp: 0.52, pipe: 0.64, strings: 0.44, voices: 0.4 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'F4:.5~ G4:.5 A4:1 D5:1.5 -:.5', strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['F4:3 -:1'], level: { harp: 0.52, pipe: 0.64, strings: 0.44, voices: 0.4 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'D5:1 F5:1 Bb5:1~ A5:1', horns: ['[Bb2+F3]:4<'], strings: ['[Bb2+F3]:4', '*0.85 [D4+F4]:4'], women: ['D4:2 F4:2'], level: { harp: 0.54, pipe: 0.7, horns: 0.4, strings: 0.46, voices: 0.42 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'A5:1~ G5:1 F5:1.5 -:.5', horns: ['[F3+C4]:4'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], women: ['C4:2 A3:2'], level: { harp: 0.54, pipe: 0.7, horns: 0.4, strings: 0.46, voices: 0.42 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'E5:.5~ F5:.5 G5:1 C6:2~', horns: ['[C3+G3]:4<'], strings: ['[C3+G3]:4<', '*0.85 [E4+G4]:4<'], women: ['E4:2 G4:2'], level: { harp: 0.56, pipe: 0.72, horns: 0.42, strings: 0.48, voices: 0.44 } }),
  bar('b', { chord: 'Am', bass: 'A2:2 E3:2', shape: 'rise', pipe: 'C6:1 A5:1 E5:1.5 -:.5', horns: ['[A2+E3]:4<'], strings: ['[A2+E3]:4<', '*0.85 [C4+E4]:4<'], women: ['E4:3 -:1'], level: { harp: 0.56, pipe: 0.7, horns: 0.44, strings: 0.5, voices: 0.42 } }),
];

const A3: readonly Bar[] = [
  bar('a3', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'F5:1.5~ E5:.5 F5:2', horns: ['F4:1.5 E4:.5 F4:2'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['[A4+D5]:4'], men: ['D3:4'], drum: STROKE, level: { harp: 0.6, pipe: 0.74, horns: 0.52, strings: 0.5, voices: 0.48, drum: 0.34 } }),
  bar('a3', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'D5:1.5~ C5:.5 D5:1.5 -:.5', horns: ['D4:1.5 C4:.5 D4:2'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['[F4+A4]:4'], men: ['A3:4'], drum: STROKE, level: { harp: 0.6, pipe: 0.74, horns: 0.52, strings: 0.5, voices: 0.48, drum: 0.34 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'Bb4:1.5~ A4:.5 Bb4:1 D5:1', horns: ['Bb3:1.5 A3:.5 Bb3:1 D4:1'], strings: ['[Bb2+F3]:4', '*0.85 [D4+F4]:4'], women: ['[D4+F4]:4'], men: ['F3:4'], drum: STROKE, level: { harp: 0.6, pipe: 0.74, horns: 0.52, strings: 0.5, voices: 0.48, drum: 0.34 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'F5:1 A5:1 C6:1.5 -:.5', horns: ['[F3+C4]:4'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], women: ['[A4+C5]:4'], men: ['F3:4'], drum: STROKE, level: { harp: 0.62, pipe: 0.76, horns: 0.5, strings: 0.52, voices: 0.5, drum: 0.36 } }),
  bar('a3', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'wave', pipe: 'G5:1.5~ F5:.5 G5:1.5 -:.5', horns: ['G4:1.5 F4:.5 G4:2'], strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], women: ['[Bb4+D5]:4'], men: ['G3:4'], drum: STROKE, level: { harp: 0.62, pipe: 0.76, horns: 0.54, strings: 0.52, voices: 0.5, drum: 0.36 } }),
  bar('a3', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'F5:1.5~ E5:.5 F5:1 A5:.6 -:.4', horns: ['F4:1.5 E4:.5 F4:1 A4:1'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['[A4+D5]:4'], men: ['A3:4'], drum: STROKE, level: { harp: 0.62, pipe: 0.76, horns: 0.54, strings: 0.52, voices: 0.5, drum: 0.36 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'E5:1.5~ D5:.5 E5:1 G5:1', horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], women: ['[G4+C5]:4'], men: ['G3:4'], drum: STROKE, level: { harp: 0.62, pipe: 0.76, horns: 0.5, strings: 0.52, voices: 0.5, drum: 0.36 } }),
  bar('a3', { chord: 'Am', bass: 'A2:1 E3:1 A2:1 E3:1', shape: 'wave', pipe: 'A5:1.5~ G5:.5 A5:1.5 -:.5', horns: ['[A2+E3]:4'], strings: ['[A2+E3]:4', '*0.85 [C4+E4]:4'], women: ['[E4+A4]:4'], men: ['A3:4'], drum: STROKE, level: { harp: 0.62, pipe: 0.74, horns: 0.5, strings: 0.52, voices: 0.48, drum: 0.36 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'D5:1 F5:.5~ G5:.5 Bb5:2~', horns: ['[Bb2+F3]:4<'], strings: ['[Bb2+F3]:4<', '*0.85 [D4+F4]:4<'], women: ['[D4+F4]:4<'], men: ['F3:4'], drum: STROKE, level: { harp: 0.62, pipe: 0.76, horns: 0.52, strings: 0.52, voices: 0.5, drum: 0.36 } }),
  bar('a3', { chord: 'OpenD', bass: 'D3:2 A2:2', shape: 'wave', pipe: 'A5:3 -:1', horns: ['[D3+A3]:3 -:1'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:3 -:1'], women: ['[F4+A4]:3 -:1'], men: ['D3:3 -:1'], drum: STROKE, level: { harp: 0.6, pipe: 0.72, horns: 0.48, strings: 0.5, voices: 0.46, drum: 0.32 } }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'Dm', bass: 'D3:4', shape: 'walk', more: ['*0.9 F5:1.5 E5:.5 F5:2'], strings: ['*0.8 [D3+A3]:4'], men: ['D3:4'], level: { harp: 0.54, strings: 0.36, voices: 0.36 } }),
  bar('close', { chord: 'Dm', bass: 'D3:4', shape: 'walk', more: ['*0.9 D5:1.5 C5:.5 D5:2'], strings: ['*0.8 [D3+A3]:4'], men: ['A3:4'], level: { harp: 0.54, strings: 0.36, voices: 0.36 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:4', shape: 'walk', pipe: 'Bb4:1.5~ A4:.5 Bb4:1.5 -:.5', strings: ['*0.8 [Bb2+F3]:4'], men: ['F3:4'], level: { harp: 0.52, pipe: 0.6, strings: 0.36, voices: 0.36 } }),
  bar('close', { chord: 'Gm', bass: 'G2:4', shape: 'walk', pipe: 'G4:2~ A4:1.5 -:.5', strings: ['*0.8 [G2+D3]:4'], men: ['G3:4'], level: { harp: 0.52, pipe: 0.6, strings: 0.36, voices: 0.36 } }),
  bar('close', { chord: 'C', bass: 'C3:2 G2:2', shape: 'walk', pipe: 'E5:2~ C5:1.5 -:.5', strings: ['[C3+G3]:4', '*0.8 E4:4'], men: ['G3:4'], level: { harp: 0.52, pipe: 0.6, strings: 0.38, voices: 0.36 } }),
  bar('close', { chord: 'OpenD', bass: 'D3:2 A2:2', shape: 'walk', pipe: 'D5:3 -:1', strings: ['*0.8 [D3+A3]:4'], men: ['D3:3 -:1'], level: { harp: 0.52, pipe: 0.58, strings: 0.36, voices: 0.34 } }),
  bar('close', { chord: 'OpenD', bass: 'D3:2 A2:2', shape: 'walk', strings: ['*0.8 [D3+A3]:4'], level: { harp: 0.5, strings: 0.34 }, pace: 0.92 }),
  bar('close', { chord: 'OpenD', bass: '[D3+A3+D4]:4', shape: '-:1 [A4+D5]:3', level: { harp: 0.54 }, pace: 0.8 }),
];

export const COATING: Piece = { id: 'music.coating', tempo: 72, meter: 4, bars: [...GROUND, ...A, ...A2, ...B, ...A3, ...CLOSE], tail: 5, seed: 4133 };
