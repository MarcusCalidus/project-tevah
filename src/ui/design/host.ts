/**
 * What the build-design screen needs from the controller, as a small interface of its own. The
 * controller (`src/app/controller`) satisfies it, and a test can too; the screen never sees more of it.
 */
import type { ControllerRefusal } from '../../app/controller-interface.ts';
import type { DesignRefusal, PlayerView, RefusalReason, SeasonRefusal, SectionId, SectionValues } from '../../sim/index.ts';

/** Every id with which an action can be refused. */
export type RefusalId = ControllerRefusal | RefusalReason | DesignRefusal | SeasonRefusal;

export type DesignResult = { readonly ok: true } | { readonly ok: false; readonly refusal: RefusalId };

/**
 * What the screen reads of the player's view: the design, the sections locked, needed and missing, and the stages. Both games' views have
 * these fields (the turn-based `PlayerView` and the view of the game in real time), so either controller can be the host.
 */
export type DesignView = Pick<PlayerView, 'design' | 'lockedSections' | 'designNeeded' | 'designMissing' | 'stages'>;

export interface DesignHost {
  /** The player's view, or null while there is no campaign. */
  view(): DesignView | null;
  /** Section 8: sets parameters of one design section; takes effect at once. */
  dispatch(action: { readonly type: 'set_design'; readonly section: SectionId; readonly values: SectionValues }): Promise<DesignResult>;
  /** Called after each action that changed something. Returns the way to stop listening. */
  subscribe(listener: () => void): () => void;
}
