import type { CatalogEntry } from '../catalog.ts';
import { INTRO } from '../music/intro.ts';
import type { Bar, Piece } from '../music/score.ts';
import { TITLE_THEME } from '../music/title-theme.ts';

/**
 * Short pieces for the audition page only: each instrument by itself, so that its sound can be judged apart from
 * the music. They are not in the game's catalog and not in the build.
 */
const piece = (id: string, tempo: number, bars: readonly Bar[], tail = 3): Piece => ({ id, tempo, meter: 4, bars, tail, seed: 11 });

const harpBars = (lines: readonly string[], level = 0.62): Bar[] => lines.map((line) => ({ section: 'check', level: { harp: level }, harp: ['-:4', line] }));
const pipeBars = (lines: readonly string[], level = 0.65): Bar[] => lines.map((line) => ({ section: 'check', level: { pipe: level }, pipe: line }));
const drumBars = (lines: readonly string[], level = 0.58): Bar[] => lines.map((line) => ({ section: 'check', level: { drum: level }, drum: line }));

const stringsBars = (lines: readonly (readonly string[])[], level = 0.6): Bar[] => lines.map((line) => ({ section: 'check', level: { strings: level }, strings: line }));
const hornsBars = (lines: readonly string[], level = 0.6): Bar[] => lines.map((line) => ({ section: 'check', level: { horns: level }, horns: [line] }));

/** One part of some bars of the intro, alone. */
const introOf = (part: 'strings' | 'horns', from: number, to: number): Bar[] =>
  INTRO.bars.slice(from - 1, to).map((bar) => {
    const level = bar.level?.[part];
    const lines = bar[part];
    return { section: bar.section, ...(bar.pace === undefined ? {} : { pace: bar.pace }), ...(level === undefined ? {} : { level: { [part]: level } }), ...(lines === undefined ? {} : { [part]: lines }) };
  });

/** The voices' part of some bars of the title theme, alone. */
const voicesOf = (from: number, to: number): Bar[] =>
  TITLE_THEME.bars.slice(from - 1, to).map((bar) => ({ section: bar.section, ...(bar.level?.voices === undefined ? {} : { level: { voices: bar.level.voices } }), ...(bar.voices === undefined ? {} : { voices: bar.voices }) }));

/** The pipe's part of some bars of the title theme, alone. */
const pipeOf = (from: number, to: number): Bar[] =>
  TITLE_THEME.bars.slice(from - 1, to).map((bar) => ({ section: bar.section, ...(bar.level?.pipe === undefined ? {} : { level: { pipe: bar.level.pipe } }), ...(bar.pipe === undefined ? {} : { pipe: bar.pipe }) }));

export const CHECKS: readonly CatalogEntry[] = [
  {
    id: 'check.harp_strings',
    kind: 'sound',
    piece: piece('check.harp_strings', 96, harpBars(['G2:1 A2:1 Bb2:1 C3:1', 'D3:1 E3:1 F3:1 G3:1', 'A3:1 Bb3:1 C4:1 D4:1', 'E4:1 F4:1 G4:1 A4:1', 'Bb4:1 C5:1 D5:1 E5:1', 'F5:1 G5:1 A5:1 Bb5:1', 'C6:1 D6:1 -:2'])),
  },
  {
    id: 'check.harp_soft_and_firm',
    kind: 'sound',
    piece: piece('check.harp_soft_and_firm', 80, [
      { section: 'check', level: { harp: 0.3 }, harp: ['-:4', 'G3:1 D4:1 G4:1 D5:1'] },
      { section: 'check', level: { harp: 0.6 }, harp: ['-:4', 'G3:1 D4:1 G4:1 D5:1'] },
      { section: 'check', level: { harp: 0.9 }, harp: ['-:4', 'G3:1 D4:1 G4:1 D5:1'] },
    ]),
  },
  {
    id: 'check.harp_chords',
    kind: 'sound',
    piece: piece('check.harp_chords', 72, harpBars(['[G2+D3+G3+Bb3+D4+G4]:4', '[C3+G3+C4+E4+G4+C5]:4', '[F2+C3+F3+A3+C4+F4]:4', '[Bb2+F3+Bb3+D4+F4+Bb4]:4', '[D3+A3+D4+F4+A4+D5]:4', '[G2+D3+G3+D4+G4+D5+G5]:4']), 4.5),
  },
  {
    id: 'check.pipe_notes',
    kind: 'sound',
    piece: piece('check.pipe_notes', 84, pipeBars(['F4:3 -:1', 'G4:3 -:1', 'D5:3 -:1', 'G5:3 -:1', 'C6:3 -:1'])),
  },
  {
    id: 'check.pipe_tongued_and_slurred',
    kind: 'sound',
    piece: piece('check.pipe_tongued_and_slurred', 84, pipeBars(['G4:.5 A4:.5 Bb4:.5 C5:.5 D5:.5 E5:.5 F5:.5 G5:.5', '-:4', 'G4:.5~ A4:.5~ Bb4:.5~ C5:.5~ D5:.5~ E5:.5~ F5:.5~ G5:.5', '-:4', '(A5)G5:1 (E5)D5:1 (C5)Bb4:1 (A4)G4:1'])),
  },
  { id: 'check.pipe_theme', kind: 'sound', piece: piece('check.pipe_theme', TITLE_THEME.tempo, pipeOf(5, 12)) },
  { id: 'check.pipe_middle_part', kind: 'sound', piece: piece('check.pipe_middle_part', TITLE_THEME.tempo, pipeOf(13, 20)) },
  {
    id: 'check.voices_soft_to_full',
    kind: 'sound',
    piece: piece('check.voices_soft_to_full', 84, [
      { section: 'check', level: { voices: 0.36 }, voices: { men: ['[G2+D3+G3]:4'] } },
      { section: 'check', level: { voices: 0.36 }, voices: { women: ['[D4+G4]:4'] } },
      { section: 'check', level: { voices: 0.36 }, voices: { men: ['[G2+D3]:4'], women: ['[D4+G4]:4'] } },
      { section: 'check', level: { voices: 0.6 }, voices: { men: ['[G2+D3]:4'], women: ['[D4+G4]:4'] } },
      { section: 'check', level: { voices: 0.9 }, voices: { men: ['[G2+D3]:4'], women: ['[D4+G4+D5]:4'] } },
      { section: 'check', level: { voices: 0.9 }, voices: { men: ['[G2+D3]:4<'], women: ['[D4+G4+D5]:4<'] } },
    ]),
  },
  { id: 'check.voices_theme', kind: 'sound', piece: piece('check.voices_theme', TITLE_THEME.tempo, voicesOf(21, 32), 5) },
  {
    id: 'check.strings_notes',
    kind: 'sound',
    piece: piece('check.strings_notes', 84, stringsBars([['G2:3 -:1'], ['D3:3 -:1'], ['G3:3 -:1'], ['D4:3 -:1'], ['G4:3 -:1'], ['D5:3 -:1'], ['G5:3 -:1']])),
  },
  {
    id: 'check.strings_soft_to_full',
    kind: 'sound',
    piece: piece('check.strings_soft_to_full', 84, [
      ...stringsBars([['[G3+Bb3+D4+G4]:4']], 0.36),
      ...stringsBars([['[G3+Bb3+D4+G4]:4']], 0.6),
      ...stringsBars([['[G2+G3]:4', '[Bb3+D4+G4]:4', '[D5+G5]:4']], 0.9),
      ...stringsBars([['[G2+G3]:4<', '[Bb3+D4+G4]:4<', '[D5+G5]:4<']], 0.9),
    ]),
  },
  { id: 'check.strings_dark', kind: 'sound', piece: piece('check.strings_dark', INTRO.tempo, introOf('strings', 1, 6)) },
  { id: 'check.strings_driven', kind: 'sound', piece: piece('check.strings_driven', INTRO.tempo, introOf('strings', 16, 23)) },
  { id: 'check.strings_theme', kind: 'sound', piece: piece('check.strings_theme', INTRO.tempo, introOf('strings', 24, 34), 5) },
  {
    id: 'check.horns_notes',
    kind: 'sound',
    piece: piece('check.horns_notes', 84, hornsBars(['A2:3 -:1', 'D3:3 -:1', 'G3:3 -:1', 'D4:3 -:1', 'G4:3 -:1', 'Bb4:3 -:1'])),
  },
  {
    id: 'check.horns_soft_to_full',
    kind: 'sound',
    piece: piece('check.horns_soft_to_full', 84, [...hornsBars(['[G3+D4]:4'], 0.36), ...hornsBars(['[G3+D4]:4'], 0.6), ...hornsBars(['[G3+D4]:4'], 0.9), ...hornsBars(['[G3+D4+G4]:4<'], 0.9)]),
  },
  { id: 'check.horns_theme', kind: 'sound', piece: piece('check.horns_theme', INTRO.tempo, introOf('horns', 18, 34), 5) },
  {
    id: 'check.drum_strokes',
    kind: 'sound',
    piece: piece('check.drum_strokes', 84, drumBars(['B...B...', 'D...D...', 'd...d...', 'T...T...', 't...t...', 'k...k...']), 1.5),
  },
  {
    id: 'check.drum_patterns',
    kind: 'sound',
    piece: piece('check.drum_patterns', TITLE_THEME.tempo, drumBars(['D..t..t.', 'D.kt..tk', 'D.k.t.D.k.t.D.tk', 'D.k.t.k.kkddDDDD', 'B.k.t.D.k.t.D.tk', 'B.k.t.D.k.tkD.tk', 'B.....D.....D.D.', 'B...............'], 0.8), 2.5),
  },
];
