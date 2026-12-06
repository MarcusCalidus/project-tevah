import { entryOf } from './catalog.ts';
import type { CatalogEntry } from './catalog.ts';
import { createMixer } from './engine/mixer.ts';
import type { Mixer } from './engine/mixer.ts';
import { play } from './engine/player.ts';
import type { Instruments } from './engine/player.ts';
import { createProgram } from './engine/program.ts';
import { createReadiness } from './engine/recorded.ts';
import type { RecordedState, Recordings } from './engine/recorded.ts';
import type { Start } from './engine/program.ts';
import type { PlayOptions, Playback } from './engine/transport.ts';
import type { PartId } from './music/score.ts';
import { buildTimeline, sameBars } from './music/timeline.ts';
import type { Timeline } from './music/timeline.ts';

/**
 * The game's sound, all of it synthesized with the Web Audio API when the game runs: nothing in here loads an
 * audio file (CONTRIBUTING section 4, decision 30). Recorded instruments may play the music in the place of
 * the synthesized ones where the controller hands them in (`useRecorded`, decisions 110 to 115); without them,
 * and wherever they are not ready in time, the synthesized instruments play.
 *
 *   dsp/        sound computed sample by sample, with no browser in it: the plucked string, the drum strokes, the room
 *   music/      how a piece is written down, the pieces, and their turning into timed events
 *   engine/     the Web Audio side: mixer with room and limiter, the instruments, and the player, which keeps
 *               time by the audio clock; `program.ts` decides which piece plays and how one gives way to the
 *               next, `recorded.ts` whether recorded instruments play a piece or the synthesized ones
 *               (`transport.ts`, `program.ts`, `recorded.ts` and `ensemble-kinds.ts` are free of Web Audio, for the tests)
 *   catalog.ts  everything the game can play, by id
 *   audition/   a page for development only, to listen to every track and sound; it is not part of the build
 *
 * This file is what the controller uses.
 */
export { CATALOG } from './catalog.ts';
export type { CatalogEntry } from './catalog.ts';
export type { Instruments } from './engine/player.ts';
export type { Prepared, RecordedState, Recordings } from './engine/recorded.ts';

/**
 * The recorded instruments, as the controller hands them in: made from the files it has fetched, by the part of
 * the engine that unpacks them. Nothing in `src/audio` makes a request.
 */
export type Recorded = Recordings<Instruments>;

export interface Audio {
  /**
   * Call this from the player's first tap, click or key press. Nothing sounds before it: a browser lets a page
   * make sound only after such a gesture, and the game stays silent until then on purpose. Music that was asked
   * for earlier starts now. It may be called again on any later gesture: it wakes the sound if it was put to
   * sleep (a call on a phone) or if the browser did not let it wake the first time, and otherwise does nothing.
   */
  unlock(): Promise<void>;
  /**
   * Plays a piece of music from the catalog. The piece before fades out, and this one begins when that fade is
   * nearly over: two pieces are never heard side by side, also not after `stopMusic()`. Asked for the piece that
   * is already playing, it changes nothing but the loop.
   */
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  /**
   * Plays pieces in rotation: one at a time, each once, in the order given and round again, with a pause between
   * them (`pauseMs`: half a minute if nothing is said, ten minutes at most). The same piece is never heard twice
   * running unless it is the only one. Asked for the list that is already playing, it changes nothing, so it can
   * be called on every change of screen; asked for another list, it lets the piece that plays finish if the new
   * list has it too, and else lets it fade for another (after the pause, if its last bar was already over). A
   * piece in between is never cut short by it, and it does not shorten the pause: what was left of it is waited
   * out afterwards. `playMusic` for a piece that waits out the pause begins it at once.
   *
   * The rotation remembers what was heard, also across `stopMusic` and other music. Asked for again, it goes on
   * with the piece after the one that sounded last, and it begins at once: there is no pause after a stop.
   */
  playRotation(ids: readonly string[], options?: { readonly pauseMs?: number }): void;
  /**
   * Plays a piece in between: once, or with `loop` round and round, for a screen that stays open. The music that
   * was playing fades and waits; when the piece has rung out, or when `endInterlude()` is called, or when
   * `playMusic` asks for the waiting piece, that music goes on from the bar it had reached. An id that is not in
   * the catalog changes nothing. Asked with `loop` for the piece in between that already plays, it changes
   * nothing but the loop, so it can be called on every change of the screen.
   */
  playInterlude(id: string, options?: { readonly loop?: boolean }): void;
  endInterlude(): void;
  /**
   * Stops all music. `fadeMs` is the length of the fade, ten seconds at most; without it the music is gone
   * within a quarter of a second.
   */
  stopMusic(options?: { readonly fadeMs?: number }): void;
  /**
   * How loud one part of one piece is, from 0, silent, to 1, as mixed. It holds whenever that piece plays, until
   * it is set again; in the piece that is playing, the part comes in or goes out over a few seconds.
   */
  setPart(id: string, part: PartId, level: number): void;
  /**
   * Silence for reading: to be called when an instruction panel appears (decision 93). The music fades to
   * nothing within a second and a half, a longer fade that was running too, and nothing is heard until
   * `release()`: no piece begins. Music that is asked for during a hold (`playMusic`, `playRotation`,
   * `playInterlude`) begins at the release. A hold while nothing plays, and one before the unlock, is harmless.
   *
   * Holds are counted: a second hold before the first release is one silence, and it ends with the release that
   * answers the last hold. A release without a hold does nothing.
   */
  hold(): void;
  /**
   * Ends the silence of `hold()`. A moment later the piece that was held goes on from the bar it had reached,
   * coming up over two seconds. A piece that was held in its last bars or while it rang out is over; in a
   * rotation the next one follows after the pause. Two panels in a row are one silence, in whichever order the
   * release of the first and the hold of the second come.
   */
  release(): void;
  /**
   * Recorded instruments play the music from now on, or with nothing handed in, the synthesized ones again. To
   * be called when the recordings have arrived whole (decision 112); it may be called before the unlock. What
   * plays is not touched: the next piece that begins is the first one the recorded instruments play. Only the
   * notes of the pieces that play or come next are unpacked, and they are given back afterwards (decision 115).
   * A piece whose recorded instruments are not ready when it is to begin waits a moment for them, and is then
   * played by the synthesized ones, to its end. A piece that the recorded instruments play goes on with them
   * after a piece in between or a silence, unless its notes are not there by then (the recordings were taken
   * away or given up meanwhile, or the notes were lost and do not stand again in time): then the synthesized
   * ones take it from that bar.
   *
   * Handing them in again, after nothing, begins anew for recordings that were given up (`recorded()`).
   */
  useRecorded(recordings: Recorded | undefined): void;
  /**
   * The pieces that this screen may ask for soon, by id: what its buttons lead to. Their recorded instruments
   * are made ready ahead, so that such a piece begins without a wait. The list takes the place of the one
   * before, and an empty one takes it back; an id that names no piece of music is passed over. What plays, what
   * waits behind a piece in between and what comes next in a rotation need not be named: that is known here.
   * Every piece that is named costs memory while it is: name few. Without recorded instruments the list is only
   * remembered: it is made ready when they are handed in.
   */
  prepare(ids: readonly string[]): void;
  /**
   * Whether recorded instruments are in use: `off`, none were handed in; `on`; `stopped`, they were handed in
   * and given up in this session, because three different pieces in a row could not be made ready, or not in
   * time. From then on the synthesized instruments play, and nothing is unpacked any more.
   */
  recorded(): RecordedState;
  /** 0 to 1. */
  setVolume(volume: number): void;
  /** For a hidden page: stops the audio clock, and starts it again. */
  pause(): Promise<void>;
  resume(): Promise<void>;
}

/**
 * The sound of the game. It plays through an AudioContext only: no audio element and no audio session setting,
 * so an iPhone or iPad in Silent Mode stays silent (CONTRIBUTING section 4).
 */
export function createAudio(): Audio {
  // Not only 'suspended': Safari on iPhone and iPad calls it 'interrupted' after a call or an alarm.
  const asleep = (context: AudioContext): boolean => context.state !== 'running' && context.state !== 'closed';

  let context: AudioContext | undefined;
  let mixer: Mixer | undefined;
  /** How many holds have not been released. While there is one, no music is heard. */
  let holds = 0;
  let volume = 1;
  const timelines = new Map<string, Timeline>();
  const fuller = new Map<string, Timeline>();
  const timelineOf = (entry: CatalogEntry): Timeline => {
    const timeline = timelines.get(entry.id) ?? buildTimeline(entry.piece);
    timelines.set(entry.id, timeline);
    return timeline;
  };
  /**
   * The notes that recorded instruments play: those of the fuller arrangement, if the piece has one. The player
   * keeps time by the piece as written, so an arrangement that does not keep that time bar for bar is not played.
   */
  const recordedOf = (entry: CatalogEntry): Timeline => {
    const written = timelineOf(entry);
    if (!entry.fuller) return written;
    const built = fuller.get(entry.id) ?? buildTimeline(entry.fuller);
    fuller.set(entry.id, built);
    return sameBars(written, built) ? built : written;
  };
  /** The music among these ids, as recorded instruments play it. A short sound is none. */
  const musicOf = (ids: readonly string[]): Timeline[] =>
    ids.flatMap((id) => {
      const entry = entryOf(id);
      return entry && entry.kind !== 'sound' ? [recordedOf(entry)] : [];
    });
  // How long recordings have been asked for is measured by the page's own clock: the audio clock stands still
  // before the unlock, and the unpacking does not. If the unpacking is slowed while the page is hidden, a piece
  // may count against the recordings once too often; it takes three different pieces in a row to give them up.
  // What the program plays or is about to play goes before what a screen may ask for.
  const readiness = createReadiness<Instruments>(() => performance.now() / 1000, ['program', 'screen']);
  const program = createProgram({ expect: (ids) => readiness.expect('program', musicOf(ids)) });

  const begin = (entry: CatalogEntry, options: PlayOptions): Playback | undefined => {
    if (!mixer) return undefined;
    const timeline = timelineOf(entry);
    const recorded = recordedOf(entry);
    const turn = readiness.begin(recorded, (options.from ?? 0) > 0);
    // Where no recorded instruments are in use, or none can come for this piece, it is set up as it always was.
    if (turn.settle(false) === 'synthesized') return play(mixer, timeline, options, { bus: 'music' });
    return play(
      mixer,
      timeline,
      { ...options, patience: turn.wait },
      {
        bus: 'music',
        settle: (now) => {
          const answer = turn.settle(now);
          return answer === undefined || answer === 'synthesized' ? answer : { timeline: recorded, instruments: answer };
        },
        failed: turn.broke,
      },
    );
  };
  /** For the music. A short sound is no music and is not begun as such. */
  const start: Start = (id, options) => {
    const entry = entryOf(id);
    return entry && entry.kind !== 'sound' ? begin(entry, options) : undefined;
  };
  return {
    async unlock() {
      if (!context) {
        context = new AudioContext();
        mixer = createMixer(context);
        mixer.setVolume(volume);
        // The music is begun before the context is awake: it goes by the context's clock and waits with it. If
        // the browser does not wake the context now, the next gesture does, and the music is there.
        program.open(start);
      }
      if (asleep(context)) await context.resume();
    },
    playMusic: program.playMusic,
    playRotation: program.playRotation,
    playInterlude: program.playInterlude,
    endInterlude: program.endInterlude,
    stopMusic: program.stopMusic,
    setPart: program.setPart,
    hold() {
      holds++;
      if (holds > 1) return;
      program.hold();
    },
    release() {
      if (holds === 0) return;
      holds--;
      if (holds > 0) return;
      program.release();
    },
    useRecorded: readiness.use,
    prepare(ids) {
      readiness.expect('screen', musicOf(ids));
    },
    recorded: readiness.state,
    setVolume(value) {
      volume = value;
      mixer?.setVolume(value);
    },
    async pause() {
      if (context?.state === 'running') await context.suspend();
    },
    async resume() {
      if (context && asleep(context)) await context.resume();
    },
  };
}
