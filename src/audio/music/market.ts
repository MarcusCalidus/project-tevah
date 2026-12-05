import type { Bar, PartId, Piece } from './score.ts';
import { bar, figure } from './writing.ts';
import type { Chord } from './writing.ts';

/**
 * The market: stalls, pots and baskets, people buying and selling, and the smith at his work. Busy and quick,
 * with the drum in front. That people bought and sold in Noah's time is the game's assumption; the notes view
 * says so.
 *
 * Its home is C, the brightest of the homes the seven notes offer. The pipe plays a dance that keeps coming
 * back, with something else between its turns each time: a strain that calls out in long and short notes, and
 * one that starts off the beat and ends on a shout. The harp is strummed in the drum's grouping of 3 + 3 + 2,
 * and the men's voices mark the first and third beat as people do who work to a rhythm. When the dance comes
 * the second time, one of its bars is the opening of the title theme at twice the speed, heard here once.
 *
 *   vamp      bars 1-4     drum and harp set the pace
 *   dance     bars 5-8     the pipe's dance
 *   calling   bars 9-12    a strain in long and short notes; the men's voices
 *   dance on  bars 13-16   the dance again, with runs
 *   off beat  bars 17-20   everyone; the pipe comes in off the beat
 *   dance     bars 21-24   the dance as it was at first, and a run on the drum back to the start
 */
const BASS: Readonly<Partial<Record<Chord, string>>> = {
  C: 'C3:1.5 G2:1.5 C3:1',
  Bb: 'Bb2:1.5 F3:1.5 Bb2:1',
  F: 'F2:1.5 C3:1.5 F2:1',
  Gm: 'G2:1.5 D3:1.5 G2:1',
  Am: 'A2:1.5 E3:1.5 A2:1',
};
const STRUM: Readonly<Partial<Record<Chord, string>>> = { C: '[E4+G4+C5]', Bb: '[D4+F4+Bb4]', F: '[C4+F4+A4]', Gm: '[D4+G4+Bb4]', Am: '[E4+A4+C5]' };
const CHANT: Readonly<Partial<Record<Chord, string>>> = { C: '[C3+G3]', Bb: '[Bb2+F3]', F: '[C3+F3]', Gm: '[D3+G3]', Am: '[A2+E3]' };
const ABOVE: Readonly<Partial<Record<Chord, string>>> = { C: '[E4+G4]', Bb: '[D4+F4]', F: '[F4+A4]', Gm: '[D4+G4]', Am: '[E4+A4]' };

const strum = (chord: Chord): string => `*0.8 ${STRUM[chord]}:1.5 ${STRUM[chord]}:1.5 ${STRUM[chord]}:1`;
const chant = (chord: Chord): string => `${CHANT[chord]}:1 -:1 ${CHANT[chord]}:1 -:1`;

/** The drum's patterns, on sixteenths: plain, busy, with a turn at the end, and the run that leads back. */
const PLAIN = 'D.T...T.D...T...';
const BUSY = 'D.T.k.T.D.k.T.k.';
const TURN = 'D.T.k.T.D.kkTkTk';
const HEAVY = 'B.T.k.T.D.k.T.k.';
const RUN = 'D.T.kkT.D.DDTTkk';

/** The dance: it starts on the fifth, leaps to the top and comes down by the note that gives this home its colour. */
const DANCE = ['G5:.75 E5:.75 G5:.5 C6:1 Bb5:.5~ A5:.5', 'G5:.5 E5:.5 C5:.5 E5:.5 G5:1 -:1', 'F5:.75 D5:.75 F5:.5 Bb5:1 A5:.5~ G5:.5', 'E5:.5~ F5:.5~ G5:.5 E5:.5 C5:1.5 -:.5'] as const;
/** The dance with runs. Its second bar is the opening of the title theme at twice the speed. */
const DANCE_ON = ['G5:.75 E5:.75 G5:.5 C6:.5 Bb5:.5 A5:.5 G5:.5', 'C5:.75 E5:.75 G5:.5 A5:.5~ G5:.5 F5:.5 -:.5', 'F5:.75 D5:.75 F5:.5 Bb5:.5 A5:.5 G5:.5 F5:.5', 'G5:.5 E5:.5~ D5:.5 E5:.5 C5:1.5 -:.5'] as const;
/** A strain that calls out in long and short notes. */
const CALLING = ['A5:1.5 C6:.5 A5:1 F5:1', 'G5:1.5 E5:.5 G5:1 -:1', 'Bb5:.5~ A5:.5 G5:.5~ F5:.5 D5:.5 G5:.5 Bb5:1', 'A5:.5~ G5:.5 E5:.5 G5:.5 C5:1.5 -:.5'] as const;
/** A strain that comes in off the beat and ends on a shout. */
const OFF_BEAT = ['-:.5 E5:.5 A5:.5 E5:.5 C6:1 A5:1', 'A5:.75 F5:.75 A5:.5 C6:1.5 -:.5', '-:.5 D5:.5 G5:.5 Bb5:.5 A5:.5~ G5:.5 F5:.5~ D5:.5', 'E5:.5 G5:.5 C6:1.5 -:1.5'] as const;

type Levels = Readonly<Partial<Record<PartId, number>>>;

interface Played {
  readonly chord: Chord;
  readonly drum: string;
  readonly pipe?: string;
  /** The harp runs through the chord as well as strumming it. */
  readonly running?: boolean;
  readonly men?: boolean;
  readonly women?: boolean;
}

function strain(section: string, level: Levels, bars: readonly Played[]): Bar[] {
  return bars.map((played) =>
    bar(section, {
      chord: played.chord,
      bass: BASS[played.chord] as string,
      shape: strum(played.chord),
      ...(played.running ? { more: [figure(played.chord, 'rock', 0.55)] } : {}),
      ...(played.pipe === undefined ? {} : { pipe: played.pipe }),
      ...(played.men ? { men: [chant(played.chord)] } : {}),
      ...(played.women ? { women: [`${ABOVE[played.chord]}:4`] } : {}),
      drum: played.drum,
      level,
    }),
  );
}

export const MARKET: Piece = {
  id: 'music.market',
  tempo: 112,
  meter: 4,
  bars: [
    ...strain('vamp', { harp: 0.58, drum: 0.66 }, [
      { chord: 'C', drum: PLAIN },
      { chord: 'C', drum: PLAIN },
      { chord: 'Bb', drum: BUSY },
      { chord: 'C', drum: BUSY },
    ]),
    ...strain('dance', { harp: 0.58, pipe: 0.64, drum: 0.68 }, [
      { chord: 'C', drum: BUSY, pipe: DANCE[0] },
      { chord: 'C', drum: BUSY, pipe: DANCE[1] },
      { chord: 'Bb', drum: BUSY, pipe: DANCE[2] },
      { chord: 'C', drum: TURN, pipe: DANCE[3] },
    ]),
    ...strain('calling', { harp: 0.6, pipe: 0.68, voices: 0.5, drum: 0.72 }, [
      { chord: 'F', drum: BUSY, pipe: CALLING[0], men: true },
      { chord: 'C', drum: TURN, pipe: CALLING[1], men: true },
      { chord: 'Gm', drum: BUSY, pipe: CALLING[2], men: true },
      { chord: 'C', drum: TURN, pipe: CALLING[3], men: true },
    ]),
    ...strain('dance_on', { harp: 0.62, pipe: 0.68, drum: 0.74 }, [
      { chord: 'C', drum: BUSY, pipe: DANCE_ON[0], running: true },
      { chord: 'C', drum: BUSY, pipe: DANCE_ON[1], running: true },
      { chord: 'Bb', drum: BUSY, pipe: DANCE_ON[2], running: true },
      { chord: 'C', drum: TURN, pipe: DANCE_ON[3], running: true },
    ]),
    ...strain('off_beat', { harp: 0.64, pipe: 0.72, voices: 0.56, drum: 0.8 }, [
      { chord: 'Am', drum: HEAVY, pipe: OFF_BEAT[0], running: true, men: true, women: true },
      { chord: 'F', drum: BUSY, pipe: OFF_BEAT[1], running: true, men: true, women: true },
      { chord: 'Gm', drum: HEAVY, pipe: OFF_BEAT[2], running: true, men: true, women: true },
      { chord: 'C', drum: TURN, pipe: OFF_BEAT[3], running: true, men: true, women: true },
    ]),
    ...strain('dance', { harp: 0.62, pipe: 0.7, voices: 0.5, drum: 0.74 }, [
      { chord: 'C', drum: BUSY, pipe: DANCE[0], men: true },
      { chord: 'C', drum: BUSY, pipe: DANCE[1], men: true },
      { chord: 'Bb', drum: BUSY, pipe: DANCE[2], men: true },
      { chord: 'C', drum: RUN, pipe: DANCE[3] },
    ]),
  ],
  tail: 3.5,
  seed: 4026,
};
