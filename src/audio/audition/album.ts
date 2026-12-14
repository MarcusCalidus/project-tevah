import { CATALOG } from '../catalog.ts';
import type { MusicFiles } from '../engine/album.ts';
import { playTape } from '../engine/deck.ts';
import { decode } from '../engine/decode.ts';
import { createMixer } from '../engine/mixer.ts';
import type { Mixer } from '../engine/mixer.ts';
import { play, scheduleAll } from '../engine/player.ts';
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
  if (!isObject(index) || index['format'] !== 1 || !isObject(index['pieces'])) throw new Error('not a music index of format 1');
  const byName = new Map(files.map((file) => [file.name, file]));
  for (const [id, entry] of Object.entries(index['pieces'])) {
    if (!isObject(entry) || typeof entry['file'] !== 'string') continue;
    const whole = byName.get(entry['file']);
    const { seconds, music, gain, bars, loop } = entry;
    if (!whole || !finite(seconds) || !finite(music) || !finite(gain)) continue;
    const cut = isObject(loop) && typeof loop['file'] === 'string' && finite(loop['seconds']) ? { file: byName.get(loop['file']), seconds: loop['seconds'] } : undefined;
    const piece: TapePiece = { id, seconds, music, gain, ...(Array.isArray(bars) ? { bars: bars as number[] } : {}), ...(cut?.file ? { loop: { seconds: cut.seconds } } : {}) };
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
    read: async (id, cut) => {
      const one = cut === 'loop' ? now.get(id)?.loop : now.get(id)?.whole;
      if (!one) throw new Error(`no ${cut} recording of ${id}`);
      return one.arrayBuffer();
    },
  };
}

/** Unpacks a recording once, on a context of its own: a buffer plays on any context of the same rate. */
async function tapeOf(id: string): Promise<{ tape: Tape<AudioBuffer>; ms: number }> {
  const held = unpacked.get(id);
  if (held) return { tape: held, ms: 0 };
  const one = chosen.get(id);
  if (!one) throw new Error(`no recording of ${id} was chosen`);
  const context = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: SAMPLE_RATE });
  const began = performance.now();
  const whole = await decode(context, await one.whole.arrayBuffer());
  const loop = one.loop ? await decode(context, await one.loop.arrayBuffer()) : undefined;
  const ms = performance.now() - began;
  if (!whole) throw new Error(`${id} could not be unpacked`);
  const tape = { piece: one.piece, whole, ...(loop ? { loop } : {}) };
  unpacked.set(id, tape);
  return { tape, ms };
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
  /** Unpacks a recording and says how long that took and how much memory it holds. */
  async unpack(id: string): Promise<{ ms: number; frames: number; megabytes: number }> {
    unpacked.delete(id);
    const { tape, ms } = await tapeOf(id);
    const frames = tape.whole.length + (tape.loop?.length ?? 0);
    return { ms, frames, megabytes: (frames * 2 * 4) / 2 ** 20 };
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
   * slow download). Gives back what began when, and by what.
   */
  async renderGame(seconds: number, steps: readonly GameStep[], late: Readonly<Record<string, number>> = {}): Promise<Rendered & { begun: string[] }> {
    const begun: string[] = [];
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
    return { ...result, begun };
  },
};

/** The section of the page: the files are chosen, each recording beside its score. */
export function addAlbum(parent: HTMLElement, game: Audio, desk: () => Promise<Mixer>, el: <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K]): void {
  const pick = el('div', 'row');
  const input = el('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.json,.m4a,audio/*';
  input.dataset['role'] = 'album';
  const note = el('small', undefined, 'Choose index.json and the .m4a files that npm run music:import wrote (local/music/), all at once. This page loads none by itself. The game section above then plays them too, as the game would.');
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
