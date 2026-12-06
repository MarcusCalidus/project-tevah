import type { Bar, PartId, Piece } from './score.ts';
import { bar } from './writing.ts';
import type { Chord } from './writing.ts';

/**
 * Seasons: the years of building go by. A piece to work to, a minute long, made to be played round and round.
 *
 * Its tune is a year: four phrases, each two bars long and each moving in its own way. Sowing goes in careful
 * steps, growing runs upward, the harvest leaps to the pipe's highest note and holds it, and when the land lies
 * fallow the tune comes down in even steps and rests on its home, G. The harp turns evenly under it the whole
 * time, like a wheel. Three years go by:
 *
 *   year one    bars 1-8     harp and pipe: the tune
 *   year two    bars 9-16    the pipe makes something else of the same year; soft voices and a light drum.
 *                            Its first bar is a bar of the title theme, heard here once.
 *   year three  bars 17-24   the tune again, with the women singing a broad line of their own under it; at
 *                            the year's end the piece thins out, so that it can begin anew
 *
 * The game can also leave parts out and let them in as the ark grows: every part makes sense without the others.
 */
interface Turn {
  readonly season: 'sowing' | 'growing' | 'harvest' | 'fallow';
  readonly chord: Chord;
  /** The two bass notes of the bar. */
  readonly bass: readonly [string, string];
  /** The pipe's tune, in the first year and the third. */
  readonly tune: string;
  /** The same bar with a grace note, for the third year. */
  readonly graced?: string;
  /** What the pipe plays in the second year. */
  readonly second: string;
  /** The women's line under the tune in the third year. */
  readonly sung?: string;
  readonly men: string;
  readonly women: string;
}

const YEAR: readonly Turn[] = [
  { season: 'sowing', chord: 'Gm', bass: ['G2', 'D3'], tune: 'D5:1 Bb4:.5~ C5:.5 D5:1~ G5:1', graced: '(E5)D5:1 Bb4:.5~ C5:.5 D5:1~ G5:1', second: 'G5:1.5~ F5:.5 D5:1~ Bb4:1', sung: 'Bb3:2 D4:2', men: '[G2+D3]', women: '[Bb3+D4]' },
  { season: 'sowing', chord: 'C', bass: ['C3', 'G2'], tune: 'E5:1.5~ D5:.5 C5:1 -:1', second: 'C5:.5~ D5:.5~ E5:1 G5:1.5 -:.5', sung: 'C4:2 E4:1 G4:1', men: '[C3+G3]', women: '[C4+E4]' },
  { season: 'growing', chord: 'Bb', bass: ['Bb2', 'F3'], tune: '-:.5 D5:.5~ F5:.5~ Bb5:.5 A5:1~ F5:1', second: 'F5:1.5~ D5:.5 F5:.5~ G5:.5~ Bb5:1', sung: 'F4:2 D4:2', men: '[Bb2+F3]', women: '[D4+F4]' },
  { season: 'growing', chord: 'F', bass: ['F2', 'C3'], tune: 'G5:.5~ A5:.5~ G5:.5 F5:.5 C5:1.5 -:.5', second: 'A5:1~ G5:.5 F5:.5 A5:1.5 -:.5', sung: 'C4:2 F4:1 A4:1', men: '[F2+C3]', women: '[C4+F4]' },
  { season: 'harvest', chord: 'C', bass: ['C3', 'G2'], tune: 'E5:.5~ G5:.5~ C6:2~ Bb5:1', graced: '(F5)E5:.5~ G5:.5~ C6:2~ Bb5:1', second: 'C6:1.5~ Bb5:.5~ G5:1 E5:1', sung: 'G4:1 C5:2 Bb4:1', men: '[C3+G3]', women: '[E4+G4]' },
  { season: 'harvest', chord: 'Dm', bass: ['D3', 'A2'], tune: 'A5:2~ F5:.5~ E5:.5~ D5:.5 -:.5', second: 'F5:.5~ E5:.5~ D5:1 A5:1.5 -:.5', sung: 'A4:2 F4:1.5 -:.5', men: '[D3+A3]', women: '[F4+A4]' },
  { season: 'fallow', chord: 'Bb', bass: ['Bb2', 'F3'], tune: 'F5:1~ D5:1 Bb4:1~ D5:1', second: '-:1 F5:1~ D5:.5~ C5:.5 Bb4:1', men: '[Bb2+F3]', women: '[D4+F4]' },
  { season: 'fallow', chord: 'Open', bass: ['G2', 'D3'], tune: 'C5:.5~ Bb4:.5~ A4:1 G4:1.5 -:.5', second: 'A4:1~ C5:.5~ Bb4:.5 G4:1.5 -:.5', men: '[G2+D3]', women: '[D4+G4]' },
];

type Levels = Readonly<Partial<Record<PartId, number>>>;

const YEAR_ONE: readonly Bar[] = YEAR.map((turn) =>
  bar(turn.season, { chord: turn.chord, bass: `${turn.bass[0]}:2 ${turn.bass[1]}:2`, shape: 'wheel', pipe: turn.tune, level: { harp: 0.52, pipe: 0.56 } }),
);

const LIGHT_DRUM = ['D..t..t.', 'D..t..tk', 'D..t..t.', 'D.kt..tk', 'D..t..t.', 'D.kt..tk', 'D..t..t.', 'D..t..dd'] as const;

const YEAR_TWO: readonly Bar[] = YEAR.map((turn, index) =>
  bar(turn.season, {
    chord: turn.chord,
    bass: `${turn.bass[0]}:2 ${turn.bass[1]}:2`,
    shape: 'wheel',
    pipe: turn.second,
    men: [`${turn.men}:4`],
    // The last chord of the year swells into the next.
    women: [`${turn.women}:4${index === 7 ? '<' : ''}`],
    drum: LIGHT_DRUM[index] as string,
    level: { harp: 0.56, pipe: 0.62, voices: index === 7 ? 0.52 : 0.44, drum: 0.46 },
  }),
);

const DRIVING_DRUM = ['B.k.t.D.k.t.D.tk', 'D.k.t.D.k.tkD.tk', 'D.k.t.D.k.t.D.tk', 'D.k.t.D.k.tkD.tk', 'B.k.t.D.k.t.D.tk', 'D.k.t.D.k.tkD.tk'] as const;
const FULL: Levels = { harp: 0.64, pipe: 0.66, voices: 0.72, drum: 0.62 };
const FULLEST: Levels = { harp: 0.66, pipe: 0.7, voices: 0.76, drum: 0.66 };
const THIN: Levels = { harp: 0.54, pipe: 0.56, voices: 0.38, drum: 0.36 };

const YEAR_THREE: readonly Bar[] = YEAR.map((turn, index) => {
  const bass = `${turn.bass[0]}:1.5 ${turn.bass[1]}:1.5 ${turn.bass[0]}:1`;
  // When the land lies fallow the women rest and the drum all but stops.
  if (turn.sung === undefined) {
    return bar(turn.season, { chord: turn.chord, bass: `${turn.bass[0]}:2 ${turn.bass[1]}:2`, shape: 'wheel', pipe: turn.tune, men: [`${turn.men}:4`], ...(index === 6 ? { drum: 'D.....t.' } : {}), level: THIN });
  }
  return bar(turn.season, { chord: turn.chord, bass, shape: 'wheel', pipe: turn.graced ?? turn.tune, men: [`${turn.men}:4`], women: [turn.sung], drum: DRIVING_DRUM[index] as string, level: turn.season === 'harvest' ? FULLEST : FULL });
});

export const SEASONS: Piece = {
  id: 'music.seasons',
  tempo: 92,
  meter: 4,
  bars: [...YEAR_ONE, ...YEAR_TWO, ...YEAR_THREE],
  tail: 4,
  seed: 4022,
};
