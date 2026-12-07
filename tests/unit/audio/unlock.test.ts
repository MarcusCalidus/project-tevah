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

/** How a piece was set up to wait for its instruments, if it was. */
interface Waiting {
  readonly id: string;
  /** The parts of the timeline the player was given to keep time by. */
  readonly parts: readonly string[];
  readonly patience: number | undefined;
  readonly failed: (() => void) | undefined;
  readonly settle: ((now: boolean) => { timeline: Named; instruments: unknown } | 'synthesized' | undefined) | undefined;
}

const file = (...parts: string[]): string => join(process.cwd(), 'src', 'audio', ...parts);

/**
 * The game's sound on stand-ins: an audio context that only keeps its state, a mixer that only notes its volume,
 * instruments that write down which piece was started on them, and an ambience that writes down what it is told.
 */
async function sound(refuses = 0, catalog?: Record<string, unknown>) {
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
  vi.doMock(file('engine', 'player.ts'), () => ({
    play: (_mixer: unknown, timeline: Named, options: { loop?: boolean; patience?: number }, setup?: { bus?: string; settle?: Waiting['settle']; failed?: () => void }) => {
      started.push(`${timeline.piece.id} loop ${options.loop ?? false}`);
      buses.push(`${timeline.piece.id} with the ${setup?.bus ?? 'music'}`);
      waits.push({ id: timeline.piece.id, parts: timeline.parts, patience: options.patience, settle: setup?.settle, failed: setup?.failed });
      let stopped = false;
      return {
        timeline,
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
    },
  }));
  vi.resetModules();
  // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
  const module = (await import(pathToFileURL(file('index.ts')).href)) as { createAudio(): Sound };
  return { audio: module.createAudio(), context, volumes, started, faded, buses, waits, place, around, handed };
}

/**
 * Recordings that only write down what they are asked, and are as far as the test says. What they hand out for
 * a piece that is ready is a thing that knows its id.
 */
function recordings() {
  const states = new Map<string, string>();
  const log: string[] = [];
  const of = {
    prepare(timeline: Named, urgent: boolean): void {
      const id = timeline.piece.id;
      log.push(`prepare ${id}${urgent ? ' urgent' : ''}, ${timeline.piece.bars.length} bars of ${timeline.parts.join(' and ')}`);
      if ((states.get(id) ?? 'idle') === 'idle') states.set(id, 'preparing');
    },
    state: (id: string): string => states.get(id) ?? 'idle',
    bank: (id: string): unknown => (states.get(id) === 'ready' ? { recorded: id } : undefined),
    keep(ids: readonly string[]): void {
      log.push(`keep ${ids.join(' ') || 'nothing'}`);
    },
  };
  return { of, log, set: (id: string, state: string) => states.set(id, state) };
}

describe('the unlock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'ambience.ts'));
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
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

describe('recorded instruments in the place of the synthesized ones', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'ambience.ts'));
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
    vi.doUnmock(file('catalog.ts'));
    vi.resetModules();
  });

  it('sets nothing up to wait as long as none were handed in: every piece begins as it always did', async () => {
    const { audio, waits } = await sound();
    expect(audio.recorded()).toBe('off');
    audio.playMusic('music.title_theme', { loop: true });
    await audio.unlock();
    audio.playInterlude('music.warning');
    audio.endInterlude();
    audio.playRotation(['music.clearing', 'music.frame'], { pauseMs: 0 });
    audio.playSound('sound.order_given');
    audio.prepare(['music.intro']);
    expect(waits.filter(({ id }) => id.startsWith('music.')).length).toBeGreaterThanOrEqual(3);
    expect(waits.map(({ id }) => id)).toContain('sound.order_given');
    expect(waits.filter(({ settle, patience }) => settle !== undefined || patience !== undefined)).toEqual([]);
  });

  it('has the music that was asked for before the first tap made ready before it, and plays it recorded from its first note', async () => {
    const { audio, waits } = await sound();
    const { of, log, set } = recordings();
    audio.playMusic('music.title_theme', { loop: true });
    audio.useRecorded(of);
    expect(audio.recorded()).toBe('on');
    expect(log).toEqual(['keep music.title_theme', expect.stringMatching(/^prepare music\.title_theme, \d+ bars of harp and pipe and voices and drum$/)]);
    set('music.title_theme', 'ready');
    await audio.unlock();
    expect(waits).toHaveLength(1);
    // Nothing is waited for: the answer is there when the player asks.
    expect(waits[0]?.patience).toBe(0);
    const answer = waits[0]?.settle?.(false);
    expect(answer).toMatchObject({ instruments: { recorded: 'music.title_theme' }, timeline: { piece: { id: 'music.title_theme' } } });
  });

  it('lets a piece that comes without warning wait a moment for its recordings, and has the synthesized instruments play it if they do not come', async () => {
    const { audio, waits } = await sound();
    const { of, log, set } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    audio.playMusic('music.seasons', { loop: true });
    expect(log).toContainEqual(expect.stringMatching(/^prepare music\.seasons urgent, /));
    expect(waits[0]?.patience).toBe(1.5);
    expect(waits[0]?.settle?.(false)).toBeUndefined();
    expect(waits[0]?.settle?.(true)).toBe('synthesized');

    // The same piece in between, asked for again and ready by now, is played recorded.
    set('music.warning', 'ready');
    audio.playInterlude('music.warning');
    expect(waits[1]?.patience).toBe(0);
    expect(waits[1]?.settle?.(false)).toMatchObject({ instruments: { recorded: 'music.warning' } });
  });

  it('keeps a piece that the synthesized instruments began with them when it goes on in its middle after a piece in between', async () => {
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
    expect(waits[1]?.settle?.(false)).toMatchObject({ instruments: { recorded: 'music.warning' } });
    audio.endInterlude();
    expect(started).toEqual(['music.seasons loop true', 'music.warning loop false', 'music.seasons loop true']);
    // It goes on where it was, with the instruments it began with, though its recordings stand by now.
    expect(waits[2]?.settle).toBeUndefined();

    // Asked for anew after a stop, it begins at its top: that is a new turn, and the recorded instruments play it.
    audio.stopMusic();
    audio.playMusic('music.seasons', { loop: true });
    expect(waits[3]?.settle?.(false)).toMatchObject({ instruments: { recorded: 'music.seasons' } });
  });

  it('never sets a short sound up to wait: the synthesized instruments play it', async () => {
    const { audio, waits, buses } = await sound();
    const { of, log, set } = recordings();
    set('sound.order_given', 'ready');
    audio.useRecorded(of);
    await audio.unlock();
    audio.playSound('sound.order_given');
    expect(buses).toEqual(['sound.order_given with the sound']);
    expect(waits[0]?.settle).toBeUndefined();
    expect(log.filter((line) => line.includes('sound.order_given'))).toEqual([]);
  });

  it('makes ready what a screen names, passes over what is no piece of music, and gives it back when the screen takes it back', async () => {
    const { audio } = await sound();
    const { of, log } = recordings();
    audio.useRecorded(of);
    log.length = 0;
    audio.prepare(['music.intro', 'sound.order_given', 'music.no_such_piece', 'sound.stage_checked']);
    // The cue is a piece with a tune, played in between: it counts as music here.
    expect(log).toEqual(['keep music.intro sound.stage_checked', expect.stringMatching(/^prepare music\.intro, /), expect.stringMatching(/^prepare sound\.stage_checked, /)]);
    log.length = 0;
    audio.playMusic('music.title_theme', { loop: true });
    expect(log[0]).toBe('keep music.title_theme music.intro sound.stage_checked');
    log.length = 0;
    audio.prepare([]);
    expect(log).toEqual(['keep music.title_theme']);
  });

  it('counts a piece whose recorded instruments could not be set up against the recordings', async () => {
    const { audio, waits } = await sound();
    const { of, set } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    for (const id of ['music.seasons', 'music.warning', 'music.market']) {
      expect(audio.recorded()).toBe('on');
      set(id, 'ready');
      audio.playMusic(id);
      expect(waits.at(-1)?.settle?.(false)).toMatchObject({ instruments: { recorded: id } });
      // The player could not set them up, and says so.
      waits.at(-1)?.failed?.();
    }
    expect(audio.recorded()).toBe('stopped');
  });

  it('says so when the recordings were given up, and sets nothing up to wait from then on', async () => {
    const { audio, waits } = await sound();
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
    expect(waits.map(({ settle }) => settle)).toEqual([undefined, undefined, undefined, undefined]);

    // Switched off and on again, they are tried anew.
    audio.useRecorded(undefined);
    expect(audio.recorded()).toBe('off');
    audio.useRecorded(of);
    expect(audio.recorded()).toBe('on');
    audio.playMusic('music.danger', { loop: true });
    audio.stopMusic();
    audio.playMusic('music.danger');
    expect(waits.at(-1)?.settle?.(false)).toMatchObject({ instruments: { recorded: 'music.danger' } });
  });
});

describe('the fuller arrangement of a piece', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock(file('engine', 'ambience.ts'));
    vi.doUnmock(file('engine', 'mixer.ts'));
    vi.doUnmock(file('engine', 'player.ts'));
    vi.doUnmock(file('catalog.ts'));
    vi.resetModules();
  });

  const bars = (count: number, more = false) => Array.from({ length: count }, () => ({ section: 's', harp: ['G3:4'], ...(more ? { pipe: 'G4:4' } : {}) }));
  const written = { id: 'music.small', tempo: 60, meter: 4, bars: bars(2), tail: 1, seed: 1 };
  /**
   * A catalog of two pieces, one with a fuller arrangement that keeps its time and one with an arrangement that
   * does not, and a short sound.
   */
  const catalog = () => {
    const entries = [
      { id: 'music.small', kind: 'music', piece: written, fuller: { ...written, bars: bars(2, true) } },
      { id: 'music.wrong', kind: 'music', piece: { ...written, id: 'music.wrong' }, fuller: { ...written, id: 'music.wrong', bars: bars(3, true) } },
      { id: 'sound.small', kind: 'sound', piece: { ...written, id: 'sound.small' } },
    ];
    return { CATALOG: entries, BUILD_PHASES: [], entryOf: (id: string) => entries.find((entry) => entry.id === id) };
  };

  it('is what the recorded instruments are asked for and play, while the player keeps time by the piece as written', async () => {
    const { audio, waits, started } = await sound(0, catalog());
    const { of, log, set } = recordings();
    audio.useRecorded(of);
    set('music.small', 'ready');
    await audio.unlock();
    audio.playMusic('music.small');
    expect(started).toEqual(['music.small loop false']);
    const answer = waits[0]?.settle?.(false);
    expect(answer).toMatchObject({ instruments: { recorded: 'music.small' } });
    expect(answer).toMatchObject({ timeline: { parts: ['harp', 'pipe'] } });
    expect(log.filter((line) => line.startsWith('prepare'))).toEqual([]);
  });

  it('is what the recordings are asked to make ready, for a piece that begins and for one that a screen names', async () => {
    const begun = await sound(0, catalog());
    const first = recordings();
    begun.audio.useRecorded(first.of);
    await begun.audio.unlock();
    begun.audio.playMusic('music.small');
    expect(first.log).toContain('prepare music.small urgent, 2 bars of harp and pipe');

    const named = await sound(0, catalog());
    const second = recordings();
    named.audio.useRecorded(second.of);
    named.audio.prepare(['music.small', 'music.wrong']);
    expect(second.log.filter((line) => line.startsWith('prepare'))).toEqual(['prepare music.small, 2 bars of harp and pipe', 'prepare music.wrong, 2 bars of harp']);
  });

  it('is never played by the synthesized instruments: they are given the piece as written, and the player keeps time by it in every case', async () => {
    const { audio, waits } = await sound(0, catalog());
    await audio.unlock();
    audio.playMusic('music.small');
    expect(waits[0]?.settle).toBeUndefined();
    expect(waits[0]?.parts).toEqual(['harp']);

    // Also when recorded instruments will play the fuller arrangement, the player itself is given the piece as written.
    const recorded = await sound(0, catalog());
    const { of, set } = recordings();
    set('music.small', 'ready');
    recorded.audio.useRecorded(of);
    await recorded.audio.unlock();
    recorded.audio.playMusic('music.small');
    expect(recorded.waits[0]?.parts).toEqual(['harp']);
    expect(recorded.waits[0]?.settle?.(false)).toMatchObject({ timeline: { parts: ['harp', 'pipe'] } });
  });

  it('is for music only: a short sound of the catalog is not made ready, and is not begun as music', async () => {
    const { audio, started } = await sound(0, catalog());
    const { of, log } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    log.length = 0;
    audio.prepare(['sound.small', 'music.small']);
    expect(log).toEqual(['keep music.small', 'prepare music.small, 2 bars of harp and pipe']);
    audio.playMusic('sound.small');
    audio.playInterlude('sound.small');
    audio.playRotation(['sound.small']);
    expect(started).toEqual([]);
  });

  it('is left aside when it does not keep the time of its piece bar for bar: the recorded instruments play the piece as written', async () => {
    const { audio, waits } = await sound(0, catalog());
    const { of, log, set } = recordings();
    audio.useRecorded(of);
    await audio.unlock();
    audio.playMusic('music.wrong');
    expect(log).toContain('prepare music.wrong urgent, 2 bars of harp');
    set('music.wrong', 'ready');
    expect(waits[0]?.settle?.(false)).toMatchObject({ instruments: { recorded: 'music.wrong' }, timeline: { parts: ['harp'] } });
  });
});
