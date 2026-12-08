import { describe, expect, it } from 'vitest';
import { PIECES } from '../../../src/app/sound/situation.ts';
import { cueOwed, hearCampaign } from './rt-sound-campaign.ts';

/*
 * A whole campaign heard (`rt-sound-campaign.ts`): seed 12, the careful player, at 4× and at 1×. Every stage's end but the compartments'
 * has its cue (decision 150), and the danger piece sounds for less than a fifth of the time (CONTRIBUTING section 4: tension is never a
 * held drone; the lead's measure in the cure of step 30).
 */

describe.each([4, 1] as const)('seed 12 at %d×, heard from the first tick to the closing', (speed) => {
  it('has the cue at every stage\'s end but the compartments\', and danger under a fifth of the time', () => {
    const heard = hearCampaign(12, speed);
    expect(heard.status).toBe('complete');
    expect(heard.stagesFinished).toEqual(['frame', 'door', 'deck_1', 'deck_2', 'deck_3', 'compartments', 'coating', 'window']);
    expect(heard.cued).toEqual(cueOwed(heard.stagesFinished));
    expect(heard.cued).not.toContain('compartments');
    expect(heard.pieces[PIECES.stageChecked]?.calls).toBe(7);
    expect(heard.pieces[PIECES.danger]?.share).toBeLessThan(20);
    expect(heard.pieces[PIECES.mourning]?.calls).toBe(1);
  }, 300_000);
});
