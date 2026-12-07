import { seededRandom, spread } from '../rng.ts';
import type { Random } from '../rng.ts';
import type { Stroke } from '../dsp/drum.ts';
import { PARTS, beatsOf, parseLine } from './score.ts';
import type { Bar, EnsembleId, PartId, Piece, VoiceSection } from './score.ts';

/**
 * A piece turned into a list of single events with their times in seconds. This is plain arithmetic with no
 * sound in it, so it is tested without a browser. The player (`engine/player.ts`) only reads the list.
 */
export interface PipeEvent {
  readonly part: 'pipe';
  readonly time: number;
  readonly midi: number;
  /** Seconds the note sounds before it is released or the next one takes over. */
  readonly duration: number;
  readonly velocity: number;
  /** Joined to the note before: the player does not tongue it. */
  readonly slurred: boolean;
  /** Ends with a release. False when the next note is slurred onto this one. */
  readonly release: boolean;
  /** Bar number, counted from 1. */
  readonly bar: number;
}

export interface HarpEvent {
  readonly part: 'harp';
  readonly time: number;
  readonly midi: number;
  readonly velocity: number;
  /** 0 is the bass voice. */
  readonly voice: number;
  /** Which string of a rolled chord this is, counted from the lowest; 0 for a single note. */
  readonly string: number;
  readonly bar: number;
}

export interface DrumEvent {
  readonly part: 'drum';
  readonly time: number;
  readonly stroke: Stroke;
  readonly velocity: number;
  readonly bar: number;
}

export interface VoiceEvent {
  readonly part: 'voices';
  readonly time: number;
  readonly midi: number;
  /** Seconds the note is sung; the next note of the line begins as this one ends. */
  readonly duration: number;
  readonly velocity: number;
  readonly section: VoiceSection;
  /** Starts at half its loudness and grows to the end. */
  readonly swell: boolean;
  readonly bar: number;
}

export interface EnsembleEvent {
  readonly part: EnsembleId;
  readonly time: number;
  readonly midi: number;
  /** Seconds the note is held; the next note of the line begins as this one ends. */
  readonly duration: number;
  readonly velocity: number;
  readonly swell: boolean;
  /** Begun firmly. */
  readonly accent: boolean;
  readonly bar: number;
}

export type TimedEvent = PipeEvent | HarpEvent | EnsembleEvent | VoiceEvent | DrumEvent;

export interface Timeline {
  readonly piece: Piece;
  /** Sorted by time. */
  readonly events: readonly TimedEvent[];
  /** Start of every bar in seconds, and the end of the last one. */
  readonly barTimes: readonly number[];
  /** Seconds from the first bar line to the last; a looped piece starts again here. */
  readonly length: number;
  readonly parts: readonly PartId[];
}

/**
 * Whether two timelines keep the same time: every bar line at the same moment, and the same ring at the end. Only
 * then can one be played in the other's place, as the fuller arrangement of a piece is in the place of the piece.
 */
export function sameBars(one: Timeline, other: Timeline): boolean {
  if (one.barTimes.length !== other.barTimes.length || one.piece.tail !== other.piece.tail) return false;
  return one.barTimes.every((time, index) => Math.abs(time - (other.barTimes[index] ?? Number.NaN)) < 1e-9) && Math.abs(one.length - other.length) < 1e-9;
}

const DEFAULT_LEVEL = 0.6;
const ACCENT = 0.14;
/** Seconds between the strings of a rolled chord. */
const ROLL = 0.034;
const GRACE_SECONDS = 0.085;
/** Unevenness of a player's hands: seconds and loudness. */
const HARP_LOOSE = { time: 0.007, velocity: 0.05 };
const DRUM_LOOSE = { time: 0.005, velocity: 0.06 };

const DRUM_SIGNS: Readonly<Record<string, { stroke: Stroke; weight: number }>> = {
  B: { stroke: 'boom', weight: 1 },
  D: { stroke: 'dum', weight: 1 },
  d: { stroke: 'dum', weight: 0.6 },
  T: { stroke: 'tek', weight: 0.95 },
  t: { stroke: 'tek', weight: 0.6 },
  k: { stroke: 'tap', weight: 0.7 },
};

const clamp = (value: number): number => Math.min(1, Math.max(0.05, value));

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface Build {
  readonly events: TimedEvent[];
  readonly random: Random;
  /** The pipe note that sounds last, and whether it asked to be slurred into the next one. */
  lastPipe: Mutable<PipeEvent> | undefined;
  pipeSlur: boolean;
}

function fill(piece: Piece, number: number, what: string, beats: number): void {
  if (Math.abs(beats - piece.meter) > 1e-6) throw new Error(`bar_not_full:${piece.id}:${number}:${what}:${beats}`);
}

function addPipe(build: Build, piece: Piece, bar: Bar, number: number, start: number, beat: number): void {
  const level = bar.level?.pipe ?? DEFAULT_LEVEL;
  const line = parseLine(bar.pipe ?? `-:${piece.meter}`);
  fill(piece, number, 'pipe', beatsOf(line));
  let time = start;
  for (const token of line.tokens) {
    const seconds = token.beats * beat;
    const midi = token.pitches[0];
    if (midi === undefined) {
      build.pipeSlur = false;
      build.lastPipe = undefined;
      time += seconds;
      continue;
    }
    const velocity = clamp(level * line.share + (token.accent ? ACCENT : 0));
    const sound = (at: number, pitch: number, length: number, slurred: boolean): Mutable<PipeEvent> => {
      // A slurred note takes over from the note before it, which then has no release of its own.
      if (slurred && build.lastPipe) {
        build.lastPipe.release = false;
        build.lastPipe.duration = at - build.lastPipe.time;
      }
      // Until a slurred note follows, a note stops a little early: the player tongues the next one.
      const event: Mutable<PipeEvent> = { part: 'pipe', time: at, midi: pitch, duration: length - Math.min(0.06, 0.2 * length), velocity, slurred, release: true, bar: number };
      build.events.push(event);
      build.lastPipe = event;
      return event;
    };
    const joined = build.pipeSlur && build.lastPipe !== undefined;
    if (token.grace === undefined) {
      sound(time, midi, seconds, joined);
    } else {
      sound(time, token.grace, GRACE_SECONDS, joined);
      sound(time + GRACE_SECONDS, midi, seconds - GRACE_SECONDS, true);
    }
    build.pipeSlur = token.slur;
    time += seconds;
  }
}

function addHarp(build: Build, piece: Piece, bar: Bar, number: number, start: number, beat: number): void {
  const level = bar.level?.harp ?? DEFAULT_LEVEL;
  (bar.harp ?? []).forEach((text, voice) => {
    const line = parseLine(text);
    fill(piece, number, `harp_${voice}`, beatsOf(line));
    let time = start;
    for (const token of line.tokens) {
      token.pitches.forEach((midi, string) => {
        const at = time + string * ROLL + HARP_LOOSE.time * spread(build.random);
        const velocity = clamp(level * line.share + (token.accent ? ACCENT : 0) + 0.015 * string + HARP_LOOSE.velocity * spread(build.random));
        build.events.push({ part: 'harp', time: Math.max(0, at), midi, velocity, voice, string, bar: number });
      });
      time += token.beats * beat;
    }
  });
}

function addEnsemble(build: Build, piece: Piece, bar: Bar, number: number, start: number, beat: number, part: EnsembleId): void {
  const level = bar.level?.[part] ?? DEFAULT_LEVEL;
  (bar[part] ?? []).forEach((text, voice) => {
    const line = parseLine(text);
    fill(piece, number, `${part}_${voice}`, beatsOf(line));
    let time = start;
    for (const token of line.tokens) {
      // The accent is in how the note is begun, so it adds less loudness here than on a plucked string.
      const velocity = clamp(level * line.share + (token.accent ? ACCENT / 2 : 0));
      for (const midi of token.pitches) {
        build.events.push({ part, time, midi, duration: token.beats * beat, velocity, swell: token.swell, accent: token.accent, bar: number });
      }
      time += token.beats * beat;
    }
  });
}

function addVoices(build: Build, piece: Piece, bar: Bar, number: number, start: number, beat: number): void {
  const level = bar.level?.voices ?? DEFAULT_LEVEL;
  for (const section of ['men', 'women'] as const) {
    (bar.voices?.[section] ?? []).forEach((text, voice) => {
      const line = parseLine(text);
      fill(piece, number, `${section}_${voice}`, beatsOf(line));
      let time = start;
      for (const token of line.tokens) {
        const velocity = clamp(level * line.share + (token.accent ? ACCENT : 0));
        for (const midi of token.pitches) {
          build.events.push({ part: 'voices', time, midi, duration: token.beats * beat, velocity, section, swell: token.swell, bar: number });
        }
        time += token.beats * beat;
      }
    });
  }
}

function addDrum(build: Build, piece: Piece, bar: Bar, number: number, start: number, beat: number): void {
  if (bar.drum === undefined) return;
  const level = bar.level?.drum ?? DEFAULT_LEVEL;
  const signs = [...bar.drum];
  // Eight or sixteen signs divide any bar evenly; two or four to the beat let a stroke fall on every beat of a bar of three.
  if (![8, 16, 2 * piece.meter, 4 * piece.meter].includes(signs.length)) throw new Error(`bar_not_full:${piece.id}:${number}:drum:${signs.length}`);
  const step = (piece.meter * beat) / signs.length;
  signs.forEach((sign, index) => {
    if (sign === '.') return;
    const hit = DRUM_SIGNS[sign];
    if (!hit) throw new Error(`bad_drum_sign:${piece.id}:${number}:${sign}`);
    const at = start + index * step + DRUM_LOOSE.time * spread(build.random);
    const velocity = clamp(level * hit.weight + DRUM_LOOSE.velocity * spread(build.random));
    build.events.push({ part: 'drum', time: Math.max(0, at), stroke: hit.stroke, velocity, bar: number });
  });
}

export function buildTimeline(piece: Piece): Timeline {
  const build: Build = { events: [], random: seededRandom(piece.seed), lastPipe: undefined, pipeSlur: false };
  const barTimes: number[] = [];
  let start = 0;
  piece.bars.forEach((bar, index) => {
    barTimes.push(start);
    const beat = 60 / piece.tempo / (bar.pace ?? 1);
    addPipe(build, piece, bar, index + 1, start, beat);
    addHarp(build, piece, bar, index + 1, start, beat);
    addEnsemble(build, piece, bar, index + 1, start, beat, 'strings');
    addEnsemble(build, piece, bar, index + 1, start, beat, 'horns');
    addVoices(build, piece, bar, index + 1, start, beat);
    addDrum(build, piece, bar, index + 1, start, beat);
    start += piece.meter * beat;
  });
  barTimes.push(start);
  const events = [...build.events].sort((a, b) => a.time - b.time);
  const parts = PARTS.filter((part) => events.some((event) => event.part === part));
  return { piece, events, barTimes, length: start, parts };
}

export interface Position {
  /** Bar number, counted from 1. */
  readonly bar: number;
  /** Beat in the bar, counted from 1. */
  readonly beat: number;
  readonly section: string;
}

/** Where in the piece a moment lies. A time after the last bar line counts as the last bar ringing out. */
export function positionAt(timeline: Timeline, seconds: number): Position {
  const { barTimes, piece } = timeline;
  let index = 0;
  while (index + 1 < piece.bars.length && (barTimes[index + 1] as number) <= seconds) index++;
  const from = barTimes[index] as number;
  const to = barTimes[index + 1] as number;
  const beat = Math.min(piece.meter, Math.floor(((seconds - from) / (to - from)) * piece.meter) + 1);
  return { bar: index + 1, beat: Math.max(1, beat), section: (piece.bars[index] as Bar).section };
}
