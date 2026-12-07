import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The opening of a new game: about a quarter of a minute for harp, pipe, strings and soft horns, with one stroke
 * of the big drum on its last chord, played once under the game's first text.
 *
 * The player decides how long that text stays, and the music gives way when the first instruction panel appears:
 * the panels are read in silence (decision 93). So this piece says what it has to say at once, and can end at any
 * moment. The pipe plays the first two bars of the main theme in little more than six seconds; the rest is an answer
 * that comes home to an open chord, and from the third bar on every bar ends where a fade sounds like an ending.
 * It is taken from the household's music in the intro (`intro.ts`), which stays for the later intro scene.
 *
 * Strings and horns are the game's own choice, as in the intro: docs/history-notes.md records harp and pipe.
 *
 *   theme   bars 1-2   the pipe with the head of the main theme, over the harp and strings that come up softly
 *   answer  bars 3-4   up to the G above, with the horns under it
 *   home    bar 5      everyone on the open chord of G; it is let ring
 */
const WARM = 0.92;

const BARS: readonly Bar[] = [
  bar('theme', { chord: 'Gm', bass: '[G2+D3+G3]:4', shape: 'walk', pipe: 'G4:1.5~ Bb4:.5~ D5:2', strings: ['[G3+D4]:4<'], level: { harp: 0.56, pipe: 0.6, strings: 0.36 }, pace: WARM }),
  bar('theme', { chord: 'C', bass: 'G2:2 E3:2', shape: 'rock', pipe: 'E5:1 D5:.5~ C5:.5~ D5:1.5 -:.5', strings: ['[G3+C4+E4]:4'], level: { harp: 0.52, pipe: 0.62, strings: 0.4 }, pace: WARM }),
  bar('answer', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'Bb4:.5~ D5:.5~ F5:2 D5:.6 -:.4', strings: ['[F3+Bb3+D4]:4'], horns: ['F3:4<'], level: { harp: 0.54, pipe: 0.64, strings: 0.42, horns: 0.36 }, pace: WARM }),
  bar('answer', { chord: 'C', bass: 'C3:2 G3:2', shape: 'rise', pipe: 'C5:1~ E5:1~ G5:1.6 -:.4', strings: ['[G3+C4+E4]:4<', '*0.8 -:2 G4:2'], horns: ['[C3+G3]:4'], level: { harp: 0.56, pipe: 0.66, strings: 0.46, horns: 0.4 }, pace: WARM }),
  bar('home', { chord: 'Open', bass: '[G2+D3+G3+D4]:4', shape: '-:2 D5:1 G5:1', pipe: 'G5:2~ D5:1.5 -:.5', strings: ['[G2+G3]:3 -:1', '*0.85 [D4+G4]:3 -:1'], horns: ['[G3+D4]:3 -:1'], drum: 'B.......', level: { harp: 0.6, pipe: 0.6, strings: 0.44, horns: 0.38, drum: 0.36 }, pace: 0.84 }),
];

export const OPENING: Piece = { id: 'music.opening', tempo: 84, meter: 4, bars: BARS, tail: 5, seed: 4031 };
