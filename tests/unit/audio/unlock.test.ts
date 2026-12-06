import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** What the test uses of the game's sound (`Audio` in src/audio/index.ts). */
interface Sound {
  unlock(): Promise<void>;
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  stopMusic(options?: { readonly fadeMs?: number }): void;
  setVolume(volume: number): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

const file = (...parts: string[]): string => join(process.cwd(), 'src', 'audio', ...parts);

/**
 * The game's sound on stand-ins: an audio context that only keeps its state, a mixer that only notes its volume,
 * and instruments that write down which piece was started on them.
 */
async function sound(refuses = 0) {
  const context = { made: 0, state: 'suspended', resumed: 0, suspended: 0, refuses };
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        context.made++;
      }
      get state(): string {
        return context.state;
      }
      resume(): Promise<void> {
        context.resumed++;
        if (context.refuses > 0) {
          context.refuses--;
          return Promise.reject(new Error('not now'));
        }
        context.state = 'running';
        return Promise.resolve();
      }
      suspend(): Promise<void> {
        context.suspended++;
        context.state = 'suspended';
        return Promise.resolve();
      }
    },
  );
  const volumes: number[] = [];
  const started: string[] = [];
  vi.doMock(file('engine', 'mixer.ts'), () => ({ createMixer: () => ({ setVolume: (volume: number) => volumes.push(volume) }) }));
  vi.doMock(file('engine', 'player.ts'), () => ({
    play: (_mixer: unknown, timeline: { piece: { id: string } }, options: { loop?: boolean }) => {
      started.push(`${timeline.piece.id} loop ${options.loop ?? false}`);
      let stopped = false;
      return {
        timeline,
        position: () => 0,
        setPart: () => undefined,
        setLoop: () => undefined,
        stop: () => {
          stopped = true;
        },
        get stopped() {
          return stopped;
        },
        fadeLeft: () => 0,
      };
    },
  }));
  vi.resetModules();
  // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
  const module = (await import(pathToFileURL(file('index.ts')).href)) as { createAudio(): Sound };
  return { audio: module.createAudio(), context, volumes, started };
}

describe('the unlock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
    vi.resetModules();
  });

  it('makes the sound, wakes it, and begins the music that was asked for before, at the volume that was set before', async () => {
    const { audio, context, volumes, started } = await sound();
    audio.playMusic('music.title_theme', { loop: true });
    audio.setVolume(0.4);
    expect(started).toEqual([]);
    await audio.unlock();
    expect(context).toMatchObject({ made: 1, state: 'running', resumed: 1 });
    expect(volumes).toEqual([0.4]);
    expect(started).toEqual(['music.title_theme loop true']);

    // From now on a piece begins when it is asked for; a second unlock makes nothing and begins nothing.
    await audio.unlock();
    expect(context).toMatchObject({ made: 1, resumed: 1 });
    expect(started).toHaveLength(1);
    audio.playMusic('music.seasons');
    expect(started[1]).toBe('music.seasons loop false');
  });

  it('plays nothing for an id that is not in the catalog', async () => {
    const { audio, started } = await sound();
    audio.playMusic('music.no_such_piece', { loop: true });
    await audio.unlock();
    audio.playMusic('music.neither');
    expect(started).toEqual([]);
  });

  it('has the music ready even if the browser does not wake the sound at the first try: the next gesture wakes it', async () => {
    const { audio, context, started } = await sound(1);
    audio.playMusic('music.title_theme', { loop: true });
    await expect(audio.unlock()).rejects.toThrow('not now');
    // The piece is with the instruments and waits with the context's clock.
    expect(started).toEqual(['music.title_theme loop true']);
    expect(context.state).toBe('suspended');
    await audio.unlock();
    expect(context).toMatchObject({ made: 1, state: 'running', resumed: 2 });
    expect(started).toHaveLength(1);
  });

  it('wakes a sound that was put to sleep, whatever the browser calls that, and leaves a closed one alone', async () => {
    const { audio, context } = await sound();
    await audio.unlock();
    for (const asleep of ['suspended', 'interrupted']) {
      context.state = asleep;
      await audio.unlock();
      expect(context.state).toBe('running');
      context.state = asleep;
      await audio.resume();
      expect(context.state).toBe('running');
    }
    expect(context.resumed).toBe(5);
    context.state = 'closed';
    await audio.unlock();
    await audio.resume();
    await audio.pause();
    expect(context).toMatchObject({ resumed: 5, suspended: 0 });
  });

  it('pauses a running sound for a hidden page, and only a running one', async () => {
    const { audio, context } = await sound();
    await audio.pause();
    expect(context).toMatchObject({ made: 0, suspended: 0 });
    await audio.unlock();
    await audio.pause();
    await audio.pause();
    expect(context).toMatchObject({ state: 'suspended', suspended: 1 });
  });
});
