import { describe, expect, it } from 'vitest';
import { PIECES } from '../../../src/app/sound/situation.ts';
import { cueOwed, hearCampaign } from './rt-sound-campaign.ts';

/*
 * A whole campaign heard (`rt-sound-campaign.ts`): seed 12, the careful player, at 4× and at 1×. Every stage's end has its cue but the
 * compartments' (decision 150) and one in the tick the ark is completed (the closing has none), and the danger piece sounds for
 * less than a fifth of the time (CONTRIBUTING section 4: tension is never a held drone; the lead's measure in the cure of step 30).
 *
 * Step 22g (decision 203): the storekeeper carries food to the ark load by load, so on seed 12 the stores reach their target after the
 * window is finished and checked, and the ark is completed in a tick of storing, in which no stage ends. The window's end then has its
 * cue as every other stage's, and the closing begins with the stores: the music fades at once, nothing in between is asked for, and the
 * finished ark begins once, when the closing's last panel has been read (rules section 10: completion is checked on every tick).
 */

describe.each([4, 1] as const)('seed 12 at %d×, heard from the first tick to the closing', (speed) => {
  it('has the cue at every stage\'s end but the compartments\', the ark completed in a tick of storing; the closing as after a stage; danger under a fifth of the time', () => {
    const heard = hearCampaign(12, speed);
    expect(heard.status).toBe('complete');
    expect(heard.stagesFinished).toEqual(['frame', 'door', 'deck_1', 'deck_2', 'deck_3', 'compartments', 'coating', 'window']);
    // No stage ends in the tick the ark is completed: the stores reach their target after the window.
    expect(heard.completedWith).toBeNull();
    // Owed a cue: every stage's end but the compartments' (mourning only).
    expect(cueOwed(heard)).toEqual(['frame', 'door', 'deck_1', 'deck_2', 'deck_3', 'coating', 'window']);
    expect(heard.cued).toEqual(cueOwed(heard));
    expect(heard.pieces[PIECES.stageChecked]?.calls).toBe(7);
    expect(heard.pieces[PIECES.danger]?.share).toBeLessThan(20);
    expect(heard.pieces[PIECES.mourning]?.calls).toBe(1);
    // The closing: the music fades with the completing tick, the finished ark once after the last panel, nothing in between.
    expect(heard.closing).toEqual({ music: ['stop', PIECES.finishedArk], between: [] });
  }, 300_000);
});
