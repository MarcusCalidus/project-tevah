import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';
import type { Chord } from './writing.ts';

/**
 * The title theme: about a minute and a half that begins with a harp alone and grows, part by part, into a full
 * last statement of its theme with voices and drums.
 *
 * docs/history-notes.md records harp and pipe for Genesis 4:21. The drums and the wordless voices are not
 * recorded there: they are the game's own choice, and the notes view has to say so once the music is in the game.
 *
 * The piece is our own, the melody and the way it is set alike. It is in the Dorian mode on G (G A Bb C D E F),
 * which a harp can play without retuning a string, in four beats at a walking pace, and the harp and the drums
 * group the eight eighths of a bar as 3 + 3 + 2.
 *
 *   intro    bars 1-4     the harp alone; low voices come up under it
 *   a        bars 5-12    the pipe plays the theme; the hand drum and soft voices join half way
 *   b        bars 13-20   a brighter middle part that climbs to the pipe's highest note and swells
 *   a again  bars 21-28   everyone: the women sing the theme with the pipe, over the big drum
 *   coda     bars 29-32   a broad rising close, slowing into the last chord
 */

/** The chord once more, high up, rolled on the first beat of a bar when the harp plays out. */
const ROLLS = {
  Gm: '*0.8 [G4+Bb4+D5+G5]:4',
  C: '*0.8 [G4+C5+E5+G5]:4',
  F: '*0.8 [F4+A4+C5+F5]:4',
  Bb: '*0.8 [F4+Bb4+D5+F5]:4',
  Dm: '*0.8 [F4+A4+D5+F5]:4',
  Open: '*0.8 [G4+D5+G5+D6]:4',
} as const satisfies Partial<Record<Chord, string>>;

const INTRO: readonly Bar[] = [
  bar('intro', { chord: 'Gm', bass: 'G2:4', shape: 'walk', drum: 'B.......', level: { harp: 0.6, drum: 0.3 } }),
  bar('intro', { chord: 'C', bass: 'G2:4', shape: 'rise', more: ['-:2 E5:1 D5:1'], level: { harp: 0.62 } }),
  bar('intro', { chord: 'Gm', bass: 'G2:4', shape: 'wave', men: ['[D3+G3]:4<'], drum: 'B.......', level: { harp: 0.66, voices: 0.36, drum: 0.3 } }),
  bar('intro', { chord: 'Dm', bass: 'D3:4', shape: 'wave', men: ['[D3+A3]:4<'], level: { harp: 0.68, voices: 0.42 } }),
];

const A: readonly Bar[] = [
  bar('a', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G4:1.5~ Bb4:.5~ D5:2', level: { harp: 0.5, pipe: 0.58 } }),
  bar('a', { chord: 'C', bass: 'G2:2 E3:2', shape: 'rock', pipe: 'E5:1 D5:.5~ C5:.5~ D5:1.5 -:.5', level: { harp: 0.5, pipe: 0.6 } }),
  bar('a', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G5:1.5~ F5:.5 D5:1~ Bb4:1', level: { harp: 0.52, pipe: 0.66 } }),
  bar('a', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', pipe: 'C5:1 A4:1 C5:1.5 -:.5', level: { harp: 0.5, pipe: 0.58 } }),
  bar('a', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'Bb4:1~ D5:1~ F5:2', men: ['[Bb2+F3]:4<'], women: ['D4:4<'], drum: 'D.....t.', level: { harp: 0.54, pipe: 0.62, voices: 0.38, drum: 0.4 } }),
  bar('a', { chord: 'C', bass: 'C3:2 G3:2', shape: 'rock', pipe: 'G5:1.5~ A5:.5~ G5:1 E5:.7 -:.3', men: ['[C3+G3]:4'], women: ['E4:4'], drum: 'D..t..t.', level: { harp: 0.56, pipe: 0.7, voices: 0.42, drum: 0.42 } }),
  bar('a', { chord: 'Dm', bass: 'D3:2 A3:2', shape: 'rock', pipe: 'F5:1~ D5:1 C5:1~ A4:1', men: ['[D3+A3]:4'], women: ['F4:4'], drum: 'D..t..t.', level: { harp: 0.54, pipe: 0.64, voices: 0.42, drum: 0.42 } }),
  bar('a', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'wave', pipe: 'G4:3 -:1', men: ['[G2+D3]:4'], women: ['[D4+G4]:4'], drum: 'D..t..tk', level: { harp: 0.56, pipe: 0.55, voices: 0.4, drum: 0.44 } }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', pipe: 'F5:1.5~ G5:.5~ F5:1 D5:1', men: ['[Bb2+F3]:4'], women: ['[D4+F4]:4'], drum: 'D..t..t.', level: { harp: 0.62, pipe: 0.72, voices: 0.48, drum: 0.54 } }),
  bar('b', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', pipe: 'C5:1~ F5:1~ A5:1.5 -:.5', men: ['[F2+C3]:4'], women: ['[C4+F4]:4'], drum: 'D.kt..tk', level: { harp: 0.62, pipe: 0.76, voices: 0.5, drum: 0.54 } }),
  bar('b', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', pipe: 'G5:1~ E5:1 C5:1~ E5:1', men: ['[C3+G3]:4'], women: ['[E4+G4]:4'], drum: 'D..t..t.', level: { harp: 0.62, pipe: 0.72, voices: 0.5, drum: 0.54 } }),
  bar('b', { chord: 'Dm', bass: 'D3:1.5 A3:1.5 D3:1', shape: 'wave', pipe: 'F5:1 E5:.5~ D5:.5~ A4:1.5 -:.5', men: ['[D3+A3]:4'], women: ['[F4+A4]:4'], drum: 'D.kt.kt.', level: { harp: 0.6, pipe: 0.68, voices: 0.5, drum: 0.56 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', pipe: 'Bb5:1.5~ A5:.5~ F5:1 D5:1', men: ['[Bb2+F3]:4'], women: ['[D4+F4+Bb4]:4'], drum: 'D.k.t.D.k.t.D.tk', level: { harp: 0.66, pipe: 0.8, voices: 0.58, drum: 0.6 } }),
  bar('b', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', pipe: 'C6:1.5~ A5:.5~ F5:1.5 -:.5', men: ['[F2+C3]:4'], women: ['[C4+F4+C5]:4'], drum: 'D.k.t.D.k.t.D.tk', level: { harp: 0.68, pipe: 0.86, voices: 0.64, drum: 0.64 } }),
  bar('b', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', pipe: 'G5:1 A5:.5~ G5:.5 E5:1~ C5:1', men: ['[C3+G3]:4'], women: ['[E4+G4+C5]:4'], drum: 'D.k.t.D.k.tkD.tk', level: { harp: 0.68, pipe: 0.8, voices: 0.66, drum: 0.68 } }),
  bar('b', {
    chord: 'Dm',
    bass: 'D3:1.5 A3:1.5 D3:1',
    shape: 'wave',
    // A sweep up the strings, a swell of the voices and a roll on the drum lead back into the theme.
    more: ['-:2 C4:.125 D4:.125 E4:.125 F4:.125 G4:.125 A4:.125 Bb4:.125 C5:.125 D5:.125 E5:.125 F5:.125 G5:.125 A5:.125 Bb5:.125 C6:.125 D6:.125'],
    pipe: 'D5:3 -:1',
    men: ['[D3+A3]:4<'],
    women: ['[F4+A4+D5]:4<'],
    drum: 'D.k.t.k.kkddDDDD',
    level: { harp: 0.7, pipe: 0.7, voices: 0.8, drum: 0.8 },
  }),
];

/** The two drum patterns of the full statement: the big drum on one, the hand drum driving in sixteenths. */
const DRIVE = 'B.k.t.D.k.t.D.tk';
const DRIVE_ON = 'B.k.t.D.k.tkD.tk';

const A_AGAIN: readonly Bar[] = [
  bar('a_again', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: [ROLLS.Gm], pipe: '(A4)G4:1.5~ Bb4:.5~ D5:2', men: ['[G2+D3]:4'], women: ['G3:1.5 Bb3:.5 D4:2'], drum: DRIVE, level: { harp: 0.66, pipe: 0.82, voices: 0.8, drum: 0.84 } }),
  bar('a_again', { chord: 'C', bass: 'G2:1.5 C3:1.5 G2:1', shape: 'wave', more: [ROLLS.C, '-:2 E5:.5 G5:.5 E5:.5 C5:.5'], pipe: 'E5:1 D5:.5~ C5:.5~ D5:1.5 -:.5', men: ['[C3+G3]:4'], women: ['E4:1 D4:.5 C4:.5 D4:1.5 -:.5'], drum: DRIVE_ON, level: { harp: 0.66, pipe: 0.82, voices: 0.8, drum: 0.84 } }),
  bar('a_again', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: [ROLLS.Gm], pipe: '(A5)G5:1.5~ F5:.5 D5:1~ Bb4:1', men: ['[G2+D3]:4'], women: ['G4:1.5 F4:.5 D4:1 Bb3:1'], drum: DRIVE, level: { harp: 0.68, pipe: 0.86, voices: 0.82, drum: 0.86 } }),
  bar('a_again', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', more: [ROLLS.F, '-:2 F5:.5 A5:.5 F5:.5 C5:.5'], pipe: 'C5:1 A4:1 C5:1.5 -:.5', men: ['[F2+C3]:4'], women: ['C4:1 A3:1 C4:1.5 -:.5'], drum: DRIVE_ON, level: { harp: 0.66, pipe: 0.82, voices: 0.82, drum: 0.86 } }),
  bar('a_again', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', more: [ROLLS.Bb], pipe: 'D5:1~ F5:1~ Bb5:2', men: ['[Bb2+F3]:4'], women: ['D4:1 F4:1 Bb4:2'], drum: DRIVE, level: { harp: 0.7, pipe: 0.9, voices: 0.88, drum: 0.88 } }),
  bar('a_again', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', more: [ROLLS.C], pipe: 'A5:1.5~ G5:.5 E5:1~ G5:.7 -:.3', men: ['[C3+G3]:4'], women: ['A4:1.5 G4:.5 E4:1 G4:.7 -:.3'], drum: DRIVE_ON, level: { harp: 0.7, pipe: 0.9, voices: 0.88, drum: 0.88 } }),
  // The theme's close turns upward here and lands on the high G.
  bar('a_again', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', more: [ROLLS.F], pipe: 'A5:1.5~ G5:.5 F5:1~ A5:1', men: ['[F2+C3]:4'], women: ['A4:1.5 G4:.5 F4:1 A4:1'], drum: DRIVE, level: { harp: 0.7, pipe: 0.9, voices: 0.88, drum: 0.88 } }),
  bar('a_again', { chord: 'Open', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: [ROLLS.Open, '-:1 G4:.5 D5:.5 G5:.5 D6:.5 G5:1'], pipe: 'G5:3.5 -:.5', men: ['[G2+D3+G3]:4'], women: ['G4:3.5 -:.5', 'D5:3.5 -:.5'], drum: 'B.k.t.D.k.t.DkDD', level: { harp: 0.7, pipe: 0.9, voices: 0.88, drum: 0.9 } }),
];

const CODA: readonly Bar[] = [
  bar('coda', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', more: [ROLLS.Bb], pipe: 'D5:2~ F5:1.6 -:.4', men: ['[Bb2+F3]:4'], women: ['[D4+F4+Bb4]:4'], drum: DRIVE, level: { harp: 0.7, pipe: 0.88, voices: 0.86, drum: 0.9 } }),
  bar('coda', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', more: [ROLLS.C], pipe: 'E5:2~ G5:1.6 -:.4', men: ['[C3+G3]:4'], women: ['[E4+G4+C5]:4'], drum: 'B.k.t.D.k.tkDkDD', level: { harp: 0.72, pipe: 0.9, voices: 0.88, drum: 0.92 } }),
  bar('coda', { chord: 'F', bass: 'F2:2 C3:2', shape: '*0.9 [F4+A4+C5+F5]:2 [A4+C5+F5+A5]:2', pipe: 'F5:2~ A5:1.6 -:.4', men: ['[F2+C3+F3]:4<'], women: ['[F4+A4+C5]:4<'], drum: 'B.....D.....D.D.', level: { harp: 0.74, pipe: 0.92, voices: 0.92, drum: 0.95 }, pace: 0.88 }),
  bar('coda', { chord: 'Open', bass: '[G2+D3+G3+D4+G4+D5+G5]:4', shape: '-:1 [G4+D5+G5+D6]:3', pipe: 'G5:3 -:1', men: ['[G2+D3+G3]:3< -:1'], women: ['[G4+D5]:3< -:1'], drum: 'B...............', level: { harp: 0.78, pipe: 0.9, voices: 0.95, drum: 1 }, pace: 0.7 }),
];

export const TITLE_THEME: Piece = {
  id: 'music.title_theme',
  tempo: 84,
  meter: 4,
  bars: [...INTRO, ...A, ...B, ...A_AGAIN, ...CODA],
  tail: 5,
  seed: 4021,
};
