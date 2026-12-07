import { contentItems } from '../../content/index.ts';

/**
 * What the interface tells the sound about the screen, as ids and no text (decisions 92 and 93). The interface knows which
 * screen is open and which texts stand on it; `cueOf` turns that into what is heard. Nothing in here looks at a word.
 */
export interface SoundSituation {
  /** The title is up (also its notes view, and the title that comes first over a stored game): no game has been entered yet. */
  readonly title: boolean;
  /** The play screen's map is in view: not covered by another screen. */
  readonly map: boolean;
  /**
   * The content ids (`src/content/items.ts`) of the texts that stand on the screen now: the commission, an event, the
   * response to a warning, a worship evening, an instruction panel.
   */
  readonly texts: readonly string[];
  /** The ids of the report's lines that stand on the screen now (`ReportEntry.id`). */
  readonly lines: readonly string[];
}

/** The pieces of music of the game that the wiring places (`src/audio/catalog.ts`). */
export const PIECES = {
  title: 'music.title_theme',
  intro: 'music.intro',
  building: 'music.seasons',
  worship: 'music.worship_evening',
  warning: 'music.warning',
  market: 'music.market',
  danger: 'music.danger',
} as const;

export type Piece = (typeof PIECES)[keyof typeof PIECES];
/** The pieces that play in between, looped, while a screen or a text is up. */
export type Interlude = typeof PIECES.worship | typeof PIECES.warning | typeof PIECES.market | typeof PIECES.danger;

/** The commission's opening text: the intro plays under it. */
export const COMMISSION_TEXT = 'event.commission';

export interface Cue {
  /** What plays as the music of the moment: the title's, the intro's or the building music. */
  readonly base: typeof PIECES.title | typeof PIECES.intro | typeof PIECES.building;
  /** A piece in between that plays over it, looped, while its screen or text is up. */
  readonly interlude: Interlude | null;
  /** The content id of the instruction panel that is up, which holds the sound; null if there is none. */
  readonly instruction: string | null;
  /** The map is in view: the scene is passed on. */
  readonly map: boolean;
}

const kindOf = new Map(contentItems.map((item) => [item.id, item.kind]));
const isInstruction = (id: string): boolean => kindOf.get(id) === 'instruction';
const isNephilim = (id: string): boolean => id.startsWith('event.nephilim_event_');

/** Lines of the report that tell of danger, of a warning, and of the smith. */
const DANGER_LINES: ReadonlySet<string> = new Set(['region_threatened', 'region_unsafe']);
const WARNING_LINES: ReadonlySet<string> = new Set(['warned']);
const MARKET_LINES: ReadonlySet<string> = new Set(['tools_repaired', 'tools_unpaid']);

/** The piece in between for what is on the screen, if any: danger, then the warning, then the worship evening, then the market. */
function interludeOf(texts: readonly string[], lines: readonly string[]): Interlude | null {
  const text = (test: (id: string) => boolean): boolean => texts.some(test);
  const line = (set: ReadonlySet<string>): boolean => lines.some((id) => set.has(id));
  if (text(isNephilim) || line(DANGER_LINES)) return PIECES.danger;
  if (text((id) => kindOf.get(id) === 'response') || line(WARNING_LINES)) return PIECES.warning;
  if (text((id) => kindOf.get(id) === 'worship')) return PIECES.worship;
  if (text((id) => id === 'event.smith_offer') || line(MARKET_LINES)) return PIECES.market;
  return null;
}

export function cueOf(situation: SoundSituation): Cue {
  const instruction = situation.texts.find(isInstruction) ?? null;
  if (situation.title) return { base: PIECES.title, interlude: null, instruction, map: false };
  const intro = situation.texts.includes(COMMISSION_TEXT);
  return {
    base: intro ? PIECES.intro : PIECES.building,
    interlude: intro ? null : interludeOf(situation.texts, situation.lines),
    instruction,
    map: situation.map,
  };
}
