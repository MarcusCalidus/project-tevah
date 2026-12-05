/**
 * The places where the screens of another part of the interface plug in (title, notes, skills, and the panels
 * for failure, completion and returning to an earlier year). Each slot is a function that takes a host element
 * and plain values and callbacks, builds its screen inside the host and hands back `dispose()`. A real screen
 * replaces a stand-in by exporting a function of the same shape from `src/ui/title/`, `src/ui/notes/`,
 * `src/ui/skills/` or `src/ui/panels/`; the shell builds the `deps` below and does nothing else with them.
 * `dispose` is called before the host is cleared and when the language changes (the shell then mounts again).
 */
import type { Language } from '../i18n/index.ts';
import type { SkillId, SkillInfo } from '../sim/index.ts';

export interface Mounted {
  dispose(): void;
}
export type Slot<Deps> = (host: HTMLElement, deps: Deps) => Mounted;

/** A text that comes from the content files, as the shell has looked it up. */
export interface TextBlock {
  readonly title: string;
  readonly body: string;
  /** The content id, for the "not yet checked" mark (`createCheckMark`), or null. */
  readonly contentId: string | null;
  /** The address of the passage on wol.jw.org, or undefined. */
  readonly link: string | undefined;
}

/** What a callback that sends an action to the controller answers: null when it worked, else the refusal's text. */
export type Answer = Promise<string | null>;

export interface TitleDeps {
  /** A game is being played (the menu was opened from it): offer to go on with it. */
  readonly hasGame: boolean;
  /** A stored game may be there to load. */
  readonly canLoad: boolean;
  /** The line about a stored game that was not loaded, or null. */
  readonly notice: string | null;
  readonly language: Language;
  /** Changes and saves the language; the shell mounts the screen again. */
  readonly onLanguage: (language: 'en' | 'de') => void;
  /** Starts a new game; while a game is being played the screen asks for confirmation first. */
  readonly onNewGame: () => Answer;
  readonly onContinue: () => void;
  readonly onLoad: () => Answer;
}

export interface NotesDeps {
  readonly onClose: () => void;
}

export interface SkillsDeps {
  readonly skills: readonly SkillInfo[];
  readonly focus: SkillId | null;
  /** `null` takes the focus away. */
  readonly onFocus: (skill: SkillId | null) => Answer;
  readonly onClose: () => void;
}

export interface FailureDeps {
  /** The headline ("Not yet as commanded") and the lines under it: the reason and the detail. */
  readonly headline: string;
  readonly lines: readonly string[];
  /** The content id of the failure's text, for the "not yet checked" mark. */
  readonly contentIds: readonly string[];
  /** What the controller allows now. */
  readonly canRestart: boolean;
  readonly canReturn: boolean;
  readonly onRestart: () => Answer;
  /** Opens the panel for returning to an earlier year. */
  readonly onReturn: () => void;
}

export interface CompleteDeps {
  /** The closing texts, in order: the event, then the content items placed at the end. */
  readonly texts: readonly TextBlock[];
  readonly canReturn: boolean;
  readonly onReturn: () => void;
  /** Look at the finished ark on the map. */
  readonly onClose: () => void;
}

export interface RestoreDeps {
  /** The years one can go back to. */
  readonly years: readonly number[];
  readonly onReturn: (year: number) => Answer;
  readonly onClose: () => void;
}

export interface Slots {
  readonly title: Slot<TitleDeps>;
  readonly notes: Slot<NotesDeps>;
  readonly skills: Slot<SkillsDeps>;
  readonly failure: Slot<FailureDeps>;
  readonly complete: Slot<CompleteDeps>;
  readonly restore: Slot<RestoreDeps>;
}
