import { contentItems } from '../../content/index.ts';
import type { Load } from './ambience.ts';

/*
 * The narration's hooks (decisions 72, 164, 177 and 178; docs/rtwp-plan.md section 6). No clip exists yet: a clip is made only from a
 * text the maintainer has cleared, and he checks each by ear. What is here is the seam a clip is added through, without new code:
 *
 * - A scene is a text of the content index (a content id) that is no instruction panel: the intro, key moments of the story, milestones,
 *   the closing (decision 164). **An instruction panel never has a clip** (CONTRIBUTING section 4: Jehovah's instructions are read, never
 *   heard), whatever the table below says.
 * - A clip is a file under `assets/audio/narration/` (`.m4a` or `.mp3`, decision 164) for one language, named in `NARRATION_CLIPS` and on
 *   record in the manifest.
 * - It is fetched from the game's own address, for the language in use, only when its scene is next (`ahead`) or stands, and only while
 *   the narration's switch is on (decision 177): never in the background at the start, as the recordings of decision 112 are.
 * - A scene without its clip, or whose clip has not arrived, is shown as text: nothing waits for a clip.
 * - The clip plays through the engine's voice for narration, which ducks the music under it and brings it back (`NarrationVoice`). THE
 *   ENGINE HAS NO SUCH VOICE YET (step 30's report says what is missing): until it has, nothing is fetched and every scene is text.
 */

export type NarrationLanguage = 'en' | 'de';

/** The clip files of a scene, by language, relative to `assets/audio/narration/` (`en/intro.m4a`). */
export type ClipTable = Readonly<Record<string, Readonly<Partial<Record<NarrationLanguage, string>>>>>;

/** The clips that exist. None yet (decision 72: made only once the maintainer has cleared the text, and checked by him by ear). */
export const NARRATION_CLIPS: ClipTable = Object.freeze({});

/** Where the build puts `assets/audio/narration/` (the game's own address; the build copies `assets/` to the root). */
export const NARRATION_DIR = './audio/narration/';
/** A clip's file: a language's folder and a plain name, `.m4a` or `.mp3` (decision 164); nothing that leaves the folder. */
const CLIP_FILE = /^(en|de)\/[a-z0-9_-]+\.(m4a|mp3)$/;

const kindOf = new Map(contentItems.map((item) => [item.id, item.kind]));

/** Whether a scene may have a clip: a text of the content index that is no instruction panel. */
export function narratable(scene: string): boolean {
  const kind = kindOf.get(scene);
  return kind !== undefined && kind !== 'instruction';
}

/** The address of a scene's clip in a language, from the game's own address, or undefined: the scene has none and is shown as text. */
export function clipFor(scene: string, language: NarrationLanguage, clips: ClipTable = NARRATION_CLIPS): string | undefined {
  if (!narratable(scene)) return undefined;
  const file = Object.hasOwn(clips, scene) ? clips[scene]?.[language] : undefined;
  if (file === undefined || !CLIP_FILE.test(file) || !file.startsWith(`${language}/`)) return undefined;
  return `${NARRATION_DIR}${file}`;
}

/**
 * What the engine must give the narration, and does not have yet: a bus of its own on the mixer (through the room and the limiter, beside
 * the music's), the clip's bytes decoded through the engine's one decoder (`engine/decode.ts`, so that the game stays quiet in Silent Mode
 * as the rest of its sound does), the music (and the ambience) ducked while it speaks and brought back after, and nothing before the unlock
 * or during a hold.
 */
export interface NarrationVoice {
  /** Speaks a clip; resolves when it has ended or was stopped. The music is ducked under it and brought back. */
  play(bytes: ArrayBuffer): Promise<void>;
  /** Stops what speaks (its text has gone), and brings the music back. */
  stop(): void;
}

/** The narration's own switch, as the options screen uses it (decision 164: "a dedicated Narration On/Off switch"). */
export interface NarrationSwitch {
  /**
   * Whether anything can be spoken: the engine's voice for narration was handed in and at least one scene has a clip in one language.
   * While nothing can, the switch is not offered (a switch for a voice the game does not have would say "On" for nothing).
   */
  available(): boolean;
  enabled(): boolean;
  setEnabled(on: boolean): void;
}

export interface NarrationOptions {
  /** The stored switch (`narration` in the options; on when unset, as the sound is). */
  readonly enabled: boolean;
  readonly store: (on: boolean) => void;
  /** The language in use now. */
  readonly language: () => NarrationLanguage;
  /** Whether the sound's own switch is on: with the sound off, narration neither speaks nor fetches, whatever its own switch says. */
  readonly soundOn: () => boolean;
  /** Fetches a file from the game's own address (`loadBytes`). */
  readonly load: Load;
  /** The engine's voice for narration; none yet (see above). Without it nothing is fetched. */
  readonly voice?: NarrationVoice;
  /** The clips (tests hand in their own). */
  readonly clips?: ClipTable;
}

export interface Narration extends NarrationSwitch {
  /** The scenes that may come next (the title: the commission's opening text): their clips are fetched now, if the switch is on. */
  ahead(scenes: readonly string[]): void;
  /**
   * The texts that stand now (content ids). A scene that has its clip at hand is spoken, once while it stands; one whose clip is still to
   * come is fetched and spoken when it arrives, if it still stands; every other is shown as text only. A spoken scene whose text has gone
   * is stopped.
   */
  show(texts: readonly string[]): void;
  /** Whether a scene is heard now (for tests and a later marker); every scene without a clip is text. */
  speaking(): string | null;
}

export function createNarration(options: NarrationOptions): Narration {
  let on = options.enabled;
  const clips = options.clips ?? NARRATION_CLIPS;
  /** Clips asked for or at hand, by address. */
  const arriving = new Map<string, Promise<ArrayBuffer | null>>();
  const arrived = new Map<string, ArrayBuffer>();
  let speaking: string | null = null;
  /** The texts that stand, as last told. */
  let standing: readonly string[] = [];
  /** The scenes spoken while they stood: one is spoken once while it stands. */
  const spoken = new Set<string>();

  const available = options.voice !== undefined && Object.keys(clips).some((scene) => (['en', 'de'] as const).some((language) => clipFor(scene, language, clips) !== undefined));
  const heard = (): boolean => on && options.soundOn();
  const addressOf = (scene: string): string | undefined => (heard() && options.voice ? clipFor(scene, options.language(), clips) : undefined);
  const fetchOf = (address: string): Promise<ArrayBuffer | null> => {
    const known = arriving.get(address);
    if (known) return known;
    const answer = options.load(address).then(
      (bytes) => (arrived.set(address, bytes), bytes),
      // Without a connection the scene is shown as text (decision 177); it is not asked for again in this visit.
      () => null,
    );
    arriving.set(address, answer);
    return answer;
  };
  const speak = (scene: string, address: string): void => {
    const bytes = arrived.get(address);
    if (!bytes || !options.voice || !heard() || !standing.includes(scene) || spoken.has(scene)) return;
    spoken.add(scene);
    speaking = scene;
    void options.voice.play(bytes.slice(0)).finally(() => {
      if (speaking === scene) speaking = null;
    });
  };

  return {
    available: () => available,
    enabled: () => on,
    setEnabled(next) {
      if (next === on) return;
      on = next;
      options.store(next);
      if (!next && speaking !== null) {
        speaking = null;
        options.voice?.stop();
      }
    },
    ahead(scenes) {
      for (const scene of scenes) {
        const address = addressOf(scene);
        if (address !== undefined) void fetchOf(address);
      }
    },
    show(texts) {
      standing = texts;
      for (const scene of [...spoken]) if (!texts.includes(scene)) spoken.delete(scene);
      // Its text has gone, or the sound was turned off: what speaks stops.
      if (speaking !== null && (!texts.includes(speaking) || !heard())) {
        speaking = null;
        options.voice?.stop();
      }
      for (const scene of texts) {
        const address = addressOf(scene);
        if (address === undefined) continue;
        if (arrived.has(address)) speak(scene, address);
        else void fetchOf(address).then(() => speak(scene, address));
      }
    },
    speaking: () => speaking,
  };
}
