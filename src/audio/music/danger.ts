import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * Danger: violence is near, and the family stays away from it. The piece is uneasy, and it is quiet: tension
 * here is never a held drone, and it is no louder than the rest of the music (CONTRIBUTING section 4). So nothing
 * in it is held for long. Everything moves, in small steps, and stops short.
 *
 * Its home is A, which puts Bb a half step above home: the low strings keep falling from that Bb back to A.
 * The pipe has no tune here, only scraps, and no two are alike: a waver of a half step, a cry that falls, the
 * same note begun twice, a quick run that stops on the wrong note, a rush upward that is cut off. Once, where
 * the piece is at its tightest, it begins the opening of the title theme and does not finish it. The men move
 * in bare fifths, two to a bar, and never sing the same fifth twice running: across a bar line too, a fifth begun
 * again at once would be a fifth held. The drum is two soft strokes close together and a long wait.
 *
 *   watch  bars 1-4     harp and drum; the pipe comes in late, twice
 *   near   bars 5-8     the men; the pipe hesitates; then a bar in which nobody plays
 *   close  bars 9-12    the bass climbs step by step, the drum hurries, and it breaks off
 *   still  bars 13-16   as at the start: it is not over, it has only moved on
 */
const PULSE = 'D..d....D..d....';
const HOME = 'A2:1.5 A2:1.5 Bb2:1';
/** The harp's middle voice at home, with the half step at its end. */
const DROPS = '*0.8 -:.5 E4:.5 A4:.5 -:.5 E4:.5 A4:.5 -:.5 F4:.5';
const DROPS_ON = '*0.8 -:.5 E4:.5 A4:.5 -:.5 E4:.5 C5:.5 -:.5 Bb4:.5';

const WATCH: readonly Bar[] = [
  bar('watch', { chord: 'Am', bass: HOME, shape: DROPS, drum: PULSE, level: { harp: 0.46, drum: 0.46 } }),
  bar('watch', { chord: 'Am', bass: HOME, shape: DROPS_ON, drum: PULSE, level: { harp: 0.46, drum: 0.46 } }),
  bar('watch', { chord: 'Am', bass: HOME, shape: DROPS, pipe: '-:2 E5:.5~ F5:.5~ E5:1', drum: PULSE, level: { harp: 0.46, pipe: 0.5, drum: 0.46 } }),
  bar('watch', { chord: 'Am', bass: HOME, shape: DROPS_ON, pipe: '-:1 A5:1.5~ G5:.5 E5:.5 -:.5', drum: PULSE, level: { harp: 0.46, pipe: 0.5, drum: 0.46 } }),
];

const NEAR: readonly Bar[] = [
  bar('near', { chord: 'Dm', bass: 'D3:1.5 D3:1.5 E3:1', shape: '*0.8 -:.5 A4:.5 D5:.5 -:.5 A4:.5 D5:.5 -:.5 Bb4:.5', pipe: 'D5:.5 -:.5 D5:.5 -:.5 F5:1~ E5:.5 -:.5', men: ['[D3+A3]:2 [C3+G3]:2'], drum: PULSE, level: { harp: 0.5, pipe: 0.54, voices: 0.52, drum: 0.5 } }),
  bar('near', { chord: 'Dm', bass: 'D3:1.5 D3:1.5 C3:1', shape: '*0.8 -:.5 A4:.5 D5:.5 -:.5 A4:.5 C5:.5 -:.5 A4:.5', pipe: '-:2 Bb5:.5~ A5:1 -:.5', men: ['[Bb2+F3]:2 [C3+G3]:2'], drum: PULSE, level: { harp: 0.5, pipe: 0.54, voices: 0.52, drum: 0.5 } }),
  // Over Bb the pipe stops on E: the two do not agree, and nothing settles it.
  bar('near', { chord: 'Bb', bass: 'Bb2:1.5 Bb2:1.5 C3:1', shape: '*0.8 -:.5 F4:.5 Bb4:.5 -:.5 F4:.5 D5:.5 -:.5 Bb4:.5', pipe: 'F5:.25~ E5:.25~ D5:.5 E5:1 -:2', men: ['[Bb2+F3]:2 [C3+G3]:2'], drum: PULSE, level: { harp: 0.5, pipe: 0.54, voices: 0.52, drum: 0.5 } }),
  bar('near', { chord: 'Am', bass: HOME, shape: DROPS, men: ['[A2+E3]:2 [Bb2+F3]:2'], drum: PULSE, level: { harp: 0.48, voices: 0.5, drum: 0.48 } }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'F', bass: 'F2:1.5 F2:1.5 G2:1', shape: '*0.8 -:.5 C4:.5 F4:.5 -:.5 C4:.5 A4:.5 -:.5 F4:.5', pipe: '-:.5 C5:.5~ F5:.5~ A5:.5 -:2', men: ['[F2+C3]:2 [G2+D3]:2'], drum: 'D..d....D..d..k.', level: { harp: 0.54, pipe: 0.58, voices: 0.58, drum: 0.54 } }),
  bar('close', { chord: 'Gm', bass: 'G2:1.5 G2:1.5 A2:1', shape: '*0.8 -:.5 D4:.5 G4:.5 -:.5 D4:.5 Bb4:.5 -:.5 G4:.5', pipe: '-:.5 D5:.5~ G5:.5~ Bb5:.5 A5:1 -:1', men: ['[Bb2+F3]:2 [A2+E3]:2'], drum: 'D..d..k.D..d.k.k', level: { harp: 0.56, pipe: 0.6, voices: 0.6, drum: 0.56 } }),
  bar('close', { chord: 'Am', bass: HOME, shape: '*0.8 -:.5 E4:.5 A4:.5 -:.5 E4:.5 C5:.5 -:.5 A4:.5', pipe: 'A4:1.5~ C5:.5~ E5:1 -:1', men: ['[C3+G3]:2 [Bb2+F3]:2'], women: ['E4:2 D4:2'], drum: 'D..d.k.kD..dkk.k', level: { harp: 0.58, pipe: 0.62, voices: 0.62, drum: 0.6 } }),
  bar('close', { chord: 'Bb', bass: 'Bb2:1.5 Bb2:1.5 A2:1', shape: '*0.8 -:.5 F4:.5 Bb4:.5 -:.5 F4:.5 D5:.5 -:.5 E5:.5', pipe: 'Bb5:1.5~ A5:.5 F5:.5~ E5:1 -:.5', men: ['[G2+D3]:2 [A2+E3]:2'], women: ['F4:2 E4:2'], drum: 'D..dk.kkD.......', level: { harp: 0.58, pipe: 0.62, voices: 0.62, drum: 0.6 } }),
];

const STILL: readonly Bar[] = [
  bar('still', { chord: 'Am', bass: HOME, shape: DROPS, men: ['[C3+G3]:2 [Bb2+F3]:2'], drum: PULSE, level: { harp: 0.46, voices: 0.46, drum: 0.46 } }),
  bar('still', { chord: 'Am', bass: HOME, shape: DROPS_ON, pipe: '-:2 E5:.5~ F5:.5~ E5:1', men: ['[A2+E3]:2 [G2+D3]:2'], drum: PULSE, level: { harp: 0.46, pipe: 0.48, voices: 0.46, drum: 0.46 } }),
  bar('still', { chord: 'Am', bass: HOME, shape: DROPS, drum: PULSE, level: { harp: 0.44, drum: 0.44 } }),
  bar('still', { chord: 'Am', bass: HOME, shape: '*0.8 -:.5 E4:.5 A4:.5 -:2.5', drum: 'D..d............', level: { harp: 0.44, drum: 0.44 } }),
];

export const DANGER: Piece = {
  id: 'music.danger',
  tempo: 76,
  meter: 4,
  bars: [...WATCH, ...NEAR, ...CLOSE, ...STILL],
  tail: 4,
  seed: 4024,
};
