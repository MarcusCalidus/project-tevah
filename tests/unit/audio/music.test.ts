import { describe, expect, it } from 'vitest';
import { BUILD_PHASES, CATALOG } from '../../../src/audio/catalog.ts';
import { CHECKS } from '../../../src/audio/audition/checks.ts';
import { HORNS, STRINGS } from '../../../src/audio/engine/ensemble-kinds.ts';
import { beatsOf, parseLine } from '../../../src/audio/music/score.ts';
import type { EnsembleId, Piece } from '../../../src/audio/music/score.ts';
import { buildTimeline, positionAt, sameBars } from '../../../src/audio/music/timeline.ts';
import type { EnsembleEvent, PipeEvent, TimedEvent } from '../../../src/audio/music/timeline.ts';
import { CLEARING } from '../../../src/audio/music/clearing.ts';
import { COATING } from '../../../src/audio/music/coating.ts';
import { COMPARTMENTS } from '../../../src/audio/music/compartments.ts';
import { DANGER } from '../../../src/audio/music/danger.ts';
import { DECKS } from '../../../src/audio/music/decks.ts';
import { FINISHED_ARK } from '../../../src/audio/music/finished-ark.ts';
import { FRAME } from '../../../src/audio/music/frame.ts';
import { INTRO } from '../../../src/audio/music/intro.ts';
import { MARKET } from '../../../src/audio/music/market.ts';
import { MOURNING } from '../../../src/audio/music/mourning.ts';
import { NOT_YET } from '../../../src/audio/music/not-yet.ts';
import { OPENING } from '../../../src/audio/music/opening.ts';
import { SEASONS } from '../../../src/audio/music/seasons.ts';
import { STORES } from '../../../src/audio/music/stores.ts';
import { TITLE_THEME } from '../../../src/audio/music/title-theme.ts';
import { WARNING } from '../../../src/audio/music/warning.ts';
import { WINDOW } from '../../../src/audio/music/window.ts';
import { WORSHIP_EVENING } from '../../../src/audio/music/worship-evening.ts';
import { G_DORIAN, inScale, midiOf } from '../../../src/audio/pitch.ts';

const piece = (bars: Piece['bars']): Piece => ({ id: 'test.piece', tempo: 60, meter: 4, bars, tail: 1, seed: 1 });

describe('the notation', () => {
  it('reads notes, rests, slurs, accents, swells, grace notes, chords and a voice level', () => {
    const line = parseLine('*0.8 G4:1.5~ (A5)G5:.5! -:1 [G2+D3+G3]:1<');
    expect(line.share).toBe(0.8);
    expect(beatsOf(line)).toBe(4);
    expect(line.tokens).toEqual([
      { beats: 1.5, pitches: [67], slur: true, accent: false, swell: false },
      { beats: 0.5, pitches: [79], grace: 81, slur: false, accent: true, swell: false },
      { beats: 1, pitches: [], slur: false, accent: false, swell: false },
      { beats: 1, pitches: [43, 50, 55], slur: false, accent: false, swell: true },
    ]);
  });

  it.each(['G4', 'G4:', 'H4:1', 'G4:1?', '(A5)[G2+D3]:1', 'G4:1 *0.5'])('refuses "%s"', (line) => {
    expect(() => parseLine(line)).toThrow();
  });

  it('refuses a bar that is not full, and a drum line of the wrong length', () => {
    expect(() => buildTimeline(piece([{ section: 's', pipe: 'G4:3' }]))).toThrow('bar_not_full');
    expect(() => buildTimeline(piece([{ section: 's', harp: ['G2:4', 'G3:1 D4:1'] }]))).toThrow('bar_not_full');
    expect(() => buildTimeline(piece([{ section: 's', voices: { women: ['G4:2'] } }]))).toThrow('bar_not_full');
    expect(() => buildTimeline(piece([{ section: 's', drum: 'D..t.' }]))).toThrow('bar_not_full');
    expect(() => buildTimeline(piece([{ section: 's', drum: 'D..x..t.' }]))).toThrow('bad_drum_sign');
  });
});

describe('turning a piece into timed events', () => {
  it('places notes by beat and tempo, and slows a bar down by its pace', () => {
    const timeline = buildTimeline(piece([{ section: 'one', pipe: 'G4:2 A4:2' }, { section: 'two', pace: 0.5, pipe: 'G4:4' }]));
    expect(timeline.barTimes).toEqual([0, 4, 12]);
    expect(timeline.length).toBe(12);
    expect(timeline.events.map((event) => event.time)).toEqual([0, 2, 4]);
    expect(timeline.parts).toEqual(['pipe']);
  });

  it('knows whether two arrangements keep the same time: every bar line at the same moment, and the same ring at the end', () => {
    const bars: Piece['bars'] = [{ section: 'one', pipe: 'G4:2 A4:2' }, { section: 'two', pace: 0.5, pipe: 'G4:4' }];
    const written = buildTimeline(piece(bars));
    // More instruments over the same bars, and other notes: the time is the same.
    const more: Piece['bars'] = [{ section: 'one', pipe: 'G4:1 A4:3', harp: ['G3:4'] }, { section: 'two', pace: 0.5, harp: ['D3:4'], voices: { men: ['G3:4'] } }];
    expect(sameBars(written, buildTimeline(piece(more)))).toBe(true);
    expect(sameBars(written, written)).toBe(true);
    // A bar more or less, a bar that is not slowed, another pace, another ring at the end: not the same.
    expect(sameBars(written, buildTimeline(piece([...bars, { section: 'three', pipe: 'G4:4' }])))).toBe(false);
    expect(sameBars(written, buildTimeline(piece(bars.slice(0, 1))))).toBe(false);
    expect(sameBars(written, buildTimeline(piece([bars[0] as Piece['bars'][number], { section: 'two', pipe: 'G4:4' }])))).toBe(false);
    expect(sameBars(written, buildTimeline({ ...piece(bars), tempo: 61 }))).toBe(false);
    expect(sameBars(written, buildTimeline({ ...piece(bars), tail: 2 }))).toBe(false);
    // The same length reached by other bar lines is not the same time either.
    const even = buildTimeline(piece([{ section: 'one', pace: 2 / 3, pipe: 'G4:4' }, { section: 'two', pace: 2 / 3, pipe: 'G4:4' }]));
    expect(even.length).toBeCloseTo(written.length, 9);
    expect(sameBars(written, even)).toBe(false);
  });

  it('gives a tongued note a small gap and lets a slurred note take over without one', () => {
    const [first, second, third] = buildTimeline(piece([{ section: 's', pipe: 'G4:1~ A4:1 Bb4:2' }])).events as PipeEvent[];
    expect(first).toMatchObject({ slurred: false, release: false, duration: 1 });
    expect(second).toMatchObject({ slurred: true, release: true });
    expect(second?.duration).toBeLessThan(1);
    expect(third).toMatchObject({ slurred: false, release: true });
  });

  it('carries a slur across a bar line, and a rest ends it', () => {
    const events = buildTimeline(piece([{ section: 's', pipe: 'G4:4~' }, { section: 's', pipe: 'G4:2~ -:1 A4:1' }])).events as PipeEvent[];
    expect(events.map((event) => [event.slurred, event.release])).toEqual([[false, false], [true, true], [false, true]]);
  });

  it('plays a grace note quickly, slurred into its note', () => {
    const [grace, main] = buildTimeline(piece([{ section: 's', pipe: '(A4)G4:4' }])).events as PipeEvent[];
    expect(grace).toMatchObject({ midi: 69, release: false });
    expect(grace?.duration).toBeLessThan(0.1);
    expect(main).toMatchObject({ midi: 67, slurred: true, release: true });
    expect(main?.time).toBeCloseTo(grace?.duration ?? 0, 9);
  });

  it('rolls a chord upward, string by string', () => {
    const events = buildTimeline(piece([{ section: 's', harp: ['[G2+D3+G3]:4'] }])).events;
    expect(events.map((event) => (event.part === 'harp' ? event.midi : 0))).toEqual([43, 50, 55]);
    expect((events[2]?.time ?? 0) - (events[0]?.time ?? 0)).toBeGreaterThan(0.04);
  });

  it('numbers the strings of a rolled chord from the lowest, so that the harp can let them ring together', () => {
    const events = buildTimeline(piece([{ section: 's', harp: ['[G2+D3+G3]:2 A2:2', 'G4:1 [Bb4+D5]:3'] }])).events;
    const strings = (voice: number): number[] => events.flatMap((event) => (event.part === 'harp' && event.voice === voice ? [event.string] : []));
    expect(strings(0)).toEqual([0, 1, 2, 0]);
    expect(strings(1)).toEqual([0, 0, 1]);
  });

  it('lets the voices sing a chord together and hold every note for its full length', () => {
    const events = buildTimeline(piece([{ section: 's', voices: { men: ['[G2+D3]:2 G2:2<'], women: ['-:2 D4:2'] } }])).events;
    expect(events).toEqual([
      { part: 'voices', time: 0, midi: 43, duration: 2, velocity: 0.6, section: 'men', swell: false, bar: 1 },
      { part: 'voices', time: 0, midi: 50, duration: 2, velocity: 0.6, section: 'men', swell: false, bar: 1 },
      { part: 'voices', time: 2, midi: 43, duration: 2, velocity: 0.6, section: 'men', swell: true, bar: 1 },
      { part: 'voices', time: 2, midi: 62, duration: 2, velocity: 0.6, section: 'women', swell: false, bar: 1 },
    ]);
  });

  it('lets the strings and the horns sound a chord together, and tells how each note is begun', () => {
    const events = buildTimeline(piece([{ section: 's', strings: ['[G3+D4]:2! G4:2<'], horns: ['*0.5 -:2 D4:2'] }])).events;
    expect(events.map((event) => ({ ...event, velocity: Math.round(event.velocity * 1000) / 1000 }))).toEqual([
      { part: 'strings', time: 0, midi: 55, duration: 2, velocity: 0.67, swell: false, accent: true, bar: 1 },
      { part: 'strings', time: 0, midi: 62, duration: 2, velocity: 0.67, swell: false, accent: true, bar: 1 },
      { part: 'strings', time: 2, midi: 67, duration: 2, velocity: 0.6, swell: true, accent: false, bar: 1 },
      { part: 'horns', time: 2, midi: 62, duration: 2, velocity: 0.3, swell: false, accent: false, bar: 1 },
    ]);
    expect(() => buildTimeline(piece([{ section: 's', strings: ['G3:3'] }]))).toThrow(/bar_not_full/);
    expect(() => buildTimeline(piece([{ section: 's', horns: ['G3:4', 'D4:5'] }]))).toThrow(/bar_not_full/);
  });

  it('reads the drum on an eighth grid and on a sixteenth grid', () => {
    const eighths = buildTimeline(piece([{ section: 's', drum: 'B..t..tk' }])).events;
    expect(eighths.map((event) => (event.part === 'drum' ? event.stroke : ''))).toEqual(['boom', 'tek', 'tek', 'tap']);
    expect(eighths[1]?.time).toBeCloseTo(1.5, 1);
    const sixteenths = buildTimeline(piece([{ section: 's', drum: 'D...............' }, { section: 's', drum: '.d..............' }])).events;
    expect(sixteenths[1]?.time).toBeCloseTo(4.25, 1);
  });

  it('lets a stroke fall on every beat of a bar of three: two or four signs to the beat, beside the eight and sixteen that divide any bar', () => {
    const inThree = (bars: Piece['bars']): Piece => ({ id: 'test.three', tempo: 60, meter: 3, bars, tail: 1, seed: 1 });
    const times = (drum: string): number[] => buildTimeline(inThree([{ section: 's', drum }])).events.map((event) => Math.round(event.time * 8) / 8);
    expect(times('D.t.t.')).toEqual([0, 1, 2]);
    expect(times('D...t...dddd')).toEqual([0, 1, 2, 2.25, 2.5, 2.75]);
    // Eight signs still divide the bar evenly: three beats felt as two.
    expect(times('D...d...')).toEqual([0, 1.5]);
    expect(() => buildTimeline(inThree([{ section: 's', drum: 'D...' }]))).toThrow('bar_not_full');
    // In four beats nothing has changed: six signs do not fill the bar.
    expect(() => buildTimeline(piece([{ section: 's', drum: 'D.t.t.' }]))).toThrow('bar_not_full');
  });

  it('tells where in the piece a moment lies', () => {
    const timeline = buildTimeline(piece([{ section: 'one', pipe: 'G4:4' }, { section: 'two', pace: 0.5, pipe: 'G4:4' }]));
    expect(positionAt(timeline, 0)).toEqual({ bar: 1, beat: 1, section: 'one' });
    expect(positionAt(timeline, 3.5)).toEqual({ bar: 1, beat: 4, section: 'one' });
    expect(positionAt(timeline, 4)).toEqual({ bar: 2, beat: 1, section: 'two' });
    expect(positionAt(timeline, 9)).toEqual({ bar: 2, beat: 3, section: 'two' });
    expect(positionAt(timeline, 13)).toEqual({ bar: 2, beat: 4, section: 'two' });
  });
});

describe('the title theme', () => {
  const timeline = buildTimeline(TITLE_THEME);
  const of = <P extends TimedEvent['part']>(part: P): Extract<TimedEvent, { part: P }>[] =>
    timeline.events.filter((event): event is Extract<TimedEvent, { part: P }> => event.part === part);
  const pipe = of('pipe');
  const harp = of('harp');
  const drum = of('drum');
  const voices = of('voices');
  const women = voices.filter((event) => event.section === 'women');
  const men = voices.filter((event) => event.section === 'men');
  const sections = TITLE_THEME.bars.map((bar) => bar.section);
  /** The notes of the pipe in some bars, without the quick grace notes. */
  const tune = (from: number, to: number): number[] => pipe.filter((event) => event.bar >= from && event.bar <= to && event.duration > 0.1).map((event) => event.midi);

  it('lasts about a minute and a half, in 32 bars for harp, pipe, voices and drums', () => {
    expect(TITLE_THEME.bars).toHaveLength(32);
    expect(timeline.length).toBeGreaterThan(85);
    expect(timeline.length).toBeLessThan(97);
    expect(timeline.parts).toEqual(['harp', 'pipe', 'voices', 'drum']);
  });

  it('is sorted, and every event is at a time and loudness that can be played', () => {
    for (const [index, event] of timeline.events.entries()) {
      expect(event.time).toBeGreaterThanOrEqual(timeline.events[index - 1]?.time ?? 0);
      expect(event.time).toBeLessThan(timeline.length);
      expect(event.velocity).toBeGreaterThan(0);
      expect(event.velocity).toBeLessThanOrEqual(1);
    }
  });

  it('stays in the Dorian mode on G, on strings and notes the instruments have', () => {
    for (const event of [...harp, ...pipe, ...voices]) expect(inScale(event.midi, G_DORIAN), `bar ${event.bar}`).toBe(true);
    expect(Math.min(...harp.map((event) => event.midi))).toBeGreaterThanOrEqual(midiOf('F2'));
    expect(Math.max(...harp.map((event) => event.midi))).toBeLessThanOrEqual(midiOf('D6'));
    expect(Math.min(...pipe.map((event) => event.midi))).toBeGreaterThanOrEqual(midiOf('F4'));
    expect(Math.max(...pipe.map((event) => event.midi))).toBeLessThanOrEqual(midiOf('C6'));
  });

  it('keeps the voices where people can sing', () => {
    expect(Math.min(...men.map((event) => event.midi))).toBeGreaterThanOrEqual(midiOf('F2'));
    expect(Math.max(...men.map((event) => event.midi))).toBeLessThanOrEqual(midiOf('A3'));
    expect(Math.min(...women.map((event) => event.midi))).toBeGreaterThanOrEqual(midiOf('G3'));
    expect(Math.max(...women.map((event) => event.midi))).toBeLessThanOrEqual(midiOf('D5'));
  });

  it('gives the pipe one note at a time and room to breathe', () => {
    let blown = 0;
    let longest = 0;
    pipe.forEach((event, index) => {
      const next = pipe[index + 1];
      if (next) expect(event.time + event.duration, `bar ${event.bar}`).toBeLessThanOrEqual(next.time + 1e-9);
      blown += event.duration;
      longest = Math.max(longest, blown);
      // A gap of a fifth of a second or more is a breath.
      if (!next || next.time - (event.time + event.duration) > 0.2) blown = 0;
    });
    expect(longest).toBeLessThan(9);
  });

  it('grows part by part: harp, then low voices, the pipe in bar 5, the hand drum in bar 9, the big drum with the full theme', () => {
    expect(harp.some((event) => event.bar === 1)).toBe(true);
    expect(Math.min(...voices.map((event) => event.bar))).toBe(3);
    expect(Math.min(...women.map((event) => event.bar))).toBe(9);
    expect(Math.min(...pipe.map((event) => event.bar))).toBe(5);
    expect(Math.min(...drum.filter((event) => event.stroke !== 'boom').map((event) => event.bar))).toBe(9);
    // The big drum is heard twice in the intro, softly, and then not before the full theme.
    expect([...new Set(drum.filter((event) => event.stroke === 'boom').map((event) => event.bar))].filter((bar) => bar < 21)).toEqual([1, 3]);
    expect(drum.filter((event) => event.stroke === 'boom' && event.bar >= 21).length).toBeGreaterThanOrEqual(12);
  });

  it('gets louder section by section, and is fullest when the theme returns', () => {
    const weight = (section: string): number => {
      const bars = sections.filter((name) => name === section).length;
      return timeline.events.filter((event) => sections[event.bar - 1] === section).reduce((sum, event) => sum + event.velocity, 0) / bars;
    };
    expect(weight('a')).toBeGreaterThan(weight('intro'));
    expect(weight('b')).toBeGreaterThan(weight('a'));
    expect(weight('a_again')).toBeGreaterThan(weight('b'));
  });

  it('brings the theme back: bars 21 to 24 are bars 5 to 8, and the women sing it with the pipe an octave lower', () => {
    expect(tune(21, 24)).toEqual(tune(5, 8));
    const sung = women.filter((event) => event.bar >= 21 && event.bar <= 27).map((event) => event.midi + 12);
    expect(sung).toEqual(tune(21, 27));
    expect(sections.filter((section, index, all) => section !== all[index - 1])).toEqual(['intro', 'a', 'b', 'a_again', 'coda']);
  });

  it('climbs to its highest note in the middle part', () => {
    const top = pipe.reduce((best, event) => (event.midi > best.midi ? event : best));
    expect(sections[top.bar - 1]).toBe('b');
  });

  it('slows into its last chord: everyone on the first beat, one stroke of the big drum, and then it rings', () => {
    const lengths = timeline.barTimes.slice(1).map((end, index) => end - (timeline.barTimes[index] as number));
    expect(lengths[30]).toBeGreaterThan(lengths[29] as number);
    expect(lengths[31]).toBeGreaterThan(lengths[30] as number);
    expect(harp.filter((event) => event.bar === 32).length).toBeGreaterThanOrEqual(6);
    expect(drum.filter((event) => event.bar === 32).map((event) => event.stroke)).toEqual(['boom']);
    expect(pipe.at(-1)?.midi).toBe(midiOf('G5'));
    const last = timeline.barTimes[31] as number;
    for (const event of voices.filter((voice) => voice.bar === 32)) {
      expect(event.swell).toBe(true);
      // The voices stop before the bar ends, so a looped piece starts again out of the ringing hall.
      expect(event.time + event.duration).toBeLessThan(timeline.length - 0.5);
      expect(event.time).toBeCloseTo(last, 9);
    }
  });

  it('is the same every time it is built', () => {
    expect(JSON.stringify(buildTimeline(TITLE_THEME).events)).toBe(JSON.stringify(timeline.events));
  });
});

/** A piece taken apart for the tests. */
function read(written: Piece) {
  const timeline = buildTimeline(written);
  const of = <P extends TimedEvent['part']>(part: P): Extract<TimedEvent, { part: P }>[] =>
    timeline.events.filter((event): event is Extract<TimedEvent, { part: P }> => event.part === part);
  const ensemble = (part: EnsembleId): EnsembleEvent[] => timeline.events.filter((event): event is EnsembleEvent => event.part === part);
  const pipe = of('pipe');
  const voices = of('voices');
  const beat = 60 / written.tempo;
  return {
    timeline,
    pipe,
    harp: of('harp'),
    drum: of('drum'),
    strings: ensemble('strings'),
    horns: ensemble('horns'),
    voices,
    women: voices.filter((event) => event.section === 'women'),
    men: voices.filter((event) => event.section === 'men'),
    beat,
    sections: written.bars.map((bar) => bar.section),
    /** The notes of the pipe in some bars, without the quick grace notes. */
    tune: (from: number, to: number): number[] => pipe.filter((event) => event.bar >= from && event.bar <= to && event.duration > 0.1).map((event) => event.midi),
    /** Every loudness that is written in the piece. */
    levels: written.bars.flatMap((bar) => Object.values(bar.level ?? {})),
    /** Each bar of the pipe as text: its notes, and where in the bar each begins. Bars without the pipe are left out. */
    pipeBars: (what: 'notes' | 'rhythm'): string[] => written.bars.flatMap((_bar, index) => pipeBar(index + 1, what) ?? []),
    pipeBar,
  };

  /**
   * One bar of the pipe as text, or nothing if the pipe rests in it. Where a note begins is counted in the bar's
   * own beats, so a bar played slower or faster reads the same.
   */
  function pipeBar(number: number, what: 'notes' | 'rhythm' = 'notes'): string | undefined {
    const from = timeline.barTimes[number - 1] as number;
    const own = ((timeline.barTimes[number] ?? timeline.length) - from) / written.meter;
    const events = pipe.filter((event) => event.bar === number && event.duration > 0.1);
    if (events.length === 0) return undefined;
    return events.map((event) => `${what === 'notes' ? `${event.midi}@` : ''}${(Math.round(((event.time - from) / own) * 100) / 100).toFixed(2)}`).join(' ');
  }
}

/**
 * The longest time in seconds that one pitch sounds without a break among these notes. A note that is begun again
 * at once counts as held on: a chord sung twice running is a chord held.
 */
function longestHeld(events: readonly { readonly time: number; readonly duration: number; readonly midi: number }[]): number {
  let longest = 0;
  for (const midi of new Set(events.map((event) => event.midi))) {
    let from = 0;
    let until = Number.NEGATIVE_INFINITY;
    for (const event of events.filter((other) => other.midi === midi).sort((a, b) => a.time - b.time)) {
      if (event.time > until + 0.08) from = event.time;
      until = Math.max(until, event.time + event.duration);
      longest = Math.max(longest, until - from);
    }
  }
  return longest;
}

const MUSIC = CATALOG.filter((entry) => entry.kind === 'music').map((entry) => [entry.id, entry.piece] as const);
/**
 * The pieces that each have a tune of their own. The intro, the opening of a new game, the piece for a season
 * that is begun again and the one for the finished ark are not among them: they are there to say the main theme,
 * the third of them unfinished and the last in full.
 */
const QUOTES: readonly string[] = [INTRO.id, OPENING.id, NOT_YET.id, FINISHED_ARK.id];
const THEMES = MUSIC.filter(([id]) => !QUOTES.includes(id));
/** The short pieces, a few bars each. */
const SHORT: readonly string[] = [OPENING.id, NOT_YET.id];
/** The pieces to plan and build to. */
const PLAY = CATALOG.filter((entry) => entry.phase !== undefined);
/**
 * How long a piece may be, in seconds, by its place in the game. A piece to plan and build to is two to four
 * minutes long, because the player hears it for hours (decision 95); the opening is over in a quarter of a minute.
 */
const lengthOf = (id: string): readonly [number, number] => {
  if (id === OPENING.id) return [15, 20];
  if (id === NOT_YET.id) return [15, 30];
  if (id === INTRO.id) return [45, 120];
  return PLAY.some((entry) => entry.id === id) ? [120, 240] : [45, 105];
};

/**
 * The fuller arrangements that recorded instruments play in the place of a piece. Every rule for a piece of
 * music holds for them as it does for the piece. No entry of the catalog has one yet: until the first is added,
 * the tests below, and this half of the tests for every piece, have nothing to go over. They are here so that
 * the first arrangement is held to the rules from the day it is added.
 */
const FULLER = CATALOG.flatMap((entry) => (entry.fuller ? [[`${entry.id} as recorded instruments play it`, entry.fuller] as const] : []));

describe('the fuller arrangement of a piece', () => {
  it('has the id of its piece and keeps its time bar for bar: the player keeps time by the piece as written', () => {
    for (const entry of CATALOG) {
      if (!entry.fuller) continue;
      expect(entry.fuller.id, entry.id).toBe(entry.piece.id);
      expect(sameBars(buildTimeline(entry.piece), buildTimeline(entry.fuller)), entry.id).toBe(true);
    }
  });

  it('is an arrangement of music: no short sound has one', () => {
    for (const entry of CATALOG) if (entry.kind === 'sound') expect(entry.fuller, entry.id).toBeUndefined();
  });

  it('adds to its piece and takes nothing away: every part the piece has, it has too', () => {
    for (const entry of CATALOG) {
      if (!entry.fuller) continue;
      const parts = buildTimeline(entry.fuller).parts;
      for (const part of buildTimeline(entry.piece).parts) expect(parts, `${entry.id}: ${part}`).toContain(part);
    }
  });
});

describe.each([...MUSIC, ...FULLER])('every piece of music: %s', (_id, written) => {
  const { timeline, pipe, harp, voices, men, women, strings, horns, pipeBars } = read(written);

  it('lasts between three quarters of a minute and a minute and three quarters; the intro up to two minutes, a piece to build to two to four, the opening a quarter of one, the piece for a season begun again under half of one', () => {
    const [shortest, longest] = lengthOf(written.id);
    expect(timeline.length).toBeGreaterThan(shortest);
    expect(timeline.length).toBeLessThan(longest);
  });

  it('is sorted, and every event is at a time and loudness that can be played', () => {
    for (const [index, event] of timeline.events.entries()) {
      expect(event.time).toBeGreaterThanOrEqual(timeline.events[index - 1]?.time ?? 0);
      expect(event.time).toBeLessThan(timeline.length);
      expect(event.velocity).toBeGreaterThan(0);
      expect(event.velocity).toBeLessThanOrEqual(1);
    }
  });

  it('keeps to the seven strings of the harp, and to notes the instruments and the singers have', () => {
    for (const event of [...harp, ...pipe, ...voices, ...strings, ...horns]) expect(inScale(event.midi, G_DORIAN), `bar ${event.bar}`).toBe(true);
    const within = (events: readonly { midi: number }[], low: string, high: string): void => {
      if (events.length === 0) return;
      expect(Math.min(...events.map((event) => event.midi))).toBeGreaterThanOrEqual(midiOf(low));
      expect(Math.max(...events.map((event) => event.midi))).toBeLessThanOrEqual(midiOf(high));
    };
    within(harp, 'F2', 'D6');
    within(pipe, 'F4', 'C6');
    within(men, 'F2', 'A3');
    within(women, 'G3', 'D5');
    within(strings, 'F2', 'D6');
    within(horns, 'G2', 'Bb4');
  });

  it('gives the pipe one note at a time and room to breathe', () => {
    let blown = 0;
    let longest = 0;
    pipe.forEach((event, index) => {
      const next = pipe[index + 1];
      if (next) expect(event.time + event.duration, `bar ${event.bar}`).toBeLessThanOrEqual(next.time + 1e-9);
      blown += event.duration;
      longest = Math.max(longest, blown);
      if (!next || next.time - (event.time + event.duration) > 0.2) blown = 0;
    });
    expect(longest).toBeLessThan(9);
  });

  it('says no bar of its tune more than twice', () => {
    const bars = pipeBars('notes');
    for (const bar of new Set(bars)) expect(bars.filter((other) => other === bar).length, bar).toBeLessThanOrEqual(2);
  });

  it('moves in many ways: its tune has at least six different rhythms, and a short piece of a few bars one for each bar of the pipe', () => {
    const rhythms = pipeBars('rhythm');
    expect(new Set(rhythms).size).toBeGreaterThanOrEqual(SHORT.includes(written.id) ? rhythms.length : 6);
    if (SHORT.includes(written.id)) expect(rhythms.length).toBeGreaterThanOrEqual(written.bars.length - 1);
  });

  it('lets no sung note run past the end, so that the piece can be played round and round', () => {
    for (const event of voices) expect(event.time + event.duration).toBeLessThanOrEqual(timeline.length + 1e-9);
  });

  it('is the same every time it is built', () => {
    expect(JSON.stringify(buildTimeline(written).events)).toBe(JSON.stringify(timeline.events));
  });
});

describe('the pieces are one score: each has its home, and each that is not there to say the main theme a tune of its own', () => {
  it.each([
    ['music.title_theme', TITLE_THEME, 'G'],
    ['music.seasons', SEASONS, 'G'],
    ['music.worship_evening', WORSHIP_EVENING, 'F'],
    ['music.warning', WARNING, 'D'],
    ['music.market', MARKET, 'C'],
    ['music.danger', DANGER, 'A'],
    ['music.opening', OPENING, 'G'],
    ['music.clearing', CLEARING, 'C'],
    ['music.frame', FRAME, 'G'],
    ['music.decks', DECKS, 'Bb'],
    ['music.compartments', COMPARTMENTS, 'F'],
    ['music.coating', COATING, 'D'],
    ['music.window', WINDOW, 'C'],
    ['music.stores', STORES, 'G'],
    ['music.mourning', MOURNING, 'G'],
    ['music.not_yet', NOT_YET, 'G'],
    ['music.finished_ark', FINISHED_ARK, 'G'],
  ] as const)('%s has its home on %s: the bass begins there', (_id, written, home) => {
    const first = read(written).harp.find((event) => event.voice === 0);
    expect((first?.midi ?? 0) % 12).toBe(midiOf(`${home}4`) % 12);
  });

  it('no two pieces begin their tune alike', () => {
    const openings = THEMES.map(([, written]) => {
      const [first, second, third] = read(written).pipe.filter((event) => event.duration > 0.1) as [PipeEvent, PipeEvent, PipeEvent];
      return `${second.midi - first.midi} ${third.midi - second.midi}`;
    });
    expect(new Set(openings).size).toBe(openings.length);
  });

  it('no bar of a tune is heard in two pieces, but for the one bar of the title theme that the seasons quote', () => {
    const seen = new Map<string, string>();
    const shared: string[] = [];
    for (const [id, written] of THEMES) {
      // One or two notes are not yet a tune: a single held note ends many a phrase.
      for (const bar of new Set(read(written).pipeBars('notes').filter((text) => text.split(' ').length >= 3))) {
        const before = seen.get(bar);
        if (before !== undefined) shared.push(`${before} ${id}: ${bar}`);
        seen.set(bar, id);
      }
    }
    expect(shared).toEqual(['music.title_theme music.seasons: 79@0.00 77@1.50 74@2.00 70@3.00']);
  });

  it('a piece that is there to say the main theme takes no bar from another tune: every bar it shares with a piece that has a tune of its own is a bar of the title theme', () => {
    const said = new Set(read(TITLE_THEME).pipeBars('notes'));
    for (const [id, written] of MUSIC.filter(([quote]) => QUOTES.includes(quote))) {
      const { pipeBar } = read(written);
      // One or two notes are not yet a tune: a single held note ends many a phrase.
      const mine = written.bars.map((_bar, index) => index + 1).filter((number) => (pipeBar(number)?.split(' ').length ?? 0) >= 3);
      expect(mine.length, id).toBeGreaterThan(0);
      for (const [other, theirs] of THEMES) {
        const bars = new Set(read(theirs).pipeBars('notes'));
        const taken = mine.filter((number) => bars.has(pipeBar(number) as string) && !said.has(pipeBar(number) as string));
        expect(taken, `${id} from ${other}`).toEqual([]);
      }
    }
  });
});

describe('the intro', () => {
  const { timeline, pipe, harp, voices, women, strings, horns, drum, tune, sections, pipeBar } = read(INTRO);
  const title = read(TITLE_THEME);
  const barsOf = (section: string): number[] => sections.flatMap((name, index) => (name === section ? [index + 1] : []));
  /** Where a section begins and ends, in seconds. */
  const span = (section: string): readonly [number, number] => {
    const bars = barsOf(section);
    return [timeline.barTimes[(bars[0] as number) - 1] as number, timeline.barTimes[bars.at(-1) as number] ?? timeline.length];
  };
  const partsIn = (number: number): Set<string> => new Set(timeline.events.filter((event) => event.bar === number).map((event) => event.part));
  /** How much is written into a bar: the levels of all who play in it. */
  const weight = (number: number): number => Object.values(INTRO.bars[number - 1]?.level ?? {}).reduce((sum, level) => sum + level, 0);

  it('is for the whole orchestra, and lasts a little under two minutes', () => {
    expect(timeline.parts).toEqual(['harp', 'pipe', 'strings', 'horns', 'voices', 'drum']);
    expect(timeline.length).toBeGreaterThan(95);
    expect(timeline.length).toBeLessThan(120);
  });

  it('goes from the dark to the household and the still place, and then builds up to the theme and the close', () => {
    expect(sections.filter((section, index, all) => section !== all[index - 1])).toEqual(['dark', 'household', 'still', 'build', 'theme', 'close']);
  });

  it('keeps its dark opening moving and quiet: no pitch is held for a whole bar, and it is written under the theme', () => {
    const [from, until] = span('dark');
    const bar = (until - from) / barsOf('dark').length;
    const inDark = <E extends { time: number }>(events: readonly E[]): E[] => events.filter((event) => event.time < until);
    expect(inDark(strings).length).toBeGreaterThan(20);
    expect(longestHeld(inDark(strings))).toBeLessThan(bar - 0.1);
    expect(longestHeld(inDark(horns))).toBeLessThan(bar - 0.1);
    expect(inDark(pipe)).toEqual([]);
    expect(inDark(voices)).toEqual([]);
    expect(inDark(drum).filter((event) => event.stroke === 'boom').length).toBeLessThanOrEqual(1);
    for (const number of barsOf('dark')) {
      for (const level of Object.values(INTRO.bars[number - 1]?.level ?? {})) expect(level, `bar ${number}`).toBeLessThanOrEqual(0.65);
      for (const loud of barsOf('theme')) expect(weight(number)).toBeLessThan(weight(loud));
    }
  });

  it('shares bars of its tune with the title theme only, and only the ones it is there to say: the answer in between is its own', () => {
    // One or two notes are not yet a tune: a single held note ends many a phrase.
    const mine = INTRO.bars.map((_bar, index) => index + 1).filter((number) => (pipeBar(number)?.split(' ').length ?? 0) >= 3);
    expect(mine.length).toBeGreaterThan(8);
    for (const [id, written] of THEMES) {
      const theirs = new Set(read(written).pipeBars('notes'));
      const shared = mine.filter((number) => theirs.has(pipeBar(number) as string));
      expect(shared, id).toEqual(id === TITLE_THEME.id ? [8, 9, 28, 29, 30] : []);
    }
  });

  it('leaves the harp alone where the instruction panel is read: every other part has ended and been let go before it, none begins in it, and the harp stays level', () => {
    const [from, until] = span('still');
    // Seconds an instrument still sounds after the written end of a note: the longest release of the strings and
    // the horns, of the pipe (engine/pipe.ts) and of the voices (engine/voices.ts), and the longest stroke of the
    // drum (dsp/drum.ts). The room is not counted: what was played before dies away in it, as in any hall, and
    // that can only be heard, not read from the notes.
    const lettingGo = { pipe: 0.25, strings: STRINGS.release[1], horns: HORNS.release[1], voices: 0.6, drum: 1.6 };
    for (const event of timeline.events) {
      if (event.part === 'harp') continue;
      const end = event.time + ('duration' in event ? event.duration : 0);
      // A stroke of the drum is a hair early or late, as a hand plays it.
      expect(end + lettingGo[event.part] <= from || event.time >= until - 0.03, `${event.part} in bar ${event.bar}`).toBe(true);
    }
    expect(harp.filter((event) => event.time >= from && event.time < until).length).toBeGreaterThan(12);
    const levels = barsOf('still').map((number) => INTRO.bars[number - 1]?.level?.harp ?? 0);
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(0.05);
  });

  it('lets no voice be heard before the family is at work', () => {
    const first = Math.min(...voices.map((event) => event.bar));
    expect(sections[first - 1]).toBe('build');
    expect(first).toBeGreaterThan(barsOf('build')[0] as number);
  });

  it('builds: the strings begin alone with harp and drum, and more join until everyone plays', () => {
    const counts = barsOf('build').map((number) => partsIn(number).size);
    expect(counts[0]).toBe(3);
    expect(partsIn(barsOf('build')[0] as number)).toEqual(new Set(['harp', 'strings', 'drum']));
    counts.forEach((count, index) => expect(count, `bar ${index}`).toBeGreaterThanOrEqual(counts[index - 1] ?? 0));
    expect(counts.at(-1)).toBe(6);
    expect(new Set(counts).size).toBe(4);
  });

  it('drives the build with short notes of the strings, firmly bowed on 3 + 3 + 2', () => {
    const first = barsOf('build')[0] as number;
    const driven = strings.filter((event) => event.bar === first);
    expect(driven).toHaveLength(8);
    expect(driven.flatMap((event, index) => (event.accent ? [index] : []))).toEqual([0, 3, 6]);
  });

  it('gives the horns the first half of the main theme, an octave under the pipe of the title theme', () => {
    const [first] = barsOf('theme') as [number];
    const played = horns.filter((event) => event.bar >= first && event.bar <= first + 3).map((event) => event.midi);
    expect(played).toEqual(title.tune(5, 8).map((midi) => midi - 12));
    expect(pipe.filter((event) => event.bar >= first && event.bar <= first + 3)).toEqual([]);
  });

  it('then gives everyone its second half: the pipe and the high strings as the title theme has it, the women an octave lower', () => {
    const from = (barsOf('theme')[0] as number) + 4;
    expect(tune(from, from + 3)).toEqual(title.tune(25, 28));
    const high = strings.filter((event) => event.bar >= from && event.bar <= from + 2 && event.midi >= midiOf('C5')).map((event) => event.midi);
    expect(high).toEqual(tune(from, from + 2));
    expect(women.filter((event) => event.bar >= from && event.bar <= from + 2).map((event) => event.midi)).toEqual(tune(from, from + 2).map((midi) => midi - 12));
  });

  it('ends on one chord of everyone, and then the harp alone says the first three notes of the theme and leaves them open', () => {
    const last = INTRO.bars.length;
    expect(partsIn(last - 1).size).toBe(6);
    expect(drum.filter((event) => event.bar === last - 1).map((event) => event.stroke)).toEqual(['boom']);
    expect(partsIn(last)).toEqual(new Set(['harp']));
    const said = harp.filter((event) => event.bar === last && event.voice === 1).map((event) => event.midi);
    expect(said).toEqual(title.tune(5, 5));
    expect((said.at(-1) as number) % 12).not.toBe(midiOf('G4') % 12);
  });
});

describe('seasons', () => {
  const { timeline, pipe, drum, women, sections, tune, beat } = read(SEASONS);

  it('is three years of four turns, two bars each', () => {
    const year = ['sowing', 'sowing', 'growing', 'growing', 'harvest', 'harvest', 'fallow', 'fallow'];
    expect(sections).toEqual([...year, ...year, ...year]);
    expect(timeline.parts).toEqual(['harp', 'pipe', 'voices', 'drum']);
  });

  it('moves differently in each turn of the year', () => {
    const rhythms = read(SEASONS).pipeBars('rhythm').slice(0, 8);
    expect(new Set(rhythms).size).toBe(8);
  });

  it('is at its highest for the harvest and comes down when the land lies fallow', () => {
    const top = (from: number, to: number): number => Math.max(...tune(from, to));
    expect(top(5, 6)).toBeGreaterThan(top(3, 4));
    expect(top(3, 4)).toBeGreaterThan(top(1, 2));
    expect(tune(7, 8).at(-1)).toBe(midiOf('G4'));
    expect(tune(7, 8).at(0)).toBeGreaterThan(tune(7, 8).at(-1) as number);
  });

  it('makes something else of the year the second time, and brings the tune back the third time', () => {
    for (let number = 1; number <= 8; number++) expect(tune(number + 8, number + 8), `bar ${number + 8}`).not.toEqual(tune(number, number));
    expect(tune(17, 24)).toEqual(tune(1, 8));
  });

  it('lets a bar of the title theme be heard once, where the second year begins', () => {
    expect(tune(9, 9)).toEqual(read(TITLE_THEME).tune(7, 7));
  });

  it('gives the women a line of their own under the tune in the third year, in longer notes than the tune', () => {
    const sung = women.filter((event) => event.bar >= 17 && event.bar <= 22);
    const played = pipe.filter((event) => event.bar >= 17 && event.bar <= 22 && event.duration > 0.1);
    expect(sung.length).toBeGreaterThan(0);
    expect(sung.length).toBeLessThan(played.length);
    expect(sung.every((event) => event.duration >= beat - 1e-9)).toBe(true);
  });

  it('has more in each year than in the one before, and thins out at the end to begin anew', () => {
    const weight = (from: number, to: number): number => timeline.events.filter((event) => event.bar >= from && event.bar <= to).reduce((sum, event) => sum + event.velocity, 0) / (to - from + 1);
    expect(weight(9, 16)).toBeGreaterThan(weight(1, 8));
    expect(weight(17, 22)).toBeGreaterThan(weight(9, 16));
    expect(weight(23, 24)).toBeLessThan(weight(17, 22) / 2);
    expect(drum.some((event) => event.bar < 9 || event.bar === 24)).toBe(false);
    expect(women.some((event) => event.bar >= 23)).toBe(false);
  });
});

describe('the worship evening', () => {
  const { timeline, pipe, women, men, levels, tune } = read(WORSHIP_EVENING);

  it('is in three beats, for harp, pipe and voices, with no drum', () => {
    expect(WORSHIP_EVENING.meter).toBe(3);
    expect(WORSHIP_EVENING.bars).toHaveLength(24);
    expect(timeline.parts).toEqual(['harp', 'pipe', 'voices']);
  });

  it('is quiet throughout', () => {
    expect(Math.max(...levels)).toBeLessThanOrEqual(0.65);
  });

  it('begins on a long note and comes down', () => {
    const [first, second] = pipe as [PipeEvent, PipeEvent];
    expect([first.midi, second.midi]).toEqual(['C5', 'A4'].map(midiOf));
    expect(first.duration).toBeGreaterThan(second.duration);
  });

  it('brings in the men first and the women after them', () => {
    expect(Math.min(...men.map((event) => event.bar))).toBe(5);
    expect(Math.min(...women.map((event) => event.bar))).toBe(9);
  });

  it('lets the women take the tune while the pipe goes along above them, a third, a fourth or a sixth away', () => {
    const sung = women.filter((event) => event.bar >= 13 && event.bar <= 16);
    expect(sung.map((event) => event.midi)).toEqual(['C5', 'A4', 'F4', 'A4', 'D5', 'D5', 'Bb4', 'G4', 'F4'].map(midiOf));
    for (const note of sung) {
      const above = pipe.find((event) => Math.abs(event.time - note.time) < 0.01);
      expect(above, `bar ${note.bar}`).toBeDefined();
      expect([3, 4, 5, 8, 9]).toContain((above?.midi ?? 0) - note.midi);
    }
  });

  it('ends as it began, at home', () => {
    expect(tune(21, 24).at(-1)).toBe(midiOf('F4'));
    expect(tune(21, 21)).toEqual(tune(1, 1));
  });
});

describe('the warning', () => {
  const { timeline, pipe, drum, harp, sections, tune } = read(WARNING);

  it('walks from the first bar to the last: the bass and the drum never stop', () => {
    for (let number = 1; number <= WARNING.bars.length; number++) {
      expect(harp.filter((event) => event.bar === number && event.voice === 0), `bar ${number}`).toHaveLength(4);
      expect(drum.some((event) => event.bar === number), `bar ${number}`).toBe(true);
    }
    expect(sections.filter((section, index, all) => section !== all[index - 1])).toEqual(['road', 'first', 'second', 'third', 'fourth', 'road_on']);
  });

  it('begins no two of its four sentences alike, and the last with the title theme\'s opening, D as its home', () => {
    const beginnings = [3, 7, 11, 15].map((number) => read(WARNING).pipeBars('notes')[number - 3]);
    expect(new Set(beginnings).size).toBe(4);
    expect(tune(15, 15)).toEqual(['D5', 'F5', 'A5'].map(midiOf));
    expect([3, 7, 11].some((number) => JSON.stringify(tune(number, number)) === JSON.stringify(tune(15, 15)))).toBe(false);
  });

  it('speaks: the first sentence begins off the beat, after a breath, and says a note twice', () => {
    const first = pipe.filter((event) => event.bar === 3);
    expect((first[0] as PipeEvent).time - (timeline.barTimes[2] as number)).toBeGreaterThan(0.5);
    expect(first.some((event, index) => event.midi === first[index + 1]?.midi)).toBe(true);
  });

  it('leaves a silence after every sentence', () => {
    for (const last of [6, 10, 14, 18]) {
      const end = Math.max(...pipe.filter((event) => event.bar === last).map((event) => event.time + event.duration));
      const next = pipe.find((event) => event.bar > last);
      expect((next?.time ?? timeline.length) - end, `after bar ${last}`).toBeGreaterThan(0.6);
    }
  });

  it('does not end in triumph or at home: its last note is the fifth, low and quiet, and no big drum is heard', () => {
    const last = pipe.at(-1);
    expect(last?.midi).toBe(midiOf('A4'));
    expect(last?.velocity).toBeLessThan(Math.max(...pipe.map((event) => event.velocity)));
    expect(drum.some((event) => event.stroke === 'boom')).toBe(false);
  });
});

describe('the market', () => {
  const { pipe, drum, beat, tune, sections } = read(MARKET);

  it('is the quickest piece, and the drum plays in every bar', () => {
    expect(MARKET.tempo).toBe(Math.max(...MUSIC.map(([, written]) => written.tempo)));
    for (let number = 1; number <= MARKET.bars.length; number++) expect(drum.some((event) => event.bar === number), `bar ${number}`).toBe(true);
  });

  it('has a dance that comes back, with other strains between its turns', () => {
    expect(tune(21, 24)).toEqual(tune(5, 8));
    expect(tune(13, 16)).not.toEqual(tune(5, 8));
    expect(tune(13, 13).slice(0, 3)).toEqual(tune(5, 5).slice(0, 3));
    const strains = [tune(5, 8), tune(9, 12), tune(17, 20)].map((notes) => JSON.stringify(notes));
    expect(new Set(strains).size).toBe(3);
    expect(sections.filter((section, index, all) => section !== all[index - 1])).toEqual(['vamp', 'dance', 'calling', 'dance_on', 'off_beat', 'dance']);
  });

  it('lets the opening of the title theme be heard once, at twice the speed, on the drum\'s 3 + 3 + 2', () => {
    const [first, second, third, fourth] = pipe.filter((event) => event.bar === 14) as [PipeEvent, PipeEvent, PipeEvent, PipeEvent];
    expect([first, second, third].map((event) => event.midi)).toEqual(['C5', 'E5', 'G5'].map(midiOf));
    expect((second.time - first.time) / beat).toBeCloseTo(0.75, 6);
    expect((third.time - second.time) / beat).toBeCloseTo(0.75, 6);
    expect((fourth.time - third.time) / beat).toBeCloseTo(0.5, 6);
    const opening = JSON.stringify(['C5', 'E5', 'G5'].map(midiOf));
    expect(MARKET.bars.filter((_bar, index) => JSON.stringify(tune(index + 1, index + 1).slice(0, 3)) === opening)).toHaveLength(1);
  });
});

describe('danger', () => {
  const { timeline, pipe, voices, men, women, drum, levels, beat } = read(DANGER);

  // Only the pipe and the voices can hold a sound: a plucked string and a drum stroke die away by themselves.
  it('is never a held drone: no blown or sung pitch sounds longer than half a bar, also not by being begun again at once', () => {
    for (const event of [...pipe, ...voices]) expect(event.duration, `bar ${event.bar}`).toBeLessThanOrEqual(2 * beat + 1e-9);
    expect(longestHeld(pipe)).toBeLessThanOrEqual(2 * beat + 1e-9);
    expect(longestHeld(men)).toBeLessThanOrEqual(2 * beat + 1e-9);
    expect(longestHeld(women)).toBeLessThanOrEqual(2 * beat + 1e-9);
  });

  it('holds nothing across the seam either when it is played round and round', () => {
    const twice = <E extends { readonly time: number }>(events: readonly E[]): E[] => [...events, ...events.map((event) => ({ ...event, time: event.time + timeline.length }))];
    expect(longestHeld(twice(pipe))).toBeLessThanOrEqual(2 * beat + 1e-9);
    expect(longestHeld(twice(men))).toBeLessThanOrEqual(2 * beat + 1e-9);
    expect(longestHeld(twice(women))).toBeLessThanOrEqual(2 * beat + 1e-9);
  });

  it('the test of a held pitch sees a chord that is sung twice running', () => {
    const twice = read({ ...DANGER, bars: [{ section: 's', voices: { men: ['[A2+E3]:2 [Bb2+F3]:2'] } }, { section: 's', voices: { men: ['[Bb2+F3]:2 [A2+E3]:2'] } }] });
    expect(longestHeld(twice.men)).toBeCloseTo(4 * beat, 6);
  });

  // This holds the written levels against each other, bar by bar. How loud a piece comes out of the loudspeakers
  // also depends on how many play and on the mix, and can only be measured where there is Web Audio: the audition
  // page renders every piece and measures it.
  it('is written no louder than the rest: its loudest bar is under the loudest of every other piece, and it has no big drum', () => {
    const loudest = Math.max(...levels);
    expect(loudest).toBeLessThanOrEqual(0.65);
    for (const [id, written] of MUSIC) {
      if (id !== DANGER.id) expect(loudest, id).toBeLessThanOrEqual(Math.max(...read(written).levels));
    }
    expect(drum.some((event) => event.stroke === 'boom')).toBe(false);
  });

  it('breaks its phrases off: the pipe never plays more than four notes before it stops', () => {
    let run = 0;
    pipe.forEach((event, index) => {
      run += 1;
      expect(run, `bar ${event.bar}`).toBeLessThanOrEqual(4);
      const next = pipe[index + 1];
      if (!next || next.time - (event.time + event.duration) > 0.2) run = 0;
    });
  });

  it('begins the title theme\'s opening once, on its home A, and does not finish it', () => {
    const [first, second, third] = pipe.filter((event) => event.bar === 11) as [PipeEvent, PipeEvent, PipeEvent];
    expect(pipe.filter((event) => event.bar === 11)).toHaveLength(3);
    expect([first, second, third].map((event) => event.midi)).toEqual(['A4', 'C5', 'E5'].map(midiOf));
    const next = pipe.find((event) => event.bar > 11) as PipeEvent;
    expect(next.time - (third.time + third.duration)).toBeGreaterThan(beat);
  });

  it('has no tune, only scraps: no two of them alike but the first, which comes back at the end', () => {
    const scraps = read(DANGER).pipeBars('notes');
    expect(scraps.at(-1)).toBe(scraps[0]);
    expect(new Set(scraps).size).toBe(scraps.length - 1);
  });
});

/** The pitch of a note without its octave. */
const name = (midi: number): number => midi % 12;
const names = (...notes: string[]): number[] => notes.map((note) => name(midiOf(note)));
/** How the main theme begins, as a bar of the pipe reads in the tests: G, B flat and D, long, short, long. */
const THEME_OPENS = `${midiOf('G4')}@0.00 ${midiOf('Bb4')}@1.50 ${midiOf('D5')}@2.00`;

describe('the opening of a new game', () => {
  const { timeline, pipe, harp, drum, voices, levels, pipeBar } = read(OPENING);
  const title = read(TITLE_THEME);

  it('is five bars for harp, pipe, strings and horns, with one stroke of the big drum, about a quarter of a minute; nobody sings', () => {
    expect(OPENING.bars).toHaveLength(5);
    expect([...timeline.parts].sort()).toEqual(['drum', 'harp', 'horns', 'pipe', 'strings']);
    expect(voices).toEqual([]);
  });

  it('says the head of the main theme at once: its first two bars are the title theme\'s bars 5 and 6, and they are over within six and a half seconds', () => {
    expect(pipeBar(1)).toBe(title.pipeBar(5));
    expect(pipeBar(2)).toBe(title.pipeBar(6));
    expect(timeline.barTimes[2]).toBeLessThan(6.5);
  });

  it('answers with bars of its own and comes home: the last bar is the slowest, on the open chord of G, with the one stroke of the big drum', () => {
    const lengths = timeline.barTimes.map((time, index) => (timeline.barTimes[index + 1] ?? timeline.length) - time);
    expect(lengths[4]).toBeGreaterThan(Math.max(...lengths.slice(0, 4)));
    for (const event of harp.filter((other) => other.bar === 5)) expect(names('G4', 'D4')).toContain(name(event.midi));
    expect(drum.map((event) => `${event.bar} ${event.stroke}`)).toEqual(['5 boom']);
    expect(name(pipe.at(-1)?.midi ?? 0)).toBe(name(midiOf('D4')));
    // The two bars of the answer are heard in no other piece.
    for (const [id, written] of MUSIC) {
      if (id === OPENING.id) continue;
      const theirs = read(written).pipeBars('notes');
      for (const bar of [3, 4]) expect(theirs, `${id}, bar ${bar}`).not.toContain(pipeBar(bar));
    }
  });

  it('stays under the title theme: nothing in it is written louder than two thirds', () => {
    expect(Math.max(...levels)).toBeLessThanOrEqual(0.67);
  });
});

describe('mourning', () => {
  const { timeline, pipe, harp, drum, women, men, strings, levels, sections, tune } = read(MOURNING);
  const title = read(TITLE_THEME);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);

  it('is quiet: harp, pipe, low strings and voices, no drum, and only the pipe at its highest is written above six tenths', () => {
    expect([...timeline.parts].sort()).toEqual(['harp', 'pipe', 'strings', 'voices']);
    expect(drum).toEqual([]);
    expect(Math.max(...levels)).toBeLessThanOrEqual(0.62);
    expect(Math.max(...MOURNING.bars.flatMap((bar) => Object.entries(bar.level ?? {}).filter(([part]) => part !== 'pipe').map(([, level]) => level)))).toBeLessThanOrEqual(0.52);
  });

  it('begins with the main theme\'s first three notes the other way round: falling from D through Bb, to rest on G', () => {
    const rise = title.tune(5, 5).slice(0, 3);
    expect(rise).toEqual(['G4', 'Bb4', 'D5'].map(midiOf));
    expect(tune(3, 3)).toEqual([rise[2], rise[1]]);
    expect(tune(4, 4).at(-1)).toBe(rise[0]);
    expect(inBars(pipe, 1, 2)).toEqual([]);
  });

  it('speaks in short sentences: the pipe never plays longer than one bar without a silence, and says nothing at all in bar 8', () => {
    const blown = pipe.filter((event) => event.duration > 0.1);
    let run = 0;
    for (const [index, event] of blown.entries()) {
      const before = blown[index - 1];
      run = before && event.time - (before.time + before.duration) < 0.2 ? run + event.duration : event.duration;
      expect(run).toBeLessThanOrEqual(4.1);
    }
    expect(inBars(pipe, 8, 8)).toEqual([]);
  });

  it('holds nothing like a drone: the low strings move to another chord with every bar', () => {
    const low = (bar: number): string => [...new Set(inBars(strings, bar, bar).map((event) => event.midi))].sort().join(' ');
    for (let bar = 4; bar <= MOURNING.bars.length; bar++) expect(low(bar), `bar ${bar}`).not.toBe(low(bar - 1));
  });

  it('turns to comfort: from bar 9 the bass stands on Bb, the women hum, then the men, and the pipe goes higher than before', () => {
    expect(sections.indexOf('comfort') + 1).toBe(9);
    expect(name(inBars(harp, 9, 9).find((event) => event.voice === 0)?.midi ?? 0)).toBe(name(midiOf('Bb2')));
    expect([...inBars(women, 1, 8), ...inBars(men, 1, 10)]).toEqual([]);
    expect(inBars(women, 9, 14).length).toBeGreaterThanOrEqual(6);
    expect(inBars(men, 11, 14).length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...tune(9, 14))).toBeGreaterThan(Math.max(...tune(3, 8)));
  });

  it('ends with the main theme\'s rise as it is, on the harp over nothing but the low strings, and rests on Bb without the pipe', () => {
    expect(inBars(pipe, 15, 16)).toEqual([]);
    expect(new Set(timeline.events.filter((event) => event.bar === 15).map((event) => event.part))).toEqual(new Set(['harp', 'strings']));
    expect(inBars(strings, 15, 15).every((event) => event.midi <= midiOf('D3'))).toBe(true);
    expect(inBars(harp, 15, 15).filter((event) => event.voice === 1).map((event) => event.midi)).toEqual(title.tune(5, 5).slice(0, 3));
    for (const event of timeline.events.filter((other) => other.bar === 16)) expect(names('Bb4', 'D4', 'F4')).toContain(name((event as { midi: number }).midi));
    expect(MOURNING.bars[15]?.pace ?? 1).toBeLessThan(MOURNING.bars[14]?.pace ?? 1);
  });
});

describe('not yet: a season that is begun again', () => {
  const { timeline, pipe, harp, drum, voices, strings, levels, pipeBar } = read(NOT_YET);
  const title = read(TITLE_THEME);

  it('is six bars for harp, pipe and soft strings, under half a minute, with no drum and no voices', () => {
    expect(NOT_YET.bars).toHaveLength(6);
    expect([...timeline.parts].sort()).toEqual(['harp', 'pipe', 'strings']);
    expect([...drum, ...voices]).toEqual([]);
    expect(Math.max(...levels)).toBeLessThanOrEqual(0.62);
  });

  it('sets out with the main theme\'s first bar and leaves its second unfinished: where the theme climbs back to D, it sinks to A', () => {
    expect(pipeBar(1)).toBe(title.pipeBar(5));
    const theirs = title.tune(6, 6);
    const mine = read(NOT_YET).tune(2, 2);
    expect(mine.slice(0, -1)).toEqual(theirs.slice(0, -1));
    expect(theirs.at(-1)).toBe(midiOf('D5'));
    expect(mine.at(-1)).toBe(midiOf('A4'));
  });

  it('does not punish: the pipe never goes under the G it set out from, under low C the harp has only the home note and one F, and the strings go there only for the last chord', () => {
    expect(pipe.every((event) => event.midi >= midiOf('G4'))).toBe(true);
    const low = harp.filter((event) => event.midi < midiOf('C3'));
    expect(new Set(low.map((event) => event.midi))).toEqual(new Set([midiOf('G2'), midiOf('F2')]));
    expect(low.filter((event) => event.midi === midiOf('F2')).map((event) => event.bar)).toEqual([3]);
    const under = strings.filter((event) => event.midi < midiOf('C3'));
    expect(under.map((event) => [event.bar, event.midi])).toEqual([[6, midiOf('G2')]]);
  });

  it('stays on D over an open chord of G, neither sad nor glad, while the harp begins the theme again', () => {
    const last = pipe.filter((event) => event.duration > 0.1).at(-1);
    expect(last?.bar).toBe(6);
    expect(last?.midi).toBe(midiOf('D5'));
    // No third in what is held: only the harp's passing Bb, which belongs to the theme.
    for (const event of strings.filter((other) => other.bar === 6)) expect(names('G4', 'D4')).toContain(name(event.midi));
    expect(harp.filter((event) => event.bar === 6 && event.voice === 1).map((event) => event.midi)).toEqual(title.tune(5, 5).slice(0, 3));
    expect(NOT_YET.bars[5]?.pace ?? 1).toBeLessThan(NOT_YET.bars[4]?.pace ?? 1);
  });
});

describe('the finished ark', () => {
  const { timeline, pipe, harp, horns, strings, women, men, drum, sections, pipeBar, tune } = read(FINISHED_ARK);
  const title = read(TITLE_THEME);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);
  /** How much is written into a bar: the levels of all who play in it. */
  const weightIn = (written: Piece, events: readonly TimedEvent[], number: number): number => {
    const playing = new Set(events.filter((event) => event.bar === number).map((event) => event.part));
    return Object.entries(written.bars[number - 1]?.level ?? {}).reduce((sum, [part, level]) => sum + (playing.has(part as TimedEvent['part']) ? level : 0), 0);
  };
  const weight = (number: number): number => weightIn(FINISHED_ARK, timeline.events, number);
  const mean = (from: number, to: number): number => Array.from({ length: to - from + 1 }, (_unused, index) => weight(from + index)).reduce((sum, value) => sum + value, 0) / (to - from + 1);

  it('is for the whole orchestra, at the title theme\'s own pace', () => {
    expect([...timeline.parts].sort()).toEqual(['drum', 'harp', 'horns', 'pipe', 'strings', 'voices']);
    expect(FINISHED_ARK.tempo).toBe(TITLE_THEME.tempo);
    expect(FINISHED_ARK.meter).toBe(TITLE_THEME.meter);
  });

  it('begins quietly, so that it can begin the moment the last panel has been read: four bars without pipe and women, nothing written above four tenths but the harp', () => {
    expect([...inBars(pipe, 1, 4), ...inBars(women, 1, 4)]).toEqual([]);
    for (const bar of FINISHED_ARK.bars.slice(0, 4)) {
      for (const [part, level] of Object.entries(bar.level ?? {})) expect(level, part).toBeLessThanOrEqual(part === 'harp' ? 0.5 : 0.4);
    }
    // In them a horn says the theme's rise, an octave under the pipe's.
    expect(inBars(horns, 3, 3).map((event) => event.midi + 12)).toEqual(title.tune(5, 5));
  });

  it('says the title theme\'s own tune, bar for bar: its theme, its middle part led by the horns, and the theme again as the title theme says it last', () => {
    for (const bar of [5, 6, 7, 8, 9, 10, 11, 12]) expect(pipeBar(bar), `bar ${bar}`).toBe(title.pipeBar(bar));
    // The middle part: four bars of the horns alone with the tune, an octave under the pipe's, then the pipe itself.
    expect(inBars(pipe, 13, 16)).toEqual([]);
    for (const bar of [13, 14, 15, 16]) expect(inBars(horns, bar, bar).map((event) => event.midi + 12), `bar ${bar}`).toEqual(title.tune(bar, bar));
    for (const bar of [17, 18, 19, 20]) expect(pipeBar(bar), `bar ${bar}`).toBe(title.pipeBar(bar));
    for (const bar of [21, 22, 23, 24, 25, 26, 27, 28]) expect(pipeBar(bar), `bar ${bar}`).toBe(title.pipeBar(bar));
    for (const bar of [29, 30, 31, 32]) expect(pipeBar(bar), `bar ${bar}`).toBe(title.pipeBar(bar));
  });

  it('is the theme\'s fullest statement: the second time the women and the high strings have the tune with the pipe, the horns for its first half, and more is written into those bars than into any bar of the title theme', () => {
    for (const bar of [21, 22, 23, 24, 25, 26, 27]) {
      const said = tune(bar, bar).map(name);
      expect(said.length, `bar ${bar}`).toBeGreaterThanOrEqual(3);
      expect(inBars(women, bar, bar).map((event) => name(event.midi)), `women, bar ${bar}`).toEqual(said);
      // The high strings have it too, above everything else they play.
      const top = inBars(strings, bar, bar).filter((event) => event.midi > midiOf('G4')).map((event) => name(event.midi));
      expect(top, `strings, bar ${bar}`).toEqual(said);
      // The horns say its first half with them, and go under it in chords for the second.
      const blown = inBars(horns, bar, bar).map((event) => name(event.midi));
      if (bar <= 24) expect(blown, `horns, bar ${bar}`).toEqual(said);
      else expect(blown, `horns, bar ${bar}`).not.toEqual(said);
    }
    expect(inBars(strings, 21, 21).some((event) => event.midi === midiOf('D6'))).toBe(true);
    expect(inBars(men, 21, 28).length).toBeGreaterThanOrEqual(16);
    const fullest = Math.max(...TITLE_THEME.bars.map((_bar, index) => weightIn(TITLE_THEME, title.timeline.events, index + 1)));
    for (const bar of [21, 22, 23, 24, 25, 26, 27, 28]) expect(weight(bar), `bar ${bar}`).toBeGreaterThan(fullest);
  });

  it('grows from part to part: the look is the lightest, the theme fuller, the end of the middle part fuller again, and everyone the fullest', () => {
    expect(sections.indexOf('everyone') + 1).toBe(21);
    expect(mean(1, 4)).toBeLessThan(mean(5, 8));
    expect(mean(5, 8)).toBeLessThan(mean(9, 12));
    expect(mean(9, 12)).toBeLessThan(mean(17, 20));
    expect(mean(17, 20)).toBeLessThan(mean(21, 28));
    // It does not begin at full level: its first bar is the lightest before the harp is left alone at the end, and
    // under a quarter of the fullest.
    const all = FINISHED_ARK.bars.map((_bar, index) => weight(index + 1));
    expect(weight(1)).toBe(Math.min(...all.slice(0, 32)));
    expect(weight(1)).toBeLessThan(0.25 * Math.max(...all));
  });

  it('closes broadly, slower with every bar, and then the harp alone carries the theme\'s rise up to the G above and rests on the open chord', () => {
    const paces = FINISHED_ARK.bars.slice(28).map((bar) => bar.pace ?? 1);
    expect(paces).toEqual([...paces].sort((a, b) => b - a));
    expect(new Set(paces).size).toBe(paces.length);
    expect(timeline.events.filter((event) => event.bar === 33).every((event) => event.part === 'harp')).toBe(true);
    expect(inBars(harp, 33, 33).filter((event) => event.voice === 1).map((event) => event.midi)).toEqual(['G4', 'Bb4', 'D5', 'G5'].map(midiOf));
    for (const event of timeline.events.filter((other) => other.bar === 34)) {
      expect(['harp', 'strings']).toContain(event.part);
      expect(names('G4', 'D4')).toContain(name((event as { midi: number }).midi));
    }
    expect(inBars(drum, 33, 34)).toEqual([]);
  });
});

describe('the pieces to plan and build to', () => {
  it('are one for each phase of the build, and they come in the order of the build', () => {
    const order = PLAY.map((entry) => BUILD_PHASES.indexOf(entry.phase as (typeof BUILD_PHASES)[number]));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...new Set(order)].sort((a, b) => a - b));
    expect(PLAY.length).toBeGreaterThanOrEqual(2);
    expect(PLAY.map((entry) => entry.phase)).toEqual([...BUILD_PHASES]);
  });

  it.each(PLAY.map((entry) => [entry.id, entry.piece] as const))('%s lets the main theme\'s opening pass by once, and goes its own way from there', (_id, written) => {
    const bars = read(written).pipeBars('notes').filter((text) => text.startsWith(THEME_OPENS));
    expect(bars).toHaveLength(1);
    expect(bars[0]).not.toBe(read(TITLE_THEME).pipeBar(5));
  });

  it.each(PLAY.map((entry) => [entry.id, entry.piece] as const))('%s is played once and comes to rest: it slows into its last bar, which stands on its home', (_id, written) => {
    const { harp } = read(written);
    const last = written.bars.length;
    expect(written.bars[last - 1]?.pace ?? 1).toBeLessThan(written.bars[last - 2]?.pace ?? 1);
    const home = harp.find((event) => event.voice === 0)?.midi ?? 0;
    const lowest = Math.min(...harp.filter((event) => event.bar === last).map((event) => event.midi));
    expect(name(lowest)).toBe(name(home));
  });

  it.each(PLAY.map((entry) => [entry.id, entry.piece] as const))('%s stays under the title theme at its fullest', (_id, written) => {
    expect(Math.max(...read(written).levels)).toBeLessThanOrEqual(0.85);
    expect(Math.max(...read(written).levels)).toBeLessThan(Math.max(...read(TITLE_THEME).levels));
  });
});

describe('clearing, before the frame', () => {
  const { timeline, pipe, harp, drum, women, sections, pipeBar, pipeBars } = read(CLEARING);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);

  it('is light work: harp, pipe, voices and the hand drum, with no strings, no horns and never the big drum', () => {
    expect([...timeline.parts].sort()).toEqual(['drum', 'harp', 'pipe', 'voices']);
    expect(drum.some((event) => event.stroke === 'boom')).toBe(false);
  });

  it('sets its tune out with a leap up from G to its home C, when the harp has walked four bars alone', () => {
    expect(pipe[0]?.bar).toBe(5);
    expect(pipe.slice(0, 3).map((event) => event.midi)).toEqual(['G4', 'C5', 'E5'].map(midiOf));
  });

  it('lets the pipe rest while the women sing a line of their own (bars 21 to 24)', () => {
    expect(inBars(pipe, 21, 24)).toEqual([]);
    for (const bar of [21, 22, 23, 24]) expect(new Set(inBars(women, bar, bar).map((event) => event.midi)).size, `bar ${bar}`).toBeGreaterThanOrEqual(2);
  });

  it('hears the main theme\'s opening in the middle of the work, and nowhere else', () => {
    const at = CLEARING.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['work']);
  });

  it('brings the tune back with the women singing it an octave lower (bar 45 is bar 5)', () => {
    expect(pipeBar(45)).toBe(pipeBar(5));
    expect(inBars(women, 45, 45).map((event) => event.midi + 12)).toEqual(inBars(pipe, 45, 45).map((event) => event.midi));
  });

  it('thins out: the last bar is the harp alone, on C and G', () => {
    const last = CLEARING.bars.length;
    expect(timeline.events.filter((event) => event.bar === last).every((event) => event.part === 'harp')).toBe(true);
    for (const event of inBars(harp, last, last)) expect(names('C4', 'G4')).toContain(name(event.midi));
    expect(pipeBars('notes').length).toBeGreaterThan(40);
  });
});

describe('the frame', () => {
  const { timeline, pipe, harp, horns, strings, voices, drum, sections, pipeBar } = read(FRAME);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);

  it('is the first piece to build to in which everyone plays: strings and horns are there', () => {
    expect([...timeline.parts].sort()).toEqual(['drum', 'harp', 'horns', 'pipe', 'strings', 'voices']);
  });

  it('begins on the ground: four bars of the harp and the low strings, who walk and hold no fifth, with one stroke of the big drum on the first beat of each', () => {
    expect([...inBars(pipe, 1, 4), ...inBars(horns, 1, 4), ...inBars(voices, 1, 4)]).toEqual([]);
    for (const bar of [1, 2, 3, 4]) {
      expect(inBars(drum, bar, bar).filter((event) => event.stroke === 'boom')).toHaveLength(1);
      // The lowest string voice moves within the bar.
      const low = inBars(strings, bar, bar).filter((event) => event.midi < midiOf('C4'));
      expect(new Set(low.map((event) => event.midi)).size, `bar ${bar}`).toBeGreaterThanOrEqual(2);
      expect(new Set(low.map((event) => event.time)).size, `bar ${bar}`).toBe(low.length);
    }
  });

  it('has a tune of two steps on one note and a leap up to a long one', () => {
    const [first, second, third] = inBars(horns, 5, 5) as [EnsembleEvent, EnsembleEvent, EnsembleEvent];
    expect(second.midi).toBe(first.midi);
    expect(third.midi - second.midi).toBeGreaterThanOrEqual(5);
    expect(third.duration).toBeGreaterThan(1.5 * first.duration);
  });

  it('gives the tune to the horns first, and then to the pipe an octave higher (bars 5 and 13, 7 and 15)', () => {
    expect(inBars(pipe, 5, 12)).toEqual([]);
    for (const [low, high] of [[5, 13], [7, 15]] as const) {
      expect(inBars(horns, low, low).map((event) => event.midi + 12)).toEqual(inBars(pipe, high, high).map((event) => event.midi));
    }
  });

  it('raises it: four bars running the horns begin a note higher, and the pipe answers above them in the second half of the bar', () => {
    const firsts = [29, 30, 31, 32].map((bar) => inBars(horns, bar, bar)[0]?.midi);
    expect(firsts).toEqual(['G3', 'A3', 'Bb3', 'C4'].map(midiOf));
    for (const bar of [29, 30, 31, 32]) {
      const from = timeline.barTimes[bar - 1] as number;
      const half = ((timeline.barTimes[bar] as number) - from) / 2;
      const answer = inBars(pipe, bar, bar);
      expect(answer.length).toBeGreaterThan(0);
      for (const event of answer) expect(event.time - from).toBeGreaterThanOrEqual(half - 1e-6);
      expect(Math.min(...answer.map((event) => event.midi))).toBeGreaterThan(Math.max(...inBars(horns, bar, bar).map((event) => event.midi)));
    }
  });

  it('hears the main theme\'s opening when everyone plays, and nowhere else', () => {
    const at = FRAME.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['a3']);
  });

  it('leaves the harp alone with the tune for two bars (45 and 46)', () => {
    expect(timeline.events.filter((event) => (event.bar === 45 || event.bar === 46) && event.part !== 'harp')).toEqual([]);
    const top = (bar: number): number[] => inBars(harp, bar, bar).filter((event) => event.voice === 2).map((event) => event.midi);
    expect(top(45)).toEqual(inBars(pipe, 13, 13).map((event) => event.midi));
    expect(top(46)).toEqual(['F5', 'E5', 'D5'].map(midiOf));
  });

  it('comes to rest on G with one stroke of the big drum', () => {
    const last = FRAME.bars.length;
    for (const event of timeline.events.filter((other) => other.bar === last && other.part !== 'drum')) expect(names('G4', 'D4')).toContain(name((event as { midi: number }).midi));
    expect(inBars(drum, last, last).map((event) => event.stroke)).toEqual(['boom']);
  });
});

describe('the decks', () => {
  const { timeline, pipe, harp, women, men, strings, drum, sections, pipeBar } = read(DECKS);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);
  /** Where in its bar an event begins, in beats. */
  const beatOf = (event: { readonly bar: number; readonly time: number }): number => {
    const from = timeline.barTimes[event.bar - 1] as number;
    return ((event.time - from) / (((timeline.barTimes[event.bar] ?? timeline.length) - from) / DECKS.meter));
  };

  it('is the one piece to build to in three beats, without horns', () => {
    expect(DECKS.meter).toBe(3);
    expect(PLAY.filter((entry) => entry.piece.meter === 3).map((entry) => entry.id)).toEqual(['music.decks']);
    expect([...timeline.parts].sort()).toEqual(['drum', 'harp', 'pipe', 'strings', 'voices']);
  });

  it('lays the ground first: eight bars without the pipe and the voices, the harp alone in the first four', () => {
    expect([...inBars(pipe, 1, 8), ...inBars(women, 1, 8), ...inBars(men, 1, 8)]).toEqual([]);
    expect(timeline.events.filter((event) => event.bar <= 4).every((event) => event.part === 'harp')).toBe(true);
    expect(inBars(strings, 5, 8).length).toBeGreaterThan(0);
  });

  it('has a tune that leaps a fifth up from its home and touches the E above it', () => {
    expect(pipe[0]?.bar).toBe(9);
    expect(pipe.slice(0, 3).map((event) => event.midi)).toEqual(['Bb4', 'F5', 'E5'].map(midiOf));
  });

  it('lays the tune down three times: the pipe, the women an octave lower while the pipe waits and answers, and everyone', () => {
    // The women sing its long notes: each of theirs is a note of the pipe's bar, an octave lower.
    for (const [sung, played] of [[25, 9], [26, 10], [29, 13]] as const) {
      const tune = inBars(pipe, played, played).map((event) => event.midi - 12);
      for (const event of inBars(women, sung, sung)) expect(tune, `bar ${sung}`).toContain(event.midi);
    }
    expect([...inBars(pipe, 25, 26), ...inBars(pipe, 29, 30)]).toEqual([]);
    for (const bar of [27, 28, 31, 32]) expect(inBars(pipe, bar, bar).length, `bar ${bar}`).toBeGreaterThan(0);
    // The third time the tune is the pipe's again, as at first, with the women under it and the big drum.
    for (const [again, first] of [[53, 9], [54, 10], [55, 11], [57, 13]] as const) expect(pipeBar(again)).toBe(pipeBar(first));
    expect(inBars(women, 53, 68).length).toBeGreaterThan(16);
    expect(inBars(drum, 1, 52).some((event) => event.stroke === 'boom')).toBe(false);
    for (const bar of [53, 57, 61, 65]) expect(inBars(drum, bar, bar)[0]?.stroke, `bar ${bar}`).toBe('boom');
  });

  it('goes higher the third time than the first', () => {
    const top = (from: number, to: number): number => Math.max(...inBars(pipe, from, to).map((event) => event.midi));
    expect(inBars(pipe, 53, 68).filter((event) => event.midi === top(53, 68)).length).toBeGreaterThan(inBars(pipe, 9, 24).filter((event) => event.midi === top(9, 24)).length);
    expect(top(53, 68)).toBe(midiOf('C6'));
  });

  it('walks in three and rolls in two: the drum falls on the first and third beat, and from the second laying on the first and the middle of the bar', () => {
    const firm = (bar: number): number[] => inBars(drum, bar, bar).filter((event) => event.stroke !== 'tap').map((event) => Math.abs(Math.round(beatOf(event) * 2) / 2));
    expect(firm(9)).toEqual([0, 2]);
    expect(firm(25)).toEqual([0, 1.5]);
    expect(firm(54)).toEqual([0, 1.5]);
  });

  it('is quiet between the second and the third: four bars of the strings over the men, and there the main theme passes by, once', () => {
    expect([...inBars(pipe, 41, 44), ...inBars(drum, 41, 46), ...inBars(women, 41, 52)]).toEqual([]);
    for (const bar of [41, 42, 43, 44]) expect(new Set(inBars(strings, bar, bar).map((event) => event.midi)).size, `bar ${bar}`).toBeGreaterThanOrEqual(3);
    const at = DECKS.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['between']);
  });

  it('leaves the harp alone with the tune for three bars (69 to 71), over the home note', () => {
    expect(timeline.events.filter((event) => event.bar >= 69 && event.bar <= 71 && event.part !== 'harp')).toEqual([]);
    const top = (bar: number): number[] => inBars(harp, bar, bar).filter((event) => event.voice === 2).map((event) => event.midi);
    expect(top(69)).toEqual(inBars(pipe, 9, 9).map((event) => event.midi));
    expect(top(70)).toEqual(inBars(pipe, 10, 10).map((event) => event.midi));
    for (const bar of [69, 70, 71]) expect(name(inBars(harp, bar, bar).find((event) => event.voice === 0)?.midi ?? 0), `bar ${bar}`).toBe(name(midiOf('Bb2')));
  });

  it('comes to rest on Bb, without a drum', () => {
    const last = DECKS.bars.length;
    for (const event of timeline.events.filter((other) => other.bar === last)) {
      expect(event.part).not.toBe('drum');
      expect(names('Bb4', 'D4', 'F4')).toContain(name((event as { midi: number }).midi));
    }
  });
});

describe('the compartments', () => {
  const { timeline, pipe, harp, horns, women, drum, sections, pipeBar } = read(COMPARTMENTS);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);
  /** The notes of one bar. */
  const notes = (events: readonly { readonly bar: number; readonly midi: number }[], bar: number): number[] => inBars(events, bar, bar).map((event) => event.midi);

  it('is close work: everyone is there, the hand drum taps, and the big drum is never heard', () => {
    expect([...timeline.parts].sort()).toEqual(['drum', 'harp', 'horns', 'pipe', 'strings', 'voices']);
    expect(drum.some((event) => event.stroke === 'boom')).toBe(false);
    expect(drum.filter((event) => event.stroke === 'tap').length).toBeGreaterThan(40);
  });

  it('sets its tune out with three even steps up from A, when the harp has turned four bars with nothing but a tap of the drum', () => {
    expect(timeline.events.filter((event) => event.bar <= 4).every((event) => event.part === 'harp' || event.part === 'drum')).toBe(true);
    expect(timeline.events.filter((event) => event.bar <= 2).every((event) => event.part === 'harp')).toBe(true);
    expect(pipe[0]?.bar).toBe(5);
    expect(pipe.slice(0, 3).map((event) => event.midi)).toEqual(['A4', 'Bb4', 'C5'].map(midiOf));
    const beats = pipe.slice(0, 3).map((event) => Math.round((event.time - (timeline.barTimes[4] as number)) / (60 / COMPARTMENTS.tempo)));
    expect(beats).toEqual([0, 1, 2]);
  });

  it('is answered: in the bar after each call the harp says the same notes, and the pipe says no tune over it', () => {
    for (const call of [5, 7, 9, 11, 13, 15, 17, 19]) {
      const answer = inBars(harp, call + 1, call + 1).filter((event) => event.voice === 2).map((event) => event.midi);
      expect(answer, `bar ${call + 1}`).toEqual(notes(pipe, call));
      expect(answer.length, `bar ${call + 1}`).toBeGreaterThanOrEqual(3);
      expect(notes(pipe, call + 1).length, `bar ${call + 1}`).toBeLessThanOrEqual(2);
      // The call has no such voice: the harp does not say it along.
      expect(inBars(harp, call, call).some((event) => event.voice === 2), `bar ${call}`).toBe(false);
    }
  });

  it('is answered by the horns from below when the strings have come under it: each of their notes is a note of the call, and all of them lie under it', () => {
    for (const call of [21, 23, 25, 27, 29, 31, 33, 35]) {
      const said = notes(pipe, call);
      const answer = notes(horns, call + 1);
      expect(answer.length, `bar ${call + 1}`).toBeGreaterThanOrEqual(3);
      expect(name(answer[0] as number), `bar ${call + 1}`).toBe(name(said[0] as number));
      for (const midi of answer) expect(said.map(name), `bar ${call + 1}`).toContain(name(midi));
      expect(Math.max(...answer), `bar ${call + 1}`).toBeLessThan(Math.min(...said));
      expect(notes(horns, call), `bar ${call}`).toEqual([]);
    }
  });

  it('is answered by the women with the horns when everyone plays: the call an octave lower, note for note', () => {
    for (const call of [45, 47, 49, 51]) {
      expect(notes(women, call + 1).map((midi) => midi + 12), `bar ${call + 1}`).toEqual(notes(pipe, call));
      expect(notes(horns, call + 1).map(name), `bar ${call + 1}`).toEqual(notes(pipe, call).map(name));
      expect(notes(women, call), `bar ${call}`).toEqual([]);
    }
  });

  it('then runs on: in its last four bars with everyone the pipe plays in every bar and nobody waits for an answer', () => {
    for (const bar of [53, 54, 55, 56]) expect(notes(pipe, bar).length, `bar ${bar}`).toBeGreaterThan(0);
    expect(sections.slice(52, 56)).toEqual(['a3', 'a3', 'a3', 'a3']);
    expect(Math.max(...inBars(pipe, 45, 56).map((event) => event.midi))).toBe(midiOf('C6'));
  });

  it('hears the main theme\'s opening where the work is quiet, and nowhere else', () => {
    const at = COMPARTMENTS.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['b']);
    expect(inBars(drum, 37, 40)).toEqual([]);
    expect(inBars(pipe, 37, 40)).toEqual([]);
  });

  it('thins out and rests on F: the pipe calls once more, the harp answers, and the last bar is the harp alone', () => {
    const last = COMPARTMENTS.bars.length;
    expect(pipeBar(57)).toBe(pipeBar(5));
    expect(inBars(harp, 58, 58).filter((event) => event.voice === 2).map((event) => event.midi)).toEqual(notes(pipe, 57));
    expect(timeline.events.filter((event) => event.bar === last).every((event) => event.part === 'harp')).toBe(true);
    for (const event of inBars(harp, last, last)) expect(names('F4', 'A4', 'C4')).toContain(name(event.midi));
  });
});

describe('the coating', () => {
  const { timeline, pipe, harp, horns, men, strings, drum, sections, pipeBar } = read(COATING);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);
  const notes = (events: readonly { readonly bar: number; readonly midi: number }[], bar: number): number[] => inBars(events, bar, bar).map((event) => event.midi);

  it('is the slow one: no other piece to build to is as slow, and nothing is struck in it but one soft stroke of the big drum to a bar when everyone plays', () => {
    for (const entry of PLAY) if (entry.id !== COATING.id) expect(entry.piece.tempo, entry.id).toBeGreaterThan(COATING.tempo);
    expect(drum.every((event) => event.stroke === 'boom')).toBe(true);
    expect([...new Set(drum.map((event) => sections[event.bar - 1]))]).toEqual(['a3']);
    for (const bar of [29, 33, 38]) expect(inBars(drum, bar, bar), `bar ${bar}`).toHaveLength(1);
    for (const bar of COATING.bars) expect(bar.level?.drum ?? 0).toBeLessThanOrEqual(0.36);
  });

  it('is the dark one: the men hum from the second bar, the low strings join them, and the pipe waits until bar 13', () => {
    expect(men[0]?.bar).toBe(2);
    expect(strings[0]?.bar).toBe(3);
    expect(Math.max(...inBars(strings, 1, 4).map((event) => event.midi))).toBeLessThanOrEqual(midiOf('G3'));
    expect(pipe[0]?.bar).toBe(13);
    for (let bar = 2; bar <= 12; bar++) expect(notes(men, bar).length, `bar ${bar}`).toBeGreaterThan(0);
  });

  it('has a tune that goes to and fro, a step down and back, and begins its first three strokes lower each time (bars 13 to 15, on the pipe)', () => {
    expect(notes(pipe, 13)).toEqual(['F5', 'E5', 'F5'].map(midiOf));
    expect(notes(pipe, 14)).toEqual(['D5', 'C5', 'D5'].map(midiOf));
    expect(notes(pipe, 15).slice(0, 3)).toEqual(['Bb4', 'A4', 'Bb4'].map(midiOf));
  });

  it('gives the tune to the horns first, and then to the pipe an octave higher (bars 5 to 7 and 13 to 15, 9 and 17, 10 and 18)', () => {
    for (const [first, again] of [[5, 13], [6, 14], [7, 15], [9, 17], [10, 18]] as const) expect(notes(horns, first).map((midi) => midi + 12), `bar ${again}`).toEqual(notes(pipe, again));
    expect(inBars(pipe, 5, 12)).toEqual([]);
  });

  it('turns to the light in the middle: the bass goes to F, the pipe reaches its highest note there, and the main theme\'s opening passes by, there and nowhere else', () => {
    expect(name(inBars(harp, 21, 21).find((event) => event.voice === 0)?.midi ?? 0)).toBe(name(midiOf('F2')));
    expect(Math.max(...inBars(pipe, 21, 28).map((event) => event.midi))).toBe(midiOf('C6'));
    expect(Math.max(...inBars(pipe, 13, 20).map((event) => event.midi))).toBeLessThan(midiOf('C6'));
    const at = COATING.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['b']);
  });

  it('gives the harp the tune at the close, and comes to rest on D with the harp alone', () => {
    const top = (bar: number): number[] => inBars(harp, bar, bar).filter((event) => event.voice === 2).map((event) => event.midi);
    expect(top(39)).toEqual(notes(pipe, 13));
    expect(top(40)).toEqual(notes(pipe, 14));
    const last = COATING.bars.length;
    expect(timeline.events.filter((event) => event.bar === last).every((event) => event.part === 'harp')).toBe(true);
    for (const event of inBars(harp, last, last)) expect(names('D4', 'A4')).toContain(name(event.midi));
  });
});

describe('the window', () => {
  const { timeline, pipe, harp, women, men, strings, sections, pipeBar, tune } = read(WINDOW);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);
  const notes = (events: readonly { readonly bar: number; readonly midi: number }[], bar: number): number[] => inBars(events, bar, bar).map((event) => event.midi);
  /** What the harp sets above its figure in a bar. */
  const above = (bar: number): number[] => inBars(harp, bar, bar).filter((event) => event.voice === 2).map((event) => event.midi);

  it('is the light one: no horns, no men and no drum, and the strings never go below the F under middle C', () => {
    expect([...timeline.parts].sort()).toEqual(['harp', 'pipe', 'strings', 'voices']);
    expect(men).toEqual([]);
    expect(women.length).toBeGreaterThan(40);
    expect(Math.min(...strings.map((event) => event.midi))).toBeGreaterThanOrEqual(midiOf('F3'));
  });

  it('begins with the harp alone for three bars, and the harp sets single high notes above its own figure', () => {
    expect(timeline.events.filter((event) => event.bar <= 3).every((event) => event.part === 'harp')).toBe(true);
    for (const bar of [2, 3, 4]) {
      expect(above(bar).length, `bar ${bar}`).toBe(2);
      expect(Math.min(...above(bar)), `bar ${bar}`).toBeGreaterThanOrEqual(midiOf('E5'));
    }
  });

  it('has a tune that comes down from the top: it begins on the highest note of the pipe and falls through the chord of C, and its second half begins up there again', () => {
    expect(pipe[0]?.bar).toBe(5);
    expect(tune(5, 5)).toEqual(['C6', 'G5', 'E5'].map(midiOf));
    expect(tune(9, 9)).toEqual(['C6', 'A5', 'F5'].map(midiOf));
    expect(Math.max(...pipe.map((event) => event.midi))).toBe(midiOf('C6'));
  });

  it('is sung by the women the second time, an octave lower and note for note, and the pipe plays round them: in every bar, and never a bar of the tune', () => {
    const first = [5, 6, 7, 8, 9, 10, 11, 12].map((bar) => pipeBar(bar));
    for (let bar = 13; bar <= 20; bar++) {
      expect(notes(women, bar).map((midi) => midi + 12), `bar ${bar}`).toEqual(tune(bar - 8, bar - 8));
      expect(pipeBar(bar), `bar ${bar}`).toBeDefined();
      expect(first, `bar ${bar}`).not.toContain(pipeBar(bar));
    }
    expect(inBars(women, 1, 12)).toEqual([]);
  });

  it('darkens for a moment in the middle: the bass goes to A, the pipe waits four bars, and the main theme\'s opening passes by, there and nowhere else', () => {
    expect(name(inBars(harp, 21, 21).find((event) => event.voice === 0)?.midi ?? 0)).toBe(name(midiOf('A2')));
    expect(inBars(pipe, 21, 24)).toEqual([]);
    const at = WINDOW.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['b']);
  });

  it('says the tune a third time with everyone there is, the women under the pipe, and goes on for four bars more', () => {
    for (let bar = 29; bar <= 36; bar++) expect(pipeBar(bar), `bar ${bar}`).toBe(pipeBar(bar - 24));
    for (let bar = 29; bar <= 40; bar++) {
      expect(notes(women, bar).length, `bar ${bar}`).toBeGreaterThan(0);
      expect(notes(strings, bar).length, `bar ${bar}`).toBeGreaterThan(0);
      expect(pipeBar(bar), `bar ${bar}`).toBeDefined();
    }
    expect(sections.slice(36, 40)).toEqual(['a3', 'a3', 'a3', 'a3']);
  });

  it('gives the harp the tune at the close, and rests on C with the harp alone', () => {
    for (const [bar, first] of [[41, 5], [42, 6], [43, 7]] as const) expect(above(bar), `bar ${bar}`).toEqual(tune(first, first));
    const last = WINDOW.bars.length;
    expect(timeline.events.filter((event) => event.bar === last).every((event) => event.part === 'harp')).toBe(true);
    for (const event of inBars(harp, last, last)) expect(names('C4', 'E4', 'G4')).toContain(name(event.midi));
  });
});

describe('the stores', () => {
  const { timeline, pipe, harp, horns, women, men, strings, drum, sections, pipeBar, tune } = read(STORES);
  const inBars = <E extends { readonly bar: number }>(events: readonly E[], from: number, to: number): E[] => events.filter((event) => event.bar >= from && event.bar <= to);
  const notes = (events: readonly { readonly bar: number; readonly midi: number }[], bar: number): number[] => inBars(events, bar, bar).map((event) => event.midi);
  /** The note on which the harp's bass begins a bar. */
  const step = (bar: number): number => name(inBars(harp, bar, bar).find((event) => event.voice === 0)?.midi ?? 0);
  const above = (bar: number): number[] => inBars(harp, bar, bar).filter((event) => event.voice === 2).map((event) => event.midi);
  const GROUND = names('G2', 'Bb2', 'C3', 'D3');

  it('lies on a ground: the bass climbs the same four steps, G, Bb, C and D, again and again, and leaves them only in the middle', () => {
    for (const from of [1, 5, 9, 13, 17, 29, 33, 37, 41, 45, 49]) expect([0, 1, 2, 3].map((index) => step(from + index)), `from bar ${from}`).toEqual(GROUND);
    expect([21, 22, 23, 24].map(step)).not.toEqual(GROUND);
    expect(timeline.events.filter((event) => event.bar <= 2).every((event) => event.part === 'harp')).toBe(true);
  });

  it('is a round: the horns take up each line an octave lower, four bars after the pipe played it, and the women four bars after the horns', () => {
    expect(pipe[0]?.bar).toBe(5);
    expect(horns[0]?.bar).toBe(9);
    expect(women[0]?.bar).toBe(13);
    for (let bar = 9; bar <= 20; bar++) expect(notes(horns, bar).map((midi) => midi + 12), `bar ${bar}`).toEqual(tune(bar - 4, bar - 4));
    for (let bar = 13; bar <= 20; bar++) expect(notes(women, bar), `bar ${bar}`).toEqual(notes(horns, bar - 4));
    // Each of the three lines is one of its own.
    expect(new Set([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((bar) => pipeBar(bar))).size).toBe(12);
  });

  it('goes on without the pipe: the strings take up the first line after the women, and the pipe rests for four bars', () => {
    for (let bar = 17; bar <= 20; bar++) {
      expect(notes(strings, bar), `bar ${bar}`).toEqual(notes(women, bar - 4));
      expect(notes(pipe, bar), `bar ${bar}`).toEqual([]);
    }
    expect(inBars(strings, 1, 16)).toEqual([]);
  });

  it('hears the main theme\'s opening in the middle, off the ground, and nowhere else', () => {
    const at = STORES.bars.map((_bar, index) => index + 1).filter((bar) => pipeBar(bar)?.startsWith(THEME_OPENS));
    expect(at.map((bar) => sections[bar - 1])).toEqual(['b']);
    expect(inBars(horns, 21, 28)).toEqual([]);
  });

  it('begins again with everyone: pipe and strings say the first line together, and the round is built up once more', () => {
    for (let bar = 29; bar <= 32; bar++) {
      expect(pipeBar(bar), `bar ${bar}`).toBe(pipeBar(bar - 24));
      expect(notes(strings, bar).map((midi) => midi + 12), `bar ${bar}`).toEqual(tune(bar, bar));
      expect(notes(horns, bar), `bar ${bar}`).toEqual([]);
    }
    for (let bar = 33; bar <= 44; bar++) expect(notes(horns, bar).map((midi) => midi + 12), `bar ${bar}`).toEqual(tune(bar - 4, bar - 4));
    for (let bar = 37; bar <= 44; bar++) expect(notes(women, bar), `bar ${bar}`).toEqual(notes(horns, bar - 4));
    for (let bar = 29; bar <= 44; bar++) expect(notes(men, bar).map(name), `bar ${bar}`).toEqual([step(bar)]);
    expect(drum.filter((event) => event.stroke === 'boom').map((event) => event.bar)).toEqual([29, 33, 37, 41]);
  });

  it('sets a fourth line of the pipe above the round at its fullest: it reaches the highest note of the piece, and nobody takes it up', () => {
    const fourth = [41, 42, 43, 44].map((bar) => pipeBar(bar));
    const others = STORES.bars.map((_bar, index) => index + 1).filter((bar) => bar < 41 || bar > 44).map((bar) => pipeBar(bar));
    for (const text of fourth) expect(others).not.toContain(text);
    expect(Math.max(...inBars(pipe, 41, 44).map((event) => event.midi))).toBe(midiOf('C6'));
    expect(Math.max(...[...inBars(pipe, 1, 40), ...inBars(pipe, 45, STORES.bars.length)].map((event) => event.midi))).toBeLessThan(midiOf('C6'));
    for (let bar = 41; bar <= 44; bar++) expect(notes(strings, bar).map((midi) => midi + 12), `bar ${bar}`).toEqual(tune(bar - 36, bar - 36));
  });

  it('ends with fewer: the women sing the first line alone, the harp says it once more, and it rests on G with the harp alone', () => {
    for (let bar = 45; bar <= 48; bar++) {
      expect(notes(women, bar).map((midi) => midi + 12), `bar ${bar}`).toEqual(tune(bar - 40, bar - 40));
      expect([...notes(pipe, bar), ...notes(horns, bar), ...notes(strings, bar), ...notes(men, bar)], `bar ${bar}`).toEqual([]);
    }
    for (let bar = 49; bar <= 52; bar++) expect(above(bar), `bar ${bar}`).toEqual(tune(bar - 44, bar - 44));
    const last = STORES.bars.length;
    expect(timeline.events.filter((event) => event.bar === last).every((event) => event.part === 'harp')).toBe(true);
    for (const event of inBars(harp, last, last)) expect(names('G4', 'Bb4', 'D4')).toContain(name(event.midi));
  });
});

describe('the catalog and the audition checks', () => {
  const entries = [...CATALOG, ...CHECKS];

  it('have ids that are unique, shaped like keys, and equal to the piece they name', () => {
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
    for (const entry of entries) {
      expect(entry.id).toMatch(/^[a-z]+\.[a-z]+(_[a-z]+)*$/);
      expect(entry.piece.id).toBe(entry.id);
    }
  });

  it.each(entries.map((entry) => [entry.id, entry] as const))('%s can be built and is not empty', (_id, entry) => {
    const timeline = buildTimeline(entry.piece);
    expect(timeline.events.length).toBeGreaterThan(0);
    expect(timeline.length).toBeGreaterThan(0);
  });

  it('keeps the checks out of the game: the catalog holds no check', () => {
    expect(CATALOG.some((entry) => entry.id.startsWith('check.'))).toBe(false);
    expect(CHECKS.every((entry) => entry.id.startsWith('check.'))).toBe(true);
  });
});
