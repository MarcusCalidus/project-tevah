/**
 * What the parts of the play screen of the game in real time share: the controller, the map's port, the interface's own state, and the
 * ways to act. Nothing of the game is kept here: the game is read from the controller, and every order goes back to it as an action.
 */
import type { RtController, RtControllerAction, TickedEvent } from '../../app/rt-interface.ts';
import type { MemberId, ResourceId, RtPoint, RtRoleId, RtView, SectionId, ToolSet } from '../../sim/index.ts';
import type { Layout } from '../play/logic.ts';
import type { Said } from './keys.ts';
import type { RtScreenName } from './shell-logic.ts';
import type { StayLines } from './stay.ts';
import type { ArkRoom, FreeBox } from '../frame-ark.ts';

/**
 * The map, as far as the interface of the game in real time needs it (step 29b mounts the map behind this port; until then the screen
 * runs on `noMap()`, which draws nothing and can pick nothing). The interface never imports the renderer.
 */
export interface RtMapPort {
  /** The player's view after every change; the map places everybody where the view says. */
  setView(view: RtView): void;
  /** The member whose panel is open: a small hollow diamond on the ground at their feet (decision 176); null: none. */
  markMember(member: MemberId | null): void;
  /** A work zone while it is chosen or being set: a soft, uneven outline with gaps round the point, as far as the role reaches; null: none. */
  markZone(zone: { readonly point: RtPoint; readonly role: RtRoleId } | null): void;
  /** Where an errand or a zone is aimed while it is being chosen: the small hollow diamond of a path's end; null: none. */
  markAim(point: RtPoint | null): void;
  /** Whether the player can pick a point on the ground. Without it, places are chosen from the lists only. */
  readonly canPick: boolean;
  /**
   * Lets the player pick a point on the ground; resolves with the point, or with null when the picking was cancelled. `aimed` is told
   * every point the keyboard's aim moves to while the picking lasts, so that the screen can say what the simulation's check answers there.
   */
  pickPoint(options?: { readonly aimed?: (point: RtPoint) => void }): Promise<RtPoint | null>;
  /** Ends a picking that is under way (it resolves with null). */
  cancelPick(): void;
  /**
   * "Show on the map" (decision 258): the player asks, and the camera moves once, eased from where it stood (at once for reduced motion) so that the member's figure,
   * as it is drawn now, stands in the middle of the part of the map that `free` names (CSS pixels of the map's container, from its box in
   * client pixels; null: nothing moves). The zoom and the yaw are kept. One call, one move: the view never follows the member afterwards.
   */
  showMember?(member: MemberId, free: (frame: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }) => FreeBox | null): void;
  /** Moves the camera to a point, when the player asks for it (the camera never moves by itself). */
  moveTo(point: RtPoint, options?: { readonly instant?: boolean }): void;
  /**
   * The closing (step 32b, as the published game's): puts the camera on the whole finished ark below the bar and clear of the closing's
   * panel, as `room` names them (CSS pixels of the map's container, whose box it is given in client pixels; null: the panel is gone, nothing
   * moves), once the map has drawn its first frame, at the yaw the view has: it never turns the view. Resolves true once the map has drawn a
   * frame with it; false when it did not move the camera (the address keeps it, or a newer framing took over). A map that shows nothing has
   * none.
   */
  frameArk?(room: (frame: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }) => ArkRoom | null): Promise<boolean>;
  /** Something covers the map (a panel over the game, the closing, another screen): the player's input does not turn the view while held (as `MapPort`). */
  holdTurn(held: boolean): void;
  /** Which way the view faces, radians in [0, 2π): 0 north, a quarter turn east. */
  readonly yaw: number;
  readonly facingNorth: boolean;
  turnNorth(options?: { readonly instant?: boolean }): void;
  /** Told in the frame that draws a change of the view; returns the way to stop. */
  onCameraChanged(fn: (info: { readonly yaw: number; readonly north: boolean }) => void): () => void;
  /** Told when the player taps one of the eight on the map (step 29b); returns the way to stop. A map that shows nobody has none. */
  onMemberTapped?(fn: (member: MemberId) => void): () => void;
  /** Hands the map the screen's test for something over it (a panel, the closing, another screen): under it the map takes no key (step 29b). */
  coveredBy?(test: () => boolean): () => void;
  /** Puts the map into the play screen's stage, under the interface (step 29b); the screen calls it once, as it is built. */
  mount?(stage: HTMLElement): void;
  /**
   * Whether the play screen can be seen: told once it is built (true) and whenever another screen covers it or stops covering it (step
   * 32c). A map that is made only when it is first seen (`laterMapPort` of the page) is made then; nothing of it exists before.
   */
  visible?(shown: boolean): void;
  /**
   * Whether the map shows whole (step 33): made, its models in, its ground's last paint done and its one draw of everything run. The title
   * stands in front of the play screen until this holds (`shell.ts`). A map that is not made yet is not whole; a port without this has no
   * map to wait for.
   */
  whole?(): boolean;
  /** The screen lets the port go: its picking ends and its marks go. */
  dispose(): void;
}

/** The port of a screen with no map (step 29a): it draws nothing, picks nothing and cannot turn; the screen shows no compass for it. */
export function noMap(): RtMapPort {
  return {
    setView: () => undefined,
    markMember: () => undefined,
    markZone: () => undefined,
    markAim: () => undefined,
    canPick: false,
    pickPoint: () => Promise.resolve(null),
    cancelPick: () => undefined,
    moveTo: () => undefined,
    holdTurn: () => undefined,
    yaw: 0,
    facingNorth: true,
    turnNorth: () => undefined,
    onCameraChanged: () => () => undefined,
    dispose: () => undefined,
  };
}

/** A direct order's kind as the member's panel offers it. */
export type OrderChoice = 'explore' | 'warn' | 'visit_smith';

/** The list of places a member's panel has open: for a role's work zone, or for a direct order (with the sets of tools for the smith). */
export type SideList = { readonly kind: 'role'; readonly role: RtRoleId } | { readonly kind: 'order'; readonly order: OrderChoice; readonly sets: readonly ToolSet[] };

/** What the side of the screen shows: a member's panel (with the list it has open), the drawer, or nothing. */
export type Side =
  | { readonly kind: 'member'; readonly member: MemberId; readonly list: SideList | null }
  | { readonly kind: 'drawer' }
  | null;

/** What hangs from the strip: a stock's name and amount, the unity word's hint, the saving state, the "more" card of round buttons. */
export type Popover = `stock:${ResourceId}` | 'unity' | 'saving' | 'more' | null;

/**
 * A question before an action is taken: the player's yes for land under threat (rules section 6), and what the game says when several go
 * to warn and the family is not prepared (decision 64). Yes and No stand as equals.
 */
export interface Question {
  /** What is said before the action is taken: a line for each region under threat, then the rest. */
  readonly lines: readonly Said[];
  readonly yes: Said;
  readonly action: RtControllerAction;
  /** What follows once the action was taken (the list of places closes). */
  readonly after?: () => void;
  /**
   * The question as a fresh check of the simulation would ask it now, or null where nothing is to be asked now: asked again when Yes is
   * pressed, because time may have run on while the question stood.
   */
  readonly again?: () => Question | null;
  /** The action as it is sent where nothing is to be asked (without the yes). */
  readonly plain?: RtControllerAction;
}

/** The interface's own state. Nothing of the game. */
export interface RtUiState {
  side: Side;
  popover: Popover;
  question: Question | null;
  /** The last refusal in words, shown at the edge until it is dismissed (kept as keys, so that it follows a change of language). */
  refusal: Said | null;
  /** The notices of a text the player has opened (`eventNoticeId`): until then such a notice never gives way to newer ones. */
  opened: Set<string>;
  /** The failure whose panel the player closed by staying where the game went back to (`failureId`), while it is held: forgotten once it is not. */
  failureSeen: string | null;
  /** The pause panels that were closed, by the pause they belong to (`pauseId`). */
  readonly closed: Set<string>;
  /** The notices the player dismissed, by their id. */
  readonly dismissed: Set<string>;
  /** The season in which the player dismissed the notice for food that will not last (`seasonId` in `food.ts`), or null (`foodNotice` forgets it when it no longer holds). */
  foodDismissed: string | null;
  /** The tick at which it was dismissed: going back in time to that tick or before forgets it, as it forgets what lies after. */
  foodDismissedAt: number;
  /** The events that a notice tells, in order, until each is dismissed (or the oldest plain ones give way, `notices.ts`). */
  events: TickedEvent[];
  /** How far the start's texts have been read: the commission's intro, then the instruction panels. */
  commissionStep: number;
  /** An event a notice opened to be read, until it is closed. */
  reading: TickedEvent | null;
  /** The member whose panel was opened last (a notice about tools opens their errands). */
  lastMember: MemberId | null;
}

export interface RtCtx {
  readonly host: RtController;
  readonly map: RtMapPort;
  readonly ui: RtUiState;
  /** The layout now (it changes with the window). */
  layout(): Layout;
  /** Draws again what the interface's own state changed (a panel opened or closed). */
  refresh(): void;
  /** Sends an action; a refusal becomes the notice at the edge, in words. Resolves with whether it was taken. */
  act(action: RtControllerAction): Promise<boolean>;
  /** Opens a side panel, a card or a panel, remembering what had the focus. */
  open(change: () => void): void;
  /** Closes it and gives the focus back to what opened it. */
  close(change: () => void): void;
  /** "Show on the map" (decision 258): moves the view so that the member's figure stands in the part of the map that nothing covers. Left out where there is no map. */
  showMember?(member: MemberId): void;
  /** Opens another screen over the play screen (the shell's, step 29c; the design at a section where one is named). Without a shell, nothing. */
  openScreen(screen: RtScreenName, section?: SectionId): void;
  /** Says a line to a screen reader, through the screen's live region (left out where there is none, as in a panel's own tests). */
  announce?(text: string): void;
  /** Decision 204: the line that says what a stay at home would keep the family from, where the choice is made (`stay.ts`; left out in a panel's own tests). */
  readonly stay?: StayLines;
}
