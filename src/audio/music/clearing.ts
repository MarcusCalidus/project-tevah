import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * Clearing: the time before the frame. The commission has been read; trees are felled, hauled and hewn, and the
 * building ground is still empty. A piece to plan and work to, two and a half minutes, played once.
 *
 * Its home is C, the brightest of the homes the seven notes offer for a piece that walks: out of doors, at a
 * working pace, with a light hand drum and no big one. Its tune sets out from the main theme's first note and
 * takes the bright way: where the theme climbs from G through Bb to D, this one leaps from G to its home C and on
 * to E. The theme's own opening is heard once, in passing, in the middle of the work.
 *
 *   intro   bars 1-4     the harp alone, walking; the hand drum joins
 *   a       bars 5-12    the pipe: the tune
 *   a2      bars 13-20   the tune turned another way; the men hum under it
 *   b       bars 21-28   leaning toward F: the women sing a broad line and the pipe rests, then answers
 *   work    bars 29-36   short calls of the pipe and answers of the harp over the drum; the main theme passes by
 *   bridge  bars 37-44   away from the tune: the women lead and the pipe answers, growing toward its return
 *   a3      bars 45-52   the tune again with the women, fuller, and with another ending
 *   coda    bars 53-57   it thins out and comes to rest on C
 */
const LIGHT = 't..t..t.';
const LIGHT_ON = 't..t..tk';
const WALK = 'D..t..t.';
const WALK_ON = 'D..t.kt.';
const BUSY = 'D.k.t.D.k.t.d.tk';
const BUSY_ON = 'D.k.t.D.k.tkd.tk';

const INTRO: readonly Bar[] = [
  bar('intro', { chord: 'C', bass: 'C3:4', shape: 'walk', level: { harp: 0.54 } }),
  bar('intro', { chord: 'Bb', bass: 'Bb2:4', shape: 'walk', more: ['*0.8 -:2.5 F5:.5 D5:1'], level: { harp: 0.54 } }),
  bar('intro', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', drum: LIGHT, level: { harp: 0.56, drum: 0.3 } }),
  bar('intro', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', more: ['*0.8 -:3 C5:.5 D5:.5'], drum: LIGHT_ON, level: { harp: 0.56, drum: 0.32 } }),
];

const A: readonly Bar[] = [
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: 'G4:.5~ C5:1 E5:1.5~ D5:.5 C5:.5', drum: WALK, level: { harp: 0.5, pipe: 0.6, drum: 0.36 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', pipe: 'A4:1 Bb4:.5~ C5:.5~ D5:1.5 -:.5', drum: WALK, level: { harp: 0.5, pipe: 0.6, drum: 0.36 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wheel', pipe: '-:.5 F5:1 A5:.5~ G5:1 F5:1', drum: WALK_ON, level: { harp: 0.52, pipe: 0.64, drum: 0.38 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: 'E5:1~ G5:2 -:1', drum: WALK, level: { harp: 0.5, pipe: 0.6, drum: 0.36 } }),
  bar('a', { chord: 'Am', bass: 'A2:2 E3:2', shape: 'rock', pipe: 'A5:1.5~ G5:.5 E5:.5~ C5:.5 E5:.6 -:.4', drum: WALK, level: { harp: 0.52, pipe: 0.64, drum: 0.38 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'F5:.5~ A5:.5~ C6:1.5 A5:.5~ F5:1', drum: WALK_ON, level: { harp: 0.54, pipe: 0.68, drum: 0.4 } }),
  bar('a', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'D5:1 G5:.5~ F5:.5 D5:1~ Bb4:1', drum: WALK, level: { harp: 0.52, pipe: 0.62, drum: 0.38 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: 'C5:3 -:1', drum: LIGHT_ON, level: { harp: 0.5, pipe: 0.56, drum: 0.34 } }),
];

const A2: readonly Bar[] = [
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: '-:1 C5:.5~ E5:.5~ G5:1 E5:.6 -:.4', men: ['[C3+G3]:4<'], drum: WALK, level: { harp: 0.52, pipe: 0.62, voices: 0.34, drum: 0.38 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wheel', pipe: 'F5:1.5~ D5:.5 Bb4:1 D5:.6 -:.4', men: ['[Bb2+F3]:4'], drum: WALK_ON, level: { harp: 0.52, pipe: 0.62, voices: 0.36, drum: 0.38 } }),
  bar('a2', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'A5:1.5~ F5:1~ E5:.5 D5:.6 -:.4', men: ['[D3+A3]:4'], drum: WALK, level: { harp: 0.54, pipe: 0.66, voices: 0.38, drum: 0.4 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wheel', pipe: 'E5:1 -:.5 G5:.5~ C6:1.5 -:.5', men: ['[C3+G3]:3 -:1'], drum: WALK_ON, level: { harp: 0.54, pipe: 0.68, voices: 0.38, drum: 0.4 } }),
  bar('a2', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'A5:.5~ G5:.5 F5:1 C5:1~ F5:.6 -:.4', men: ['[F2+C3]:4'], drum: WALK, level: { harp: 0.54, pipe: 0.64, voices: 0.38, drum: 0.4 } }),
  bar('a2', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'D5:1.5~ F5:.5~ Bb5:1.5 -:.5', men: ['[Bb2+F3]:4<'], drum: WALK_ON, level: { harp: 0.56, pipe: 0.7, voices: 0.4, drum: 0.42 } }),
  bar('a2', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'A5:1 G5:.5~ F5:.5~ D5:1 E5:1', men: ['[G2+D3]:4'], drum: WALK, level: { harp: 0.54, pipe: 0.66, voices: 0.38, drum: 0.4 } }),
  bar('a2', { chord: 'C', bass: 'C3:2 G2:2', shape: 'walk', pipe: 'C5:2~ G4:1.5 -:.5', men: ['[C3+G3]:3 -:1'], drum: LIGHT, level: { harp: 0.52, pipe: 0.56, voices: 0.34, drum: 0.34 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'F', bass: 'F2:4', shape: 'walk', more: ['*0.8 -:1 C5:.5 F5:.5 A5:1 -:1'], men: ['[F2+C3]:4'], women: ['C5:2 A4:1 F4:1'], level: { harp: 0.52, voices: 0.46 } }),
  bar('b', { chord: 'Dm', bass: 'D3:4', shape: 'walk', more: ['*0.8 -:2 A5:.5 F5:.5 D5:1'], men: ['[D3+A3]:4'], women: ['D5:1.5 C5:.5 A4:2'], level: { harp: 0.52, voices: 0.48 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:4', shape: 'walk', more: ['*0.8 -:1 D5:.5 F5:.5 Bb5:1 -:1'], men: ['[Bb2+F3]:4'], women: ['Bb4:1 D5:2 C5:1'], level: { harp: 0.54, voices: 0.5 } }),
  bar('b', { chord: 'C', bass: 'C3:4', shape: 'walk', men: ['[C3+G3]:3 -:1'], women: ['G4:2 E4:1.5 -:.5'], drum: LIGHT_ON, level: { harp: 0.52, voices: 0.46, drum: 0.3 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'C5:.5~ F5:.5~ A5:2 G5:1', men: ['[F2+C3]:4'], women: ['[A4+C5]:4'], drum: WALK, level: { harp: 0.54, pipe: 0.66, voices: 0.42, drum: 0.38 } }),
  bar('b', { chord: 'Am', bass: 'A2:2 E3:2', shape: 'rock', pipe: 'E5:1.5~ C5:.5 A4:1 C5:1', men: ['[A2+E3]:4'], women: ['[A4+C5]:4'], drum: WALK, level: { harp: 0.54, pipe: 0.64, voices: 0.42, drum: 0.38 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', pipe: 'D5:.5~ F5:.5~ A5:1 G5:.5~ F5:.5 E5:1', men: ['[D3+A3]:4'], women: ['[F4+A4]:4'], drum: WALK_ON, level: { harp: 0.56, pipe: 0.68, voices: 0.44, drum: 0.4 } }),
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rise', pipe: 'D5:2 -:2', men: ['[G2+D3]:4<'], women: ['[G4+Bb4]:4<'], drum: 'D..t..tkd.t.d.dd', level: { harp: 0.58, pipe: 0.6, voices: 0.5, drum: 0.44 } }),
];

const WORK: readonly Bar[] = [
  bar('work', { chord: 'C', bass: 'C3:1.5 G2:1.5 C3:1', shape: 'wave', more: ['*0.9 -:2 G5:.5 E5:.5 C5:1'], pipe: 'G4:.5 C5:.5 E5:1 -:2', drum: BUSY, level: { harp: 0.58, pipe: 0.64, drum: 0.5 } }),
  bar('work', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', more: ['*0.9 -:2 F5:.5 D5:.5 Bb4:1'], pipe: 'F4:.5 Bb4:.5 D5:1 -:2', drum: BUSY_ON, level: { harp: 0.58, pipe: 0.64, drum: 0.5 } }),
  bar('work', { chord: 'C', bass: 'C3:1.5 G2:1.5 C3:1', shape: 'wave', more: ['*0.9 -:2 C6:.5 G5:.5 E5:1'], pipe: 'G4:.5 C5:.5 E5:.5 G5:.5 -:2', drum: BUSY, level: { harp: 0.6, pipe: 0.66, drum: 0.52 } }),
  bar('work', { chord: 'Dm', bass: 'D3:1.5 A2:1.5 D3:1', shape: 'wave', pipe: 'A5:1~ F5:1 D5:1.5 -:.5', men: ['[D3+A3]:4'], drum: BUSY_ON, level: { harp: 0.6, pipe: 0.68, voices: 0.4, drum: 0.52 } }),
  bar('work', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', pipe: 'G4:1.5~ Bb4:.5~ D5:1 F5:1', men: ['[G2+D3]:4'], drum: BUSY, level: { harp: 0.6, pipe: 0.68, voices: 0.42, drum: 0.54 } }),
  bar('work', { chord: 'C', bass: 'C3:1.5 G2:1.5 C3:1', shape: 'wave', pipe: 'E5:1 D5:.5~ C5:.5~ E5:1 G5:.6 -:.4', men: ['[C3+G3]:4'], drum: BUSY_ON, level: { harp: 0.6, pipe: 0.68, voices: 0.42, drum: 0.54 } }),
  bar('work', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', pipe: 'A5:1.5~ G5:.5~ F5:1 C5:1', men: ['[F2+C3]:4'], women: ['[A4+C5]:4<'], drum: BUSY, level: { harp: 0.62, pipe: 0.7, voices: 0.46, drum: 0.54 } }),
  bar('work', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', pipe: 'D5:1~ Bb4:1 A4:1 G4:.6 -:.4', men: ['[G2+D3]:4'], women: ['[G4+Bb4]:4'], drum: 'D.k.t.D.k.t.dkdd', level: { harp: 0.62, pipe: 0.66, voices: 0.48, drum: 0.54 } }),
];

const BRIDGE: readonly Bar[] = [
  bar('bridge', { chord: 'F', bass: 'F2:4', shape: 'walk', more: ['*0.8 -:2 A5:.5 C6:.5 A5:1'], women: ['F4:2 A4:2'], level: { harp: 0.5, voices: 0.42 } }),
  bar('bridge', { chord: 'C', bass: 'C3:4', shape: 'walk', pipe: '-:2 E5:1~ G5:1', women: ['G4:3 -:1'], level: { harp: 0.5, pipe: 0.54, voices: 0.42 } }),
  bar('bridge', { chord: 'Dm', bass: 'D3:4', shape: 'walk', pipe: 'A5:1.5~ F5:.5 D5:1.5 -:.5', women: ['F4:2 D4:2'], level: { harp: 0.5, pipe: 0.58, voices: 0.44 } }),
  bar('bridge', { chord: 'Am', bass: 'A2:4', shape: 'walk', more: ['*0.8 -:3 E5:.5 A5:.5'], pipe: '-:1 C5:1~ E5:1.5 -:.5', women: ['E4:3 -:1'], level: { harp: 0.5, pipe: 0.56, voices: 0.42 } }),
  bar('bridge', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'walk', pipe: 'F5:2~ D5:1 Bb4:.6 -:.4', men: ['[Bb2+F3]:4<'], women: ['D4:2 F4:2'], drum: 'd.......', level: { harp: 0.52, pipe: 0.6, voices: 0.46, drum: 0.3 } }),
  bar('bridge', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rise', pipe: 'A4:1.5~ C5:.5~ F5:1.5 -:.5', men: ['[F2+C3]:4'], women: ['C4:2 F4:1.5 -:.5'], drum: 'd...t...', level: { harp: 0.54, pipe: 0.62, voices: 0.48, drum: 0.32 } }),
  bar('bridge', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rise', pipe: 'G5:1~ F5:.5~ D5:1 Bb4:1 -:.5', men: ['[G2+D3]:4'], women: ['Bb4:2 A4:2'], drum: 'd..t..t.', level: { harp: 0.56, pipe: 0.66, voices: 0.5, drum: 0.36 } }),
  bar('bridge', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rise', more: ['*0.8 -:2 C5:.25 D5:.25 E5:.25 F5:.25 G5:.25 A5:.25 Bb5:.25 C6:.25'], pipe: 'E5:2 -:2', men: ['[C3+G3]:4<'], women: ['[G4+C5]:4<'], drum: 'D..t..tkd.t.dddd', level: { harp: 0.6, pipe: 0.6, voices: 0.56, drum: 0.46 } }),
];

const A3: readonly Bar[] = [
  bar('a3', { chord: 'C', bass: 'C3:1.5 G2:1.5 C3:1', shape: 'wave', pipe: 'G4:.5~ C5:1 E5:1.5~ D5:.5 C5:.5', men: ['[C3+G3]:4'], women: ['G3:.5 C4:1 E4:1.5 D4:.5 C4:.5'], drum: BUSY, level: { harp: 0.62, pipe: 0.74, voices: 0.56, drum: 0.56 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', pipe: 'A4:1 Bb4:.5~ C5:.5~ D5:1.5 -:.5', men: ['[Bb2+F3]:4'], women: ['[D4+F4]:4'], drum: BUSY_ON, level: { harp: 0.62, pipe: 0.72, voices: 0.54, drum: 0.56 } }),
  bar('a3', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', pipe: '-:.5 F5:1 A5:.5~ G5:1 F5:1', men: ['[F2+C3]:4'], women: ['[C4+F4]:4'], drum: BUSY, level: { harp: 0.62, pipe: 0.74, voices: 0.54, drum: 0.56 } }),
  bar('a3', { chord: 'C', bass: 'C3:1.5 G2:1.5 C3:1', shape: 'wave', pipe: 'E5:1~ G5:1~ C6:1.5 -:.5', men: ['[C3+G3]:4'], women: ['[E4+G4]:4<'], drum: BUSY_ON, level: { harp: 0.64, pipe: 0.78, voices: 0.58, drum: 0.58 } }),
  bar('a3', { chord: 'Am', bass: 'A2:1.5 E3:1.5 A2:1', shape: 'wave', pipe: 'A5:1.5~ G5:.5 E5:.5~ C5:.5 E5:.6 -:.4', men: ['[A2+E3]:4'], women: ['A4:1.5 G4:.5 E4:2'], drum: BUSY, level: { harp: 0.64, pipe: 0.76, voices: 0.58, drum: 0.58 } }),
  bar('a3', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', pipe: 'F5:1~ A5:1 G5:.5~ F5:.5 E5:.6 -:.4', men: ['[F2+C3]:4'], women: ['F4:1 A4:1 G4:.5 F4:.5 E4:1'], drum: BUSY_ON, level: { harp: 0.64, pipe: 0.76, voices: 0.58, drum: 0.58 } }),
  bar('a3', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', pipe: 'D5:1.5~ F5:.5 E5:1 D5:1', men: ['[Bb2+F3]:4'], women: ['[D4+F4]:4'], drum: BUSY, level: { harp: 0.62, pipe: 0.72, voices: 0.54, drum: 0.54 } }),
  bar('a3', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wave', pipe: 'C5:3.5 -:.5', men: ['[C3+G3]:3.5 -:.5'], women: ['[E4+G4]:3.5 -:.5'], drum: 'D.k.t.D.....d...', level: { harp: 0.6, pipe: 0.66, voices: 0.5, drum: 0.48 } }),
];

const CODA: readonly Bar[] = [
  bar('coda', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'A4:2~ C5:1.5 -:.5', men: ['[F2+C3]:4'], drum: LIGHT, level: { harp: 0.54, pipe: 0.58, voices: 0.36, drum: 0.32 } }),
  bar('coda', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'Bb4:1.5~ D5:.5~ F5:1.5 -:.5', men: ['[Bb2+F3]:4'], drum: LIGHT_ON, level: { harp: 0.54, pipe: 0.6, voices: 0.36, drum: 0.32 } }),
  bar('coda', { chord: 'C', bass: 'C3:2 G2:2', shape: 'walk', pipe: 'E5:2~ G5:1.5 -:.5', men: ['[C3+G3]:3 -:1'], drum: LIGHT, level: { harp: 0.52, pipe: 0.58, voices: 0.34, drum: 0.3 }, pace: 0.94 }),
  bar('coda', { chord: 'C', bass: 'C3:4', shape: 'walk', pipe: 'E5:1~ C5:2 -:1', drum: 'd.......', level: { harp: 0.5, pipe: 0.52, drum: 0.28 }, pace: 0.86 }),
  bar('coda', { chord: 'C', bass: '[C3+G3+C4+G4]:4', shape: '-:2 G5:1 C6:1', level: { harp: 0.54 }, pace: 0.78 }),
];

export const CLEARING: Piece = { id: 'music.clearing', tempo: 92, meter: 4, bars: [...INTRO, ...A, ...A2, ...B, ...WORK, ...BRIDGE, ...A3, ...CODA], tail: 4, seed: 4051 };
