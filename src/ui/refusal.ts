/** The text of a refusal, whichever kind it is: the controller's own, an order's, a design change's or a season's. */
import { CONTROLLER_REFUSALS } from '../app/controller-interface.ts';
import type { ControllerRefusal } from '../app/controller-interface.ts';
import { designRefusalKey, refusalKey, seasonRefusalKey } from '../i18n/keys.ts';
import { t } from '../i18n/index.ts';
import { DESIGN_REFUSALS, SEASON_REFUSALS } from '../sim/index.ts';
import type { DesignRefusal, RefusalReason, SeasonRefusal } from '../sim/index.ts';
import { controllerRefusalKey } from './controller-keys.ts';

export type AnyRefusal = ControllerRefusal | RefusalReason | DesignRefusal | SeasonRefusal;

const isIn = <T extends string>(list: readonly T[], id: string): id is T => (list as readonly string[]).includes(id);

export function refusalText(id: AnyRefusal): string {
  if (isIn(CONTROLLER_REFUSALS, id)) return t(controllerRefusalKey(id));
  if (isIn(DESIGN_REFUSALS, id)) return t(designRefusalKey(id));
  if (isIn(SEASON_REFUSALS, id)) return t(seasonRefusalKey(id));
  return t(refusalKey(id as RefusalReason));
}
