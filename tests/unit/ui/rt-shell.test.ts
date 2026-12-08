import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONTROLLER_REFUSALS } from '../../../src/app/controller-interface.ts';
import { tokenOf } from '../../../src/app/controller/slot.ts';
import { RT_CONTROLLER_REFUSALS } from '../../../src/app/rt-interface.ts';
import type { RtController, RtStatus, RtStored } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { rtActRefusalKey } from '../../../src/i18n/rt-keys.ts';
import { DESIGN_REFUSALS, rt, seasonOf } from '../../../src/sim/index.ts';
import type { RtRestorePoint } from '../../../src/sim/index.ts';
import type { Layout } from '../../../src/ui/play/logic.ts';
import { refusalText } from '../../../src/ui/refusal.ts';
import { rtControllerRefusalKey } from '../../../src/ui/rt/keys.ts';
import {
  RT_SCREENS,
  actionOnOpen,
  asTurnRefusal,
  covers,
  designSource,
  hashOf,
  menuModel,
  optionSwitches,
  parseRtHash,
  restoreSource,
  rtScreenFor,
  skillsSource,
  stripButtons,
  switchAction,
  titleSource,
  titleStored,
} from '../../../src/ui/rt/shell-logic.ts';
import type { RtScreenName } from '../../../src/ui/rt/shell-logic.ts';
import { newGameStep, titleModel } from '../../../src/ui/title/flow.ts';
import { SAVE_3, harness, started, stepThrough } from '../app/rt/helpers.ts';
import type { Harness } from '../app/rt/helpers.ts';

/*
 * The rules of the shell of the game in real time (src/ui/rt/shell-logic.ts), without the DOM: the screen for every status and every
 * screen asked for, the pause a covering screen sends and that closing one sends none, the round buttons of the strip, and the deps of the
 * turn-based screens made from the controller of the game in real time (on its test harness, or on a stand-in where a state is hard to
 * reach): what the title and the menu offer for each state of `stored()` and `kept()`, and what the options show for unset, on and off.
 */

const STATUSES: readonly RtStatus['kind'][] = ['no_campaign', 'playing', 'failed', 'complete'];
const LAYOUTS: readonly Layout[] = ['full', 'compact', 'mid', 'narrow', 'phone'];

beforeEach(() => setLanguage('en'));
afterEach(() => setLanguage('en'));

describe('which screen shows', () => {
  it('reads #play, #design, #notes, #skills, #menu and #options, and nothing else, from the hash', () => {
    for (const name of ['play', 'design', 'notes', 'skills', 'menu', 'options'] as const) expect(parseRtHash(`#${name}`)).toBe(name);
    for (const hash of ['', '#', '#restore', '#complete', '#failure', '#title', 'play ']) expect(parseRtHash(hash)).toBeNull();
    // The earlier years and the closing stand over the game: the hash names the game.
    expect(hashOf('restore')).toBe('play');
    expect(hashOf('complete')).toBe('play');
    for (const name of ['play', 'design', 'notes', 'skills', 'menu', 'options'] as const) expect(parseRtHash(`#${hashOf(name)}`)).toBe(name);
  });

  it('gives every status and every screen asked for its screen, as the table says', () => {
    const table: Record<RtStatus['kind'], Record<RtScreenName, RtScreenName>> = {
      // No game: the title, or the notes and the options it opens.
      no_campaign: { play: 'menu', design: 'menu', notes: 'notes', skills: 'menu', menu: 'menu', restore: 'menu', complete: 'menu', options: 'options' },
      playing: { play: 'play', design: 'design', notes: 'notes', skills: 'skills', menu: 'menu', restore: 'restore', complete: 'play', options: 'options' },
      // After a failure: the failure's panel on the play screen, the menu, the notes, the earlier years, the options, and the design to correct.
      failed: { play: 'play', design: 'design', notes: 'notes', skills: 'play', menu: 'menu', restore: 'restore', complete: 'play', options: 'options' },
      // The ark complete: the closing until the player has gone on from it.
      complete: { play: 'complete', design: 'design', notes: 'notes', skills: 'skills', menu: 'menu', restore: 'restore', complete: 'complete', options: 'options' },
    };
    for (const status of STATUSES) {
      for (const screen of RT_SCREENS) expect(rtScreenFor(status, screen), `${status} ${screen}`).toBe(table[status][screen]);
    }
    // Once the player went on from the closing, the play screen shows the ark; nothing else changes.
    expect(rtScreenFor('complete', 'play', true)).toBe('play');
    expect(rtScreenFor('complete', 'complete', true)).toBe('complete');
    for (const status of ['no_campaign', 'playing', 'failed'] as const) expect(rtScreenFor(status, 'play', true)).toBe(table[status].play);
  });
});

describe('a screen that covers the play screen pauses the game', () => {
  it('sends pause for the design, the skills, the notes, the earlier years, the menu and the options while the game runs, and nothing else', () => {
    const covering = new Set<RtScreenName>(['design', 'skills', 'notes', 'restore', 'menu', 'options']);
    for (const screen of RT_SCREENS) {
      expect(covers(screen), screen).toBe(covering.has(screen));
      for (const status of STATUSES) {
        expect(actionOnOpen(screen, status, true), `${screen} ${status}`).toEqual(covering.has(screen) && status !== 'no_campaign' ? { type: 'pause' } : null);
        // A game that stands already is not paused again: the reason it stands stays the one the time bar says.
        expect(actionOnOpen(screen, status, false)).toBeNull();
      }
    }
  });

  it('on the controller: opening the design pauses a running game as the player, and going back to the game does not start it', async () => {
    const h = harness();
    const controller = await started(h, 12);
    await stepThrough(controller, 2);
    await controller.dispatch({ type: 'resume' });
    expect(controller.clock().running).toBe(true);
    const open = actionOnOpen('design', controller.status().kind, controller.clock().running);
    expect(open).toEqual({ type: 'pause' });
    if (open) await controller.dispatch(open);
    expect(controller.clock().running).toBe(false);
    expect(controller.clock().pausedBy.map((p) => p.cause)).toEqual(['player']);
    // Back on the play screen: no action at all, so time stays where the player left it.
    expect(actionOnOpen('play', controller.status().kind, controller.clock().running)).toBeNull();
    h.advance(1000);
    expect(controller.clock().running).toBe(false);
    expect(controller.view()?.tick).toBe(2);
    controller.dispose();
  });
});

describe('the round buttons of the strip', () => {
  it('stand as on the turn-based strip in every layout, each once, with a "more" card only where it holds something', () => {
    for (const layout of LAYOUTS) {
      for (const status of STATUSES) {
        for (const years of [false, true]) {
          const { strip, more } = stripButtons(layout, status, years);
          const all = [...strip.filter((b) => b !== 'more'), ...more];
          expect(new Set(all).size, `${layout} ${status} ${years}`).toBe(all.length);
          expect(strip.includes('more'), `${layout} ${status}`).toBe(more.length > 0);
          // The menu is always reachable, and the earlier years where there is one (on the phone through the menu).
          expect(all).toContain('menu');
          if (status === 'complete') {
            expect(strip).toEqual(['closing', 'notes', 'menu']);
            continue;
          }
          expect(all).toContain('design');
          expect(all).toContain('notes');
          expect(all.includes('years')).toBe(years && layout !== 'phone');
          // After a failure the skills are not offered (only the failure's panel, the design, the notes, the years and the menu are).
          expect(all.includes('skills')).toBe(status !== 'failed');
        }
      }
    }
    expect(stripButtons('full', 'playing', true)).toEqual({ strip: ['design', 'skills', 'notes', 'years', 'menu'], more: [] });
    expect(stripButtons('phone', 'playing', true)).toEqual({ strip: ['design', 'skills', 'notes', 'menu'], more: [] });
    expect(stripButtons('mid', 'playing', true)).toEqual({ strip: ['design', 'skills', 'notes', 'more'], more: ['years', 'menu'] });
    expect(stripButtons('narrow', 'playing', false)).toEqual({ strip: ['design', 'more'], more: ['skills', 'notes', 'menu'] });
  });
});

describe('refusals said by the turn-based screens', () => {
  it('say every refusal of the controller in real time in the words its own table has, in both languages', () => {
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      for (const reason of RT_CONTROLLER_REFUSALS) {
        // `no_kept` is said by the menu's own part; the turn-based screens never delete a kept game.
        if (reason === 'no_kept') continue;
        expect(refusalText(asTurnRefusal(reason)), `${language} ${reason}`).toBe(t(rtControllerRefusalKey(reason)));
      }
      for (const reason of DESIGN_REFUSALS) expect(refusalText(asTurnRefusal(reason))).toBe(t(rtActRefusalKey('design', reason)));
    }
    // Every id handed to the turn-based screens is one they know.
    for (const reason of RT_CONTROLLER_REFUSALS) {
      const id = asTurnRefusal(reason);
      expect((CONTROLLER_REFUSALS as readonly string[]).includes(id) || id === 'campaign_complete').toBe(true);
    }
  });
});

describe('the title and the menu on the controller in real time', () => {
  it('read a stored game at its year and season: the turn the title reads is the season of the tick', () => {
    for (const tick of [0, 1, rt.SEASON_TICKS - 1, rt.SEASON_TICKS, 5 * rt.SEASON_TICKS + 17, 47 * rt.SEASON_TICKS]) {
      const stored = titleStored({ state: 'present', token: 'T', kind: 'readable', tick, year: rt.yearOfTick(tick) });
      expect(stored.state === 'present' && stored.turn !== undefined ? seasonOf(stored.turn) : null).toBe(rt.seasonOfTick(tick));
    }
    expect(titleStored({ state: 'unknown' })).toEqual({ state: 'unknown' });
    expect(titleStored({ state: 'empty' })).toEqual({ state: 'empty' });
    expect(titleStored({ state: 'present', token: 'T', kind: 'unreadable' })).toEqual({ state: 'present', token: 'T', kind: 'unreadable' });
  });

  it('offer Continue for the game loaded at the start, and a new game only after the question, with the token of the stored game', async () => {
    const h = harness();
    const first = await started(h, 12);
    await stepThrough(first, rt.SEASON_TICKS + 10);
    await first.dispatch({ type: 'pause' });
    await first.flush();
    first.dispose();
    // A reload: the controller loads the game stored, and the title reads it.
    const controller = await started(harness({ campaignText: h.campaign.peek() }), 99);
    const source = titleSource(controller);
    const stored = source.stored();
    // The last save moment was the second season's start.
    const tick = controller.view()?.tick;
    expect(tick).toBe(rt.SEASON_TICKS);
    expect(stored).toMatchObject({ state: 'present', kind: 'ours', year: 1 });
    expect(source.current()).toEqual({ year: 1, season: 'growing' });
    const inputs = { current: source.current(), stored, notice: source.notice(), saving: source.saving() };
    expect(titleModel(inputs).conflict).toBeNull();
    const step = newGameStep(inputs);
    // The game being played would be dropped: the question comes first, and the action carries the token of exactly the stored text.
    expect(step.step).toBe('ask');
    expect(step.action).toEqual({ type: 'new_campaign', replace: true, token: stored.state === 'present' ? stored.token : 'none' });
    // Without the question's consent nothing replaces it: a new game without `replace` is refused, in the turn-based words.
    expect(await source.dispatch({ type: 'new_campaign' })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(controller.view()?.tick).toBe(tick);
    expect(await source.dispatch(step.action)).toEqual({ ok: true });
    expect(controller.view()?.tick).toBe(0);
    controller.dispose();
  });

  it('offer deleting the stored game for every state of stored(), with its token, and say whether it ends the game being played', () => {
    const states: readonly [RtStored, boolean, unknown][] = [
      [{ state: 'unknown' }, true, null],
      [{ state: 'empty' }, false, null],
      [{ state: 'present', token: 'A', kind: 'ours', tick: rt.SEASON_TICKS + 10, year: 1 }, true, { token: 'A', line: { kind: 'game', spot: { year: 1, season: 'growing' } }, endsGame: true }],
      [{ state: 'present', token: 'B', kind: 'readable', tick: 0, year: 1 }, true, { token: 'B', line: { kind: 'game', spot: { year: 1, season: 'sowing' } }, endsGame: false }],
      [{ state: 'present', token: 'B', kind: 'readable' }, false, { token: 'B', line: { kind: 'game', spot: null }, endsGame: false }],
      [{ state: 'present', token: 'C', kind: 'unreadable' }, false, { token: 'C', line: { kind: 'unreadable' }, endsGame: false }],
      [{ state: 'present', token: 'D', kind: 'newer' }, true, { token: 'D', line: { kind: 'newer' }, endsGame: false }],
      // A stored game that is ours but no game is played (the title before Continue is not this: there the game is held).
      [{ state: 'present', token: 'E', kind: 'ours', tick: 0, year: 1 }, false, { token: 'E', line: { kind: 'game', spot: { year: 1, season: 'sowing' } }, endsGame: false }],
    ];
    for (const [stored, playing, offer] of states) expect(menuModel(stored, [], playing).deleteStored, JSON.stringify(stored)).toEqual(offer);
  });

  it('list the kept games of the turn-based version in words, each with its own token, and nothing while they are not known', () => {
    expect(menuModel({ state: 'empty' }, null, false).kept).toBeNull();
    expect(menuModel({ state: 'empty' }, [], false).kept).toEqual([]);
    expect(
      menuModel(
        { state: 'empty' },
        [
          { token: 'K1', kind: 'readable', tick: 22 * rt.SEASON_TICKS, year: 6, season: 'fallow' },
          { token: 'K2', kind: 'readable' },
          { token: 'K3', kind: 'unreadable' },
          { token: 'K4', kind: 'newer' },
        ],
        true,
      ).kept,
    ).toEqual([
      { token: 'K1', line: { kind: 'game', spot: { year: 6, season: 'fallow' } } },
      { token: 'K2', line: { kind: 'game', spot: null } },
      { token: 'K3', line: { kind: 'unreadable' } },
      { token: 'K4', line: { kind: 'newer' } },
    ]);
  });

  it('on the controller: a kept game is listed with the token that deletes exactly it', async () => {
    const h = harness({ campaignText: SAVE_3 });
    h.kept.texts[0] = SAVE_3;
    const controller = await started(h);
    await controller.flush();
    const model = menuModel(controller.stored(), controller.kept(), controller.view() !== null);
    expect(model.kept).toEqual([{ token: tokenOf(SAVE_3), line: { kind: 'game', spot: expect.objectContaining({ year: expect.any(Number) }) as unknown } }]);
    expect(await controller.dispatch({ type: 'delete_kept', token: 'not-a-token' })).toEqual({ ok: false, reason: 'no_kept' });
    expect(await controller.dispatch({ type: 'delete_kept', token: model.kept?.[0]?.token ?? '' })).toEqual({ ok: true });
    expect(menuModel(controller.stored(), controller.kept(), true).kept).toEqual([]);
    controller.dispose();
  });
});

describe('the options', () => {
  let h: Harness;
  let controller: RtController;
  afterEach(() => controller.dispose());

  it('show the pause for danger on and the pause at a season’s end off while unset, and what is stored once set', async () => {
    h = harness();
    controller = await started(h, 12);
    expect(optionSwitches(controller.options())).toEqual([
      { option: 'pause_on_alert', on: true },
      { option: 'pause_at_season_end', on: false },
    ]);
    // A switch sends the other state and nothing else.
    for (const entry of optionSwitches(controller.options())) {
      const action = switchAction(entry);
      expect(action).toEqual({ type: 'set_option', option: entry.option, on: !entry.on });
      await controller.dispatch(action);
    }
    expect(optionSwitches(controller.options())).toEqual([
      { option: 'pause_on_alert', on: false },
      { option: 'pause_at_season_end', on: true },
    ]);
    expect(h.options).toEqual({ pauseOnAlert: false, pauseAtSeasonEnd: true });
    for (const entry of optionSwitches(controller.options())) await controller.dispatch(switchAction(entry));
    expect(optionSwitches(controller.options())).toEqual([
      { option: 'pause_on_alert', on: true },
      { option: 'pause_at_season_end', on: false },
    ]);
  });

  it('read stored switches as the controller does', async () => {
    h = harness();
    h.options = { pauseOnAlert: false, pauseAtSeasonEnd: true };
    controller = await started(h, 12);
    expect(optionSwitches(controller.options())).toEqual([
      { option: 'pause_on_alert', on: false },
      { option: 'pause_at_season_end', on: true },
    ]);
  });
});

describe('the design, the skills and the earlier years on the controller in real time', () => {
  it('the design sets a section through set_design and says a refusal in the turn-based words', async () => {
    const h = harness();
    const controller = await started(h, 12);
    const host = designSource(controller);
    expect(host.view()?.designNeeded).toBe('hull');
    expect(await host.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 300 } })).toEqual({ ok: true });
    expect(host.view()?.design.hull_length).toBe(300);
    const refused = await host.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 7 as never } });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refusalText(refused.refusal)).not.toBe('');
    controller.dispose();
  });

  it('the skills put a skill in focus through set_focus and read the focus from the view', async () => {
    const h = harness();
    const controller = await started(h, 12);
    const before = skillsSource(controller);
    expect(before.focus).toBeNull();
    expect(before.readOnly).toBe(false);
    const skill = before.skills.find((s) => s.canFocus && !s.learned)?.skill;
    expect(skill).toBeDefined();
    if (skill) before.onFocus(skill);
    await controller.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(skillsSource(controller).focus).toBe(skill);
    controller.dispose();
  });

  it('the earlier years return to a kept year through return_to, paused, and need no token while the ark is not complete', async () => {
    const h = harness();
    const controller = await started(h, 12);
    expect(restoreSource(controller).years).toEqual([1]);
    await stepThrough(controller, 2 * 4 * rt.SEASON_TICKS + 5);
    const source = restoreSource(controller);
    // The starts of year 1 and of every year begun since (a year's start that is the very point the game stands at is not offered twice).
    expect(source.years.slice(0, 2)).toEqual([1, 2]);
    expect(source.token).toBeUndefined();
    const year = source.years[0] ?? 1;
    expect(await source.onRestore(year, source.token)).toEqual({ ok: true });
    expect(controller.view()?.year).toBe(year);
    expect(controller.view()?.tick).toBe((year - 1) * 4 * rt.SEASON_TICKS);
    expect(controller.clock().pausedBy.map((p) => p.cause)).toEqual(['player']);
    expect(await source.onRestore(999, undefined)).toEqual({ ok: false, refusal: 'no_restore_point' });
    controller.dispose();
  });

  it('the earlier years from a completed campaign carry the token of the stored game (a stand-in controller)', () => {
    const sent: unknown[] = [];
    const stand = {
      stored: () => ({ state: 'present', token: 'DONE', kind: 'ours' }) as RtStored,
      returnYears: () => [3, 4],
      view: () => ({ complete: true }),
      dispatch: (action: { type: string; point: RtRestorePoint; token?: string }) => {
        sent.push(action);
        return Promise.resolve({ ok: true });
      },
    } as unknown as RtController;
    const source = restoreSource(stand);
    expect(source.token).toBe('DONE');
    void source.onRestore(3, source.token);
    expect(sent).toEqual([{ type: 'return_to', point: { kind: 'year', year: 3 }, token: 'DONE' }]);
  });
});
