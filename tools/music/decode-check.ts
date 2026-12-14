/**
 * How the three browsers unpack the encoded pieces (step 33): `npm run music:decode-check -- --out <folder> --masters <dir>
 * [--only title_theme,seasons] [--browsers chromium,firefox,webkit]`. For each piece of the folder's index it decodes the
 * `.m4a` with `decodeAudioData` in Chromium, Firefox and WebKit (Playwright), at 48 kHz, and compares it with the master:
 * the decoded length against the master's, and the lag at which the first seconds match best (0 means that nothing was
 * added or lost at the start: the encoder's priming was trimmed). It also says how long each decode took and how much
 * memory the decoded piece takes. Nothing is written but the report it prints and, with `--json <file>`, the numbers.
 * Development only: it needs the masters, so it is never part of the gate.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import type { BrowserType } from '@playwright/test';
import { readIndex } from './music-index.ts';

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
/** Samples compared at the start, and how far a lag is looked for, in frames. */
const SPAN = 96_000;
const REACH = 4_096;

/** The master's first channel, as 32-bit floats, through ffmpeg. */
function masterStart(file: string): { frames: number; first: Float32Array } {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-count_packets', '-show_entries', 'stream=duration_ts', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const frames = Number(probe.stdout.trim());
  const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-t', String((SPAN + REACH) / 48_000), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const bytes = pcm.stdout;
  return { frames, first: new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 4)) };
}

/** The lag, in frames, at which `decoded` matches `master` best over the first `SPAN` frames. */
function lagOf(master: Float32Array, decoded: Float32Array): { lag: number; match: number } {
  let best = { lag: 0, match: -Infinity };
  // Sums of squares from the beginning, so that the energy of any stretch is one subtraction.
  const squares = new Float64Array(decoded.length + 1);
  for (let i = 0; i < decoded.length; i++) squares[i + 1] = (squares[i] as number) + (decoded[i] as number) ** 2;
  let reference = 0;
  for (let i = REACH; i < SPAN; i++) reference += (master[i] ?? 0) ** 2;
  for (let lag = -REACH; lag <= REACH; lag++) {
    let sum = 0;
    for (let i = REACH; i < SPAN; i++) sum += (master[i] ?? 0) * (decoded[i + lag] ?? 0);
    const from = Math.min(decoded.length, REACH + lag);
    const to = Math.min(decoded.length, SPAN + lag);
    const match = sum / Math.sqrt(reference * ((squares[to] as number) - (squares[from] as number)) || 1);
    if (match > best.match) best = { lag, match };
  }
  return best;
}

interface Row {
  readonly browser: string;
  readonly piece: string;
  readonly masterFrames: number;
  readonly decodedFrames: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly lag: number;
  readonly match: number;
  readonly ms: number;
  readonly megabytes: number;
}

const rows: Row[] = [];
const pieces = Object.entries(index.pieces).filter(([id, piece]) => !only || only.includes(id.replace(/^music\./, '')) || only.includes(piece.file));
const starts = new Map<string, { frames: number; first: Float32Array }>();
if (masters) {
  const names = readdirNames(masters);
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
    const base64 = readFileSync(join(out, piece.file)).toString('base64');
    const result = await page.evaluate(
      async ({ base64, span }) => {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        // The page's own constructor: this file is type-checked for Node, which has none.
        const Offline = (globalThis as unknown as { OfflineAudioContext: new (channels: number, length: number, rate: number) => { decodeAudioData(bytes: ArrayBuffer): Promise<{ length: number; sampleRate: number; numberOfChannels: number; getChannelData(channel: number): Float32Array }> } }).OfflineAudioContext;
        const context = new Offline(2, 1, 48_000);
        const began = performance.now();
        const buffer = await context.decodeAudioData(bytes.buffer);
        const ms = performance.now() - began;
        return { frames: buffer.length, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, ms, first: Array.from(buffer.getChannelData(0).subarray(0, span)) };
      },
      { base64, span: SPAN + 2 * REACH },
    );
    const start = starts.get(id);
    const { lag, match } = start ? lagOf(start.first, Float32Array.from(result.first)) : { lag: Number.NaN, match: Number.NaN };
    rows.push({ browser: name, piece: id, masterFrames: start?.frames ?? Math.round(piece.seconds * 48_000), decodedFrames: result.frames, sampleRate: result.sampleRate, channels: result.channels, lag, match, ms: result.ms, megabytes: (result.frames * result.channels * 4) / 2 ** 20 });
  }
  await browser.close();
}

function readdirNames(dir: string): string[] {
  const listing = spawnSync('ls', ['-1', dir], { encoding: 'utf8' });
  return listing.stdout.split('\n').filter(Boolean);
}

console.log('browser   piece                       master frames  decoded  difference  start lag  match   decode ms  MiB');
for (const row of rows) {
  console.log(
    `${row.browser.padEnd(9)} ${row.piece.padEnd(26)} ${String(row.masterFrames).padStart(13)} ${String(row.decodedFrames).padStart(9)} ${String(row.decodedFrames - row.masterFrames).padStart(10)} ${String(row.lag).padStart(10)} ${row.match.toFixed(4).padStart(7)} ${row.ms.toFixed(0).padStart(10)} ${row.megabytes.toFixed(1).padStart(5)}`,
  );
}
if (json) writeFileSync(json, `${JSON.stringify(rows, null, 2)}\n`);
