import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { JOIN } from '../../src/audio/engine/segment.ts';

/**
 * What the browser tests of the album's recordings read (music.spec.ts, music-loop.spec.ts): the music index on disk, and every
 * buffer of more than five seconds that the page hands to the audio clock, logged where `AudioBufferSourceNode.start` is called.
 */

export const TITLE = 'music.title_theme';

interface IndexPiece {
  readonly file: string;
  readonly music: number;
  readonly seconds: number;
  readonly segments: readonly { readonly length: number }[];
}
export const MUSIC_INDEX = JSON.parse(readFileSync('assets/audio/music/index.json', 'utf8')) as { pieces: Record<string, IndexPiece> };

/**
 * The length in samples of each segment of a piece as the deck plays it: the segment and the samples of each join it shares with the
 * segment beside it (`cutOf` in src/audio/engine/segment.ts).
 */
export function segmentLengths(id: string): number[] {
  const segments = MUSIC_INDEX.pieces[id]?.segments ?? [];
  return segments.map((segment, k) => segment.length + (k > 0 ? JOIN : 0) + (k < segments.length - 1 ? JOIN : 0));
}

/** One buffer handed to the audio clock: when, how far into it, its length, channels and rate, the clock then, and its peak. */
export interface Start {
  readonly when: number;
  readonly offset: number;
  readonly length: number;
  readonly channels: number;
  readonly rate: number;
  readonly now: number;
  readonly peak: number;
}

/** Logs every start of a buffer longer than five seconds (a segment of a recording, or an ambient recording), before the game runs. */
export async function installStarts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const world = window as unknown as { __starts: unknown[] };
    world.__starts = [];
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when?: number, offset?: number, duration?: number): void {
      const buffer = this.buffer;
      if (buffer && buffer.duration > 5) {
        const data = buffer.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < data.length; i += 32) peak = Math.max(peak, Math.abs(data[i] ?? 0));
        world.__starts.push({ when: when ?? 0, offset: offset ?? 0, length: buffer.length, channels: buffer.numberOfChannels, rate: buffer.sampleRate, now: this.context.currentTime, peak });
      }
      original.call(this, when, offset, duration);
    };
  });
}

export const starts = (page: Page): Promise<Start[]> => page.evaluate(() => (window as unknown as { __starts?: Start[] }).__starts ?? []);
