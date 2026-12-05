/**
 * What the build-design screen needs from the controller, as a small interface of its own. The
 * controller (`src/app/controller`) satisfies it, and a test can too; the screen never sees more of it.
 */
import type { ControllerRefusal } from '../../app/controller-interface.ts';
import type { DesignRefusal, PlayerView, RefusalReason, SeasonRefusal, SectionId, SectionValues } from '../../sim/index.ts';

/** Every id with which an action can be refused. */
export type RefusalId = ControllerRefusal | RefusalReason | DesignRefusal | SeasonRefusal;

export type DesignResult = { readonly ok: true } | { readonly ok: false; readonly refusal: RefusalId };

export interface DesignHost {
  /** The player's view, or null while there is no campaign. */
  view(): PlayerView | null;
  /** Section 8: sets parameters of one design section; takes effect at once. */
  dispatch(action: { readonly type: 'set_design'; readonly section: SectionId; readonly values: SectionValues }): Promise<DesignResult>;
  /** Called after each action that changed something. Returns the way to stop listening. */
  subscribe(listener: () => void): () => void;
}
