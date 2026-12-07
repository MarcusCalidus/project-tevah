import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * Mourning: someone of the family has died, and the others comfort one another. A quiet piece of about a
 * minute for harp, pipe, low strings and humming voices, without a drum. It comes to rest, and it can be played
 * round again.
 *
 * It is made of the main theme's first three notes. The pipe begins with them the other way round, falling
 * from D through Bb to G where the theme rises, in short sentences with silences between them. Then the same
 * notes turn out to belong to a brighter chord: the bass moves from G to Bb, the women hum, and the pipe begins
 * to rise. At the end the harp plays the theme's rise as it is, slowly, over the low strings alone, and the
 * piece rests on Bb: the family goes on. Nothing in it is held like a drone, and nothing is loud.
 *
 *   alone    bars 1-2     the harp
 *   loss     bars 3-8     the pipe, falling; low strings; a bar in which it says nothing
 *   comfort  bars 9-14    toward Bb: the women hum, then the men; the pipe rises
 *   on       bars 15-16   the harp with the main theme's rise, over the low strings; rest on Bb, the women humming
 */
const ALONE: readonly Bar[] = [
  bar('alone', { chord: 'Gm', bass: '[G2+D3]:4', shape: '-:1 Bb3:1 D4:1 Bb3:1', level: { harp: 0.46 } }),
  bar('alone', { chord: 'Gm', bass: 'G2:4', shape: '-:1 Bb3:1 D4:1 G4:1', level: { harp: 0.46 } }),
];

const LOSS: readonly Bar[] = [
  bar('loss', { chord: 'Gm', bass: 'G2:4', shape: '-:1 Bb3:1 D4:1 Bb3:1', pipe: 'D5:2~ Bb4:1.5 -:.5', strings: ['[G2+D3]:4<'], level: { harp: 0.46, pipe: 0.52, strings: 0.3 } }),
  bar('loss', { chord: 'C', bass: 'C3:4', shape: '-:1 G3:1 C4:1 G3:1', pipe: 'A4:1~ G4:2 -:1', strings: ['[C3+G3]:4'], level: { harp: 0.46, pipe: 0.52, strings: 0.3 } }),
  bar('loss', { chord: 'F', bass: 'F2:4', shape: '-:1 A3:1 C4:1 A3:1', pipe: '-:1 A4:1~ C5:1.5 -:.5', strings: ['[F2+C3]:4'], level: { harp: 0.46, pipe: 0.52, strings: 0.32 } }),
  bar('loss', { chord: 'Dm', bass: 'D3:4', shape: '-:1 A3:1 D4:1 A3:1', pipe: 'D5:1.5~ C5:.5~ A4:1.5 -:.5', strings: ['[D3+A3]:4'], level: { harp: 0.48, pipe: 0.54, strings: 0.32 } }),
  bar('loss', { chord: 'Gm', bass: 'G2:4', shape: '-:1 Bb3:1 D4:1 Bb3:1', pipe: 'Bb4:2~ A4:.5~ G4:1 -:.5', strings: ['[G2+D3]:4'], level: { harp: 0.46, pipe: 0.52, strings: 0.3 } }),
  bar('loss', { chord: 'Dm', bass: 'D3:4', shape: '-:1 A3:1 D4:1 A3:1', strings: ['[D3+A3]:3 -:1'], level: { harp: 0.44, strings: 0.28 } }),
];

const COMFORT: readonly Bar[] = [
  bar('comfort', { chord: 'Bb', bass: 'Bb2:4', shape: 'walk', pipe: 'Bb4:1~ D5:2 -:1', women: ['D4:4<'], strings: ['[Bb2+F3]:4'], level: { harp: 0.5, pipe: 0.54, voices: 0.32, strings: 0.32 } }),
  bar('comfort', { chord: 'F', bass: 'F2:4', shape: 'walk', pipe: 'C5:.5~ F5:2.5 -:1', women: ['C4:4'], strings: ['[F2+C3]:4', '*0.8 A3:4'], level: { harp: 0.5, pipe: 0.56, voices: 0.34, strings: 0.34 } }),
  bar('comfort', { chord: 'C', bass: 'C3:4', shape: 'walk', pipe: 'E5:1~ D5:1~ C5:1.5 -:.5', women: ['E4:4'], men: ['C3:4'], strings: ['[C3+G3]:4'], level: { harp: 0.5, pipe: 0.56, voices: 0.34, strings: 0.34 } }),
  bar('comfort', { chord: 'Gm', bass: 'G2:4', shape: 'walk', pipe: '-:1 D5:1~ G5:1.5 -:.5', women: ['D4:4'], men: ['G3:4'], strings: ['[G2+D3]:4', '*0.8 Bb3:4'], level: { harp: 0.52, pipe: 0.62, voices: 0.36, strings: 0.36 } }),
  bar('comfort', { chord: 'Bb', bass: 'Bb2:4', shape: 'rock', pipe: 'F5:2~ D5:1.5 -:.5', women: ['[D4+F4]:4'], men: ['Bb2:4'], strings: ['[Bb2+F3]:4', '*0.8 D4:4'], level: { harp: 0.52, pipe: 0.62, voices: 0.36, strings: 0.36 } }),
  bar('comfort', { chord: 'F', bass: 'F2:4', shape: 'walk', pipe: 'C5:1~ A4:.5~ C5:.5~ F5:1.5 -:.5', women: ['C4:3 -:1'], men: ['F3:3 -:1'], strings: ['[F2+C3]:4', '*0.8 A3:3 -:1'], level: { harp: 0.5, pipe: 0.56, voices: 0.34, strings: 0.34 } }),
];

const ON: readonly Bar[] = [
  // The main theme's rise as it is, on the harp.
  bar('on', { chord: 'Gm', bass: 'G2:4', shape: '*0.95 G4:1.5 Bb4:.5 D5:2', strings: ['*0.8 [G2+D3]:4'], level: { harp: 0.5, strings: 0.28 }, pace: 0.92 }),
  bar('on', { chord: 'Bb', bass: '[Bb2+F3+Bb3]:4', shape: '-:1 [D4+F4+Bb4]:3', more: ['*0.9 -:2 D5:2'], women: ['D4:3 -:1'], strings: ['[Bb2+F3]:3 -:1', '*0.85 D4:3 -:1'], level: { harp: 0.5, voices: 0.3, strings: 0.3 }, pace: 0.8 }),
];

export const MOURNING: Piece = { id: 'music.mourning', tempo: 60, meter: 4, bars: [...ALONE, ...LOSS, ...COMFORT, ...ON], tail: 5, seed: 4091 };
