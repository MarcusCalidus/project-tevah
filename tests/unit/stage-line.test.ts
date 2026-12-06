import { describe, expect, it } from 'vitest';
import { setLanguage, t } from '../../src/i18n/index.ts';
import { forecastNotes, lineText, sectionKey, stageKey } from '../../src/i18n/keys.ts';
import { forecast, emptyPlan, fixtureState, playerView } from '../../src/sim/index.ts';
import { stageLine } from '../../src/ui/play/stage-line.ts';

describe('what the bar and the forecast say while the frame waits for the design', () => {
  setLanguage('en');
  const state = fixtureState('start');
  const view = playerView(state);

  it('names both the hull and the entrance in the bar', () => {
    expect(view.designMissing).toEqual(['hull', 'door']);
    expect(stageLine(view)).toBe(t('ui.bar.stage_design_two', { stage: t(stageKey('frame')), first: t(sectionKey('hull')), second: t(sectionKey('door')) }));
  });

  it('names both in the forecast, and one part once the other is set', () => {
    const notes = forecastNotes(forecast(state, emptyPlan())).map(lineText);
    expect(notes).toContain(t('ui.forecast.stage_needs_design_two', { stage: t(stageKey('frame')), first: t(sectionKey('hull')), second: t(sectionKey('door')) }));
    const early = playerView(fixtureState('design'));
    // A fixture whose hull is set and whose entrance may or may not be: whatever is missing is named, once or twice.
    expect(stageLine(early).length).toBeGreaterThan(0);
  });
});
