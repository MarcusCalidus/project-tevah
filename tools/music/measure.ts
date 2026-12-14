/**
 * Measures the album's recordings as the game plays them (step 33): every piece rendered ahead of time on the audition
 * page through the game's chain (music bus, limiter, volume), the synthesized building music beside them for the level,
 * the joins of looped pieces, and the game's own sound in a few situations. Development only: it needs the files that
 * `npm run music:import` wrote, and a browser.
 *
 *   npm run music:measure -- [--music local/music] [--out tools/out/step33] [--port 4187] [--only music.seasons,...]
 *                            [--sections scores,pieces,joins,game,ready]
 *
 * `ready` (round 2) is timed in Chromium, Firefox and WebKit: how long a piece that nothing prepared takes until the
 * segment it begins with is unpacked, from its top and from a bar in its middle.
 *
 * It starts the development server on its port (stopped again by its process id at the end), opens the audition page in
 * Chromium, hands it the files by its file input (the page asks for nothing by itself), and writes each render as a WAV
 * file into the output folder, which git ignores, with `measure.json` and a short table. Loudness and true peak are
 * ffmpeg's ebur128.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readIndex } from './music-index.ts';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};
const MUSIC = resolve(option('music') ?? 'local/music');
const OUT = resolve(option('out') ?? 'tools/out/step33');
const PORT = Number(option('port') ?? 4187);
const ONLY = option('only')?.split(',');
/** Which parts to measure: all of them without `--sections` (scores, pieces, joins, game, ready). */
const SECTIONS = new Set(option('sections')?.split(',') ?? ['scores', 'pieces', 'joins', 'game', 'ready']);
/** The pieces the synthesized building music is: what the recordings' level is set against. */
const BUILDING = ['music.seasons', 'music.clearing', 'music.frame', 'music.decks', 'music.compartments', 'music.coating', 'music.window', 'music.stores'];
/** The breath between two playings of a looped recording without a loop cut (`REST` in src/audio/engine/tape.ts). */
const REST = 2.5;
/** The lead before the first sound (`LEAD` in tape.ts). */
const LEAD = 0.12;

mkdirSync(OUT, { recursive: true });
const index = readIndex(join(MUSIC, 'index.json'));

interface Level {
  readonly lufs: number;
  readonly peak: number;
  /** Momentary loudness (400 ms), every 100 ms, from ffmpeg: [seconds, LUFS]. */
  readonly momentary: [number, number][];
  /** Short-term loudness (3 s), every 100 ms. */
  readonly shortTerm: [number, number][];
}

/** Writes a float WAV of two channels. */
function writeWav(file: string, rate: number, left: Float32Array, right: Float32Array): void {
  const frames = left.length;
  const data = Buffer.alloc(frames * 8);
  for (let i = 0; i < frames; i++) {
    data.writeFloatLE(left[i] as number, i * 8);
    data.writeFloatLE(right[i] as number, i * 8 + 4);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 8, 28);
  head.writeUInt16LE(8, 32);
  head.writeUInt16LE(32, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([head, data]));
}

function level(file: string): Level {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-i', file, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 1 << 28 });
  const log = result.stderr.toString();
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const momentary: [number, number][] = [];
  const shortTerm: [number, number][] = [];
  for (const match of log.matchAll(/t:\s*([\d.]+)\s+TARGET:[^M]*M:\s*(-?[\d.]+|-inf)\s+S:\s*(-?[\d.]+|-inf)/g)) {
    const t = Number(match[1]);
    momentary.push([t, Number(match[2])]);
    shortTerm.push([t, Number(match[3])]);
  }
  return {
    lufs: Number(/I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1]),
    peak: Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1]),
    momentary,
    shortTerm,
  };
}

interface Rendered {
  readonly sampleRate: number;
  /**
   * Decibels the limiter took off at its most, from the third second on. Chromium's limiter starts with a reduction of
   * about 14 dB that falls away over the first two seconds whatever is played (silence too): that is left out.
   */
  readonly reduction: number;
  readonly reductions: number[];
  readonly begun?: string[] | undefined;
  /** For the game's sound: the joins of a recording that were late, and the most segments unpacked at once. */
  readonly lateJoins?: number | undefined;
  readonly mostUnpacked?: readonly string[] | undefined;
  readonly frames: number;
}
/** The looks at the limiter before this one are left out (twenty a second: three seconds). */
const SETTLED = 60;

/** Runs a render on the page, fetches its samples in pieces, writes them, and measures them. */
async function render(page: Page, name: string, call: string): Promise<Rendered & Level & { file: string }> {
  const meta = await page.evaluate(async (code) => {
    const audition = (globalThis as unknown as { tevahAudition: Record<string, (...values: unknown[]) => Promise<{ sampleRate: number; channels: Float32Array[]; reduction: number; reductions: number[]; begun?: string[]; lateJoins?: number; mostUnpacked?: string[] }>> }).tevahAudition;
    const result = await (new Function('audition', `return ${code};`) as (a: unknown) => Promise<{ sampleRate: number; channels: Float32Array[]; reduction: number; reductions: number[]; begun?: string[]; lateJoins?: number; mostUnpacked?: string[] }>)(audition);
    (globalThis as unknown as { last: unknown }).last = result;
    return { sampleRate: result.sampleRate, reductions: result.reductions, begun: result.begun, lateJoins: result.lateJoins, mostUnpacked: result.mostUnpacked, frames: result.channels[0]?.length ?? 0 };
  }, call);
  const reduction = Math.min(0, ...meta.reductions.slice(SETTLED));
  const CHUNK = 1 << 20;
  const channels = [new Float32Array(meta.frames), new Float32Array(meta.frames)];
  for (let channel = 0; channel < 2; channel++) {
    for (let from = 0; from < meta.frames; from += CHUNK) {
      const base64 = await page.evaluate(
        ({ channel, from, CHUNK }) => {
          const samples = (globalThis as unknown as { last: { channels: Float32Array[] } }).last.channels[channel] as Float32Array;
          const part = samples.subarray(from, from + CHUNK);
          const bytes = new Uint8Array(part.buffer, part.byteOffset, part.byteLength);
          let text = '';
          for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return btoa(text);
        },
        { channel, from, CHUNK },
      );
      const bytes = Buffer.from(base64, 'base64');
      (channels[channel] as Float32Array).set(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4), from);
    }
  }
  const file = join(OUT, `${name}.wav`);
  writeWav(file, meta.sampleRate, channels[0] as Float32Array, channels[1] as Float32Array);
  return { ...meta, reduction, ...level(file), file };
}

const round = (value: number, places = 1): number => Number(value.toFixed(places));
/** The loudness curve around a moment, every half second. */
const around = (curve: readonly [number, number][], at: number, reach = 6): [number, number][] => curve.filter(([t]) => t >= at - reach && t <= at + reach && Math.round(t * 10) % 5 === 0).map(([t, v]) => [round(t - at, 1), v]);

async function main(): Promise<void> {
  const server = spawn(join('node_modules', '.bin', 'vite'), ['--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
  // What was measured before stays, part by part, and each part is written as soon as it is done.
  const reportFile = join(OUT, 'measure.json');
  const report: Record<string, unknown> = existsSync(reportFile) ? (JSON.parse(readFileSync(reportFile, 'utf8')) as Record<string, unknown>) : {};
  const save = (): void => writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  try {
    const address = `http://127.0.0.1:${PORT}/src/audio/audition/index.html`;
    for (let tries = 0; ; tries++) {
      const ok = await fetch(`http://127.0.0.1:${PORT}/src/audio/audition/index.html`).then((answer) => answer.ok, () => false);
      if (ok) break;
      if (tries > 100 || server.exitCode !== null) throw new Error(`the development server did not answer on port ${PORT}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const browser = await chromium.launch();
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error(`page: ${error.message}`));
    await page.goto(address);
    const files = readdirSync(MUSIC).filter((name) => name === 'index.json' || name.endsWith('.aac')).map((name) => join(MUSIC, name));
    await page.locator('input[data-role="album"]').setInputFiles(files);
    await page.waitForFunction(() => (globalThis as unknown as { tevahAudition: { recordedIds(): string[] } }).tevahAudition.recordedIds().length > 0);

    // The synthesized building music: the level the recordings are set against.
    const scores: Record<string, unknown> = {};
    for (const id of SECTIONS.has('scores') ? BUILDING : []) {
      if (ONLY && !ONLY.includes(id)) continue;
      const measured = await render(page, `score-${id.slice(6)}`, `audition.renderScore(${JSON.stringify(id)})`);
      scores[id] = { lufs: measured.lufs, peak: measured.peak, reduction: round(measured.reduction, 2) };
      console.log(`score ${id}: ${measured.lufs} LUFS, ${measured.peak} dBTP, limiter ${measured.reduction.toFixed(2)} dB`);
    }
    if (SECTIONS.has('scores')) report['scores'] = scores;
    save();

    // Every recording alone, as the game plays it.
    const pieces: Record<string, unknown> = {};
    for (const [id, piece] of SECTIONS.has('pieces') ? Object.entries(index.pieces) : []) {
      if (ONLY && !ONLY.includes(id)) continue;
      const unpack = await page.evaluate((one) => (globalThis as unknown as { tevahAudition: { unpack(id: string): Promise<{ ms: number; firstMs: number; mostMs: number; megabytes: number; segmentMegabytes: number; segments: number }> } }).tevahAudition.unpack(one), id);
      const measured = await render(page, `recording-${id.slice(6)}`, `audition.renderRecorded(${JSON.stringify(id)})`);
      pieces[id] = { seconds: piece.seconds, bytes: piece.bytes, masterLufs: piece.lufs, masterPeak: piece.peak, gain: piece.gain, lufs: measured.lufs, peak: measured.peak, reduction: round(measured.reduction, 2), segments: unpack.segments, unpackMs: Math.round(unpack.ms), firstSegmentMs: Math.round(unpack.firstMs), slowestSegmentMs: Math.round(unpack.mostMs), megabytes: round(unpack.megabytes, 1), segmentMegabytes: round(unpack.segmentMegabytes, 1) };
      console.log(`recording ${id}: ${measured.lufs} LUFS, ${measured.peak} dBTP, limiter ${measured.reduction.toFixed(2)} dB, ${unpack.segments} segments unpacked in ${Math.round(unpack.ms)} ms (first ${Math.round(unpack.firstMs)}, slowest ${Math.round(unpack.mostMs)})`);
    }
    if (SECTIONS.has('pieces')) report['pieces'] = pieces;
    save();

    // The joins of looped pieces: the loudness from six seconds before the next playing to six after.
    const joins: Record<string, unknown> = {};
    for (const id of SECTIONS.has('joins') ? ['music.title_theme', 'music.seasons', 'music.market'] : []) {
      const piece = index.pieces[id];
      if (!piece || (ONLY && !ONLY.includes(id))) continue;
      const join = LEAD + piece.music + REST;
      const measured = await render(page, `loop-${id.slice(6)}`, `audition.renderRecorded(${JSON.stringify(id)}, { loop: true, seconds: ${join + 14} })`);
      const near = (curve: readonly [number, number][], from: number, to: number): number => Math.max(...curve.filter(([t]) => t >= from && t <= to).map(([, v]) => v));
      joins[id] = {
        join: round(join, 2),
        shortTerm: around(measured.shortTerm, join),
        momentary: around(measured.momentary, join),
        // The loudest short-term loudness across the join, beside the loudest of the piece's last bars and of its first bars.
        acrossJoin: near(measured.shortTerm, join - 1, join + 6),
        lastBars: near(measured.shortTerm, join - REST - 8, join - REST),
        firstBars: near(measured.shortTerm, LEAD + 3, LEAD + 10),
        peak: measured.peak,
        reduction: round(measured.reduction, 2),
      };
      console.log(`loop ${id}: join at ${join.toFixed(2)} s; short-term across it ${JSON.stringify(joins[id])}`);
    }
    if (SECTIONS.has('joins')) report['joins'] = joins;
    save();

    if (SECTIONS.has('game')) {
      const game: Record<string, unknown> = {};
      const scenario = async (name: string, seconds: number, steps: unknown[], late: Record<string, number> = {}): Promise<void> => {
        const measured = await render(page, `game-${name}`, `audition.renderGame(${seconds}, ${JSON.stringify(steps)}, ${JSON.stringify(late)})`);
        game[name] = { begun: measured.begun, lufs: measured.lufs, peak: measured.peak, reduction: round(measured.reduction, 2), lateJoins: measured.lateJoins ?? 0, mostUnpacked: measured.mostUnpacked ?? [], shortTerm: measured.shortTerm.filter(([t]) => Math.round(t * 10) % 10 === 0) };
        console.log(`game ${name}: ${JSON.stringify(measured.begun)}, ${measured.lufs} LUFS, ${measured.peak} dBTP, limiter ${measured.reduction.toFixed(2)} dB, late joins ${measured.lateJoins ?? 0}, at most ${measured.mostUnpacked?.length ?? 0} segments unpacked (${(measured.mostUnpacked ?? []).join(', ')})`);
      };
      // A hold in the middle of a piece (an instruction panel), and the release: it goes on from the bar it was in.
      await scenario('hold-release', 50, [{ at: 0, call: 'useRecorded' }, { at: 0.1, call: 'playMusic', args: ['music.seasons', { loop: true }] }, { at: 20.3, call: 'hold' }, { at: 26, call: 'release' }]);
      // Two pieces of a rotation, with a pause between them.
      const clearing = index.pieces['music.clearing'];
      await scenario('rotation', Math.ceil((clearing?.seconds ?? 160) + 25), [{ at: 0, call: 'useRecorded' }, { at: 0.1, call: 'playRotation', args: [['music.clearing', 'music.frame'], { pauseMs: 10_000 }] }]);
      // A piece asked for before its recording is there: its score plays; the next piece is the recording.
      await scenario('before-ready', 50, [{ at: 0, call: 'useRecorded' }, { at: 0.1, call: 'playMusic', args: ['music.seasons', { loop: true }] }, { at: 25, call: 'playMusic', args: ['music.window'] }], { 'music.seasons': 10 });
      // The cue for a finished stage over a recording: the recording waits, the cue plays, the recording goes on.
      await scenario('cue', 45, [{ at: 0, call: 'useRecorded' }, { at: 0.1, call: 'playMusic', args: ['music.seasons', { loop: true }] }, { at: 15, call: 'playInterlude', args: ['sound.stage_checked'] }]);
      // Danger in between, over the building music: no louder than the rest.
      await scenario('danger', 60, [{ at: 0, call: 'useRecorded' }, { at: 0.1, call: 'playMusic', args: ['music.seasons', { loop: true }] }, { at: 15, call: 'playInterlude', args: ['music.danger', { loop: true }] }, { at: 45, call: 'endInterlude' }]);
      report['game'] = game;
      save();
    }
    await browser.close();

    if (SECTIONS.has('ready')) {
      const ready: Record<string, unknown> = {};
      for (const [name, type] of Object.entries({ chromium, firefox, webkit })) {
        const other = await type.launch();
        const tab = await other.newPage();
        await tab.goto(address);
        await tab.locator('input[data-role="album"]').setInputFiles(files);
        await tab.waitForFunction(() => (globalThis as unknown as { tevahAudition: { recordedIds(): string[] } }).tevahAudition.recordedIds().length > 0);
        const rows: Record<string, { top: number; middle: number; middleAt: number }> = {};
        for (const [id, piece] of Object.entries(index.pieces)) {
          if (ONLY && !ONLY.includes(id)) continue;
          const middleAt = piece.bars?.[Math.floor(piece.bars.length / 2)] ?? piece.music / 2;
          const time = (from: number): Promise<number> => tab.evaluate(async ({ id, from }) => (await (globalThis as unknown as { tevahAudition: { readyIn(id: string, from: number): Promise<{ ms: number }> } }).tevahAudition.readyIn(id, from)).ms, { id, from });
          rows[id] = { top: Math.round(await time(0)), middle: Math.round(await time(middleAt)), middleAt: round(middleAt, 2) };
        }
        const all = Object.values(rows).flatMap((row) => [row.top, row.middle]).sort((a, b) => a - b);
        ready[name] = { median: all[Math.floor(all.length / 2)], most: all.at(-1), pieces: rows };
        console.log(`ready ${name}: a piece nothing prepared has its first segment unpacked in ${all[0]} to ${all.at(-1)} ms (median ${all[Math.floor(all.length / 2)]})`);
        await other.close();
      }
      report['ready'] = ready;
      save();
    }
  } finally {
    if (server.pid !== undefined) process.kill(server.pid);
  }
}

await main();
