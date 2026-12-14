/**
 * Checks the import's segments against the encoder itself (step 33, round 2): a tiny synthetic WAV (a soft chord, two
 * seconds and a little) is encoded as the import encodes a master, cut into segments of a few frames, and the table is
 * checked against the stream it lists; a second encode must give the same bytes. It needs ffmpeg and ffprobe (and on a
 * Mac uses afconvert as the import does), which CI does not have: run it beside `npm run music:import`. The unit tests
 * check the same table against a stream of known framing.
 *
 *   npm run music:segment-check
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRAME_SAMPLES } from '../../src/audio/engine/segment.ts';
import { encodeStream } from './import.ts';
import { segmentProblems } from './music-index.ts';
import { adtsFrames } from './segments.ts';

/** A WAV file of 16-bit stereo at 48 kHz: a soft chord, `samples` long. */
function wav(samples: number): Uint8Array {
  const data = new DataView(new ArrayBuffer(44 + samples * 4));
  const text = (at: number, value: string): void => [...value].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  data.setUint32(4, 36 + samples * 4, true);
  text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 2, true);
  data.setUint32(24, 48_000, true);
  data.setUint32(28, 48_000 * 4, true);
  data.setUint16(32, 4, true);
  data.setUint16(34, 16, true);
  text(36, 'data');
  data.setUint32(40, samples * 4, true);
  for (let i = 0; i < samples; i++) {
    const t = i / 48_000;
    const value = Math.round(6000 * (Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 330 * t)));
    data.setInt16(44 + i * 4, value, true);
    data.setInt16(46 + i * 4, value, true);
  }
  return new Uint8Array(data.buffer);
}

const dir = mkdtempSync(join(tmpdir(), 'tevah-segments-'));
const problems: string[] = [];
try {
  const samples = 48_000 * 2 + 123;
  const perSegment = 40;
  writeFileSync(join(dir, 'tiny.wav'), wav(samples));
  const apple = process.platform === 'darwin' && spawnSync('which', ['afconvert']).status === 0;
  const segments = encodeStream(join(dir, 'tiny.wav'), join(dir, 'tiny.aac'), 160, apple, dir, samples, perSegment);
  const bytes = new Uint8Array(readFileSync(join(dir, 'tiny.aac')));
  const frames = adtsFrames(bytes);
  const priming = segments[0]?.lead ?? 0;
  problems.push(...segmentProblems(segments, bytes.length, samples / 48_000));
  if (segments.length !== Math.ceil((priming + samples) / (perSegment * FRAME_SAMPLES))) problems.push(`${segments.length} segments, not ${Math.ceil((priming + samples) / (perSegment * FRAME_SAMPLES))}`);
  if (segments.at(-1)?.to !== bytes.length) problems.push('the last segment does not end with the stream');
  if (frames.length * FRAME_SAMPLES < priming + samples) problems.push('the stream holds fewer samples than its priming and the recording');
  encodeStream(join(dir, 'tiny.wav'), join(dir, 'again.aac'), 160, apple, dir, samples, perSegment);
  if (!readFileSync(join(dir, 'again.aac')).equals(Buffer.from(bytes))) problems.push('a second encode gives other bytes');
  console.log(`${apple ? 'afconvert' : 'ffmpeg'}: ${frames.length} frames, priming ${priming}, ${segments.length} segments: ${segments.map((one) => `${one.frames} frames, lead ${one.lead}, ${one.length} samples`).join('; ')}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (problems.length > 0) {
  for (const problem of problems) console.error(`segment check: ${problem}`);
  process.exit(1);
}
console.log('segment check: the segments are the stream, and the encode is the same twice.');
