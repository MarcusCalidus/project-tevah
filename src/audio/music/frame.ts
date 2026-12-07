import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The frame: posts are set and beams laid on them, and the ark's outline stands on the building ground for the
 * first time. A piece to plan and work to, about two and a half minutes, played once.
 *
 * Its home is G, as the main theme's, and it is the first of the play pieces with strings and horns: the work
 * has become big. Its tune is two firm steps on one note and a leap up to a long one, post, post and beam; the
 * main theme's own opening passes by once, late, when everything plays.
 *
 *   ground   bars 1-4     low strings, walking, and the harp's bass; one stroke of the big drum to a bar
 *   a        bars 5-12    the horns: the tune
 *   a2       bars 13-20   the pipe takes it, an octave higher; the strings carry it
 *   b        bars 21-28   broader, toward Bb: a line of the strings with the women; the pipe answers
 *   raising  bars 29-36   the tune's steps set a note higher bar by bar, horns below and pipe above; then down again
 *   a3       bars 37-44   everything: the tune, and the main theme passing
 *   still    bars 45-50   the harp alone has the tune; the pipe looks round
 *   close    bars 51-58   broad, and to rest on G
 */
const FOUND = 'B.......';
const STEADY = 'B...d...';
const STEADY_ON = 'B...d.k.';
const WORK = 'B..kd.k.';
const WORK_ON = 'B..kd.kk';
const FULL = 'B...t.k.D...t.k.';
const FULL_ON = 'B...t.k.D..kt.kk';

const GROUND: readonly Bar[] = [
  bar('ground', { chord: 'Open', bass: 'G2:4', shape: '-:4', strings: ['G2:2< D3:2'], drum: FOUND, level: { harp: 0.56, strings: 0.36, drum: 0.3 } }),
  bar('ground', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'walk', strings: ['G2:2 D3:1 G3:1'], drum: FOUND, level: { harp: 0.54, strings: 0.38, drum: 0.3 } }),
  bar('ground', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'walk', strings: ['Bb2:2 F3:2', '*0.8 -:2 D4:2<'], drum: FOUND, level: { harp: 0.54, strings: 0.4, drum: 0.32 } }),
  bar('ground', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', strings: ['C3:2 G3:2', '*0.8 E4:4<'], drum: 'B.....dd', level: { harp: 0.56, strings: 0.42, drum: 0.34 } }),
];

const A: readonly Bar[] = [
  bar('a', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'step', horns: ['D4:1 D4:1 G4:2'], strings: ['[G2+D3]:4'], drum: STEADY, level: { harp: 0.52, horns: 0.5, strings: 0.34, drum: 0.38 } }),
  bar('a', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'step', horns: ['F4:1 E4:1 D4:2'], strings: ['[D3+A3]:4'], drum: STEADY, level: { harp: 0.52, horns: 0.5, strings: 0.34, drum: 0.38 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'step', horns: ['D4:1 D4:1 Bb4:2'], strings: ['[Bb2+F3]:4'], drum: STEADY_ON, level: { harp: 0.54, horns: 0.54, strings: 0.36, drum: 0.4 } }),
  bar('a', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'step', horns: ['A4:1 G4:1 E4:1.5 -:.5'], strings: ['[C3+G3]:4'], drum: STEADY, level: { harp: 0.52, horns: 0.52, strings: 0.36, drum: 0.38 } }),
  bar('a', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'step', horns: ['D4:1 G4:1 Bb4:1.5 A4:.5'], strings: ['[G2+D3]:4', '*0.8 Bb3:4'], drum: STEADY_ON, level: { harp: 0.54, horns: 0.54, strings: 0.38, drum: 0.4 } }),
  bar('a', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'step', horns: ['A4:1.5 G4:.5 F4:1.5 -:.5'], strings: ['[F2+C3]:4', '*0.8 A3:4'], drum: STEADY, level: { harp: 0.54, horns: 0.54, strings: 0.38, drum: 0.4 } }),
  bar('a', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'step', horns: ['E4:1 G4:1 E4:1 D4:1'], strings: ['[C3+G3]:4', '*0.8 G3:4'], drum: STEADY_ON, level: { harp: 0.54, horns: 0.52, strings: 0.38, drum: 0.4 } }),
  bar('a', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'walk', horns: ['G4:3 -:1'], strings: ['[G2+D3]:4', '*0.8 D4:3 -:1'], drum: 'B...d.dd', level: { harp: 0.54, horns: 0.5, strings: 0.38, drum: 0.4 } }),
];

const A2: readonly Bar[] = [
  bar('a2', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'step', pipe: 'D5:1 D5:1 G5:2', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], drum: WORK, level: { harp: 0.54, pipe: 0.64, strings: 0.42, drum: 0.42 } }),
  bar('a2', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'step', pipe: 'F5:1 E5:.5~ D5:.5 F5:1.5 -:.5', strings: ['[D3+A3]:4', '*0.85 [A3+D4]:4'], drum: WORK, level: { harp: 0.54, pipe: 0.64, strings: 0.42, drum: 0.42 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'step', pipe: 'D5:1 D5:1 Bb5:2', strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], drum: WORK_ON, level: { harp: 0.56, pipe: 0.68, strings: 0.44, drum: 0.44 } }),
  bar('a2', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'step', pipe: 'A5:1 G5:.5~ E5:.5 G5:1.5 -:.5', strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: WORK, level: { harp: 0.56, pipe: 0.68, strings: 0.44, drum: 0.44 } }),
  bar('a2', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'step', pipe: 'D5:.5~ G5:.5 Bb5:1 A5:1 G5:1', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], drum: WORK_ON, level: { harp: 0.56, pipe: 0.7, strings: 0.44, drum: 0.44 } }),
  bar('a2', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'step', pipe: 'C6:1.5~ A5:.5 F5:1 C5:.6 -:.4', strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], drum: WORK, level: { harp: 0.56, pipe: 0.68, strings: 0.44, drum: 0.44 } }),
  bar('a2', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'step', pipe: 'E5:1 G5:1 E5:.5~ D5:.5 C5:1', strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: WORK_ON, level: { harp: 0.56, pipe: 0.66, strings: 0.44, drum: 0.44 } }),
  bar('a2', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'walk', pipe: 'D5:1~ G5:2 -:1', strings: ['[G2+D3]:4', '*0.85 [D4+G4]:3 -:1'], drum: 'B...d...', level: { harp: 0.54, pipe: 0.62, strings: 0.42, drum: 0.38 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', strings: ['[Bb2+F3]:4', 'F4:2 D4:1 F4:1'], women: ['D4:4'], level: { harp: 0.5, strings: 0.48, voices: 0.38 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', strings: ['[F2+C3]:4', 'A4:2 G4:1 F4:1'], women: ['C4:4'], level: { harp: 0.5, strings: 0.48, voices: 0.38 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', strings: ['[C3+G3]:4', 'G4:2 E4:1 G4:1'], women: ['E4:4'], drum: 'd.......', level: { harp: 0.5, strings: 0.5, voices: 0.4, drum: 0.3 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', strings: ['[D3+A3]:4', 'A4:3 -:1'], women: ['F4:3 -:1'], drum: 'd.....k.', level: { harp: 0.5, strings: 0.5, voices: 0.4, drum: 0.3 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'F5:.5~ G5:.5 F5:1 D5:1 Bb4:1', strings: ['[Bb2+F3]:4', '*0.85 [D4+F4]:4'], women: ['D4:4'], drum: STEADY, level: { harp: 0.52, pipe: 0.64, strings: 0.44, voices: 0.4, drum: 0.36 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'A5:1.5~ F5:.5 C5:1.5 -:.5', strings: ['[F2+C3]:4', '*0.85 [C4+F4]:4'], women: ['C4:4'], drum: STEADY, level: { harp: 0.52, pipe: 0.66, strings: 0.44, voices: 0.4, drum: 0.36 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'D5:1 F5:1 A5:1~ G5:1', strings: ['[D3+A3]:4', '*0.85 [D4+F4]:4'], women: ['F4:4'], drum: STEADY_ON, level: { harp: 0.54, pipe: 0.68, strings: 0.46, voices: 0.42, drum: 0.38 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', pipe: 'G5:2~ E5:1.5 -:.5', strings: ['[C3+G3]:4<', '*0.85 [E4+G4]:4<'], women: ['E4:4<'], drum: 'B...d.dd', level: { harp: 0.56, pipe: 0.66, strings: 0.48, voices: 0.44, drum: 0.4 } }),
];

const RAISING: readonly Bar[] = [
  bar('raising', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'step', horns: ['G3:1 G3:1 D4:2'], pipe: '-:2 D5:1 G5:1', strings: ['[G2+D3]:4'], drum: WORK, level: { harp: 0.56, horns: 0.52, pipe: 0.66, strings: 0.4, drum: 0.46 } }),
  bar('raising', { chord: 'Am', bass: 'A2:1 E3:1 A2:1 E3:1', shape: 'step', horns: ['A3:1 A3:1 E4:2'], pipe: '-:2 E5:1 A5:1', strings: ['[A2+E3]:4'], drum: WORK_ON, level: { harp: 0.56, horns: 0.54, pipe: 0.68, strings: 0.42, drum: 0.46 } }),
  bar('raising', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'step', horns: ['Bb3:1 Bb3:1 F4:2'], pipe: '-:2 F5:1 Bb5:1', strings: ['[Bb2+F3]:4'], drum: WORK, level: { harp: 0.58, horns: 0.56, pipe: 0.7, strings: 0.44, drum: 0.48 } }),
  bar('raising', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'step', horns: ['C4:1 C4:1 G4:2'], pipe: '-:2 G5:1 C6:1', strings: ['[C3+G3]:4<'], drum: WORK_ON, level: { harp: 0.6, horns: 0.58, pipe: 0.72, strings: 0.46, drum: 0.5 } }),
  bar('raising', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'A5:1.5~ G5:.5 F5:1 D5:1', horns: ['[D3+A3]:4'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], drum: FULL, level: { harp: 0.6, horns: 0.5, pipe: 0.74, strings: 0.48, drum: 0.5 } }),
  bar('raising', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:1.5~ F5:.5 E5:1 C5:.6 -:.4', horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], drum: FULL_ON, level: { harp: 0.6, horns: 0.5, pipe: 0.72, strings: 0.48, drum: 0.5 } }),
  bar('raising', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'F5:1.5~ E5:.5 D5:1 Bb4:1', horns: ['[Bb2+F3]:4'], strings: ['[Bb2+F3]:4', '*0.85 [D4+F4]:4'], drum: FULL, level: { harp: 0.6, horns: 0.5, pipe: 0.7, strings: 0.48, drum: 0.5 } }),
  bar('raising', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rise', pipe: 'A4:1~ D5:2 -:1', horns: ['[D3+A3]:4<'], strings: ['[D3+A3]:4<', '*0.85 [F4+A4]:4<'], drum: 'B...t.k.D.k.dddd', level: { harp: 0.62, horns: 0.54, pipe: 0.66, strings: 0.52, drum: 0.54 } }),
];

const A3: readonly Bar[] = [
  bar('a3', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'wave', pipe: 'D5:1 D5:1 G5:2', horns: ['D4:1 D4:1 G4:2'], strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], women: ['D4:2 G4:2'], drum: FULL, level: { harp: 0.62, pipe: 0.78, horns: 0.56, strings: 0.5, voices: 0.5, drum: 0.56 } }),
  bar('a3', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'F5:1 E5:1 D5:1.5 -:.5', horns: ['F4:1 E4:1 D4:2'], strings: ['[D3+A3]:4', '*0.85 [A3+D4]:4'], women: ['F4:2 D4:2'], drum: FULL_ON, level: { harp: 0.62, pipe: 0.78, horns: 0.56, strings: 0.5, voices: 0.5, drum: 0.56 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'D5:1 D5:1 Bb5:2', horns: ['D4:1 D4:1 Bb4:2'], strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], women: ['D4:2 F4:2'], drum: FULL, level: { harp: 0.64, pipe: 0.82, horns: 0.58, strings: 0.52, voices: 0.52, drum: 0.58 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'A5:1 G5:1 E5:1~ G5:.6 -:.4', horns: ['A4:1 G4:1 E4:2'], strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], women: ['E4:2 G4:2'], drum: FULL_ON, level: { harp: 0.64, pipe: 0.8, horns: 0.58, strings: 0.52, voices: 0.52, drum: 0.58 } }),
  // The main theme's opening, passing by.
  bar('a3', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'wave', pipe: 'G4:1.5~ Bb4:.5~ D5:1 G5:1', horns: ['[G3+D4]:4'], strings: ['[G2+D3]:4', '*0.85 G3:1.5 Bb3:.5 D4:2'], women: ['[Bb3+D4]:4'], drum: FULL, level: { harp: 0.64, pipe: 0.8, horns: 0.54, strings: 0.54, voices: 0.5, drum: 0.58 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'A5:1~ F5:1 C5:1~ F5:.6 -:.4', horns: ['[F3+C4]:4'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], women: ['[A3+C4]:4'], drum: FULL_ON, level: { harp: 0.64, pipe: 0.8, horns: 0.54, strings: 0.52, voices: 0.5, drum: 0.58 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:1.5~ E5:.5 D5:1 E5:1', horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], women: ['[G3+C4]:4'], drum: FULL, level: { harp: 0.64, pipe: 0.8, horns: 0.54, strings: 0.52, voices: 0.5, drum: 0.58 } }),
  bar('a3', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'wave', pipe: 'G5:3.5 -:.5', horns: ['[G3+D4]:3.5 -:.5'], strings: ['[G2+D3]:4', '*0.85 [D4+G4]:3.5 -:.5'], women: ['[D4+G4]:3.5 -:.5'], drum: 'B...t.k.D.......', level: { harp: 0.62, pipe: 0.74, horns: 0.52, strings: 0.5, voices: 0.48, drum: 0.5 } }),
];

const STILL: readonly Bar[] = [
  bar('still', { chord: 'Gm', bass: 'G2:4', shape: 'walk', more: ['*0.9 D5:1 D5:1 G5:2'], level: { harp: 0.54 } }),
  bar('still', { chord: 'Dm', bass: 'D3:4', shape: 'walk', more: ['*0.9 F5:1 E5:1 D5:2'], level: { harp: 0.54 } }),
  bar('still', { chord: 'Bb', bass: 'Bb2:4', shape: 'walk', pipe: '-:2 D5:1~ F5:1', strings: ['*0.8 [Bb2+F3]:4<'], level: { harp: 0.52, pipe: 0.56, strings: 0.34 } }),
  bar('still', { chord: 'C', bass: 'C3:4', shape: 'walk', pipe: 'E5:2~ C5:1.5 -:.5', strings: ['*0.8 [C3+G3]:4'], level: { harp: 0.52, pipe: 0.58, strings: 0.36 } }),
  bar('still', { chord: 'Am', bass: 'A2:2 E3:2', shape: 'walk', pipe: 'C5:1 E5:1 A5:1.5 -:.5', strings: ['*0.8 [A2+E3]:4'], drum: 'd.......', level: { harp: 0.54, pipe: 0.6, strings: 0.38, drum: 0.3 } }),
  bar('still', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rise', pipe: 'F5:1~ E5:1 D5:1.5 -:.5', strings: ['[D3+A3]:4<', '*0.85 [F4+A4]:4<'], drum: 'd...d.dd', level: { harp: 0.56, pipe: 0.62, strings: 0.44, drum: 0.36 } }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'wave', pipe: '(E5)D5:1 D5:1 G5:1.5 A5:.5', horns: ['D4:1 D4:1 G4:2'], strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], drum: FULL, level: { harp: 0.62, pipe: 0.76, horns: 0.54, strings: 0.5, drum: 0.54 } }),
  bar('close', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:1 E5:.5~ D5:.5 C5:1~ E5:.6 -:.4', horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: FULL_ON, level: { harp: 0.62, pipe: 0.76, horns: 0.52, strings: 0.5, drum: 0.54 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'F5:1 D5:1 Bb5:2', horns: ['F4:1 D4:1 Bb4:2'], strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], women: ['[D4+F4]:4'], drum: FULL, level: { harp: 0.64, pipe: 0.8, horns: 0.56, strings: 0.52, voices: 0.48, drum: 0.56 } }),
  bar('close', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'A5:2~ F5:1.5 -:.5', horns: ['[F3+C4]:4'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], women: ['[C4+F4]:4'], drum: FULL_ON, level: { harp: 0.64, pipe: 0.8, horns: 0.54, strings: 0.52, voices: 0.48, drum: 0.56 } }),
  bar('close', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:1 E5:1 C6:2', horns: ['G4:1 E4:1 C4:2'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], women: ['[E4+G4]:4'], drum: FULL, level: { harp: 0.64, pipe: 0.82, horns: 0.56, strings: 0.52, voices: 0.5, drum: 0.56 } }),
  bar('close', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'A5:.5~ G5:.5 F5:1 D5:1.5 -:.5', horns: ['[D3+A3]:4'], strings: ['[D3+A3]:4', '*0.85 [F4+A4]:4'], women: ['[D4+F4]:4'], drum: FULL_ON, level: { harp: 0.62, pipe: 0.78, horns: 0.54, strings: 0.5, voices: 0.48, drum: 0.54 } }),
  bar('close', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'E5:2~ D5:1.5 -:.5', horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], drum: 'B...d...', level: { harp: 0.58, pipe: 0.7, horns: 0.48, strings: 0.46, drum: 0.42 }, pace: 0.92 }),
  bar('close', { chord: 'Open', bass: '[G2+D3+G3+D4]:4', shape: '-:1 [G4+D5+G5]:3', pipe: 'G5:3 -:1', horns: ['[G3+D4]:3 -:1'], strings: ['[G2+D3]:3 -:1', '*0.85 [D4+G4]:3 -:1'], drum: 'B.......', level: { harp: 0.62, pipe: 0.66, horns: 0.46, strings: 0.46, drum: 0.4 }, pace: 0.8 }),
];

export const FRAME: Piece = { id: 'music.frame', tempo: 88, meter: 4, bars: [...GROUND, ...A, ...A2, ...B, ...RAISING, ...A3, ...STILL, ...CLOSE], tail: 5, seed: 4067 };
