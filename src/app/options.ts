/**
 * The player's options, stored apart from saved games (CONTRIBUTING section 5): the language, whether the sound is on, and
 * (for the game in real time, docs/rtwp-rules.md section 15 and decisions 174, 200 and 201) when the game pauses by itself.
 * One small JSON text under one key. A value that is not there, or is of the wrong kind, is read as not set: an old
 * text from before an option existed keeps loading, with that option at its default.
 */
export const OPTIONS_KEY = 'tevah.options';

export interface Options {
  /** The language the player chose, as stored; the language layer decides whether it is one it has. */
  readonly lang?: string;
  /** Whether the sound is on. Not stored until the player has chosen. */
  readonly sound?: boolean;
  /** Real time: whether an alert that concerns a member pauses the game (rules section 15, decision 174). On when not stored. */
  readonly pauseOnAlert?: boolean;
  /** Real time: whether the game pauses at each season's end (decisions 200 and 201). Off when not stored. */
  readonly pauseAtSeasonEnd?: boolean;
  /** Whether a scene with a spoken clip is read aloud (decisions 72 and 164: narration has its own switch). On when not stored, as the sound. */
  readonly narration?: boolean;
}

/** The options that are switches, read with the same rule: a value of another kind counts as not set. */
const SWITCHES = ['sound', 'pauseOnAlert', 'pauseAtSeasonEnd', 'narration'] as const;

/** What a `Storage` is asked for here. */
export type OptionsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The stored options; none at all where storage is blocked, empty or unreadable. */
export function readOptions(storage: OptionsStorage | undefined): Options {
  if (!storage) return {};
  try {
    const raw = storage.getItem(OPTIONS_KEY);
    const parsed: unknown = raw === null ? undefined : JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const record = parsed as Record<string, unknown>;
    const lang = typeof record['lang'] === 'string' ? record['lang'] : undefined;
    const options: { -readonly [K in keyof Options]: Options[K] } = lang !== undefined ? { lang } : {};
    for (const name of SWITCHES) {
      const value = record[name];
      if (typeof value === 'boolean') options[name] = value;
    }
    return options;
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

/** Real time: an alert that concerns a member pauses the game unless the player has turned it off (decision 174). */
export const pausesOnAlert = (options: Options): boolean => options.pauseOnAlert !== false;

/** Real time: the game pauses at each season's end only once the player has turned it on (decision 200). */
export const pausesAtSeasonEnd = (options: Options): boolean => options.pauseAtSeasonEnd === true;

/** Narration is on unless the player has turned it off (the lead's reading for step 30, as the sound is on for a new player). */
export const narrationIsOn = (options: Options): boolean => options.narration !== false;
