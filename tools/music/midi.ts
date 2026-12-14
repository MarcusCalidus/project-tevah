/**
 * A small reader of Standard MIDI Files (format 0 or 1, ticks per quarter note), for the album's tempo map, its bar
 * lines, its section markers and its notes (step 33). No dependency: the file format is simple, and only these four
 * things are read.
 */

export interface Tempo {
  readonly tick: number;
  /** Microseconds per quarter note. */
  readonly micros: number;
}

export interface Meter {
  readonly tick: number;
  readonly numerator: number;
  /** The note value of a beat: 4 for a quarter. */
  readonly denominator: number;
}

export interface Marker {
  readonly tick: number;
  readonly text: string;
}

export interface Note {
  readonly tick: number;
  readonly track: number;
  readonly key: number;
  /** 1 to 127: a note-on with velocity 0 is a note-off and is not listed. */
  readonly velocity: number;
}

export interface Midi {
  readonly format: number;
  /** Ticks per quarter note. */
  readonly division: number;
  /** Track names, by the track's index (`''` where a track has none). */
  readonly names: readonly string[];
  readonly tempos: readonly Tempo[];
  readonly meters: readonly Meter[];
  readonly markers: readonly Marker[];
  /** Every note-on, sorted by tick. */
  readonly notes: readonly Note[];
}

/** The quarter note's length at the beginning of a file without a tempo: 120 beats a minute. */
const DEFAULT_MICROS = 500_000;

class Reader {
  at = 0;
  private readonly bytes: Uint8Array;
  private readonly end: number;
  constructor(bytes: Uint8Array, end: number) {
    this.bytes = bytes;
    this.end = end;
  }
  more(): boolean {
    return this.at < this.end;
  }
  byte(): number {
    if (this.at >= this.end) throw new Error('the MIDI file ends in the middle of an event');
    return this.bytes[this.at++] as number;
  }
  peek(): number {
    if (this.at >= this.end) throw new Error('the MIDI file ends in the middle of an event');
    return this.bytes[this.at] as number;
  }
  /** A variable-length quantity: seven bits a byte, the high bit set on every byte but the last; four bytes at most. */
  vlq(): number {
    let value = 0;
    for (let count = 0; count < 4; count++) {
      const byte = this.byte();
      value = value * 128 + (byte & 0x7f);
      if (byte < 0x80) return value;
    }
    throw new Error('a variable-length number in the MIDI file is longer than four bytes');
  }
  take(length: number): Uint8Array {
    if (this.at + length > this.end) throw new Error('the MIDI file ends in the middle of an event');
    const part = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return part;
  }
}

const text = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);
const word = (bytes: Uint8Array, at: number): number => ((bytes[at] as number) << 8) | (bytes[at + 1] as number);
const long = (bytes: Uint8Array, at: number): number => (((bytes[at] as number) << 24) >>> 0) + ((bytes[at + 1] as number) << 16) + ((bytes[at + 2] as number) << 8) + (bytes[at + 3] as number);
const tag = (bytes: Uint8Array, at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));

/** Reads a Standard MIDI File. Throws on anything it cannot read, with what it is. */
export function readMidi(bytes: Uint8Array): Midi {
  if (bytes.length < 14 || tag(bytes, 0) !== 'MThd') throw new Error('not a MIDI file: no MThd header');
  const headerLength = long(bytes, 4);
  const format = word(bytes, 8);
  const count = word(bytes, 10);
  const division = word(bytes, 12);
  if (format > 1) throw new Error(`MIDI format ${format} is not read here (only 0 and 1)`);
  if (division & 0x8000) throw new Error('a MIDI file timed in SMPTE frames is not read here (only ticks per quarter note)');
  if (division === 0) throw new Error('the MIDI file has 0 ticks per quarter note');
  let at = 8 + headerLength;
  const names: string[] = [];
  const tempos: Tempo[] = [];
  const meters: Meter[] = [];
  const markers: Marker[] = [];
  const notes: Note[] = [];
  for (let track = 0; track < count; track++) {
    if (at + 8 > bytes.length || tag(bytes, at) !== 'MTrk') throw new Error(`track ${track} of the MIDI file has no MTrk header`);
    const length = long(bytes, at + 4);
    const end = at + 8 + length;
    if (end > bytes.length) throw new Error(`track ${track} of the MIDI file is cut short`);
    const read = new Reader(bytes, end);
    read.at = at + 8;
    let tick = 0;
    let running: number | undefined;
    names[track] = '';
    while (read.more()) {
      tick += read.vlq();
      let status = read.peek();
      if (status >= 0x80) read.byte();
      else if (running === undefined) throw new Error(`track ${track}: a data byte with no status before it`);
      else status = running;
      if (status === 0xff) {
        const type = read.byte();
        const data = read.take(read.vlq());
        if (type === 0x51 && data.length === 3) tempos.push({ tick, micros: ((data[0] as number) << 16) | ((data[1] as number) << 8) | (data[2] as number) });
        else if (type === 0x58 && data.length >= 2) meters.push({ tick, numerator: data[0] as number, denominator: 2 ** (data[1] as number) });
        else if (type === 0x06) markers.push({ tick, text: text(data) });
        else if (type === 0x03 && names[track] === '') names[track] = text(data);
        else if (type === 0x2f) break;
        running = undefined;
      } else if (status === 0xf0 || status === 0xf7) {
        read.take(read.vlq());
        running = undefined;
      } else if (status >= 0xf0) {
        throw new Error(`track ${track}: the system message ${status.toString(16)} does not belong in a file`);
      } else {
        running = status;
        const kind = status & 0xf0;
        const first = read.byte();
        const second = kind === 0xc0 || kind === 0xd0 ? 0 : read.byte();
        if (kind === 0x90 && second > 0) notes.push({ tick, track, key: first, velocity: second });
      }
    }
    at = end;
  }
  const byTick = <T extends { readonly tick: number }>(list: T[]): T[] => list.map((item, index) => ({ item, index })).sort((a, b) => a.item.tick - b.item.tick || a.index - b.index).map(({ item }) => item);
  return { format, division, names, tempos: byTick(tempos), meters: byTick(meters), markers: byTick(markers), notes: byTick(notes) };
}

/** Seconds from the file's beginning to `tick`, by its tempo map. */
export function secondsAt(midi: Midi, tick: number): number {
  let seconds = 0;
  let from = 0;
  let micros = DEFAULT_MICROS;
  for (const tempo of midi.tempos) {
    if (tempo.tick >= tick) break;
    seconds += ((tempo.tick - from) * micros) / 1e6 / midi.division;
    from = tempo.tick;
    micros = tempo.micros;
  }
  return seconds + ((tick - from) * micros) / 1e6 / midi.division;
}

/** Ticks of one bar in a meter. */
const barLength = (midi: Midi, meter: { readonly numerator: number; readonly denominator: number }): number => (meter.numerator * midi.division * 4) / meter.denominator;

/**
 * The tick of every bar line, from the first bar's beginning at tick 0: `bars` lines, and the end of the last bar after
 * them. A change of meter takes effect at the bar line at or after it; a file without a meter is in 4/4.
 */
export function barTicks(midi: Midi, bars: number): number[] {
  const lines: number[] = [];
  let tick = 0;
  let meter: { numerator: number; denominator: number } = { numerator: 4, denominator: 4 };
  let next = 0;
  for (let bar = 0; bar <= bars; bar++) {
    while (next < midi.meters.length && (midi.meters[next] as Meter).tick <= tick) meter = midi.meters[next++] as Meter;
    lines.push(tick);
    tick += barLength(midi, meter);
  }
  return lines;
}

/** The seconds of every bar line, as `barTicks`. */
export function barSeconds(midi: Midi, bars: number): number[] {
  return barTicks(midi, bars).map((tick) => secondsAt(midi, tick));
}

/** The bar (counted from 1) in which a tick lies, by the bar lines of `barTicks`. */
export function barOf(lines: readonly number[], tick: number): number {
  let bar = 1;
  while (bar < lines.length - 1 && (lines[bar] as number) <= tick) bar++;
  return bar;
}
