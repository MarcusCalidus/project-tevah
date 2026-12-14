/**
 * How the three browsers unpack the encoded pieces, segment by segment (step 33, round 2): `npm run music:decode-check --
 * --out <folder> [--masters <dir>] [--only title_theme,seasons] [--browsers chromium,firefox,webkit] [--json <file>]`.
 *
 * For each piece of the folder's index (and its loop cut) it decodes every segment by itself with `decodeAudioData` on a
 * context at 48 kHz in Chromium, Firefox and WebKit (Playwright), as the game does: what each browser gives back for a
 * segment (its frames, and how many samples it dropped at the start), how long each took, and the piece put together
 * from its segments with the game's crossfade at each join (`src/audio/engine/segment.ts`). That piece is compared:
 *
 * - with the whole stream decoded at once in the same browser, sample by sample: the largest difference anywhere, in the
 *   joins and inside the segments (a join that is the recording itself differs by nothing);
 * - with the master, where `--masters` names its folder: its length, and the lag at which the first seconds match best
 *   (0 means that nothing was added or lost at the start).
 *
 * Nothing is written but the report it prints and, with `--json <file>`, the numbers. Development only: it needs the
 * files that `npm run music:import` wrote, so it is never part of the gate.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import type { BrowserType } from '@playwright/test';
import { FRAME_SAMPLES, JOIN, SEGMENT_RATE } from '../../src/audio/engine/segment.ts';
import type { Segment } from '../../src/audio/engine/segment.ts';
import { readIndex } from './music-index.ts';
import { adtsFrames } from './segments.ts';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const out = option('out') ?? 'local/music';
const masters = option('masters');
const only = option('only')?.split(',');
const browsers: Record<string, BrowserType> = { chromium, firefox, webkit };
const chosen = (option('browsers') ?? 'chromium,firefox,webkit').split(',');
const json = option('json');

const index = readIndex(join(out, 'index.json'));
/** Samples compared with the master at the start, and how far a lag is looked for. */
const SPAN = 96_000;
const REACH = 4_096;

/** The master's length, and its first channel's first seconds as 32-bit floats, through ffmpeg. */
function masterStart(file: string): { frames: number; first: Float32Array } {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-count_packets', '-show_entries', 'stream=duration_ts', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const frames = Number(probe.stdout.trim());
  const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-t', String((SPAN + REACH) / 48_000), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const bytes = pcm.stdout;
  return { frames, first: new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 4)) };
}

/** The lag, in samples, at which `decoded` matches `master` best over the first `SPAN` samples. */
function lagOf(master: Float32Array, decoded: Float32Array): { lag: number; match: number } {
  let best = { lag: 0, match: -Infinity };
  const squares = new Float64Array(decoded.length + 1);
  for (let i = 0; i < decoded.length; i++) squares[i + 1] = (squares[i] as number) + (decoded[i] as number) ** 2;
  let reference = 0;
  for (let i = REACH; i < SPAN; i++) reference += (master[i] ?? 0) ** 2;
  for (let lag = -REACH; lag <= REACH; lag++) {
    let sum = 0;
    for (let i = REACH; i < SPAN; i++) sum += (master[i] ?? 0) * (decoded[i + lag] ?? 0);
    const from = Math.min(decoded.length, Math.max(0, REACH + lag));
    const to = Math.min(decoded.length, SPAN + lag);
    const match = sum / Math.sqrt(reference * ((squares[to] as number) - (squares[from] as number)) || 1);
    if (match > best.match) best = { lag, match };
  }
  return best;
}

/** What the page says of one stream. */
interface Decoded {
  /** Per segment: frames given back, samples dropped at the start, milliseconds. */
  readonly segments: readonly { frames: number; dropped: number; ms: number }[];
  /** The whole stream decoded at once: samples, samples dropped, milliseconds. */
  readonly whole: { frames: number; dropped: number; ms: number };
  readonly sampleRate: number;
  readonly channels: number;
  /** Samples of the piece put together from its segments. */
  readonly length: number;
  /** The largest difference from the whole decode, as a sample value: anywhere, within a join, inside the segments. */
  readonly most: number;
  readonly mostAtJoins: number;
  readonly mostInside: number;
  /** The whole decode's RMS, for a level to set the differences against. */
  readonly rms: number;
  /** The first channel's first samples of the piece put together. */
  readonly first: number[];
}

interface Row {
  readonly browser: string;
  readonly piece: string;
  readonly cut: 'whole' | 'loop';
  readonly segments: number;
  readonly masterFrames: number;
  readonly length: number;
  readonly lag: number;
  readonly match: number;
  readonly dropped: string;
  readonly firstMs: number;
  readonly mostMs: number;
  readonly wholeMs: number;
  readonly mostDb: number;
  readonly joinsDb: number;
  readonly insideDb: number;
  readonly segmentMegabytes: number;
}

const db = (value: number): number => (value > 0 ? 20 * Math.log10(value) : -200);

const rows: Row[] = [];
const pieces = Object.entries(index.pieces).filter(([id, piece]) => !only || only.includes(id.replace(/^music\./, '')) || only.includes(piece.file));
const starts = new Map<string, { frames: number; first: Float32Array }>();
if (masters) {
  const names = readdirSync(masters);
  for (const [id] of pieces) {
    const slug = id.replace(/^music\./, '').replace(/_/g, '-');
    const name = names.find((one) => one.endsWith(`-${slug}.wav`));
    if (name) starts.set(id, masterStart(join(masters, name)));
  }
}
for (const name of chosen) {
  const type = browsers[name];
  if (!type) throw new Error(`unknown browser ${name}`);
  const browser = await type.launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><title>decode</title>');
  for (const [id, piece] of pieces) {
    const cuts: ['whole' | 'loop', string, readonly Segment[]][] = [['whole', piece.file, piece.segments]];
    if (piece.loop) cuts.push(['loop', piece.loop.file, piece.loop.segments]);
    for (const [cut, file, segments] of cuts) {
      const bytes = readFileSync(join(out, file));
      const frames = adtsFrames(new Uint8Array(bytes)).length;
      const result: Decoded = await page.evaluate(
        async ({ base64, segments, frames, span, frameSamples, join, rate }) => {
          const binary = atob(base64);
          const all = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) all[i] = binary.charCodeAt(i);
          // The page's own constructor: this file is type-checked for Node, which has none.
          type Buffer = { length: number; sampleRate: number; numberOfChannels: number; getChannelData(channel: number): Float32Array };
          const Offline = (globalThis as unknown as { OfflineAudioContext: new (channels: number, length: number, rate: number) => { decodeAudioData(bytes: ArrayBuffer): Promise<Buffer> } }).OfflineAudioContext;
          const decode = async (bytes: Uint8Array): Promise<{ buffer: Buffer; ms: number }> => {
            const began = performance.now();
            const buffer = await new Offline(2, 1, rate).decodeAudioData(bytes.slice().buffer);
            return { buffer, ms: performance.now() - began };
          };
          const priming = segments[0]?.lead ?? 0;
          const total = segments.reduce((sum, one) => sum + one.length, 0);
          const whole = await decode(all);
          const wholeDropped = frames * frameSamples - whole.buffer.length;
          const wholeStart = priming - wholeDropped;
          const channels = whole.buffer.numberOfChannels;
          const put = Array.from({ length: channels }, () => new Float32Array(total));
          const joinZone = new Uint8Array(total);
          const told: { frames: number; dropped: number; ms: number }[] = [];
          let at = 0;
          for (let k = 0; k < segments.length; k++) {
            const segment = segments[k] as (typeof segments)[number];
            const { buffer, ms } = await decode(all.subarray(segment.from, segment.to));
            const dropped = segment.frames * frameSamples - buffer.length;
            told.push({ frames: buffer.length, dropped, ms });
            const before = k === 0 ? 0 : join;
            const after = k === segments.length - 1 ? 0 : join;
            const start = segment.lead - before - dropped;
            // Each sample of the segment, joins included, weighed as the game's linear ramps weigh it.
            for (let i = -before; i < segment.length + after; i++) {
              const n = at + i;
              if (n < 0 || n >= total) continue;
              let weight = 1;
              if (before > 0 && i < before) weight = (i + before) / (2 * before);
              if (after > 0 && i >= segment.length - after) weight = Math.min(weight, (segment.length + after - i) / (2 * after));
              if (weight < 1) joinZone[n] = 1;
              for (let c = 0; c < channels; c++) {
                const data = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
                const value = start + i + before >= 0 ? (data[start + i + before] ?? 0) : 0;
                (put[c] as Float32Array)[n] = ((put[c] as Float32Array)[n] as number) + weight * value;
              }
            }
            at += segment.length;
          }
          let most = 0;
          let mostAtJoins = 0;
          let mostInside = 0;
          let squares = 0;
          for (let c = 0; c < channels; c++) {
            const reference = whole.buffer.getChannelData(c);
            const made = put[c] as Float32Array;
            for (let n = 0; n < total; n++) {
              const expected = reference[wholeStart + n] ?? 0;
              squares += expected * expected;
              const difference = Math.abs((made[n] as number) - expected);
              if (difference > most) most = difference;
              if (joinZone[n]) mostAtJoins = Math.max(mostAtJoins, difference);
              else mostInside = Math.max(mostInside, difference);
            }
          }
          return {
            segments: told,
            whole: { frames: whole.buffer.length, dropped: wholeDropped, ms: whole.ms },
            sampleRate: whole.buffer.sampleRate,
            channels,
            length: total,
            most,
            mostAtJoins,
            mostInside,
            rms: Math.sqrt(squares / Math.max(1, total * channels)),
            first: Array.from((put[0] as Float32Array).subarray(0, span)),
          };
        },
        { base64: bytes.toString('base64'), segments: segments.map((one) => ({ ...one })), frames, span: SPAN + 2 * REACH, frameSamples: FRAME_SAMPLES, join: JOIN, rate: SEGMENT_RATE },
      );
      const start = cut === 'whole' ? starts.get(id) : undefined;
      const { lag, match } = start ? lagOf(start.first, Float32Array.from(result.first)) : { lag: Number.NaN, match: Number.NaN };
      const drops = [...new Set(result.segments.map((one, k) => (k === 0 ? `first ${one.dropped}` : `${one.dropped}`)))];
      const longest = Math.max(...segments.map((one) => one.length + 2 * JOIN));
      rows.push({
        browser: name,
        piece: id,
        cut,
        segments: segments.length,
        masterFrames: start?.frames ?? Math.round((cut === 'loop' ? (piece.loop?.seconds ?? 0) : piece.seconds) * SEGMENT_RATE),
        length: result.length,
        lag,
        match,
        dropped: `${drops.join('/')}; whole ${result.whole.dropped}`,
        firstMs: result.segments[0]?.ms ?? 0,
        mostMs: Math.max(...result.segments.map((one) => one.ms)),
        wholeMs: result.whole.ms,
        mostDb: db(result.most),
        joinsDb: db(result.mostAtJoins),
        insideDb: db(result.mostInside),
        segmentMegabytes: (longest * result.channels * 4) / 2 ** 20,
      });
    }
  }
  await browser.close();
}

console.log('browser   piece                      cut   segs  master frames  length  diff  start lag  match   first ms  most ms  whole ms  most dBFS  joins  inside  dropped (first/others; whole)');
for (const row of rows) {
  console.log(
    `${row.browser.padEnd(9)} ${row.piece.padEnd(26)} ${row.cut.padEnd(5)} ${String(row.segments).padStart(4)} ${String(row.masterFrames).padStart(14)} ${String(row.length).padStart(8)} ${String(row.length - row.masterFrames).padStart(5)} ${String(row.lag).padStart(10)} ${row.match.toFixed(4).padStart(7)} ${row.firstMs.toFixed(0).padStart(9)} ${row.mostMs.toFixed(0).padStart(8)} ${row.wholeMs.toFixed(0).padStart(9)} ${row.mostDb.toFixed(1).padStart(10)} ${row.joinsDb.toFixed(1).padStart(6)} ${row.insideDb.toFixed(1).padStart(7)}  ${row.dropped}`,
  );
}
if (json) writeFileSync(json, `${JSON.stringify(rows, null, 2)}\n`);
