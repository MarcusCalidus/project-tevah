/** What the parts of the play screen share: the controller, the interface's own state and the things they may ask for. */
import type { Action, Controller } from '../../app/controller-interface.ts';
import type { MemberId, PlayerView } from '../../sim/index.ts';
import type { AnyRefusal } from '../refusal.ts';

/** The map, as far as the interface needs it. `src/render`'s `MapView` fits it; the interface never imports the renderer. */
export interface MapPort {
  setView(view: PlayerView): void;
  setSelection(hex: number | null): void;
  setPath(hexes: readonly number[] | null): void;
  moveTo(hex: number, options?: { zoom?: number; instant?: boolean }): void;
  screenOf(hex: number): { x: number; y: number; visible: boolean } | null;
  onHexTapped(fn: (hex: number) => void): () => void;
  dispose(): void;
}

export type Popover = 'unity' | 'more' | 'saving' | 'stage' | null;

/** The interface's own state: what is open, who is chosen. Nothing of the game. */
export interface UiState {
  planOpen: boolean;
  hexOpen: boolean;
  hex: number | null;
  /** The member whom a hex panel gives orders to. */
  member: MemberId;
  /** The member who waits for a place to be tapped on the map. */
  picking: MemberId | null;
  /** The member whose row in the plan is open. */
  expanded: MemberId | null;
  popover: Popover;
  /** The report of the season that has just ended is waiting to be read. */
  reportOpen: boolean;
  /** The commission at the start of a campaign is waiting to be read (until it is closed). */
  commissionOpen: boolean;
  commissionSeen: boolean;
  /** Which text of the start sequence is shown: the commission's intro, then the instruction panels. */
  commissionStep: number;
  /** The `data-focus` name of what had the focus when a panel opened, so that it has it again when the panel closes. */
  opener: string | null;
  confirmEnd: boolean;
  completeOpen: boolean;
  /** The text of the last refusal, shown where the player is looking. */
  notice: string | null;
}

export interface Ctx {
  readonly host: Controller;
  readonly ui: UiState;
  /** The window is narrow or low: one line of bar, one sheet at a time, a "more" control. */
  readonly compact: boolean;
  /** The plan stands beside the map all the time. */
  readonly wide: boolean;
  /** The game is finished: the map is only looked at (no plan, no hex panel, no order). */
  viewing: boolean;
  /** The test hook `panel=none`: the plan is a sheet that opens on request, also on a wide window. */
  readonly quiet: boolean;
  readonly arkSketch: (design: PlayerView['design']) => string;
  render(): void;
  /** Draws again after a panel that had to be read was closed, and gives the focus back to what opened it. */
  closeOverlay(): void;
  /** Sends an action; a refusal becomes the notice. Returns the refusal's text or null. */
  act(action: Action): Promise<string | null>;
  openHex(hex: number, member?: MemberId): void;
  closeHex(): void;
  showOnMap(hex: number): void;
  startPicking(member: MemberId): void;
  openScreen(name: 'design' | 'notes' | 'skills' | 'menu' | 'restore' | 'complete'): void;
  refusalText(id: AnyRefusal): string;
  language(): 'en' | 'de' | 'xx';
}
