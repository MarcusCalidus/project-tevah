import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../../src/audio/catalog.ts';
import type { Start } from '../../../src/audio/engine/program.ts';
import { AT_ONCE, SAME_AGAIN, createSounds } from '../../../src/audio/engine/sounds.ts';
import type { Playback } from '../../../src/audio/engine/transport.ts';
import { ORDER_GIVEN, PANEL_CLOSE, PANEL_OPEN, SEASON_END, SKILL_LEARNED, STAGE_CHECKED } from '../../../src/audio/music/cues.ts';
import { buildTimeline } from '../../../src/audio/music/timeline.ts';
import { midiOf } from '../../../src/audio/pitch.ts';

const timeline = buildTimeline(ORDER_GIVEN);

/** Instruments that play nothing and remember every sound that was started on them. */
function stand() {
  const started: { readonly id: string; at: number; ended: boolean; readonly log: string[] }[] = [];
  const start: Start = (id) => {
    if (id === 'sound.none') return undefined;
    const sound = { id, at: 0, ended: false, log: [] as string[] };
    started.push(sound);
    const playback: Playback = {
      timeline,
      position: () => sound.at,
      setPart: () => undefined,
      setLoop: () => undefined,
      stop: (seconds) => {
        sound.ended = true;
        sound.log.push(`stop ${seconds}`);
      },
      get stopped() {
        return sound.ended;
      },
      fadeLeft: () => 0,
      startsIn: () => 0,
      owes: () => 0,
    };
    return playback;
  };
  const sounds = createSounds();
  return { sounds, start, started };
}

describe('the short sounds', () => {
  it('do nothing before sound is possible, and nothing is kept for later', () => {
    const { sounds, start, started } = stand();
    sounds.play('sound.order_given');
    sounds.open(start);
    expect(started).toEqual([]);
    sounds.play('sound.order_given');
    expect(started.map((sound) => sound.id)).toEqual(['sound.order_given']);
  });

  it('play the same sound once when it is asked for twice in the same moment, and again a moment later', () => {
    const { sounds, start, started } = stand();
    sounds.open(start);
    sounds.play('sound.order_given');
    sounds.play('sound.order_given');
    sounds.play('sound.panel_open');
    expect(started.map((sound) => sound.id)).toEqual(['sound.order_given', 'sound.panel_open']);
    for (const sound of started) sound.at = SAME_AGAIN;
    sounds.play('sound.order_given');
    expect(started).toHaveLength(3);
    // The earlier ones play on: a sound is not cut off by the next.
    expect(started.every((sound) => sound.log.length === 0)).toBe(true);
  });

  it('let the oldest give way when more are asked for than may sound at once, and forget those that are over', () => {
    const { sounds, start, started } = stand();
    sounds.open(start);
    for (let count = 0; count < AT_ONCE + 2; count++) {
      sounds.play('sound.order_given');
      for (const sound of started) sound.at += 0.2;
    }
    expect(started.map((sound) => sound.ended)).toEqual([true, true, ...Array.from({ length: AT_ONCE }, () => false)]);
    expect(started[0]?.log).toHaveLength(1);

    // Those that have ended by themselves do not count.
    for (const sound of started) sound.ended = true;
    sounds.play('sound.order_given');
    expect(started.filter((sound) => !sound.ended)).toHaveLength(1);
    expect(started.slice(2, -1).every((sound) => sound.log.length === 0)).toBe(true);
  });

  it('fade for a hold and play nothing until the release: what is asked for meanwhile is not heard later', () => {
    const { sounds, start, started } = stand();
    sounds.open(start);
    sounds.play('sound.season_end');
    sounds.play('sound.order_given');
    sounds.hold(1.5);
    expect(started.map((sound) => sound.log)).toEqual([['stop 1.5'], ['stop 1.5']]);
    sounds.play('sound.panel_open');
    sounds.play('sound.order_given');
    expect(started).toHaveLength(2);
    sounds.release();
    expect(started).toHaveLength(2);
    sounds.play('sound.panel_close');
    expect(started.map((sound) => sound.id)).toEqual(['sound.season_end', 'sound.order_given', 'sound.panel_close']);
    // What faded for the hold is not told to give way a second time.
    for (let count = 0; count < AT_ONCE; count++) {
      for (const sound of started) sound.at += 0.2;
      sounds.play('sound.order_given');
    }
    expect(started.slice(0, 2).map((sound) => sound.log)).toEqual([['stop 1.5'], ['stop 1.5']]);

    // A hold before sound is possible holds too.
    const early = stand();
    early.sounds.hold(1.5);
    early.sounds.open(early.start);
    early.sounds.play('sound.order_given');
    expect(early.started).toEqual([]);
    early.sounds.release();
    early.sounds.play('sound.order_given');
    expect(early.started).toHaveLength(1);
  });

  it('play nothing for an id that names no sound', () => {
    const { sounds, start, started } = stand();
    sounds.open(start);
    sounds.play('sound.none');
    sounds.play('sound.none');
    expect(started).toEqual([]);
  });
});

describe('the sounds as they are written', () => {
  const name = (midi: number): number => midi % 12;
  const open = [name(midiOf('G4')), name(midiOf('D4'))];
  const pitched = (piece: typeof ORDER_GIVEN): number[] => buildTimeline(piece).events.flatMap((event) => (event.part === 'drum' ? [] : [event.midi]));
  const small = [SEASON_END, SKILL_LEARNED, ORDER_GIVEN, PANEL_OPEN, PANEL_CLOSE];

  it('are in the catalog under ids that begin with "sound.": the small ones as sounds, the larger one as a cue', () => {
    const of = (kind: string) => CATALOG.filter((entry) => entry.kind === kind);
    expect(of('sound').map((entry) => entry.piece)).toEqual(small);
    expect(of('cue').map((entry) => entry.piece)).toEqual([STAGE_CHECKED]);
    expect([...of('sound'), ...of('cue')].every((entry) => entry.id.startsWith('sound.'))).toBe(true);
    expect(of('music').every((entry) => entry.id.startsWith('music.'))).toBe(true);
    expect(of('music').length + of('cue').length + of('sound').length).toBe(CATALOG.length);
  });

  it.each(small.map((piece) => [piece.id, piece] as const))('%s sits on any music: it keeps to G and D or has no pitch, is quiet, and is over within four and a half seconds', (_id, piece) => {
    for (const midi of pitched(piece)) expect(open).toContain(name(midi));
    for (const bar of piece.bars) for (const level of Object.values(bar.level ?? {})) expect(level).toBeLessThanOrEqual(0.45);
    expect(buildTimeline(piece).length + piece.tail).toBeLessThan(4.5);
    // Only what dies away by itself: a plucked string or a stroke of the drum.
    expect(buildTimeline(piece).parts.every((part) => part === 'harp' || part === 'drum')).toBe(true);
  });

  it('are played louder than they are written, by the levels that were chosen by ear: the stroke for an order by 12 dB, the four on the harp by 6; nothing else is', () => {
    expect(Object.fromEntries(small.map((piece) => [piece.id, piece.lift]))).toEqual({
      'sound.season_end': 6,
      'sound.skill_learned': 6,
      'sound.order_given': 12,
      'sound.panel_open': 6,
      'sound.panel_close': 6,
    });
    // The cue is as loud as the music that waits for it, and no piece of music is lifted.
    expect(CATALOG.filter((entry) => entry.kind !== 'sound').map((entry) => entry.piece.lift)).toEqual(CATALOG.filter((entry) => entry.kind !== 'sound').map(() => undefined));
  });

  it('an order is one stroke of the hand drum and nothing else, over in a second', () => {
    const { events, length } = buildTimeline(ORDER_GIVEN);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ part: 'drum' });
    expect(events[0]?.part === 'drum' && events[0].stroke).not.toBe('boom');
    expect(length + ORDER_GIVEN.tail).toBeLessThan(1);
  });

  it('a panel closes with the two notes it opened with, the other way round', () => {
    expect(pitched(PANEL_CLOSE)).toEqual([...pitched(PANEL_OPEN)].reverse());
    expect(pitched(PANEL_OPEN)[1]).toBeGreaterThan(pitched(PANEL_OPEN)[0] as number);
  });

  it('a turn of the year ends downward, and a skill is learned upward', () => {
    const tune = (piece: typeof SEASON_END): number[] => buildTimeline(piece).events.flatMap((event) => (event.part === 'harp' && event.voice > 0 ? [event.midi] : []));
    expect(tune(SEASON_END).at(-1)).toBeLessThan(tune(SEASON_END)[0] as number);
    expect(tune(SKILL_LEARNED)).toEqual([...tune(SKILL_LEARNED)].sort((a, b) => a - b));
    expect(tune(SKILL_LEARNED).length).toBeGreaterThan(tune(SEASON_END).length);
  });

  it('a finished stage has the main theme\'s opening and the octave above it, and is too long to lie over other music: between five and eleven seconds', () => {
    const timeline = buildTimeline(STAGE_CHECKED);
    const pipe = timeline.events.flatMap((event) => (event.part === 'pipe' ? [event.midi] : []));
    expect(pipe).toEqual(['G4', 'Bb4', 'D5', 'G5'].map(midiOf));
    expect(timeline.length).toBeGreaterThan(5);
    expect(timeline.length + STAGE_CHECKED.tail).toBeLessThan(11);
    for (const midi of pitched(STAGE_CHECKED).filter((_midi, index) => timeline.events.filter((event) => event.part !== 'drum')[index]?.bar === 2)) expect(open).toContain(name(midi));
  });
});
