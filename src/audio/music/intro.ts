import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * The music of the game's intro: a little under two minutes for the whole orchestra, played once.
 *
 * It is the one piece with strings and horns beside the harp, the pipe, the voices and the drums. None of these
 * but harp and pipe is recorded in docs/history-notes.md: they are the game's own choice, and the notes view has
 * to say so once the music is in the game.
 *
 * The intro's scenes are not made yet. The sections follow the game's opening text (`event.commission.intro`) in
 * the order it tells things, and each has its own pace, so that a section can be made longer or shorter when the
 * scenes exist.
 *
 *   dark       bars 1-6     low strings, home on A as in the danger piece; quiet, and never a held note alone:
 *                           the bass and the inner voices keep moving (CONTRIBUTING section 4)
 *   household  bars 7-12    home on G: the harp alone, then the pipe with the first two bars of the main theme
 *                           and an answer of its own, over warm strings
 *   still      bars 13-15   the harp alone. This is where the instruction panel is read. Nothing swells, no
 *                           voice and no horn is heard here, so that nothing in the music can be taken for a
 *                           voice from above (CONTRIBUTING section 3, decision 73)
 *   build      bars 16-23   the middle strings start a driven figure on 3 + 3 + 2, and every two bars
 *                           something is added: the bass and a horn call, the men and the harp, the women, the
 *                           high strings and the big drum
 *   theme      bars 24-31   the main theme: the horns play its first half, then everyone its second half
 *   close      bars 32-35   two broad bars down to the last chord; then the harp alone says the theme's first
 *                           three notes once more, and leaves them open
 */

/** The middle strings' driven figure: two notes of the chord in eighths, bowed firmly on 3 + 3 + 2. Two ways round. */
const drive = (low: string, high: string, turned = false): string =>
  turned
    ? `*0.8 ${low}:.5! ${low}:.5 ${high}:.5 ${low}:.5! ${low}:.5 ${high}:.5 ${low}:.5! ${high}:.5`
    : `*0.8 ${low}:.5! ${high}:.5 ${low}:.5 ${low}:.5! ${high}:.5 ${low}:.5 ${low}:.5! ${high}:.5`;

const SLOW = 0.9;

const DARK: readonly Bar[] = [
  bar('dark', { chord: 'Am', bass: 'A2:4', shape: '-:4', strings: ['[A2+A3]:3 [Bb2+Bb3]:1'], drum: 'D..d....', level: { harp: 0.54, strings: 0.54, drum: 0.34 }, pace: SLOW }),
  bar('dark', { chord: 'Am', bass: '-:4', shape: '-:4', strings: ['[A2+A3]:3 [G2+G3]:1', '*0.85 [C4+E4]:3 [Bb3+D4]:1'], drum: 'D..d....', level: { strings: 0.56, drum: 0.34 }, pace: SLOW }),
  bar('dark', { chord: 'F', bass: 'F2:4', shape: '-:4', strings: ['[F2+F3]:3 [G2+G3]:1', '*0.85 [A3+C4]:3 [Bb3+D4]:1', '-:1 A4:1.5 C5:.5 Bb4:1'], drum: 'D..d....', level: { harp: 0.54, strings: 0.58, drum: 0.34 }, pace: SLOW }),
  bar('dark', { chord: 'Am', bass: '-:4', shape: '-:4', strings: ['[A2+A3]:3 -:1', '*0.85 [C4+E4]:3 -:1', 'A4:1.5 G4:.5 E4:1 -:1'], drum: 'D..d....', level: { strings: 0.58, drum: 0.34 }, pace: SLOW }),
  bar('dark', { chord: 'Dm', bass: 'D3:4', shape: '-:4', strings: ['D3:3 C3:1', '*0.85 [D4+F4]:3 [C4+E4]:1', 'D5:1 F5:1.5 E5:.5 C5:1'], horns: ['[D3+A3]:3 [C3+G3]:1'], drum: 'B..d....', level: { harp: 0.56, strings: 0.62, horns: 0.46, drum: 0.4 }, pace: SLOW }),
  bar('dark', { chord: 'Bb', bass: '-:4', shape: '-:4', strings: ['[Bb2+Bb3]:2 [A2+A3]:1.5 -:.5', '*0.85 [D4+F4]:2 E4:1.5 -:.5', 'D5:1.5 C5:.5 A4:1.5 -:.5'], horns: ['[Bb2+F3]:2 [A2+E3]:1.5 -:.5'], drum: 'D.......', level: { strings: 0.56, horns: 0.42, drum: 0.32 }, pace: SLOW }),
];

const WARM = 0.95;

const HOUSEHOLD: readonly Bar[] = [
  bar('household', { chord: 'Gm', bass: 'G2:4', shape: 'walk', level: { harp: 0.56 }, pace: WARM }),
  bar('household', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'rock', pipe: 'G4:1.5~ Bb4:.5~ D5:2', strings: ['[G3+Bb3+D4]:4<'], level: { harp: 0.5, pipe: 0.58, strings: 0.36 }, pace: WARM }),
  bar('household', { chord: 'C', bass: 'G2:2 E3:2', shape: 'rock', pipe: 'E5:1 D5:.5~ C5:.5~ D5:1.5 -:.5', strings: ['[G3+C4+E4]:4'], level: { harp: 0.5, pipe: 0.6, strings: 0.38 }, pace: WARM }),
  bar('household', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'rock', pipe: 'Bb4:.5~ D5:.5~ F5:1.5 D5:.5~ C5:.6 -:.4', strings: ['[F3+Bb3+D4]:4'], horns: ['F3:4<'], level: { harp: 0.52, pipe: 0.62, strings: 0.4, horns: 0.36 }, pace: WARM }),
  bar('household', { chord: 'Dm', bass: 'D3:2 A3:2', shape: 'rock', pipe: 'D5:1~ F5:1~ A5:1 G5:.5~ F5:.5', strings: ['[F3+A3+D4]:4'], horns: ['[D3+A3]:4'], level: { harp: 0.54, pipe: 0.64, strings: 0.42, horns: 0.38 }, pace: WARM }),
  bar('household', { chord: 'Open', bass: 'G2:2 D3:2', shape: 'walk', pipe: 'G5:1.5~ D5:2 -:.5', strings: ['[G3+D4]:3 -:1'], horns: ['[G3+D4]:3 -:1'], level: { harp: 0.52, pipe: 0.58, strings: 0.36, horns: 0.34 }, pace: WARM }),
];

const HUSHED = 0.85;

const STILL: readonly Bar[] = [
  bar('still', { chord: 'Open', bass: '[G2+D3+G3+D4]:4', shape: '-:2 D5:1 G5:1', level: { harp: 0.64 }, pace: HUSHED }),
  bar('still', { chord: 'F', bass: '[F2+C3+F3+A3]:4', shape: '-:2 C5:1 F5:1', level: { harp: 0.62 }, pace: HUSHED }),
  bar('still', { chord: 'Dm', bass: '[D3+A3+D4+F4]:4', shape: '-:1 A4:1 D5:2', level: { harp: 0.62 }, pace: HUSHED }),
];

const DRIVEN = 1.02;

const BUILD: readonly Bar[] = [
  bar('build', { chord: 'Gm', bass: 'G2:4', shape: '-:4', strings: [drive('G3', 'D4')], drum: 't..t..t.', level: { harp: 0.54, strings: 0.6, drum: 0.34 }, pace: DRIVEN }),
  bar('build', { chord: 'Gm', bass: 'G2:2 D3:2', shape: 'walk', strings: [drive('G3', 'D4', true)], drum: 't..t..tk', level: { harp: 0.56, strings: 0.62, drum: 0.38 }, pace: DRIVEN }),
  bar('build', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: 'walk', strings: [drive('Bb3', 'F4'), 'Bb2:4'], horns: ['F3:1.5 Bb3:.5 D4:2'], drum: 'D..t..t.', level: { harp: 0.56, strings: 0.62, horns: 0.56, drum: 0.44 }, pace: DRIVEN }),
  bar('build', { chord: 'C', bass: 'C3:2 G3:2', shape: 'walk', strings: [drive('C4', 'G4', true), 'C3:4'], horns: ['E4:1.5 D4:.5 C4:2'], drum: 'D..t..tk', level: { harp: 0.58, strings: 0.64, horns: 0.58, drum: 0.46 }, pace: DRIVEN }),
  bar('build', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', strings: [drive('G3', 'D4'), 'G2:2 D3:2', '*0.8 -:2 D5:2<'], horns: ['[G3+D4]:4'], men: ['[G2+D3]:4<'], drum: 'D.kt..tk', level: { harp: 0.6, strings: 0.64, horns: 0.5, voices: 0.46, drum: 0.5 }, pace: DRIVEN }),
  bar('build', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', strings: [drive('Bb3', 'F4', true), 'Bb2:2 F3:2', 'F5:3 D5:1'], horns: ['[Bb3+D4]:4'], men: ['[Bb2+F3]:4'], women: ['D4:4<'], drum: 'D.k.t.D.k.t.D.tk', level: { harp: 0.6, strings: 0.66, horns: 0.52, voices: 0.5, drum: 0.56 }, pace: DRIVEN }),
  bar('build', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', pipe: '-:2 C5:.5~ E5:.5~ G5:1', strings: [drive('C4', 'G4'), 'C3:2 G3:2', 'E5:2 G5:2'], horns: ['[C4+E4]:4'], men: ['[C3+G3]:4'], women: ['[E4+G4]:4'], drum: 'B.k.t.D.k.t.D.tk', level: { harp: 0.64, pipe: 0.7, strings: 0.7, horns: 0.56, voices: 0.58, drum: 0.64 }, pace: DRIVEN }),
  bar('build', {
    chord: 'Dm',
    bass: 'D3:1.5 A3:1.5 D3:1',
    shape: 'wave',
    // A sweep up the harp, a swell of everyone who holds a note and a roll on the drum lead into the theme.
    more: ['-:2 A3:.125 Bb3:.125 C4:.125 D4:.125 E4:.125 F4:.125 G4:.125 A4:.125 Bb4:.125 C5:.125 D5:.125 E5:.125 F5:.125 G5:.125 A5:.125 Bb5:.125'],
    pipe: 'D5:.5~ F5:.5~ A5:2 -:1',
    strings: [drive('D4', 'A4', true), 'D3:2 A2:2', 'A5:2 F5:1 A5:1'],
    horns: ['[A3+D4]:4<'],
    men: ['[D3+A3]:4<'],
    women: ['[F4+A4+D5]:4<'],
    drum: 'B.k.t.k.kkddDDDD',
    level: { harp: 0.68, pipe: 0.74, strings: 0.74, horns: 0.64, voices: 0.7, drum: 0.74 },
    pace: DRIVEN,
  }),
];

const DRIVE = 'B.k.t.D.k.t.D.tk';
const DRIVE_ON = 'B.k.t.D.k.tkD.tk';
const HORNS_LEAD = { harp: 0.66, strings: 0.64, horns: 0.92, voices: 0.64, drum: 0.74 } as const;
const EVERYONE = { harp: 0.66, pipe: 0.86, strings: 0.8, horns: 0.68, voices: 0.76, drum: 0.72 } as const;

const THEME: readonly Bar[] = [
  // The horns have the theme, an octave under where the pipe plays it in the title theme.
  bar('theme', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+Bb4+D5+G5]:4'], strings: [drive('G3', 'D4'), 'G2:1.5 D3:1.5 G2:1', '*0.7 [Bb4+D5]:2 [D5+G5]:2'], horns: ['G3:1.5! Bb3:.5 D4:2'], men: ['[G2+D3]:4'], women: ['[D4+G4]:4'], drum: DRIVE, level: HORNS_LEAD }),
  bar('theme', { chord: 'C', bass: 'G2:1.5 C3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+C5+E5+G5]:4'], strings: [drive('G3', 'C4', true), 'C3:1.5 G3:1.5 C3:1', '*0.7 [C5+E5]:2 [E5+G5]:2'], horns: ['E4:1 D4:.5 C4:.5 D4:1.5 -:.5'], men: ['[C3+G3]:4'], women: ['[E4+G4]:4'], drum: DRIVE_ON, level: HORNS_LEAD }),
  bar('theme', { chord: 'Gm', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+Bb4+D5+G5]:4'], strings: [drive('G3', 'D4'), 'G2:1.5 D3:1.5 G2:1', '*0.7 [D5+G5]:2 [Bb4+D5]:2'], horns: ['G4:1.5! F4:.5 D4:1 Bb3:1'], men: ['[G2+D3]:4'], women: ['[D4+G4]:4'], drum: DRIVE, level: HORNS_LEAD }),
  bar('theme', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', more: ['*0.8 [F4+A4+C5+F5]:4'], strings: [drive('F3', 'C4', true), 'F2:1.5 C3:1.5 F2:1', '*0.7 [A4+C5]:2 [C5+F5]:2'], horns: ['C4:1 A3:1 C4:1.5 -:.5'], men: ['[F2+C3]:4'], women: ['[C4+F4]:4'], drum: DRIVE_ON, level: HORNS_LEAD }),
  // Everyone: the high strings, the pipe and the women have the theme, and the horns climb under it.
  bar('theme', { chord: 'Bb', bass: 'Bb2:1.5 F3:1.5 Bb2:1', shape: 'wave', more: ['*0.8 [F4+Bb4+D5+F5]:4'], pipe: 'D5:1~ F5:1~ Bb5:2', strings: [drive('F3', 'Bb3'), 'Bb2:1.5 F3:1.5 Bb2:1', 'D5:1 F5:1 Bb5:2'], horns: ['[Bb3+D4]:2 [D4+F4]:2'], men: ['[Bb2+F3]:4'], women: ['D4:1 F4:1 Bb4:2'], drum: DRIVE, level: EVERYONE }),
  bar('theme', { chord: 'C', bass: 'C3:1.5 G3:1.5 C3:1', shape: 'wave', more: ['*0.8 [G4+C5+E5+G5]:4'], pipe: 'A5:1.5~ G5:.5 E5:1~ G5:.7 -:.3', strings: [drive('G3', 'C4', true), 'C3:1.5 G3:1.5 C3:1', 'A5:1.5 G5:.5 E5:1 G5:1'], horns: ['[C4+E4]:2 [E4+G4]:2'], men: ['[C3+G3]:4'], women: ['A4:1.5 G4:.5 E4:1 G4:.7 -:.3'], drum: DRIVE_ON, level: EVERYONE }),
  bar('theme', { chord: 'F', bass: 'F2:1.5 C3:1.5 F2:1', shape: 'wave', more: ['*0.8 [F4+A4+C5+F5]:4'], pipe: 'A5:1.5~ G5:.5 F5:1~ A5:1', strings: [drive('F3', 'C4'), 'F2:1.5 C3:1.5 F2:1', 'A5:1.5 G5:.5 F5:1 A5:1'], horns: ['[C4+F4]:2 [F4+A4]:2'], men: ['[F2+C3]:4'], women: ['A4:1.5 G4:.5 F4:1 A4:1'], drum: DRIVE, level: EVERYONE }),
  bar('theme', { chord: 'Open', bass: 'G2:1.5 D3:1.5 G2:1', shape: 'wave', more: ['*0.8 [G4+D5+G5+D6]:4'], pipe: 'G5:3.5 -:.5', strings: [drive('G3', 'D4', true), 'G2:1.5 D3:1.5 G2:1', '[D5+G5]:3.5 -:.5'], horns: ['[D4+G4]:3.5< -:.5'], men: ['[G2+D3+G3]:3.5 -:.5'], women: ['[G4+D5]:3.5 -:.5'], drum: 'B.k.t.D.k.t.DkDD', level: EVERYONE }),
];

const CLOSE: readonly Bar[] = [
  bar('close', { chord: 'Bb', bass: 'Bb2:2 F3:2', shape: '*0.9 [F4+Bb4+D5+F5]:2 [Bb4+D5+F5+Bb5]:2', pipe: 'Bb5:2~ A5:1 F5:1', strings: ['*0.8 [Bb2+Bb3]:4', '*0.7 [F3+D4]:4', 'Bb5:2 A5:1 F5:1'], horns: ['[D4+F4]:4'], men: ['[Bb2+F3]:4'], women: ['[D4+F4+Bb4]:4'], drum: 'B.....t.D.....t.', level: { harp: 0.68, pipe: 0.86, strings: 0.8, horns: 0.66, voices: 0.76, drum: 0.74 }, pace: 0.94 }),
  bar('close', { chord: 'C', bass: 'C3:2 G3:2', shape: '*0.9 [G4+C5+E5+G5]:2 [C5+E5+G5+C6]:2', pipe: 'G5:2~ E5:1.6 -:.4', strings: ['*0.8 [C3+C4]:4<', '*0.7 [G3+E4]:4<', 'G5:2 E5:2'], horns: ['[E4+G4]:4<'], men: ['[C3+G3]:4<'], women: ['[E4+G4+C5]:4<'], drum: 'B...D...D.D.DDDD', level: { harp: 0.7, pipe: 0.88, strings: 0.82, horns: 0.7, voices: 0.78, drum: 0.78 }, pace: 0.88 }),
  bar('close', { chord: 'Open', bass: '[G2+D3+G3+D4+G4+D5+G5]:4', shape: '-:4', pipe: 'G5:3 -:1', strings: ['*0.8 [G2+G3]:3 -:1', '*0.7 [D4+G4]:3 -:1', '*0.9 [D5+G5]:3 -:1'], horns: ['[G3+D4+G4]:3 -:1'], men: ['[G2+D3+G3]:3 -:1'], women: ['[G4+D5]:3 -:1'], drum: 'B...............', level: { harp: 0.76, pipe: 0.86, strings: 0.84, horns: 0.7, voices: 0.8, drum: 0.88 }, pace: 0.8 }),
  // What is left when the chord has died away: the theme's first three notes, and they stay open.
  bar('close', { chord: 'Open', bass: '[G2+D3+G3]:4', shape: 'G4:1.5 Bb4:.5 D5:2', level: { harp: 0.6 }, pace: 0.75 }),
];

export const INTRO: Piece = {
  id: 'music.intro',
  tempo: 84,
  meter: 4,
  bars: [...DARK, ...HOUSEHOLD, ...STILL, ...BUILD, ...THEME, ...CLOSE],
  tail: 5,
  seed: 4027,
};
