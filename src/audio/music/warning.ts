import type { Bar, PartId, Piece } from './score.ts';
import { bar } from './writing.ts';
import type { Chord } from './writing.ts';

/**
 * The warning: someone of the family goes to a settlement and says what is coming.
 *
 * The harp's bass walks, a note to every step, and the drum walks with it. Over that the pipe speaks, and it
 * moves the way speech does: it takes a breath and begins off the beat, says a note twice, leaps where a word
 * is stressed. It says four sentences and no two begin alike. After each there is a silence where an answer
 * could be, and only the walking goes on. The music does not act out how people answer, and it mocks nobody.
 *
 * The household's voices stand behind the pipe in the middle of the piece and make it firmer, not grander. The
 * last sentence begins with the opening of the title theme, with D as its home, heard here once. It does not
 * end in triumph and it does not end at home: it comes to rest on the fifth note, and the walk continues.
 *
 *   road      bars 1-2     the walk alone
 *   first     bars 3-6     the pipe's first sentence, which ends as a question
 *   second    bars 7-10    more pressing, and it ends at home; the men's voices under it
 *   third     bars 11-14   the highest and firmest, with the women; it ends open
 *   fourth    bars 15-18   quieter, and it comes to rest away from home
 *   road on   bars 19-20   the walk alone again
 */
const WALK: Readonly<Partial<Record<Chord, string>>> = {
  Dm: 'D3:1 A2:1 D3:1 A2:1',
  OpenD: 'D3:1 A2:1 D3:1 A2:1',
  Bb: 'Bb2:1 F3:1 Bb2:1 F3:1',
  F: 'F2:1 C3:1 F2:1 C3:1',
  C: 'C3:1 G2:1 C3:1 G2:1',
  Gm: 'G2:1 D3:1 G2:1 D3:1',
  Am: 'A2:1 E3:1 A2:1 E3:1',
};

const STEPS = 'd.k.d.kk';
const FIRM_STEPS = 'D.k.d.kk';

interface Said {
  readonly chord: Chord;
  readonly pipe?: string;
  readonly men?: string;
  readonly women?: string;
  readonly bass?: string;
}

function sentence(section: string, level: Readonly<Partial<Record<PartId, number>>>, drum: string, bars: readonly Said[]): Bar[] {
  return bars.map((said) =>
    bar(section, {
      chord: said.chord,
      bass: said.bass ?? (WALK[said.chord] as string),
      shape: 'step',
      ...(said.pipe === undefined ? {} : { pipe: said.pipe }),
      ...(said.men === undefined ? {} : { men: [said.men] }),
      ...(said.women === undefined ? {} : { women: [said.women] }),
      drum,
      level,
    }),
  );
}

export const WARNING: Piece = {
  id: 'music.warning',
  tempo: 88,
  meter: 4,
  bars: [
    ...sentence('road', { harp: 0.6, drum: 0.44 }, STEPS, [{ chord: 'Dm' }, { chord: 'Dm' }]),
    ...sentence('first', { harp: 0.6, pipe: 0.6, drum: 0.44 }, STEPS, [
      { chord: 'Dm', pipe: '-:1 A4:.5 D5:.5 D5:1 F5:1' },
      { chord: 'Bb', pipe: 'F5:.5~ G5:.5~ F5:1 D5:1.5 -:.5' },
      { chord: 'F', pipe: 'C5:.5 F5:.5 F5:1 A5:1.5~ G5:.5' },
      { chord: 'C', pipe: 'G5:1~ E5:1 -:2' },
    ]),
    ...sentence('second', { harp: 0.62, pipe: 0.62, voices: 0.46, drum: 0.46 }, STEPS, [
      { chord: 'Dm', pipe: 'A5:1.5 A5:.5 F5:1~ D5:1', men: '[D3+A3]:4<' },
      { chord: 'Gm', pipe: 'G5:.5~ A5:.5~ Bb5:1.5 A5:.5 G5:.7 -:.3', men: '[G2+D3]:4' },
      { chord: 'Am', pipe: 'E5:1 A5:1~ G5:.5~ E5:.5 C5:1', men: '[A2+E3]:4' },
      { chord: 'Dm', pipe: 'D5:2.5 -:1.5', men: '[D3+A3]:4' },
    ]),
    ...sentence('third', { harp: 0.66, pipe: 0.7, voices: 0.6, drum: 0.54 }, FIRM_STEPS, [
      { chord: 'Bb', pipe: 'Bb4:.5~ D5:.5~ F5:1 Bb5:2', men: '[Bb2+F3]:4', women: '[D4+F4]:4<' },
      { chord: 'C', pipe: 'C6:2~ Bb5:.5~ G5:.5~ E5:.7 -:.3', men: '[C3+G3]:4', women: '[E4+G4]:4' },
      { chord: 'Dm', pipe: 'A5:1 A5:.5~ G5:.5 F5:1~ D5:1', men: '[D3+A3]:4', women: '[F4+A4]:4' },
      { chord: 'Am', pipe: 'E5:1~ C5:.5~ E5:1.5 -:1', men: '[A2+E3]:4', women: '[C4+E4]:3 -:1' },
    ]),
    ...sentence('fourth', { harp: 0.6, pipe: 0.56, voices: 0.42, drum: 0.44 }, STEPS, [
      // The opening of the title theme, with D as its home.
      { chord: 'Dm', pipe: 'D5:1.5~ F5:.5~ A5:2', men: '[D3+A3]:4' },
      { chord: 'Bb', pipe: 'G5:1 F5:.5~ E5:.5~ F5:1 -:1', men: '[Bb2+F3]:4' },
      { chord: 'Gm', pipe: '-:1 D5:1~ Bb4:1 C5:.5~ D5:.5', men: '[G2+D3]:4' },
      { chord: 'OpenD', pipe: 'A4:3 -:1', men: '[D3+A3]:3 -:1' },
    ]),
    ...sentence('road_on', { harp: 0.56, drum: 0.42 }, STEPS, [{ chord: 'OpenD' }, { chord: 'OpenD', bass: 'D3:1 A2:1 D3:1 C3:1' }]),
  ],
  tail: 4,
  seed: 4025,
};
