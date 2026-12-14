import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** What the test uses of the game's sound (`Audio` in src/audio/index.ts). */
interface Sound {
  unlock(): Promise<void>;
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  playRotation(ids: readonly string[], options?: { readonly pauseMs?: number }): void;
  playInterlude(id: string, options?: { readonly loop?: boolean }): void;
  endInterlude(): void;
  stopMusic(options?: { readonly fadeMs?: number }): void;
  setPart(id: string, part: string, level: number): void;
  playSound(id: string): void;
  setScene(scene: { readonly land: Readonly<Record<string, number>>; readonly nearness: number } | undefined): void;
  strike(kind: 'fell' | 'hew' | 'join' | 'smith', options?: { readonly pan?: number; readonly nearness?: number }): void;
  hold(): void;
  release(): void;
  useRecorded(recordings: unknown): void;
  expectRecordings(): void;
  prepare(ids: readonly string[]): void;
  recorded(): string;
  useAmbience(recordings: unknown): void;
  ambience(): Readonly<Record<string, string>>;
  setVolume(volume: number): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

/** What a piece is called by, as far as the test looks. */
interface Named {
  readonly piece: { readonly id: string; readonly bars: readonly unknown[] };
  readonly parts: readonly string[];
}

/** How a piece was set up to wait for its recording, if it was. */
interface Waiting {
  readonly id: string;
  /** Seconds it may wait beyond its delay. */
  readonly patience: number;
  /**
   * Asks what plays it (`now`: it must be answered) and, once that is known, begins it: `recorded` or `synthesized`,
   * nothing while it is not known.
   */
  readonly settle: (now: boolean) => 'recorded' | 'synthesized' | undefined;
}

const file = (...parts: string[]): string => join(process.cwd(), 'src', 'audio', ...parts);

/**
 * The game's sound on stand-ins: an audio context that only keeps its state, a mixer that only notes its volume,
 * a player of scores and a player of recordings that write down which piece was started on them, a wait that writes
 * down what it waits for, the album as the recordings the test hands in, and an ambience that writes down what it is told.
 */
async function sound(refuses = 0, catalog?: Record<string, unknown>, device: { readonly rate?: number; readonly refusesRate?: boolean } = {}) {
  /**
   * `asked`: what each context was made with (`none` for no argument at all). The device runs at `rate` (48 kHz unless
   * said), and a context asked for at another rate runs at that one, unless the device refuses it as not supported.
   */
  const context = { made: 0, state: 'suspended', resumed: 0, suspended: 0, refuses, asked: [] as string[] };
  vi.stubGlobal(
    'AudioContext',
    class {
      readonly sampleRate: number;
      constructor(...values: { sampleRate?: number }[]) {
        context.asked.push(values.length === 0 ? 'none' : JSON.stringify(values[0]));
        if (values[0]?.sampleRate !== undefined && device.refusesRate) {
          const refused = new Error('rate not supported');
          refused.name = 'NotSupportedError';
          throw refused;
        }
        context.made++;
        this.sampleRate = values[0]?.sampleRate ?? device.rate ?? 48_000;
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
  /** Every piece and sound that was told to fade, with the seconds of its fade. */
  const faded: string[] = [];
  /** Where each piece and sound was set up on the mixer. */
  const buses: string[] = [];
  /** How each piece of music and each sound was set up to wait for its instruments. */
  const waits: Waiting[] = [];
  /** Where every piece that plays says it is, in seconds: the test moves it. */
  const place = { at: 0 };
  const around: string[] = [];
  /** The recordings the ambience was told to use, in order, each written down with what it had been told before. */
  const handed: { readonly recordings: unknown; readonly told: number }[] = [];
  if (catalog) vi.doMock(file('catalog.ts'), () => catalog);
  vi.doMock(file('engine', 'ambience.ts'), () => ({
    createAmbience: () => {
      around.push('made');
      return {
        setScene: (scene: { readonly nearness: number } | undefined) => around.push(scene ? `scene ${scene.nearness}` : 'no scene'),
        strike: (kind: string, options?: { readonly pan?: number }) => around.push(`${kind} ${options?.pan ?? 'middle'}`),
        use: (recordings: unknown) => handed.push({ recordings, told: around.length }),
        state: () => ({ leaves: 'ready', water: 'preparing', birds: 'failed', herd: 'idle', market: 'idle' }),
        dispose: () => undefined,
      };
    },
  }));
  vi.doMock(file('engine', 'mixer.ts'), () => ({ createMixer: () => ({ setVolume: (volume: number) => volumes.push(volume) }) }));
  /** A piece that plays, as far as the program sees it: it is where the test says, and its bars lie every ten seconds. */
  const playing = (timeline: Named) => {
    let stopped = false;
    return {
      timeline: { ...timeline, barTimes: [0, 10, 20, 30, 40] },
      position: () => place.at,
      setPart: () => undefined,
      setLoop: () => undefined,
      stop: (seconds?: number) => {
        if (!stopped) faded.push(`${timeline.piece.id} ${seconds}`);
        stopped = true;
      },
      get stopped() {
        return stopped;
      },
      fadeLeft: () => 0,
      startsIn: () => 0,
      owes: () => 0,
    };
  };
  vi.doMock(file('engine', 'player.ts'), () => ({
    play: (_mixer: unknown, timeline: Named, options: { loop?: boolean }, setup?: { bus?: string }) => {
      started.push(`${timeline.piece.id} loop ${options.loop ?? false}`);
      buses.push(`${timeline.piece.id} with the ${setup?.bus ?? 'music'}`);
      return playing(timeline);
    },
  }));
  vi.doMock(file('engine', 'deck.ts'), () => ({
    playTape: (_mixer: unknown, tape: { readonly recorded: string; readonly broken?: boolean }, piece: Named['piece'], options: { loop?: boolean; from?: number }) => {
      if (tape.broken) throw new Error('cannot be set up');
      started.push(`${piece.id} loop ${options.loop ?? false} recorded from ${options.from ?? 0}`);
      buses.push(`${piece.id} with the music`);
      return playing({ piece, parts: [] });
    },
  }));
  vi.doMock(file('engine', 'defer.ts'), () => ({
    waitFor: (_clock: unknown, patience: number, choose: (now: boolean) => ((options: unknown) => unknown) | undefined, timeline: Named, options: unknown) => {
      let answer: 'recorded' | 'synthesized' | undefined;
      waits.push({
        id: timeline.piece.id,
        patience,
        settle(now) {
          if (answer) return answer;
          const begin = choose(now);
          if (!begin) return undefined;
          begin(options);
          answer = started.at(-1)?.includes(' recorded') ? 'recorded' : 'synthesized';
          return answer;
        },
      });
      return playing(timeline);
    },
  }));
  // The album is the recordings the test hands in: what they know, ready or not, is what the test says.
  vi.doMock(file('engine', 'album.ts'), () => ({ createAlbum: (files: unknown) => files }));
  vi.resetModules();
  // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
  const module = (await import(pathToFileURL(file('index.ts')).href)) as { createAudio(): Sound };
  return { audio: module.createAudio(), context, volumes, started, faded, buses, waits, place, around, handed };
}

/**
 * Recordings that only write down what they are asked, and are as far as the test says. What they hand out for
 * a piece that is ready is a thing that knows its id. They know every piece of music, and nothing else.
 */
function recordings() {
  const states = new Map<string, string>();
  const log: string[] = [];
  /** Pieces whose recording cannot be set up to play. */
  const broken = new Set<string>();
  const cues: string[] = [];
  const of = {
    knows: (id: string): boolean => id.startsWith('music.'),
    prepare(timeline: Named, urgent: boolean): void {
      const id = timeline.piece.id;
      log.push(`prepare ${id}${urgent ? ' urgent' : ''}, ${timeline.piece.bars.length} bars of ${timeline.parts.join(' and ')}`);
      if ((states.get(id) ?? 'idle') === 'idle') states.set(id, 'preparing');
    },
    state: (id: string): string => states.get(id) ?? 'idle',
    bank: (id: string): unknown => (states.get(id) === 'ready' ? { recorded: id, broken: broken.has(id) } : undefined),
    keep(ids: readonly string[]): void {
      log.push(`keep ${ids.join(' ') || 'nothing'}`);
    },
    // Where a piece is to begin: the segment the album keeps ready for it (round 2). Written down apart from the log.
    cue(id: string, seconds: number): void {
      cues.push(`${id} ${seconds}`);
    },
  };
  return { of, log, cues, set: (id: string, state: string) => states.set(id, state), breaks: (id: string) => broken.add(id) };
}

describe('the unlock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'ambience.ts'));
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
    vi.doUnmock(file('engine', 'deck.ts'));
    vi.doUnmock(file('engine', 'defer.ts'));
    vi.doUnmock(file('engine', 'album.ts'));
    vi.doUnmock(file('catalog.ts'));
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

  it('is the only thing that makes the sound: whatever is asked for before it, nothing is made, woken or begun', async () => {
    const { audio, context, volumes, started, around, handed } = await sound();
    const { of } = recordings();
    audio.useRecorded(of);
    audio.prepare(['music.market']);
    audio.playRotation(['music.seasons', 'music.title_theme'], { pauseMs: 0 });
    audio.playInterlude('music.warning', { loop: true });
    audio.endInterlude();
    audio.hold();
    audio.release();
    audio.setPart('music.seasons', 'harp', 0);
    audio.playMusic('music.intro');
    audio.stopMusic();
    audio.setVolume(0.5);
    expect(audio.recorded()).toBe('on');
    audio.useRecorded(undefined);
    let read = 0;
    audio.useAmbience({
      layers: ['leaves', 'water'],
      read: () => {
        read++;
        return Promise.reject(new Error('read'));
      },
    });
    audio.setScene({ land: { forest: 1, water: 1 }, nearness: 1 });
    expect(audio.ambience()).toEqual({ leaves: 'idle', water: 'idle', birds: 'idle', herd: 'idle', market: 'idle' });
    await audio.pause();
    await audio.resume();
    expect(context).toMatchObject({ made: 0, resumed: 0, suspended: 0 });
    expect(volumes).toEqual([]);
    expect(started).toEqual([]);
    expect(around).toEqual([]);
    expect(handed).toEqual([]);
    expect(read).toBe(0);
  });

  it('hands the recorded layers to the ambience: those from before it was made before its first scene, later ones at once', async () => {
    const early = { layers: ['water'], read: () => Promise.reject(new Error('never')) };
    const late = { layers: ['leaves'], read: () => Promise.reject(new Error('never')) };
    const { audio, around, handed } = await sound();
    audio.useAmbience(early);
    await audio.unlock();
    // No scene yet: no ambience was made, and nobody was handed anything.
    expect(handed).toEqual([]);
    expect(audio.ambience()).toEqual({ leaves: 'idle', water: 'idle', birds: 'idle', herd: 'idle', market: 'idle' });
    audio.setScene({ land: { water: 1 }, nearness: 0.5 });
    // Made, told what to use, and only then told the scene: its first scene already asks for the right recordings.
    expect(around).toEqual(['made', 'scene 0.5']);
    expect(handed).toEqual([{ recordings: early, told: 1 }]);
    audio.useAmbience(late);
    audio.useAmbience(undefined);
    expect(handed.slice(1)).toEqual([
      { recordings: late, told: 2 },
      { recordings: undefined, told: 2 },
    ]);
    // What the ambience says of its layers is passed on as it is.
    expect(audio.ambience()).toEqual({ leaves: 'ready', water: 'preparing', birds: 'failed', herd: 'idle', market: 'idle' });

    // Nothing was handed in: the ambience is told so when it is made, and plays what is synthesized.
    const none = await sound();
    await none.audio.unlock();
    none.audio.setScene({ land: {}, nearness: 0.5 });
    expect(none.handed).toEqual([{ recordings: undefined, told: 1 }]);
  });

  it('plays a piece in between once, or again and again where that is asked for', async () => {
    const { audio, started } = await sound();
    await audio.unlock();
    audio.playMusic('music.seasons', { loop: true });
    audio.playInterlude('music.warning');
    audio.endInterlude();
    audio.playInterlude('music.market', { loop: true });
    expect(started).toEqual(['music.seasons loop true', 'music.warning loop false', 'music.seasons loop true', 'music.market loop true']);
  });

  it('plays nothing for an id that is not in the catalog', async () => {
    const { audio, started } = await sound();
    audio.playMusic('music.no_such_piece', { loop: true });
    await audio.unlock();
    audio.playMusic('music.neither');
    expect(started).toEqual([]);
  });

  it('plays a short sound only after the unlock, keeps none from before, and plays only what the catalog lists as a sound', async () => {
    const { audio, started } = await sound();
    audio.playSound('sound.order_given');
    await audio.unlock();
    expect(started).toEqual([]);
    audio.playSound('sound.order_given');
    audio.playSound('music.title_theme');
    audio.playSound('sound.no_such_sound');
    expect(started).toEqual(['sound.order_given loop false']);
    // A sound does not take the place of the music, nor the music that of a sound.
    audio.playMusic('music.seasons', { loop: true });
    audio.playSound('sound.panel_open');
    expect(started.slice(1)).toEqual(['music.seasons loop true', 'sound.panel_open loop false']);
  });

  it('sets a short sound up with the single sounds, and a piece and the cue with the music', async () => {
    const { audio, buses } = await sound();
    await audio.unlock();
    audio.playMusic('music.seasons', { loop: true });
    audio.playSound('sound.order_given');
    audio.playInterlude('sound.stage_checked');
    // What is done to the music as a whole (a hall of its own, a compressor) is not done to a sound of the interface.
    expect(buses).toEqual(['music.seasons with the music', 'sound.order_given with the sound', 'sound.stage_checked with the music']);
  });

  it('keeps the cue for a finished stage out of the short sounds, and the short sounds out of the music', async () => {
    const { audio, started } = await sound();
    await audio.unlock();
    // The cue has a tune and a home of its own: laid over a piece it would clash with it.
    audio.playSound('sound.stage_checked');
    expect(started).toEqual([]);
    // A short sound is no piece: it is neither the music, nor a turn in a rotation, nor a piece in between.
    audio.playMusic('sound.order_given', { loop: true });
    audio.playInterlude('sound.panel_open');
    audio.playRotation(['sound.season_end', 'sound.skill_learned']);
    expect(started).toEqual([]);
    // In between is where the cue belongs.
    audio.playMusic('music.seasons', { loop: true });
    audio.playInterlude('sound.stage_checked');
    expect(started).toEqual(['music.seasons loop true', 'sound.stage_checked loop false']);
  });

  it('plays no short sound while the audio clock stands still, and none of them when it runs again', async () => {
    const { audio, context, started } = await sound(1);
    // The browser did not wake the sound at the first gesture.
    await expect(audio.unlock()).rejects.toThrow('not now');
    audio.playSound('sound.order_given');
    audio.playSound('sound.panel_open');
    expect(started).toEqual([]);
    await audio.unlock();
    expect(context.state).toBe('running');
    expect(started).toEqual([]);
    audio.playSound('sound.order_given');
    expect(started).toEqual(['sound.order_given loop false']);

    // A hidden page: the clock is stopped, a sound that is asked for is not heard later.
    await audio.pause();
    audio.playSound('sound.season_end');
    await audio.resume();
    expect(started).toHaveLength(1);
    audio.playSound('sound.season_end');
    expect(started).toHaveLength(2);
  });

  it('makes no ambience until there is a scene to hear, hears a scene that was told before the unlock, and keeps no blow from before', async () => {
    const { audio, around } = await sound();
    audio.strike('fell');
    await audio.unlock();
    audio.strike('hew');
    audio.setScene(undefined);
    // A title screen: sound is possible, and nothing was made for an ambience nobody hears.
    expect(around).toEqual([]);
    audio.setScene({ land: { forest: 1 }, nearness: 0.5 });
    audio.strike('join', { pan: -1 });
    audio.setScene({ land: { forest: 1 }, nearness: 0.6 });
    audio.setScene(undefined);
    expect(around).toEqual(['made', 'scene 0.5', 'join -1', 'scene 0.6', 'no scene']);

    const early = await sound();
    early.audio.setScene({ land: {}, nearness: 0.1 });
    early.audio.setScene({ land: {}, nearness: 0.2 });
    expect(early.around).toEqual([]);
    await early.audio.unlock();
    expect(early.around).toEqual(['made', 'scene 0.2']);
    // The scene is not lost when the browser refuses to wake the sound at first.
    const refused = await sound(1);
    refused.audio.setScene({ land: {}, nearness: 0.3 });
    await expect(refused.audio.unlock()).rejects.toThrow('not now');
    await refused.audio.unlock();
    expect(refused.around).toEqual(['made', 'scene 0.3']);
  });

  it('holds everything for a silence in which something is read: music, short sounds and ambience fade, and nothing is heard until the release', async () => {
    const { audio, started, faded, around } = await sound();
    await audio.unlock();
    audio.setScene({ land: { forest: 1 }, nearness: 0.5 });
    audio.playMusic('music.seasons', { loop: true });
    audio.playSound('sound.season_end');
    audio.hold();
    expect(faded).toEqual(['music.seasons 1.5', 'sound.season_end 1.5']);
    expect(around).toEqual(['made', 'scene 0.5', 'no scene']);
    // Nothing that is asked for meanwhile is heard: no sound, no blow, no scene, no piece.
    audio.playSound('sound.order_given');
    audio.strike('join', { pan: -1 });
    audio.setScene({ land: { forest: 1 }, nearness: 0.7 });
    audio.playInterlude('sound.stage_checked');
    expect(started).toHaveLength(2);
    expect(around).toHaveLength(3);
    audio.release();
    // The cue that was asked for first, with the music waiting behind it; the scene that was told last; and
    // neither the sound nor the blow.
    expect(started.slice(2)).toEqual(['sound.stage_checked loop false']);
    expect(around.slice(3)).toEqual(['scene 0.7']);
    audio.playSound('sound.order_given');
    audio.strike('hew');
    expect(started.slice(3)).toEqual(['sound.order_given loop false']);
    expect(around.slice(4)).toEqual(['hew middle']);
    audio.endInterlude();
    expect(started.slice(4)).toEqual(['music.seasons loop true']);
  });

  it('counts its holds: two panels in a row are one silence, ended by the release of the last, and a release without a hold does nothing', async () => {
    const { audio, started, faded, around } = await sound();
    await audio.unlock();
    audio.release();
    audio.setScene({ land: {}, nearness: 0.4 });
    audio.playMusic('music.seasons', { loop: true });
    audio.hold();
    audio.hold();
    expect(faded).toEqual(['music.seasons 1.5']);
    audio.release();
    audio.playSound('sound.order_given');
    expect(started).toHaveLength(1);
    expect(around).toEqual(['made', 'scene 0.4', 'no scene']);
    audio.release();
    expect(started.slice(1)).toEqual(['music.seasons loop true']);
    expect(around.slice(3)).toEqual(['scene 0.4']);
    // One release too many does not make the next hold a half one.
    audio.release();
    audio.hold();
    expect(faded).toHaveLength(2);
    expect(around.slice(4)).toEqual(['no scene']);
    audio.setScene(undefined);
    audio.release();
    // No map is in view any more: the music comes back, the ambience does not.
    expect(started.slice(2)).toEqual(['music.seasons loop true']);
    expect(around.slice(5)).toEqual(['no scene']);
  });

  it('holds from before the unlock too: nothing begins with the unlock, and what was asked for begins at the release', async () => {
    const { audio, started, around } = await sound();
    audio.hold();
    audio.playMusic('music.opening');
    audio.setScene({ land: {}, nearness: 0.2 });
    await audio.unlock();
    expect(started).toEqual([]);
    expect(around).toEqual([]);
    audio.release();
    expect(started).toEqual(['music.opening loop false']);
    expect(around).toEqual(['made', 'scene 0.2']);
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

describe('the recordings of the album in the place of the synthesized scores', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'ambience.ts'));
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
    vi.doUnmock(file('engine', 'deck.ts'));
    vi.doUnmock(file('engine', 'defer.ts'));
    vi.doUnmock(file('engine', 'album.ts'));
    vi.doUnmock(file('catalog.ts'));
    vi.resetModules();
  });

  it('makes the context as it always did where there are no recordings to play: no rate is asked for', async () => {
    // A phone, a device with little memory, a build without music: nobody says that recordings are expected.
    const { audio, context } = await sound(0, undefined, { rate: 44_100 });
    audio.playMusic('music.title_theme', { loop: true });
    await audio.unlock();
    expect(context.asked).toEqual(['none']);
  });

  it('asks for the context at the recordings\' rate where recordings are expected, and plays them there', async () => {
    const { audio, context, started } = await sound(0, undefined, { rate: 44_100 });
    const { of, set } = recordings();
    audio.expectRecordings();
    audio.useRecorded(of);
    set('music.title_theme', 'ready');
    audio.playMusic('music.title_theme', { loop: true });
    await audio.unlock();
    expect(context.asked).toEqual(['{"sampleRate":48000}']);
    expect(started).toEqual(['music.title_theme loop true recorded from 0']);
    expect(audio.recorded()).toBe('on');
  });

  it('plays the scores where the browser refuses that rate: on a context at its own rate the joins would not be exact', async () => {
    const { audio, context, started, waits } = await sound(0, undefined, { rate: 44_100, refusesRate: true });
    const { of, set } = recordings();
    audio.expectRecordings();
    audio.useRecorded(of);
    set('music.title_theme', 'ready');
    set('music.seasons', 'ready');
    audio.playMusic('music.title_theme', { loop: true });
    await audio.unlock();
    // Refused as not supported, it is made with no rate asked for: once.
    expect(context.asked).toEqual(['{"sampleRate":48000}', 'none']);
    expect(context.made).toBe(1);
    // The recordings are let go, and the scores play, without a wait; recordings handed in later are not taken either.
    expect(audio.recorded()).toBe('off');
    expect(started).toEqual(['music.title_theme loop true']);
    audio.useRecorded(of);
    expect(audio.recorded()).toBe('off');
    audio.playMusic('music.seasons', { loop: true });
    expect(started.at(-1)).toBe('music.seasons loop true');
    expect(waits).toEqual([]);
  });

  it('sets nothing up to wait as long as none were handed in: every piece begins as it always did', async () => {
    const { audio, waits, started } = await sound();
    expect(audio.recorded()).toBe('off');
    audio.playMusic('music.title_theme', { loop: true });
    await audio.unlock();
    audio.playInterlude('music.warning');
    audio.endInterlude();
    audio.playRotation(['music.clearing', 'music.frame'], { pauseMs: 0 });
    audio.playSound('sound.order_given');
    audio.prepare(['music.intro']);
    expect(started.filter((line) => line.startsWith('music.')).length).toBeGreaterThanOrEqual(3);
    expect(started).toContain('sound.order_given loop false');
    expect(started.filter((line) => line.includes('recorded'))).toEqual([]);
    expect(waits).toEqual([]);
  });

  it('has the music that was asked for before the first tap made ready before it, and plays it recorded from its first note', async () => {
    const { audio, waits, started } = await sound();
    const { of, log, set } = recordings();
    audio.playMusic('music.title_theme', { loop: true });
    audio.useRecorded(of);
    expect(audio.recorded()).toBe('on');
    // It is asked for by the piece's own timeline: the one its score keeps.
    expect(log).toEqual(['keep music.title_theme', expect.stringMatching(/^prepare music\.title_theme, \d+ bars of harp and pipe and voices and drum$/)]);
    set('music.title_theme', 'ready');
    await audio.unlock();
    // Nothing is waited for: the recording is there when the piece begins.
    expect(waits).toEqual([]);
    expect(started).toEqual(['music.title_theme loop true recorded from 0']);
  });

  it('lets a piece that comes without warning wait a moment for its recording, and has the synthesized score play it if it does not come', async () => {
    const { audio, waits, started } = await sound();
    const { of, log, set } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    audio.playMusic('music.seasons', { loop: true });
    expect(log).toContainEqual(expect.stringMatching(/^prepare music\.seasons urgent, /));
    expect(waits[0]?.patience).toBe(1.5);
    expect(waits[0]?.settle(false)).toBeUndefined();
    expect(started).toEqual([]);
    expect(waits[0]?.settle(true)).toBe('synthesized');
    expect(started).toEqual(['music.seasons loop true']);

    // A piece in between, asked for and ready by now, is played recorded.
    set('music.warning', 'ready');
    audio.playInterlude('music.warning');
    expect(waits).toHaveLength(1);
    expect(started.at(-1)).toBe('music.warning loop false recorded from 0');
  });

  it('keeps a piece that the synthesized score began with it when it goes on in its middle after a piece in between', async () => {
    const { audio, started, waits, place } = await sound();
    const { of, set } = recordings();
    audio.playMusic('music.seasons', { loop: true });
    await audio.unlock();
    // The recordings arrive while the piece plays, and it is some bars in.
    audio.useRecorded(of);
    set('music.seasons', 'ready');
    set('music.warning', 'ready');
    place.at = 20;
    audio.playInterlude('music.warning');
    audio.endInterlude();
    // It goes on where it was, with the score it began with, though its recording stands by now.
    expect(started).toEqual(['music.seasons loop true', 'music.warning loop false recorded from 0', 'music.seasons loop true']);
    expect(waits).toEqual([]);

    // Asked for anew after a stop, it begins at its top: that is a new turn, and its recording plays it.
    audio.stopMusic();
    audio.playMusic('music.seasons', { loop: true });
    expect(started.at(-1)).toBe('music.seasons loop true recorded from 0');
  });

  it('has a piece that its recording began go on with it from the bar it was set aside in, and from its top with the score if the recording is gone', async () => {
    const { audio, started, place } = await sound();
    const { of, set, cues } = recordings();
    audio.useRecorded(of);
    set('music.seasons', 'ready');
    set('music.warning', 'ready');
    await audio.unlock();
    audio.playMusic('music.seasons', { loop: true });
    place.at = 23;
    audio.playInterlude('music.warning');
    audio.endInterlude();
    expect(started).toEqual(['music.seasons loop true recorded from 0', 'music.warning loop false recorded from 0', 'music.seasons loop true recorded from 20']);
    // The album was told where each began, so that it had that segment ready: the bar it goes on from among them.
    expect(cues).toEqual(['music.seasons 0', 'music.warning 0', 'music.seasons 20']);

    // Its recording was given up meanwhile: the score cannot go on where the recording was, and begins at its top.
    place.at = 33;
    audio.playInterlude('music.warning');
    set('music.seasons', 'failed');
    audio.endInterlude();
    expect(started.at(-1)).toBe('music.seasons loop true');
  });

  it('never sets a short sound or a piece the album has no recording of up to wait: the synthesized instruments play it', async () => {
    const { audio, waits, buses, started } = await sound();
    const { of, log, set } = recordings();
    set('sound.order_given', 'ready');
    audio.useRecorded(of);
    await audio.unlock();
    audio.playSound('sound.order_given');
    expect(buses).toEqual(['sound.order_given with the sound']);
    expect(log.filter((line) => line.includes('sound.order_given'))).toEqual([]);
    // The cue for a finished stage is music, and the album has none of it.
    audio.playInterlude('sound.stage_checked');
    expect(started.at(-1)).toBe('sound.stage_checked loop false');
    expect(waits).toEqual([]);
  });

  it('makes ready what a screen names, passes over what is no piece of music, and gives it back when the screen takes it back', async () => {
    const { audio } = await sound();
    const { of, log } = recordings();
    audio.useRecorded(of);
    log.length = 0;
    audio.prepare(['music.intro', 'sound.order_given', 'music.no_such_piece', 'sound.stage_checked']);
    // The cue is a piece with a tune, played in between: it counts as music here (the album passes it over).
    expect(log).toEqual(['keep music.intro sound.stage_checked', expect.stringMatching(/^prepare music\.intro, /), expect.stringMatching(/^prepare sound\.stage_checked, /)]);
    log.length = 0;
    audio.playMusic('music.title_theme', { loop: true });
    expect(log[0]).toBe('keep music.title_theme music.intro sound.stage_checked');
    log.length = 0;
    audio.prepare([]);
    expect(log).toEqual(['keep music.title_theme']);
  });

  it('counts a piece whose recording could not be set up against the recordings, and has its score play it', async () => {
    const { audio, started } = await sound();
    const { of, set, breaks } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    for (const id of ['music.seasons', 'music.warning', 'music.market']) {
      expect(audio.recorded()).toBe('on');
      set(id, 'ready');
      breaks(id);
      audio.playMusic(id);
      expect(started.at(-1)).toBe(`${id} loop false`);
    }
    expect(audio.recorded()).toBe('stopped');
  });

  it('says so when the recordings were given up, and sets nothing up to wait from then on', async () => {
    const { audio, waits, started } = await sound();
    const { of, log, set } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    for (const id of ['music.seasons', 'music.warning', 'music.market']) {
      expect(audio.recorded()).toBe('on');
      set(id, 'failed');
      audio.playMusic(id);
    }
    expect(audio.recorded()).toBe('stopped');
    expect(log.at(-1)).toBe('keep nothing');
    set('music.danger', 'ready');
    audio.playMusic('music.danger');
    expect(waits).toEqual([]);
    expect(started).toEqual(['music.seasons loop false', 'music.warning loop false', 'music.market loop false', 'music.danger loop false']);

    // Switched off and on again, they are tried anew.
    audio.useRecorded(undefined);
    expect(audio.recorded()).toBe('off');
    audio.useRecorded(of);
    expect(audio.recorded()).toBe('on');
    audio.playMusic('music.danger', { loop: true });
    audio.stopMusic();
    audio.playMusic('music.danger');
    expect(started.at(-1)).toBe('music.danger loop false recorded from 0');
  });
});

describe('a short sound of the catalog, and the recordings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'ambience.ts'));
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
    vi.doUnmock(file('engine', 'deck.ts'));
    vi.doUnmock(file('engine', 'defer.ts'));
    vi.doUnmock(file('engine', 'album.ts'));
    vi.doUnmock(file('catalog.ts'));
    vi.resetModules();
  });

  const bars = (count: number) => Array.from({ length: count }, () => ({ section: 's', harp: ['G3:4'] }));
  const written = { id: 'music.small', tempo: 60, meter: 4, bars: bars(2), tail: 1, seed: 1 };
  /** A catalog of a piece of music and a short sound. */
  const catalog = () => {
    const entries = [
      { id: 'music.small', kind: 'music', piece: written },
      { id: 'sound.small', kind: 'sound', piece: { ...written, id: 'sound.small' } },
    ];
    return { CATALOG: entries, BUILD_PHASES: [], entryOf: (id: string) => entries.find((entry) => entry.id === id) };
  };

  it('is for music only: a short sound of the catalog is not made ready, and is not begun as music', async () => {
    const { audio, started } = await sound(0, catalog());
    const { of, log } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    log.length = 0;
    audio.prepare(['sound.small', 'music.small']);
    expect(log).toEqual(['keep music.small', 'prepare music.small, 2 bars of harp']);
    audio.playMusic('sound.small');
    audio.playInterlude('sound.small');
    audio.playRotation(['sound.small']);
    expect(started).toEqual([]);
  });
});
