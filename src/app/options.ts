/**
 * The player's options, stored apart from saved games (CONTRIBUTING section 5): the language and whether the sound is on.
 * One small JSON text under one key. A value that is not there, or is of the wrong kind, is read as not set: an old
 * text from before an option existed keeps loading, with that option at its default.
 */
export const OPTIONS_KEY = 'tevah.options';

export interface Options {
  /** The language the player chose, as stored; the language layer decides whether it is one it has. */
  readonly lang?: string;
  /** Whether the sound is on. Not stored until the player has chosen. */
  readonly sound?: boolean;
}

/** What a `Storage` is asked for here. */
export type OptionsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The stored options; none at all where storage is blocked, empty or unreadable. */
export function readOptions(storage: OptionsStorage | undefined): Options {
  if (!storage) return {};
  try {
    const raw = storage.getItem(OPTIONS_KEY);
    const parsed: unknown = raw === null ? undefined : JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const lang = 'lang' in parsed && typeof parsed.lang === 'string' ? parsed.lang : undefined;
    const sound = 'sound' in parsed && typeof parsed.sound === 'boolean' ? parsed.sound : undefined;
    return { ...(lang !== undefined ? { lang } : {}), ...(sound !== undefined ? { sound } : {}) };
  } catch {
    // Storage may be blocked, or hold something else: the game then starts with its defaults.
    return {};
  }
}

/** Stores one option and keeps the others as they were. */
export function writeOptions(storage: OptionsStorage | undefined, change: Options): void {
  if (!storage) return;
  try {
    storage.setItem(OPTIONS_KEY, JSON.stringify({ ...readOptions(storage), ...change }));
  } catch {
    // Not saving is harmless.
  }
}

/** The sound is on for a new player (decision 94) and for an old stored text that does not say. */
export const soundIsOn = (options: Options): boolean => options.sound !== false;
