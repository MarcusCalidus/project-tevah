import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The finished ark: the build is done, and the player looks at what stands there. About a minute and forty
 * seconds for the whole orchestra, played once. It is the main theme's fullest statement in the game.
 *
 * It begins quietly, so that it can begin the moment the last panel has been read: nothing sounds while a panel
 * is on screen (decision 93), and nothing begins at full level. The theme is not new here. It is the title
 * theme's own tune, bar for bar, said twice, first by the pipe and the strings and then by everyone, with the
 * title theme's middle part between them, led by the horns. The close is the title theme's too; after it the
 * harp alone says the theme's first notes once more and carries them up to the G above, where the intro left
 * them open.
 *
 * Strings, horns, voices and drums are the game's own choice, as in the intro: docs/history-notes.md records
 * harp and pipe.
 *
 *   look      bars 1-4     harp and low strings, setting out from the open chord of G; in the third bar a horn says
 *                          the theme's rise, softly, and the drum begins; the men come in under the fourth
 *   theme     bars 5-12    the theme: the pipe over strings and horns; the women join for its second half
 *   higher    bars 13-20   the middle part: the horns lead, then the pipe climbs to its highest note
 *   everyone  bars 21-28   the theme again, by everyone: pipe, high strings and women with the tune, the horns
 *                          with it for its first half and under it in chords for the second
 *   close     bars 29-32   broad, slowing into the last chord
 *   home      bars 33-34   the harp alone with the theme's rise, up to G; then the open chord, low strings under it
 */
const SOFT = 'B.......';
const WALK = 'B..d..d.';
const WALK_ON = 'B..d..dk';
const FULL = 'B.kD.kD.';
const FULL_ON = 'B.kD.kDk';
const FILL = 'B.k.t.D.k.t.DkDD';

const QUIET = { harp: 0.5, strings: 0.32, horns: 0.34, voices: 0.3, drum: 0.28 } as const;
const THEME = { harp: 0.58, pipe: 0.72, strings: 0.46, horns: 0.4, voices: 0.44, drum: 0.42 } as const;
const HIGHER = { harp: 0.6, pipe: 0.78, strings: 0.52, horns: 0.56, voices: 0.48, drum: 0.5 } as const;
const EVERYONE = { harp: 0.68, pipe: 0.84, strings: 0.74, horns: 0.64, voices: 0.74, drum: 0.7 } as const;

const LOOK: readonly Bar[] = [
  bar('look', { chord: 'Open', bass: '[G2+D3]:4', shape: 'walk', strings: ['[G2+D3]:4<'], level: QUIET }),
  bar('look', { chord: 'C', bass: 'G2:4', shape: 'rise', strings: ['[G2+D3]:4', '*0.8 E4:4<'], level: QUIET }),
  bar('look', { chord: 'Gm', bass: 'G2:4', shape: 'walk', horns: ['G3:1.5 Bb3:.5 D4:2'], strings: ['[G2+D3]:4', '*0.8 D4:4'], drum: SOFT, level: QUIET }),
  bar('look', { chord: 'Dm', bass: 'D3:4', shape: 'rise', horns: ['[D3+A3]:4<'], strings: ['[D3+A3]:4<', '*0.8 F4:4<'], men: ['[D3+A3]:4<'], drum: 'B.....dd', level: { ...QUIET, strings: 0.38, horns: 0.38, voices: 0.36, drum: 0.34 } }),
];

const SAID: readonly Bar[] = [
  bar('theme', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'wave', pipe: 'G4:1.5~ Bb4:.5~ D5:2', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], horns: ['[G3+D4]:4'], drum: WALK, level: THEME }),
  bar('theme', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wave', pipe: 'E5:1 D5:.5~ C5:.5~ D5:1.5 -:.5', strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], horns: ['[C3+G3]:4'], drum: WALK_ON, level: THEME }),
  bar('theme', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'wave', pipe: 'G5:1.5~ F5:.5 D5:1~ Bb4:1', strings: ['[G2+D3]:4', '*0.85 [Bb3+D4]:4'], horns: ['[G3+D4]:4'], drum: WALK, level: THEME }),
  bar('theme', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wave', pipe: 'C5:1 A4:1 C5:1.5 -:.5', strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], horns: ['[F3+C4]:4'], drum: WALK_ON, level: THEME }),
  bar('theme', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wave', pipe: 'Bb4:1~ D5:1~ F5:2', women: ['[Bb3+D4]:4'], strings: ['[Bb2+F3]:4', '*0.85 Bb3:1 D4:1 F4:2'], horns: ['[Bb2+F3]:4'], drum: FULL, level: { ...THEME, pipe: 0.76, strings: 0.5, drum: 0.46 } }),
  bar('theme', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wave', pipe: 'G5:1.5~ A5:.5~ G5:1 E5:.7 -:.3', women: ['[C4+E4]:4'], strings: ['[C3+G3]:4', '*0.85 G4:1.5 A4:.5 G4:1 E4:1'], horns: ['[C3+G3]:4'], drum: FULL_ON, level: { ...THEME, pipe: 0.76, strings: 0.5, drum: 0.46 } }),
  bar('theme', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'wave', pipe: 'F5:1~ D5:1 C5:1~ A4:1', women: ['[D4+F4]:4'], strings: ['[D3+A3]:4', '*0.85 F4:1 D4:1 C4:1 A3:1'], horns: ['[D3+A3]:4'], drum: FULL, level: { ...THEME, pipe: 0.76, strings: 0.5, drum: 0.46 } }),
  bar('theme', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'walk', pipe: 'G4:3 -:1', women: ['[D4+G4]:3 -:1'], strings: ['[G2+D3]:4', '*0.85 [D4+G4]:3 -:1'], horns: ['[G3+D4]:3 -:1'], drum: 'B..d..dd', level: { ...THEME, drum: 0.44 } }),
];

const HIGHER_UP: readonly Bar[] = [
  bar('higher', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wave', horns: ['F4:1.5 G4:.5 F4:1 D4:1'], strings: ['[Bb2+F3]:4', '*0.85 [D4+F4]:4'], men: ['[Bb2+F3]:4'], drum: WALK, level: { ...HIGHER, drum: 0.44 } }),
  bar('higher', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wave', horns: ['C4:1 F4:1 A4:1.5 -:.5'], strings: ['[F2+C3]:4', '*0.85 [A3+C4]:4'], men: ['[F2+C3]:4'], drum: WALK_ON, level: { ...HIGHER, drum: 0.44 } }),
  bar('higher', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wave', horns: ['G4:1 E4:1 C4:1 E4:1'], strings: ['[C3+G3]:4', '*0.85 [E4+G4]:4'], men: ['[C3+G3]:4'], drum: WALK, level: { ...HIGHER, drum: 0.44 } }),
  bar('higher', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rise', horns: ['F4:1 E4:.5 D4:.5 A3:1.5 -:.5'], strings: ['[D3+A3]:4<', '*0.85 [F4+A4]:4<'], men: ['[D3+A3]:4<'], drum: 'B..d..dd', level: { ...HIGHER, drum: 0.46 } }),
  bar('higher', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'wave', pipe: 'Bb5:1.5~ A5:.5~ F5:1 D5:1', horns: ['[Bb3+D4]:4'], women: ['[D4+F4]:4'], men: ['[Bb2+F3]:4'], strings: ['[Bb2+F3]:4', '*0.85 Bb4:1.5 A4:.5 F4:1 D4:1'], drum: FULL, level: HIGHER }),
  bar('higher', { chord: 'F', bass: 'F2:2 C3:2', shape: 'wave', pipe: 'C6:1.5~ A5:.5~ F5:1.5 -:.5', horns: ['[A3+C4]:4'], women: ['[C4+F4]:4'], men: ['[F2+C3]:4'], strings: ['[F2+C3]:4', '*0.85 C5:1.5 A4:.5 F4:2'], drum: FULL_ON, level: HIGHER }),
  bar('higher', { chord: 'C', bass: 'C3:2 G2:2', shape: 'wave', pipe: 'G5:1 A5:.5~ G5:.5 E5:1~ C5:1', horns: ['[G3+C4]:4'], women: ['[E4+G4]:4'], men: ['[C3+G3]:4'], strings: ['[C3+G3]:4', '*0.85 G4:1 A4:.5 G4:.5 E4:1 C4:1'], drum: FULL, level: { ...HIGHER, strings: 0.56, voices: 0.52, drum: 0.54 } }),
  bar('higher', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rise', pipe: 'D5:3 -:1', horns: ['[D3+A3]:4<'], women: ['[F4+A4]:4<'], men: ['[D3+A3]:4<'], strings: ['[D3+A3]:4<', '*0.85 [F4+A4]:4<'], drum: FILL, level: { ...HIGHER, strings: 0.6, horns: 0.6, voices: 0.56, drum: 0.6 } }),
];

const BY_EVERYONE: readonly Bar[] = [
  bar('everyone', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+Bb4+D5+G5]:4'], pipe: '(A4)G4:1.5~ Bb4:.5~ D5:2', strings: ['*0.8 [G2+D3]:4', 'G5:1.5 Bb5:.5 D6:2', '*0.7 [Bb3+D4]:4'], horns: ['G3:1.5! Bb3:.5 D4:2'], women: ['G4:1.5 Bb4:.5 D5:2'], men: ['[G2+D3]:4'], drum: FULL, level: EVERYONE }),
  bar('everyone', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', more: ['*0.8 [G4+C5+E5+G5]:4'], pipe: 'E5:1 D5:.5~ C5:.5~ D5:1.5 -:.5', strings: ['*0.8 [C3+G3]:4', 'E5:1 D5:.5 C5:.5 D5:2', '*0.7 [E4+G4]:4'], horns: ['E4:1 D4:.5 C4:.5 D4:1.5 -:.5'], women: ['E4:1 D4:.5 C4:.5 D4:1.5 -:.5'], men: ['[C3+G3]:4'], drum: FULL_ON, level: EVERYONE }),
  bar('everyone', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+Bb4+D5+G5]:4'], pipe: '(A5)G5:1.5~ F5:.5 D5:1~ Bb4:1', strings: ['*0.8 [G2+D3]:4', 'G5:1.5 F5:.5 D5:1 Bb4:1', '*0.7 [Bb3+D4]:4'], horns: ['G4:1.5! F4:.5 D4:1 Bb3:1'], women: ['G4:1.5 F4:.5 D4:1 Bb3:1'], men: ['[G2+D3]:4'], drum: FULL, level: EVERYONE }),
  bar('everyone', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', more: ['*0.8 [F4+A4+C5+F5]:4'], pipe: 'C5:1 A4:1 C5:1.5 -:.5', strings: ['*0.8 [F2+C3]:4', 'C5:1 A4:1 C5:2', '*0.7 [A3+C4]:4'], horns: ['C4:1 A3:1 C4:1.5 -:.5'], women: ['C4:1 A3:1 C4:1.5 -:.5'], men: ['[F2+C3]:4'], drum: FULL_ON, level: EVERYONE }),
  bar('everyone', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', more: ['*0.8 [F4+Bb4+D5+F5]:4'], pipe: 'D5:1~ F5:1~ Bb5:2', strings: ['*0.8 [Bb2+F3]:4', 'D5:1 F5:1 Bb5:2', '*0.7 [D4+F4]:4'], horns: ['[Bb3+D4]:2 [D4+F4]:2'], women: ['D4:1 F4:1 Bb4:2'], men: ['[Bb2+F3]:4'], drum: FULL, level: EVERYONE }),
  bar('everyone', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', more: ['*0.8 [G4+C5+E5+G5]:4'], pipe: 'A5:1.5~ G5:.5 E5:1~ G5:.7 -:.3', strings: ['*0.8 [C3+G3]:4', 'A5:1.5 G5:.5 E5:1 G5:1', '*0.7 [E4+G4]:4'], horns: ['[C4+E4]:2 [E4+G4]:2'], women: ['A4:1.5 G4:.5 E4:1 G4:.7 -:.3'], men: ['[C3+G3]:4'], drum: FULL_ON, level: EVERYONE }),
  bar('everyone', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', more: ['*0.8 [F4+A4+C5+F5]:4'], pipe: 'A5:1.5~ G5:.5 F5:1~ A5:1', strings: ['*0.8 [F2+C3]:4', 'A5:1.5 G5:.5 F5:1 A5:1', '*0.7 [A3+C4]:4'], horns: ['[C4+F4]:2 [F4+A4]:2'], women: ['A4:1.5 G4:.5 F4:1 A4:1'], men: ['[F2+C3]:4'], drum: FULL, level: EVERYONE }),
  bar('everyone', { chord: 'Open', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+D5+G5+D6]:4'], pipe: 'G5:3.5 -:.5', strings: ['*0.8 [G2+D3]:4', '[D5+G5]:3.5 -:.5', '*0.7 [D4+G4]:3.5 -:.5'], horns: ['[D4+G4]:3.5< -:.5'], women: ['[G4+D5]:3.5 -:.5'], men: ['[G2+D3+G3]:3.5 -:.5'], drum: FILL, level: EVERYONE }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: '*0.9 [F4+Bb4+D5+F5]:2 [Bb4+D5+F5+Bb5]:2', pipe: 'D5:2~ F5:1.6 -:.4', strings: ['*0.8 [Bb2+Bb3]:4', '*0.7 [F3+D4]:4', 'D5:2 F5:2'], horns: ['[D4+F4]:4'], men: ['[Bb2+F3]:4'], women: ['[D4+F4+Bb4]:4'], drum: 'B.....t.D.....t.', level: { harp: 0.68, pipe: 0.84, strings: 0.76, horns: 0.64, voices: 0.74, drum: 0.7 }, pace: 0.96 }),
  bar('close', { chord: 'C', bass: 'C3:2 G3:2', shape: '*0.9 [G4+C5+E5+G5]:2 [C5+E5+G5+C6]:2', pipe: 'E5:2~ G5:1.6 -:.4', strings: ['*0.8 [C3+C4]:4<', '*0.7 [G3+E4]:4<', 'E5:2 G5:2'], horns: ['[E4+G4]:4<'], men: ['[C3+G3]:4<'], women: ['[E4+G4+C5]:4<'], drum: 'B.....t.D.....t.', level: { harp: 0.7, pipe: 0.84, strings: 0.78, horns: 0.66, voices: 0.76, drum: 0.72 }, pace: 0.92 }),
  bar('close', { chord: 'F', bass: 'F2:2 C3:2', shape: '*0.9 [F4+A4+C5+F5]:2 [A4+C5+F5+A5]:2', pipe: 'F5:2~ A5:1.6 -:.4', strings: ['*0.8 [F2+F3]:4<', '*0.7 [C4+A4]:4<', 'F5:2 A5:2'], horns: ['[F3+C4+F4]:4<'], men: ['[F2+C3]:4<'], women: ['[F4+A4+C5]:4<'], drum: 'B...D...D.D.DDDD', level: { harp: 0.72, pipe: 0.86, strings: 0.8, horns: 0.68, voices: 0.78, drum: 0.76 }, pace: 0.88 }),
  bar('close', { chord: 'Open', bass: '[G2+D3+G3+D4+G4+D5+G5]:4', shape: '-:4', pipe: 'G5:3 -:1', strings: ['*0.8 [G2+G3]:3 -:1', '*0.7 [D4+G4]:3 -:1', '*0.9 [D5+G5]:3 -:1'], horns: ['[G3+D4+G4]:3 -:1'], men: ['[G2+D3+G3]:3 -:1'], women: ['[G4+D5]:3 -:1'], drum: 'B...............', level: { harp: 0.74, pipe: 0.84, strings: 0.8, horns: 0.68, voices: 0.78, drum: 0.82 }, pace: 0.8 }),
];

const HOME: readonly Bar[] = [
  // The theme's rise once more, and this time up to the G above.
  bar('home', { chord: 'Gm', bass: '[G2+D3+G3]:4', shape: 'G4:1.5 Bb4:.5 D5:1 G5:1', level: { harp: 0.58 }, pace: 0.78 }),
  bar('home', { chord: 'Open', bass: '[G2+D3+G3+D4]:4', shape: '-:1 [G4+D5+G5]:3', strings: ['*0.8 [G2+D3]:3 -:1'], level: { harp: 0.56, strings: 0.3 }, pace: 0.72 }),
];

export const FINISHED_ARK: Piece = { id: 'music.finished_ark', tempo: 84, meter: 4, bars: [...LOOK, ...SAID, ...HIGHER_UP, ...BY_EVERYONE, ...CLOSE, ...HOME], tail: 6, seed: 4111 };
