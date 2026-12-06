import { t } from '../../i18n/index.ts';
import { stageKey } from '../../i18n/keys.ts';
import type { PlayerView } from '../../sim/index.ts';
import { missingLine } from '../design/missing.ts';

/** The line about the stage under way and how far it is. */
export function stageLine(view: PlayerView): string {
  const stage = view.stages.find((s) => s.current);
  if (!stage) return t('ui.bar.stage_none');
  const waiting = missingLine(stage.designMissing, { one: 'ui.bar.stage_design', two: 'ui.bar.stage_design_two' }, { stage: t(stageKey(stage.stage)) });
  if (waiting !== null) return waiting;
  // No amount and nothing missing: only the stage's name.
  if (stage.amount === null) return t(stageKey(stage.stage));
  return t('ui.bar.stage_progress', { stage: t(stageKey(stage.stage)), built: Math.floor(stage.built), amount: stage.amount });
}
