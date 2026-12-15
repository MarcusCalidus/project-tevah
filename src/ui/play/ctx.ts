/** What the parts of the play screen share: the controller, the interface's own state and the things they may ask for. */
import type { Action, Controller, ShortSound } from '../../app/controller-interface.ts';
import type { MemberId, PlayerView, ResourceId, SeasonPlan } from '../../sim/index.ts';
import type { AnyRefusal } from '../refusal.ts';
import type { Layout } from './logic.ts';

/** The map, as far as the interface needs it. `src/render`'s `MapView` fits it; the interface never imports the renderer. */
export interface MapPort {
  /** The view, and the orders given so far this season (the plan's `orders`): the map draws each member at the work ordered. */
  setView(view: PlayerView, orders?: SeasonPlan['orders'] | null): void;
  /** The orders alone, when only they changed. */
  setPlan(orders: SeasonPlan['orders'] | null): void;
  setSelection(hex: number | null): void;
  setPath(hexes: readonly number[] | null): void;
  moveTo(hex: number, options?: { zoom?: number; instant?: boolean }): void;
  screenOf(hex: number): { x: number; y: number; visible: boolean } | null;
  onHexTapped(fn: (hex: number) => void): () => void;
  /**
   * Something covers the map (a panel over the game, the closing's panels, another screen): while held the player's input does not turn
   * the view (decision 162: it turns wherever the player moves and zooms the map, and the compass shows there).
   */
  holdTurn(held: boolean): void;
  /** Which way the view faces, radians in [0, 2π): 0 north, a quarter turn east. */
  readonly yaw: number;
  readonly facingNorth: boolean;
  turnNorth(options?: { instant?: boolean }): void;
  /** Told in the frame that draws a change of the view (so that the compass does not lag behind the map); returns the way to stop. */
  onCameraChanged(fn: (info: { readonly yaw: number; readonly north: boolean }) => void): () => void;
  dispose(): void;
}

/** What hangs from the top strip: the unity word, the saving state, the folded buttons, a stock's name, and (where it is folded) this season's card. */
export type Popover = 'unity' | 'more' | 'saving' | 'season' | 'turn' | `stock:${ResourceId}` | null;

/** The interface's own state: what is open, who is chosen. Nothing of the game. */
export interface UiState {
  /** The selection panel (a member, and a hex when one is chosen) is open. */
  hexOpen: boolean;
  hex: number | null;
  /** The member whom a hex panel gives orders to. */
  member: MemberId;
  /** The member who waits for a place to be tapped on the map. */
  picking: MemberId | null;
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

/** The compass over the map, which the play screen keeps: `src/ui/play/compass.ts`. */
export interface CompassHandle {
  readonly node: HTMLElement;
  /** Reads the label and the needle again (the language may have changed since it was made). */
  refresh(): void;
}

export interface Ctx {
  readonly host: Controller;
  /** The compass button (null only where a screen has no map, as in a unit test's context). */
  readonly compass: CompassHandle | null;
  readonly ui: UiState;
  /** Which of the five layouts the window has: what stands where and what is folded away (docs/development.md). */
  readonly layout: Layout;
  /** The game is finished: the map is only looked at (no plan, no hex panel, no order). */
  viewing: boolean;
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
  /** A tile of the family row: chooses the member, and opens or closes the selection panel. */
  selectMember(member: MemberId): void;
  openScreen(name: 'design' | 'notes' | 'skills' | 'menu' | 'restore' | 'complete'): void;
  refusalText(id: AnyRefusal): string;
  language(): 'en' | 'de' | 'xx';
  /** A short sound for something that happened. */
  sound(id: ShortSound): void;
}
