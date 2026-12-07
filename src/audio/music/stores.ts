import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';
import type { Chord, Written } from './writing.ts';

/**
 * The stores: the last phase of the build in the game, when the stores are brought in. A piece to plan and work
 * to, a little over two and a half minutes, played once.
 *
 * Its home is G, the home of the main theme: the last of the play pieces comes back to where the score began.
 * What marks it is the round. The harp's bass climbs the same four steps again and again, G, Bb, C, D, and on
 * that ground lie three lines of four bars each that fit one another. The pipe begins with the first; when it
 * goes on to the second, the horns take up the first an octave lower; then the women take it, and the horns
 * the second: many hands, one after another, with the same load. Nobody plays a line the pipe has not played.
 *
 *   ground   bars 1-4     the harp alone: the four steps; the hand drum from the third bar
 *   round    bars 5-20    the pipe, then the horns after it, then the women; then the strings, and the pipe rests
 *   b        bars 21-28   off the ground, quiet: a line of the strings; the main theme passes by
 *   round2   bars 29-44   everyone: the first line by pipe and strings together, the round again, and a fourth
 *                         line of the pipe above it
 *   close    bars 45-56   the women sing the first line alone, the harp says it once more, and it rests on G
 */
/** The ground: its four steps. `walks` is the bass when everyone plays, `root` what the men hum, `held` what the strings hold. */
const STEPS: readonly { readonly chord: Chord; readonly bass: string; readonly walks: string; readonly root: string; readonly held: string }[] = [
  { chord: 'Gm', bass: 'G2:3 A2:1', walks: 'G2:1 D3:1 G2:1 A2:1', root: 'G2', held: '[Bb3+D4]' },
  { chord: 'Bb', bass: 'Bb2:4', walks: 'Bb2:1 F3:1 Bb2:1 F3:1', root: 'Bb2', held: '[D4+F4]' },
  { chord: 'C', bass: 'C3:4', walks: 'C3:1 G3:1 C3:1 G3:1', root: 'C3', held: '[E4+G4]' },
  { chord: 'Dm', bass: 'D3:2 A2:2', walks: 'D3:1 A2:1 D3:1 A2:1', root: 'D3', held: '[F4+A4]' },
];

/** The three lines of the round, as the pipe plays them: four bars each, a bar to each step of the ground. */
const FIRST = ['D5:1.5~ C5:.5 Bb4:1 D5:1', 'F5:2 D5:1.5 -:.5', 'E5:1.5~ D5:.5 C5:1 E5:1', 'D5:3 -:1'] as const;
const SECOND = ['G5:2 Bb5:1~ A5:1', 'Bb5:2 G5:1 F5:.6 -:.4', 'G5:2 E5:1~ G5:1', 'F5:1 A5:1 D5:1 F5:.6 -:.4'] as const;
const THIRD = ['Bb5:3 A5:.5~ G5:.5', 'D5:1 Bb5:2.5 -:.5', 'C5:1 D5:.5~ E5:.5 G5:2~', 'A5:2 F5:1 D5:.6 -:.4'] as const;
/** The pipe's fourth line, which nobody takes up: it is played once, over the others. */
const FOURTH = ['D5:1 G5:1 Bb5:1~ A5:1', 'Bb5:1 C6:1 Bb5:1~ F5:.6 -:.4', 'G5:1~ A5:1 C6:2~', 'A5:2 G5:.5~ F5:.5 A5:.6 -:.4'] as const;

/** A line of the pipe for another to take up: an octave lower, and without the pipe's slurs. */
const lower = (line: string): string => line.replace(/~/g, '').replace(/([A-G]b?)(\d)/g, (_all, note: string, octave: string) => `${note}${Number(octave) - 1}`);

const TAP = '....t...';
const CARRY = 'd..kt...';
const CARRY_ON = 'd..kt.k.';
const LIFT = 'B..kt.k.';
const LIFT_ON = 'd.k.t.kk';

const GROUND: readonly Bar[] = [
  bar('ground', { chord: 'Gm', bass: 'G2:3 A2:1', shape: 'rock', level: { harp: 0.6 } }),
  bar('ground', { chord: 'Bb', bass: 'Bb2:4', shape: 'rock', level: { harp: 0.6 } }),
  bar('ground', { chord: 'C', bass: 'C3:4', shape: 'rock', drum: TAP, level: { harp: 0.6, drum: 0.3 } }),
  bar('ground', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rise', drum: 'd...t.k.', level: { harp: 0.6, drum: 0.32 } }),
];

/** Four bars of the round on the ground: who has which line. */
const turn = (section: string, lines: { readonly pipe?: readonly string[]; readonly horns?: readonly string[]; readonly women?: readonly string[]; readonly strings?: readonly string[] }, level: Written['level']): Bar[] =>
  STEPS.map((step, index) =>
    bar(section, {
      chord: step.chord,
      bass: step.bass,
      shape: 'rock',
      ...(lines.pipe ? { pipe: lines.pipe[index] as string } : {}),
      ...(lines.horns ? { horns: [lower(lines.horns[index] as string)] } : {}),
      ...(lines.women ? { women: [lower(lines.women[index] as string)] } : {}),
      ...(lines.strings ? { strings: [lower(lines.strings[index] as string)] } : {}),
      drum: index === 3 ? CARRY_ON : CARRY,
      level,
    }),
  );

const ROUND: readonly Bar[] = [
  ...turn('round', { pipe: FIRST }, { harp: 0.54, pipe: 0.64, drum: 0.32 }),
  ...turn('round', { pipe: SECOND, horns: FIRST }, { harp: 0.54, pipe: 0.64, horns: 0.52, drum: 0.34 }),
  ...turn('round', { pipe: THIRD, horns: SECOND, women: FIRST }, { harp: 0.54, pipe: 0.64, horns: 0.5, voices: 0.6, drum: 0.34 }),
  ...turn('round', { horns: THIRD, women: SECOND, strings: FIRST }, { harp: 0.54, horns: 0.5, voices: 0.6, strings: 0.54, drum: 0.34 }),
];

const B: readonly Bar[] = [
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', strings: ['[Bb2+F3]:4', 'D5:2 F5:1 D5:1'], women: ['F4:4'], level: { harp: 0.5, strings: 0.46, voices: 0.38 } }),
  bar('b', { chord: 'F', bass: 'F2:2 C3:2', shape: 'rock', strings: ['[F2+C3]:4', 'C5:2 A4:1 C5:1'], women: ['A4:4'], level: { harp: 0.5, strings: 0.46, voices: 0.38 } }),
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', strings: ['[G2+D3]:4', 'Bb4:2 D5:1 Bb4:1'], women: ['G4:4'], level: { harp: 0.5, strings: 0.46, voices: 0.38 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rock', strings: ['[D3+A3]:4', 'A4:3 -:1'], women: ['F4:3 -:1'], level: { harp: 0.5, strings: 0.46, voices: 0.38 } }),
  // The main theme's opening, passing by.
  bar('b', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G4:1.5~ Bb4:.5~ D5:1 Bb4:1', strings: ['[G2+D3]:4'], women: ['D4:4'], level: { harp: 0.52, pipe: 0.62, strings: 0.4, voices: 0.4 } }),
  bar('b', { chord: 'C', bass: 'C3:2 G2:2', shape: 'rock', pipe: 'C5:2 E5:1~ G5:.6 -:.4', strings: ['[C3+G3]:4'], women: ['E4:4'], level: { harp: 0.52, pipe: 0.62, strings: 0.4, voices: 0.4 } }),
  bar('b', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'F5:1~ D5:1 F5:1 Bb5:1~', strings: ['[Bb2+F3]:4<'], women: ['F4:4'], drum: TAP, level: { harp: 0.54, pipe: 0.64, strings: 0.42, voices: 0.4, drum: 0.3 } }),
  bar('b', { chord: 'Dm', bass: 'D3:2 A2:2', shape: 'rise', pipe: 'A5:2~ F5:1.5 -:.5', strings: ['[D3+A3]:4<'], women: ['F4:3 -:1'], drum: 'd...t.kk', level: { harp: 0.56, pipe: 0.64, strings: 0.44, voices: 0.4, drum: 0.34 } }),
];

/** Four bars of the round with everyone: the bass walks, the men hum the steps, the big drum marks each first step. */
const all = (lines: { readonly pipe: readonly string[]; readonly horns?: readonly string[]; readonly women?: readonly string[]; readonly strings?: readonly string[] }, level: Written['level']): Bar[] =>
  STEPS.map((step, index) =>
    bar('round2', {
      chord: step.chord,
      bass: step.walks,
      shape: 'wave',
      pipe: lines.pipe[index] as string,
      ...(lines.horns ? { horns: [lower(lines.horns[index] as string)] } : {}),
      men: [`${step.root}:4`],
      ...(lines.women ? { women: [lower(lines.women[index] as string)] } : {}),
      strings: lines.strings ? [lower(lines.strings[index] as string)] : [`*0.85 ${step.held}:4`],
      drum: index === 0 ? LIFT : index === 3 ? LIFT_ON : CARRY_ON,
      level,
    }),
  );

const ROUND2: readonly Bar[] = [
  ...all({ pipe: FIRST, strings: FIRST }, { harp: 0.6, pipe: 0.7, strings: 0.5, voices: 0.42, drum: 0.38 }),
  ...all({ pipe: SECOND, horns: FIRST }, { harp: 0.62, pipe: 0.72, horns: 0.54, strings: 0.44, voices: 0.44, drum: 0.4 }),
  ...all({ pipe: THIRD, horns: SECOND, women: FIRST }, { harp: 0.62, pipe: 0.74, horns: 0.54, strings: 0.46, voices: 0.58, drum: 0.4 }),
  ...all({ pipe: FOURTH, horns: THIRD, women: SECOND, strings: FIRST }, { harp: 0.64, pipe: 0.76, horns: 0.54, strings: 0.5, voices: 0.58, drum: 0.42 }),
];

const CLOSE: readonly Bar[] = [
  ...STEPS.map((step, index) =>
    bar('close', { chord: step.chord, bass: step.bass, shape: 'rock', women: [lower(FIRST[index] as string)], ...(index < 2 ? { drum: TAP } : {}), level: { harp: 0.5, voices: 0.58, drum: 0.28 } }),
  ),
  ...STEPS.map((step, index) =>
    bar('close', { chord: step.chord, bass: step.bass, shape: 'rock', more: [`*1.25 ${(FIRST[index] as string).replace(/~/g, '')}`], level: { harp: 0.52 } }),
  ),
  bar('close', { chord: 'Gm', bass: 'G2:4', shape: 'walk', strings: ['*0.8 [G4+D5]:4'], level: { harp: 0.52, strings: 0.3 } }),
  bar('close', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'walk', strings: ['*0.8 [G4+D5]:3 -:1'], level: { harp: 0.52, strings: 0.3 } }),
  bar('close', { chord: 'Gm', bass: 'G2:4', shape: 'walk', level: { harp: 0.5 }, pace: 0.92 }),
  bar('close', { chord: 'Gm', bass: '[G2+D3+G3]:4', shape: '-:1 [Bb3+D4+G4]:3', level: { harp: 0.54 }, pace: 0.8 }),
];

export const STORES: Piece = { id: 'music.stores', tempo: 88, meter: 4, bars: [...GROUND, ...ROUND, ...B, ...ROUND2, ...CLOSE], tail: 5, seed: 4153 };
