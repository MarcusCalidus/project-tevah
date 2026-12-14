import { CATALOG } from '../catalog.ts';
import { createAlbum } from '../engine/album.ts';
import type { MusicFiles } from '../engine/album.ts';
import { cutSegment, playTape } from '../engine/deck.ts';
import { decode } from '../engine/decode.ts';
import { createMixer } from '../engine/mixer.ts';
import type { Mixer } from '../engine/mixer.ts';
import { play, scheduleAll } from '../engine/player.ts';
import type { Segment } from '../engine/segment.ts';
import { heldStrip } from '../engine/spool.ts';
import type { Tape, TapePiece } from '../engine/tape.ts';
import type { Playback } from '../engine/transport.ts';
import { createAudio } from '../index.ts';
import type { Audio } from '../index.ts';
import { buildTimeline } from '../music/timeline.ts';

/**
 * The album's recordings on the audition page (step 33, development only): the files that `npm run music:import` made,
 * chosen by hand (this page loads nothing by itself), each beside its synthesized score, played through the game's own
 * chain (the music bus, the limiter, the volume), and rendered ahead of time for measuring, alone or as the game plays
 * them (`renderGame`).
 */

const SAMPLE_RATE = 48_000;
/** Seconds between two looks at a render that runs as the game: the page's timers run in steps of this length. */
const STEP = 0.05;

/** A recording that was chosen: what the index says of it, and its files. */
interface Chosen {
  readonly piece: TapePiece;
  readonly whole: File;
  readonly loop?: File;
}

const chosen = new Map<string, Chosen>();
/** Recordings that were unpacked, for playing on this page and rendering. */
const unpacked = new Map<string, Tape<AudioBuffer>>();

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The recordings of an index and the files that came with it; a piece without its file is left out. */
function takeIndex(index: unknown, files: readonly File[]): void {
  chosen.clear();
  unpacked.clear();
  if (!isObject(index) || index['format'] !== 2 || !isObject(index['pieces'])) throw new Error('not a music index of format 2');
  const byName = new Map(files.map((file) => [file.name, file]));
  for (const [id, entry] of Object.entries(index['pieces'])) {
    if (!isObject(entry) || typeof entry['file'] !== 'string') continue;
    const whole = byName.get(entry['file']);
    const { seconds, music, gain, bars, loop, segments } = entry;
    // The segments as the index lists them; `npm run music:import -- --check` has checked them.
    if (!whole || !finite(seconds) || !finite(music) || !finite(gain) || !Array.isArray(segments)) continue;
    const cut = isObject(loop) && typeof loop['file'] === 'string' && finite(loop['seconds']) && Array.isArray(loop['segments']) ? { file: byName.get(loop['file']), seconds: loop['seconds'], segments: loop['segments'] as Segment[] } : undefined;
    const piece: TapePiece = { id, seconds, music, gain, ...(Array.isArray(bars) ? { bars: bars as number[] } : {}), segments: segments as Segment[], ...(cut?.file ? { loop: { seconds: cut.seconds, segments: cut.segments } } : {}) };
    chosen.set(id, { piece, whole, ...(cut?.file ? { loop: cut.file } : {}) });
  }
}

/** The chosen recordings as the controller hands them in: all of them there. */
function asFiles(): MusicFiles {
  const now = new Map(chosen);
  return {
    pieces: [...now.values()].map(({ piece }) => piece),
    has: (id) => now.has(id),
    arrived: (id) => (now.has(id) ? Promise.resolve() : Promise.reject(new Error(`no recording of ${id}`))),
    read: async (id, cut, from, to) => {
      const one = cut === 'loop' ? now.get(id)?.loop : now.get(id)?.whole;
      if (!one) throw new Error(`no ${cut} recording of ${id}`);
      return one.slice(from, to).arrayBuffer();
    },
  };
}

/** What unpacking a recording took: in all, and for its first segment, and the most a segment took. */
interface Unpacked {
  readonly tape: Tape<AudioBuffer>;
  readonly ms: number;
  readonly firstMs: number;
  readonly mostMs: number;
  readonly frames: number;
  readonly segmentFrames: number;
}

/** Unpacks every segment of a cut, one after the other, on a context of its own at the recordings' rate. */
async function unpackCut(file: File, segments: readonly Segment[], times: number[]): Promise<(AudioBuffer | undefined)[]> {
  const context = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: SAMPLE_RATE });
  const sounds: (AudioBuffer | undefined)[] = [];
  for (const [k, segment] of segments.entries()) {
    const began = performance.now();
    const decoded = await decode(context, await file.slice(segment.from, segment.to).arrayBuffer());
    sounds.push(decoded && cutSegment(decoded, segment, k, segments.length));
    times.push(performance.now() - began);
  }
  return sounds;
}

/** Unpacks a recording once, whole, segment by segment: for rendering ahead and for this page; a buffer plays on any context. */
async function tapeOf(id: string): Promise<Unpacked> {
  const one = chosen.get(id);
  if (!one) throw new Error(`no recording of ${id} was chosen`);
  const held = unpacked.get(id);
  if (held) return { tape: held, ms: 0, firstMs: 0, mostMs: 0, frames: 0, segmentFrames: 0 };
  const times: number[] = [];
  const whole = await unpackCut(one.whole, one.piece.segments, times);
  const loop = one.loop && one.piece.loop ? await unpackCut(one.loop, one.piece.loop.segments, times) : undefined;
  if (whole.some((sound) => sound === undefined)) throw new Error(`${id} could not be unpacked`);
  const tape: Tape<AudioBuffer> = { piece: one.piece, whole: heldStrip(one.piece.segments, whole), ...(loop && one.piece.loop ? { loop: heldStrip(one.piece.loop.segments, loop) } : {}), cue: () => undefined };
  unpacked.set(id, tape);
  const lengths = [...whole, ...(loop ?? [])].map((sound) => sound?.length ?? 0);
  return { tape, ms: times.reduce((a, b) => a + b, 0), firstMs: times[0] ?? 0, mostMs: Math.max(0, ...times), frames: lengths.reduce((a, b) => a + b, 0), segmentFrames: Math.max(0, ...lengths) };
}

/** What a render gives back: its samples, and the most the limiter took off, read twenty times a second. */
export interface Rendered {
  readonly sampleRate: number;
  readonly channels: Float32Array[];
  /** Decibels the limiter took off at its most, and at each look, from the first. */
  readonly reduction: number;
  readonly reductions: number[];
}

type Timer = { at: number; every: number | undefined; run: () => void };

/**
 * Renders `seconds` ahead of time while the page's timers run by the render's clock, in steps of `STEP`: the game's
 * players plan by timers, which would otherwise run by the wall clock while the render runs far faster. At each step the
 * timers that are due run, then `step(now)`, and then whatever unpacking is under way is waited for. The page's own
 * timers are put back afterwards.
 */
async function renderWithTimers(seconds: number, setup: (context: OfflineAudioContext) => Mixer | Promise<Mixer>, step: (now: number) => void | Promise<void>, busy: () => Promise<void>): Promise<Rendered> {
  const offline = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * SAMPLE_RATE), sampleRate: SAMPLE_RATE });
  const own = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const timers = new Map<number, Timer>();
  let next = 1;
  const add = (run: () => void, ms: number | undefined, every: boolean): number => {
    const id = next++;
    const length = Math.max(0, (ms ?? 0) / 1000);
    timers.set(id, { at: offline.currentTime + length, every: every ? Math.max(length, 0.001) : undefined, run });
    return id;
  };
  const patched = globalThis as unknown as Record<string, unknown>;
  patched['setInterval'] = (run: () => void, ms?: number) => add(run, ms, true);
  patched['setTimeout'] = (run: () => void, ms?: number) => add(run, ms, false);
  patched['clearInterval'] = (id: number) => void timers.delete(id);
  patched['clearTimeout'] = (id: number) => void timers.delete(id);
  const reductions: number[] = [];
  try {
    const mixer = await setup(offline);
    const steps = Math.floor(seconds / STEP) - 1;
    for (let k = 1; k <= steps; k++) {
      void offline.suspend(k * STEP).then(async () => {
        const now = offline.currentTime;
        for (const [id, timer] of [...timers]) {
          if (timer.at > now + 1e-9 || !timers.has(id)) continue;
          if (timer.every === undefined) timers.delete(id);
          else timer.at += timer.every * Math.max(1, Math.ceil((now - timer.at) / timer.every + 1e-9));
          timer.run();
        }
        await step(now);
        await busy();
        reductions.push(mixer.limiter.reduction);
        await offline.resume();
      });
    }
    const buffer = await offline.startRendering();
    return { sampleRate: buffer.sampleRate, channels: [buffer.getChannelData(0), buffer.getChannelData(1)], reduction: Math.min(0, ...reductions), reductions };
  } finally {
    Object.assign(globalThis, own);
  }
}

/** A step of a render as the game: at `at` seconds, a call to the game's sound, as the controller makes it. */
export interface GameStep {
  readonly at: number;
  readonly call: 'playMusic' | 'playRotation' | 'playInterlude' | 'endInterlude' | 'stopMusic' | 'hold' | 'release' | 'useRecorded' | 'noRecordings';
  readonly args?: readonly unknown[];
}

/** For measuring from a script: what this part of the page hands to `window.tevahAudition`. */
export const albumMeasures = {
  recordedIds: (): string[] => [...chosen.keys()],
  /**
   * Unpacks a recording, segment by segment, and says how long that took (in all, its first segment, the slowest) and how
   * much memory one segment and all of them hold.
   */
  async unpack(id: string): Promise<{ ms: number; firstMs: number; mostMs: number; frames: number; megabytes: number; segmentMegabytes: number; segments: number }> {
    unpacked.delete(id);
    const { ms, firstMs, mostMs, frames, segmentFrames, tape } = await tapeOf(id);
    return { ms, firstMs, mostMs, frames, megabytes: (frames * 2 * 4) / 2 ** 20, segmentMegabytes: (segmentFrames * 2 * 4) / 2 ** 20, segments: tape.piece.segments.length };
  },
  /**
   * How long the game takes to have a piece ready that nothing prepared (a piece that comes without warning): an album of
   * its own over the chosen files, asked for the piece as the game asks for it, at `from` seconds, timed until the segment
   * it begins with is unpacked, as the game unpacks it (on a context at the recordings' rate). The game then begins it at
   * its next look, within a tenth of a second, a lead of 0.12 s ahead (`defer.ts`).
   */
  async readyIn(id: string, from = 0): Promise<{ ms: number; unpacked: readonly string[] }> {
    const context = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: SAMPLE_RATE });
    const album = createAlbum(asFiles(), async (bytes, segment, k, count) => {
      const decoded = await decode(context, bytes);
      return decoded && cutSegment(decoded, segment, k, count);
    });
    const one = chosen.get(id);
    if (!one) throw new Error(`no recording of ${id} was chosen`);
    const began = performance.now();
    album.cue(id, from);
    album.prepare({ piece: { id, tempo: 60, meter: 4, bars: [], seed: 1 } as unknown as Parameters<typeof album.prepare>[0]['piece'], events: [], barTimes: [0], length: one.piece.music, parts: [] }, true);
    while (album.state(id) !== 'ready') {
      if (album.state(id) === 'failed') throw new Error(`${id} could not be unpacked`);
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    return { ms: performance.now() - began, unpacked: album.unpacked() };
  },
  /** Renders a recording alone through the game's chain, from `from`, looped for `seconds` if asked. */
  async renderRecorded(id: string, options: { readonly seconds?: number; readonly from?: number; readonly loop?: boolean } = {}): Promise<Rendered> {
    const { tape } = await tapeOf(id);
    const entry = CATALOG.find((one) => one.id === id);
    if (!entry) throw new Error(`unknown_entry:${id}`);
    const seconds = options.seconds ?? tape.piece.seconds + 0.5;
    let playback: Playback | undefined;
    return renderWithTimers(
      seconds,
      (context) => {
        const mixer = createMixer(context);
        playback = playTape(mixer, tape, entry.piece, { loop: options.loop ?? false, ...(options.from ? { from: options.from } : {}) });
        return mixer;
      },
      () => undefined,
      () => Promise.resolve(),
    ).finally(() => playback?.stop(0));
  },
  /** Renders a synthesized score alone through the same chain, as the game plays it. */
  async renderScore(id: string, seconds?: number): Promise<Rendered> {
    const entry = CATALOG.find((one) => one.id === id);
    if (!entry) throw new Error(`unknown_entry:${id}`);
    const timeline = buildTimeline(entry.piece);
    const length = seconds ?? timeline.length + entry.piece.tail + 0.5;
    return renderWithTimers(
      length,
      (context) => {
        const mixer = createMixer(context);
        scheduleAll(mixer, timeline, 0.05, []);
        return mixer;
      },
      () => undefined,
      () => Promise.resolve(),
    );
  },
  /**
   * Renders the game's sound as the controller drives it: the steps at their seconds, with the chosen recordings handed
   * in at the first `useRecorded` step. `late` names recordings whose bytes arrive only at a given second (as from a
   * slow download). Gives back what began when, and by what; how many joins of the recordings were late; and the most
   * segments that were unpacked at once, with what they were.
   */
  async renderGame(seconds: number, steps: readonly GameStep[], late: Readonly<Record<string, number>> = {}): Promise<Rendered & { begun: string[]; lateJoins: number; mostUnpacked: readonly string[] }> {
    const begun: string[] = [];
    let mostUnpacked: readonly string[] = [];
    const busy = new Set<Promise<unknown>>();
    let game: Audio | undefined;
    let now = 0;
    const files = asFiles();
    /** Who waits for bytes that arrive late, told at the step at which they arrive. */
    const waiting: { readonly id: string; readonly resolve: () => void }[] = [];
    const delayed: MusicFiles = {
      pieces: files.pieces,
      has: (id) => files.has(id) && now >= (late[id] ?? 0),
      arrived: async (id) => {
        await files.arrived(id);
        if (now < (late[id] ?? 0)) await new Promise<void>((resolve) => waiting.push({ id, resolve }));
      },
      read: files.read,
    };
    let mixer: Mixer | undefined;
    const pending = [...steps].sort((a, b) => a.at - b.at);
    const result = await renderWithTimers(
      seconds,
      async (context) => {
        game = createAudio({
          context: () => context,
          clock: () => context.currentTime,
          unpack: (on, bytes) => {
            const unpacking = decode(on, bytes);
            busy.add(unpacking);
            void unpacking.finally(() => busy.delete(unpacking));
            return unpacking;
          },
          begun: (id, by) => begun.push(`${context.currentTime.toFixed(2)} ${id} ${by}`),
          mixed: (made) => (mixer = made),
        });
        await game.unlock();
        if (!mixer) throw new Error('the game made no mixer');
        return mixer;
      },
      (at) => {
        now = at;
        const held = game?.unpacked() ?? [];
        if (held.length > mostUnpacked.length) mostUnpacked = held;
        for (const one of waiting.splice(0)) {
          if (now >= (late[one.id] ?? 0)) one.resolve();
          else waiting.push(one);
        }
        while (pending.length > 0 && (pending[0] as GameStep).at <= at + 1e-9) {
          const { call, args = [] } = pending.shift() as GameStep;
          const sound = game as Audio;
          if (call === 'useRecorded') sound.useRecorded(delayed);
          else if (call === 'noRecordings') sound.useRecorded(undefined);
          else (sound[call] as (...values: unknown[]) => void)(...args);
        }
      },
      async () => {
        // Bytes that arrive now, and unpacking that is under way, are let finish before the render goes on.
        for (let round = 0; round < 3; round++) await new Promise<void>((resolve) => queueMicrotask(resolve));
        while (busy.size > 0) await Promise.all([...busy]);
      },
    );
    return { ...result, begun, lateJoins: game?.lateJoins() ?? 0, mostUnpacked };
  },
};

/** The section of the page: the files are chosen, each recording beside its score. */
export function addAlbum(parent: HTMLElement, game: Audio, desk: () => Promise<Mixer>, el: <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K]): void {
  const pick = el('div', 'row');
  const input = el('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.json,.aac,audio/*';
  input.dataset['role'] = 'album';
  const note = el('small', undefined, 'Choose index.json and the .aac files that npm run music:import wrote (local/music/), all at once. This page loads none by itself. The game section above then plays them too, as the game would.');
  const status = el('small', undefined, '');
  pick.append(el('div', 'name', 'The album’s recordings'), input, note, status);
  const list = el('div');
  let playing: Playback | undefined;

  const show = (): void => {
    list.replaceChildren();
    for (const [id, { piece }] of chosen) {
      const row = el('div', 'row');
      const name = el('div', 'name');
      const bars = piece.bars ? `${piece.bars.length} bars known` : 'bars not known: goes on where it was set aside';
      name.append(el('code', undefined, id), el('small', undefined, ` ${piece.seconds.toFixed(1)} s, music ${piece.music.toFixed(1)} s, ${bars}, played ${piece.gain} dB louder`));
      const loop = el('input');
      loop.type = 'checkbox';
      const loopLabel = el('label');
      loopLabel.append(loop, 'Loop');
      const button = (text: string, action: () => Promise<void> | void): HTMLButtonElement => {
        const node = el('button', undefined, text);
        node.type = 'button';
        node.addEventListener('click', () => void action());
        return node;
      };
      const entry = CATALOG.find((one) => one.id === id);
      row.append(
        name,
        button('Play recording', async () => {
          playing?.stop();
          const to = await desk();
          const { tape } = await tapeOf(id);
          if (entry) playing = playTape(to, tape, entry.piece, { loop: loop.checked });
        }),
        button('Play score', async () => {
          playing?.stop();
          const to = await desk();
          if (entry) playing = play(to, buildTimeline(entry.piece), { loop: loop.checked });
        }),
        button('Stop', () => {
          playing?.stop();
          playing = undefined;
        }),
        loopLabel,
      );
      loop.addEventListener('change', () => playing?.setLoop(loop.checked));
      list.append(row);
    }
  };
  const take = async (files: FileList | null | undefined): Promise<void> => {
    if (!files || files.length === 0) return;
    const all = [...files];
    const index = all.find((file) => file.name === 'index.json');
    if (!index) {
      status.textContent = ' No index.json among the files.';
      return;
    }
    try {
      takeIndex(JSON.parse(await index.text()), all);
      game.useRecorded(chosen.size > 0 ? asFiles() : undefined);
      status.textContent = ` ${chosen.size} recordings chosen and handed to the game.`;
      show();
    } catch (error) {
      status.textContent = ` ${error instanceof Error ? error.message : String(error)}`;
    }
  };
  input.addEventListener('change', () => void take(input.files));
  pick.addEventListener('dragover', (event) => event.preventDefault());
  pick.addEventListener('drop', (event) => {
    event.preventDefault();
    void take(event.dataTransfer?.files);
  });
  parent.append(pick, list);
}
