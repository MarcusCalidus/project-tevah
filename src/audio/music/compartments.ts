import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The compartments: the decks are laid, and the work goes inside. A piece to plan and work to, a little over
 * two and a half minutes, played once.
 *
 * Its home is F, a warm home, and it is joinery: careful, close work, with the hand drum tapping and never the
 * big drum. What marks it is the answer. Inside the hull, what is played comes back: the pipe says a bar, and
 * in the bar after it another says the same notes again. The harp answers first, close by; then the horns, an
 * octave or two lower and from further off; and when everyone plays, the women. The tune itself is three even steps
 * up from A, room after room; the main theme's opening passes by once, where the work is quiet.
 *
 *   walls    bars 1-4     the harp alone, turning evenly; the hand drum taps from the third bar
 *   a        bars 5-20    the pipe calls, and the harp answers with the same notes
 *   a2       bars 21-36   the strings come under it; the horns answer, and the pipe goes on above them
 *   b        bars 37-44   quiet: a line of the strings over the men; the main theme passes by
 *   a3       bars 45-56   everyone: the tune at its highest, the women answer with the horns; then it runs on
 *   close    bars 57-64   it thins out: the pipe calls once more, the harp answers, and it comes to rest on F
 */
const TAP = '....t...';
const CALL = 'd...t.k.';
const ANSWER = 'd.....k.';
const CALL_ON = 'd..kt.k.';
const ANSWER_ON = 'd...t.kk';
const BUSY = 'd.k.t.k.d.k.t.kk';
const BUSY_ON = 'd.k.t.k.d..kt.k.';

const WALLS: readonly Bar[] = [
  bar('walls', { chord: 'F', bass: 'F2:4', shape: 'wheel', level: { harp: 0.54 } }),
  bar('walls', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', level: { harp: 0.54 } }),
  bar('walls', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', drum: TAP, level: { harp: 0.54, drum: 0.3 } }),
  bar('walls', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', drum: '....t.kk', level: { harp: 0.56, drum: 0.32 } }),
];

/** A bar in which the pipe calls, and the bar after it, in which the harp says the same notes. */
const called = (section: string, chord: 'F' | 'C' | 'Dm' | 'Bb' | 'Gm', bass: string, pipe: string): Bar =>
  bar(section, { chord, bass, shape: 'wheel', pipe, drum: CALL, level: { harp: 0.52, pipe: 0.62, drum: 0.34 } });
const answered = (section: string, chord: 'F' | 'C' | 'Dm' | 'Bb' | 'Gm', bass: string, harp: string, pipe?: string): Bar =>
  bar(section, { chord, bass, shape: 'wheel', more: [`*1.3 ${harp}`], ...(pipe === undefined ? {} : { pipe }), drum: ANSWER, level: { harp: 0.52, pipe: 0.58, drum: 0.3 } });

const A: readonly Bar[] = [
  called('a', 'F', 'F2:2 C3:2', 'A4:1 Bb4:1 C5:1.5 -:.5'),
  answered('a', 'F', 'F2:2 C3:2', 'A4:1 Bb4:1 C5:2'),
  called('a', 'C', 'C3:2 G2:2', 'E5:1 D5:1 C5:1 G4:1'),
  answered('a', 'C', 'C3:2 G2:2', 'E5:1 D5:1 C5:1 G4:1'),
  called('a', 'Dm', 'D3:2 A2:2', 'D5:1 E5:1 F5:1.5 -:.5'),
  answered('a', 'Dm', 'D3:2 A2:2', 'D5:1 E5:1 F5:2', '-:3 A5:.5~ G5:.5'),
  called('a', 'Bb', 'Bb2:2 F3:2', 'F5:.5~ E5:.5 D5:1 Bb4:1.5 -:.5'),
  answered('a', 'Bb', 'Bb2:2 F3:2', 'F5:.5 E5:.5 D5:1 Bb4:2'),
  called('a', 'F', 'F2:2 C3:2', 'A4:1 Bb4:1 C5:1 F5:1~'),
  answered('a', 'F', 'F2:2 C3:2', 'A4:1 Bb4:1 C5:1 F5:1', 'F5:1.5 -:2.5'),
  called('a', 'Gm', 'G2:2 D3:2', 'G5:1 F5:1 D5:1.5 -:.5'),
  answered('a', 'Gm', 'G2:2 D3:2', 'G5:1 F5:1 D5:2'),
  called('a', 'C', 'C3:2 G2:2', 'E5:1 G5:1 F5:.5~ E5:.5 C5:1'),
  answered('a', 'C', 'C3:2 G2:2', 'E5:1 G5:1 F5:.5 E5:.5 C5:1'),
  called('a', 'F', 'F2:2 C3:2', 'C5:1 A4:1 F4:2'),
  answered('a', 'F', 'F2:2 C3:2', 'C5:1 A4:1 F4:2'),
];

const A2: readonly Bar[] = [
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', pipe: 'A4:1 Bb4:.5~ C5:.5 F5:1.5 -:.5', strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], drum: CALL_ON, level: { harp: 0.54, pipe: 0.66, strings: 0.4, drum: 0.38 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', pipe: '-:2 C5:1~ D5:1', horns: ['A3:1 Bb3:.5 C4:.5 F4:2'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], drum: ANSWER_ON, level: { harp: 0.54, pipe: 0.62, horns: 0.52, strings: 0.4, drum: 0.34 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: 'E5:1 D5:.5~ C5:.5 G5:1.5 -:.5', strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: CALL_ON, level: { harp: 0.54, pipe: 0.66, strings: 0.4, drum: 0.38 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: '-:2 E5:1~ D5:1', horns: ['E4:1 D4:.5 C4:.5 G4:2'], strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: ANSWER_ON, level: { harp: 0.54, pipe: 0.62, horns: 0.52, strings: 0.4, drum: 0.34 } }),
  bar('a2', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'wheel', pipe: 'D5:1 E5:.5~ F5:.5 A5:1.5 -:.5', strings: ['[D3+A3]:4', '*0.85 [A3+D4]:4'], drum: CALL_ON, level: { harp: 0.56, pipe: 0.68, strings: 0.42, drum: 0.4 } }),
  bar('a2', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'wheel', pipe: '-:3 A5:.5~ G5:.5', horns: ['D4:1 E4:.5 F4:.5 A4:2'], strings: ['[D3+A3]:4', '*0.85 [A3+D4]:4'], drum: ANSWER_ON, level: { harp: 0.56, pipe: 0.64, horns: 0.54, strings: 0.42, drum: 0.36 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', pipe: 'D5:1 F5:1 Bb5:1 A5:.5~ G5:.5', strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], drum: CALL_ON, level: { harp: 0.56, pipe: 0.7, strings: 0.44, drum: 0.4 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', pipe: 'F5:2 -:2', horns: ['D4:1 F4:1 Bb4:2'], strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], drum: ANSWER_ON, level: { harp: 0.56, pipe: 0.64, horns: 0.54, strings: 0.44, drum: 0.36 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', pipe: 'A5:1 Bb5:1 C6:1.5 -:.5', strings: ['[F2+C3]:4', '*0.85 [C4+F4]:4'], drum: CALL_ON, level: { harp: 0.56, pipe: 0.7, strings: 0.44, drum: 0.4 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', horns: ['A3:1 Bb3:1 C4:2'], strings: ['[F2+C3]:4', '*0.85 [C4+F4]:4'], drum: ANSWER_ON, level: { harp: 0.56, horns: 0.54, strings: 0.44, drum: 0.36 } }),
  bar('a2', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'wheel', pipe: 'Bb5:1 A5:1 G5:1 D5:1', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], drum: CALL_ON, level: { harp: 0.56, pipe: 0.7, strings: 0.44, drum: 0.4 } }),
  bar('a2', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'wheel', pipe: '-:2 D5:1~ F5:1', horns: ['Bb3:1 A3:1 G3:2'], strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], drum: ANSWER_ON, level: { harp: 0.56, pipe: 0.64, horns: 0.54, strings: 0.44, drum: 0.36 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: 'E5:1.5~ G5:.5 E5:1 C5:1', strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: CALL_ON, level: { harp: 0.56, pipe: 0.68, strings: 0.44, drum: 0.4 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', horns: ['E4:1.5 G4:.5 E4:1 C4:1'], strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: ANSWER_ON, level: { harp: 0.56, horns: 0.54, strings: 0.44, drum: 0.36 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', pipe: 'C5:.5~ D5:.5 F5:1 A5:2~', strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], drum: CALL_ON, level: { harp: 0.56, pipe: 0.68, strings: 0.44, drum: 0.4 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'walk', pipe: 'A5:1.5 -:2.5', horns: ['C4:1 F4:1 A4:2'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:3 -:1'], drum: 'd...t...', level: { harp: 0.54, pipe: 0.62, horns: 0.54, strings: 0.42, drum: 0.34 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'Dm', bass: 'D3:4', shape: 'rock', strings: ['[D3+A3]:4', 'F4:2 E4:1 D4:1'], men: ['D3:4'], level: { harp: 0.48, strings: 0.46, voices: 0.36 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', strings: ['[D3+A3]:4', 'A4:2 G4:1 F4:1'], men: ['A3:4'], level: { harp: 0.48, strings: 0.46, voices: 0.36 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:4', shape: 'rock', strings: ['[Bb2+F3]:4', 'D4:2 F4:1 Bb4:1'], men: ['F3:4'], level: { harp: 0.48, strings: 0.48, voices: 0.38 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', strings: ['[Bb2+F3]:4', 'A4:1.5 G4:.5 F4:1.5 -:.5'], men: ['D3:3 -:1'], level: { harp: 0.48, strings: 0.48, voices: 0.38 } }),
  // The main theme's opening, passing by.
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G4:1.5~ Bb4:.5~ D5:1 C5:1', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], men: ['G3:4'], drum: 'd.......', level: { harp: 0.5, pipe: 0.62, strings: 0.42, voices: 0.38, drum: 0.3 } }),
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'Bb4:1 A4:1 G4:1.5 -:.5', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], men: ['G3:3 -:1'], drum: 'd.....k.', level: { harp: 0.5, pipe: 0.62, strings: 0.42, voices: 0.38, drum: 0.3 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'C5:1 E5:.5~ F5:.5 G5:1.5 -:.5', strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], men: ['G3:4'], drum: CALL, level: { harp: 0.52, pipe: 0.66, strings: 0.44, voices: 0.4, drum: 0.34 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', pipe: 'G5:2~ E5:1.5 -:.5', strings: ['[C3+G3]:4<', '*0.85 [E4+G4]:4<'], men: ['G3:3 -:1'], drum: 'd...t.dd', level: { harp: 0.56, pipe: 0.66, strings: 0.48, voices: 0.4, drum: 0.4 } }),
];

const A3: readonly Bar[] = [
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'A5:1 Bb5:1 C6:1.5 -:.5', strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], horns: ['[F3+C4]:4'], drum: BUSY, level: { harp: 0.6, pipe: 0.74, strings: 0.5, horns: 0.4, drum: 0.48 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', women: ['A4:1 Bb4:1 C5:2'], horns: ['A3:1 Bb3:1 C4:2'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], drum: BUSY_ON, level: { harp: 0.6, voices: 0.5, horns: 0.44, strings: 0.5, drum: 0.44 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'E5:1 D5:1 C5:1 G5:1~', strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], horns: ['[C3+G3]:4'], drum: BUSY, level: { harp: 0.6, pipe: 0.74, strings: 0.5, horns: 0.4, drum: 0.48 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'G5:1.5 -:2.5', women: ['E4:1 D4:1 C4:1 G4:1'], horns: ['E4:1 D4:1 C4:1 G4:1'], strings: ['[C3+G3]:4', '*0.85 [G3+C4]:4'], drum: BUSY_ON, level: { harp: 0.6, pipe: 0.68, voices: 0.5, horns: 0.44, strings: 0.5, drum: 0.44 } }),
  bar('a3', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: 'D5:1 E5:1 F5:1.5 -:.5', strings: ['[D3+A3]:4', '*0.85 [A3+D4]:4'], horns: ['[D3+A3]:4'], drum: BUSY, level: { harp: 0.62, pipe: 0.74, strings: 0.5, horns: 0.42, drum: 0.5 } }),
  bar('a3', { chord: 'Dm', bass: 'D3:1 A2:1 D3:1 A2:1', shape: 'wave', pipe: '-:2 A5:1~ G5:1', women: ['D4:1 E4:1 F4:2'], horns: ['D4:1 E4:1 F4:2'], strings: ['[D3+A3]:4', '*0.85 [A3+D4]:4'], drum: BUSY_ON, level: { harp: 0.62, pipe: 0.7, voices: 0.5, horns: 0.44, strings: 0.5, drum: 0.46 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', pipe: 'F5:.5~ E5:.5 D5:1 Bb4:1.5 -:.5', strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], horns: ['[Bb2+F3]:4'], drum: BUSY, level: { harp: 0.62, pipe: 0.74, strings: 0.5, horns: 0.42, drum: 0.5 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1 F3:1 Bb2:1 F3:1', shape: 'wave', women: ['F4:.5 E4:.5 D4:1 Bb3:2'], horns: ['F4:.5 E4:.5 D4:1 Bb3:2'], strings: ['[Bb2+F3]:4', '*0.85 [Bb3+D4]:4'], drum: BUSY_ON, level: { harp: 0.62, voices: 0.5, horns: 0.44, strings: 0.5, drum: 0.46 } }),
  // It runs on: no answer is waited for.
  bar('a3', { chord: 'Gm', bass: 'G2:1 D3:1 G2:1 D3:1', shape: 'wave', pipe: 'G5:1 F5:1 D5:1.5 -:.5', women: ['[Bb3+D4]:4'], horns: ['[G3+D4]:4'], strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], drum: BUSY, level: { harp: 0.62, pipe: 0.76, voices: 0.48, horns: 0.46, strings: 0.52, drum: 0.5 } }),
  bar('a3', { chord: 'C', bass: 'C3:1 G2:1 C3:1 G2:1', shape: 'wave', pipe: 'E5:1 G5:1 F5:.5~ E5:.5 C5:1', women: ['[C4+E4]:4'], horns: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], drum: BUSY_ON, level: { harp: 0.62, pipe: 0.76, voices: 0.48, horns: 0.46, strings: 0.52, drum: 0.5 } }),
  bar('a3', { chord: 'F', bass: 'F2:1 C3:1 F2:1 C3:1', shape: 'wave', pipe: 'C5:1 F5:1 A5:1 C6:1~', women: ['[C4+F4]:4<'], horns: ['[F3+C4]:4<'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4<'], drum: BUSY, level: { harp: 0.64, pipe: 0.76, voices: 0.5, horns: 0.48, strings: 0.52, drum: 0.5 } }),
  bar('a3', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wave', pipe: 'C6:2 -:2', women: ['[C4+F4]:3 -:1'], horns: ['[F3+C4]:3 -:1'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:3 -:1'], drum: 'd.k.t.k.d.......', level: { harp: 0.6, pipe: 0.72, voices: 0.48, horns: 0.46, strings: 0.5, drum: 0.44 } }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', pipe: 'A4:1 Bb4:1 C5:1.5 -:.5', strings: ['*0.8 [F2+C3]:4'], drum: 'd...t...', level: { harp: 0.54, pipe: 0.62, strings: 0.36, drum: 0.3 } }),
  bar('close', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', more: ['*1.3 A4:1 Bb4:1 C5:2'], strings: ['*0.8 [F2+C3]:4'], level: { harp: 0.52, strings: 0.36 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', pipe: 'D5:1 C5:1 Bb4:1.5 -:.5', strings: ['*0.8 [Bb2+F3]:4'], level: { harp: 0.54, pipe: 0.62, strings: 0.36 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', more: ['*1.3 D5:1 C5:1 Bb4:2'], strings: ['*0.8 [Bb2+F3]:4'], level: { harp: 0.52, strings: 0.36 } }),
  bar('close', { chord: 'C', bass: 'C3:2 G2:2', shape: 'walk', pipe: 'C5:1 D5:1 E5:1~ G5:1', strings: ['[C3+G3]:4<', '*0.85 [E4+G4]:4<'], level: { harp: 0.54, pipe: 0.64, strings: 0.4 } }),
  bar('close', { chord: 'C', bass: 'C3:2 G2:2', shape: 'walk', pipe: 'G5:1.5~ F5:.5 E5:1.5 -:.5', strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], level: { harp: 0.54, pipe: 0.64, strings: 0.4 } }),
  bar('close', { chord: 'F', bass: 'F2:2 C3:2', shape: 'walk', pipe: 'C5:1 A4:1 F4:2', strings: ['*0.8 [F2+C3]:4'], level: { harp: 0.52, pipe: 0.58, strings: 0.34 }, pace: 0.92 }),
  bar('close', { chord: 'F', bass: '[F2+C3+F3]:4', shape: '-:1 [A3+C4+F4]:3', more: ['*0.9 -:2 C5:1 F5:1'], level: { harp: 0.56 }, pace: 0.8 }),
];

export const COMPARTMENTS: Piece = { id: 'music.compartments', tempo: 100, meter: 4, bars: [...WALLS, ...A, ...A2, ...B, ...A3, ...CLOSE], tail: 5, seed: 4127 };
