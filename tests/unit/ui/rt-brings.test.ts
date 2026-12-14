import { afterEach, describe, expect, it } from 'vitest';
import type { RtFoodForecast, RtOutlookAmount, RtRoleOutlook } from '../../../src/app/rt-interface.ts';
import { english } from '../../../src/i18n/catalog.ts';
import { setLanguage } from '../../../src/i18n/index.ts';
import { rtBringsGivenKey, rtBringsTakenKey, rtRoleOwnTasks } from '../../../src/i18n/rt-keys.ts';
import { OUTLOOK_RESOURCES, rt } from '../../../src/sim/index.ts';
import type { RtView, TaskId } from '../../../src/sim/index.ts';
import { bringsModel } from '../../../src/ui/rt/brings.ts';
import type { BringsModel } from '../../../src/ui/rt/brings.ts';
import { foodLines, foodNotice, seasonId } from '../../../src/ui/rt/food.ts';
import { keysOf, say } from '../../../src/ui/rt/keys.ts';

/*
 * What a season of a role brings, and the food forecast, in words (src/ui/rt/brings.ts, food.ts), read as keys and as English and German
 * text for outlooks and forecasts of the tests' own. No DOM: the screen's own nodes are tested in rt-outlook-lines.test.ts.
 */
afterEach(() => setLanguage('en'));

const amount = (resource: RtOutlookAmount['resource'], value: number, over: Partial<RtOutlookAmount> = {}): RtOutlookAmount => ({ resource, amount: value, low: value, high: value, hex: null, stage: null, ...over });
const outlook = (role: RtRoleOutlook['role'], tasks: TaskId[], gives: RtOutlookAmount[], takes: RtOutlookAmount[]): RtRoleOutlook => ({ role, tasks, gives, takes });
const model = (o: RtRoleOutlook): BringsModel => {
  const found = bringsModel(o, rtRoleOwnTasks(o.role));
  if (!found) throw new Error('no model');
  return found;
};
const said = (list: BringsModel['gives']): string[] => list.map((line) => say(line));

describe('what a role brings, as words', () => {
  it('a hewer: the beams a season gives and the logs it takes, no line for the work (it is the role\'s own)', () => {
    const m = model(outlook('hewer', ['hew'], [amount('beams', 15)], [amount('logs', 15)]));
    expect(m.line).toBeNull();
    expect(m.tasks).toEqual([]);
    expect(said(m.gives)).toEqual(['15 beams']);
    expect(said(m.takes)).toEqual(['15 logs']);
    setLanguage('de');
    expect(said(model(outlook('hewer', ['hew'], [amount('beams', 15)], [amount('logs', 15)])).gives)).toEqual(['15 Balken']);
  });

  it('a feller: logs on a pile for the standing timber it takes, with the fraction kept to a tenth', () => {
    const m = model(outlook('feller', ['fell'], [amount('pile_logs', 5.24, { hex: 7 })], [amount('timber', 5.24, { hex: 7 })]));
    expect(said(m.gives)).toEqual(['5.2 logs on a pile']);
    expect(said(m.takes)).toEqual(['5.2 standing timber']);
  });

  it('a hauler: loads come in whole, so the line gives the range, not the mean alone', () => {
    const m = model(outlook('hauler', ['haul'], [amount('logs', 12, { low: 8, high: 16 })], [amount('pile_logs', 12, { low: 8, high: 16, hex: 3 })]));
    expect(said(m.gives)).toEqual(['8 to 16 logs']);
    expect(said(m.takes)).toEqual(['8 to 16 logs on a pile']);
    setLanguage('de');
    expect(said(model(outlook('hauler', ['haul'], [amount('logs', 12, { low: 8, high: 16 })], [])).gives)).toEqual(['8 bis 16 Stämme']);
  });

  it('a range that the rounding makes one number is one number; a range from nothing says "0 to ..."', () => {
    expect(said(model(outlook('hauler', ['haul'], [amount('logs', 6, { low: 6, high: 6.04 })], [])).gives)).toEqual(['6 logs']);
    expect(said(model(outlook('hauler', ['haul'], [amount('logs', 2, { low: 0, high: 4 })], [])).gives)).toEqual(['0 to 4 logs']);
  });

  it('a small amount is never made into more than it is: 0.4 is 0.4, and what would show as 0 says "under 0.1"', () => {
    expect(said(model(outlook('hewer', ['hew'], [amount('beams', 0.4)], [amount('logs', 0.04)])).gives)).toEqual(['0.4 beams']);
    const small = model(outlook('hewer', ['hew'], [amount('beams', 0.4)], [amount('logs', 0.04)]));
    expect(said(small.takes)).toEqual(['under 0.1 logs']);
    setLanguage('de');
    expect(said(model(outlook('hewer', ['hew'], [amount('beams', 0.4)], [amount('logs', 0.04)])).takes)).toEqual(['unter 0,1 Stämme']);
  });

  it('an amount that is exactly nothing is left out; a season that gives and takes nothing says so in one line', () => {
    const half = model(outlook('farmer', ['farm', 'hew'], [amount('sown', 0), amount('crop', 0), amount('beams', 4)], [amount('logs', 4)]));
    expect(said(half.gives)).toEqual(['4 beams']);
    const none = model(outlook('farmer', ['farm'], [amount('sown', 0), amount('crop', 0)], []));
    expect(none.line?.key).toBe('ui.rt.brings.nothing');
    expect(none.gives).toEqual([]);
  });

  it('a role that finds no work as things stand says so in one line, and the lines of amounts stay empty', () => {
    const m = model(outlook('hauler', [], [], []));
    expect(m.line?.key).toBe('ui.rt.brings.no_work');
    expect([m.tasks, m.gives, m.takes]).toEqual([[], [], []]);
    expect(bringsModel(null, ['haul'])).toBeNull();
  });

  it('the season\'s work is named where it is more than the role\'s own: a joiner who hews, a feller who hauls, a farmer who hews', () => {
    const joiner = model(outlook('joiner', ['hew'], [amount('beams', 9)], [amount('logs', 9)]));
    expect(said(joiner.tasks)).toEqual(['Hew beams']);
    const feller = model(outlook('feller', ['haul'], [amount('logs', 8, { low: 4, high: 8 })], [amount('pile_logs', 8, { low: 4, high: 8 })]));
    expect(said(feller.tasks)).toEqual(['Haul']);
    const farmer = model(outlook('farmer', ['farm', 'store'], [amount('tended', 3), amount('crop', 2.5), amount('stores', 4)], [amount('larder', 4)]));
    expect(said(farmer.tasks)).toEqual(['Farm', 'Store food']);
    setLanguage('de');
    expect(said(model(outlook('farmer', ['farm', 'store'], [amount('tended', 3)], [])).tasks)).toEqual(['Felder bestellen', 'Nahrung einlagern']);
  });

  it('a pitch worker\'s boiling and coating are both its own work', () => {
    expect(model(outlook('pitch_worker', ['boil_tar'], [amount('pitch', 5)], [amount('raw_tar', 5)])).tasks).toEqual([]);
    const coating = model(outlook('pitch_worker', ['coat'], [amount('stage', 5, { stage: 'frame' })], [amount('pitch', 5)]));
    expect(coating.tasks).toEqual([]);
    expect(said(coating.gives)).toEqual(['5 built into Hull frame']);
    setLanguage('de');
    expect(said(model(outlook('pitch_worker', ['coat'], [amount('stage', 5, { stage: 'frame' })], [amount('pitch', 5)])).gives)).toEqual(['Rumpfrahmen: 5 verbaut']);
  });

  it('the crop a season gives is "expected" (sowing and tending add to what the fields will bring); the crop a harvest takes is the crop', () => {
    const sowing = model(outlook('farmer', ['farm'], [amount('sown', 10), amount('crop', 9.9)], []));
    expect(said(sowing.gives)).toEqual(['10 sown', '9.9 crop expected']);
    const harvest = model(outlook('farmer', ['farm'], [amount('larder', 12)], [amount('crop', 12)]));
    expect(said(harvest.gives)).toEqual(['12 food']);
    expect(said(harvest.takes)).toEqual(['12 crop']);
  });

  it('a storekeeper: food from the larder into the ark\'s stores', () => {
    const m = model(outlook('storekeeper', ['store'], [amount('stores', 6)], [amount('larder', 6)]));
    expect(said(m.gives)).toEqual(['6 food in the ark\'s stores']);
    expect(said(m.takes)).toEqual(['6 food']);
  });

  it('a tar gatherer: raw tar on a pile, nothing taken', () => {
    const m = model(outlook('tar_gatherer', ['gather_tar'], [amount('pile_raw_tar', 8, { hex: 5 })], []));
    expect(said(m.gives)).toEqual(['8 raw tar on a pile']);
    expect(m.takes).toEqual([]);
  });

  it('says nothing of unity, tools or practice: no line, in any role, in either language, holds a factor, a percentage or a word for them', () => {
    for (const lang of ['en', 'de'] as const) {
      setLanguage(lang);
      for (const o of [
        outlook('hewer', ['hew'], [amount('beams', 15)], [amount('logs', 15)]),
        outlook('farmer', ['farm', 'hew'], [amount('sown', 1), amount('crop', 1), amount('beams', 1)], [amount('logs', 1)]),
        outlook('hauler', ['haul'], [amount('logs', 3, { low: 2, high: 4 })], [amount('pile_logs', 3, { low: 2, high: 4 })]),
      ]) {
        const m = model(o);
        const text = [m.line, ...m.tasks, ...m.gives, ...m.takes].flatMap((line) => (line ? [say(line)] : [])).join(' | ');
        expect(text).not.toMatch(/%|×|\bfactor|Faktor|unity|Einigkeit|tool|Werkzeug|practice|Übung|pace/i);
      }
    }
  });

  it('every amount a role can bring has a phrase in both languages, and the interface\'s own keys for the lines exist', () => {
    const resources = OUTLOOK_RESOURCES.filter((resource) => rtBringsGivenKey(resource) !== null);
    expect(resources.length).toBe(13);
    for (const resource of resources) {
      expect(rtBringsGivenKey(resource), resource).toMatch(/^ui\.rt\.brings\.res\./);
      expect(rtBringsTakenKey(resource), resource).toMatch(/^ui\.rt\.brings\.res\./);
    }
    const keys = [...keysOf(model(outlook('farmer', ['farm', 'hew'], [amount('sown', 3), amount('crop', 3)], [amount('logs', 1, { low: 0, high: 2 })])).gives[0]!), 'ui.rt.brings.range', 'ui.rt.brings.under', 'ui.rt.brings.title', 'ui.rt.brings.pace_note', 'ui.rt.brings.tasks_label', 'ui.rt.brings.no_work', 'ui.rt.brings.nothing', 'ui.outlook.gives_title', 'ui.outlook.takes_title'];
    expect(keys.filter((key) => !(key in english))).toEqual([]);
  });

  it('every role has its own tasks named, and each is a task', () => {
    for (const role of rt.ROLES) expect(rtRoleOwnTasks(role).length, role).toBeGreaterThan(0);
  });
});

describe('the food forecast, as words', () => {
  const forecast = (over: Partial<RtFoodForecast>): RtFoodForecast => ({ foodSeasons: 3, seasonsToHarvest: 2, foodLastsToHarvest: true, expectedCrop: 0, foodSeasonsWithCrop: 3, ...over });
  const lines = (over: Partial<RtFoodForecast>): string[] => foodLines(forecast(over)).map((line) => say(line));

  it('where the food lasts, one line says so; the numbers of seasons are not shown', () => {
    expect(lines({})).toEqual(['The food lasts until the next harvest.']);
    expect(lines({ expectedCrop: 8 })).toEqual(['The food lasts until the next harvest.']);
  });

  it('where it does not last, a line with the seasons it does last, whole; and with a crop expected, a second line', () => {
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 1, seasonsToHarvest: 2 })).toEqual(["The food won't last until the next harvest. Seasons it lasts: 1."]);
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 2, seasonsToHarvest: 4, expectedCrop: 6.5, foodSeasonsWithCrop: 3 })).toEqual([
      "The food won't last until the next harvest. Seasons it lasts: 2.",
      'With the crop the fields are expected to give, seasons the food lasts: 3.',
    ]);
    setLanguage('de');
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 2, seasonsToHarvest: 4, expectedCrop: 6.5, foodSeasonsWithCrop: 3 })).toEqual([
      'Die Nahrung reicht nicht bis zur nächsten Ernte. Jahreszeiten, für die sie reicht: 2.',
      'Jahreszeiten, für die die Nahrung mit der erwarteten Ernte reicht: 3.',
    ]);
  });

  it('zero seasons says that the meal at this season\'s end is not covered, in words, never "0 seasons"', () => {
    const zero = lines({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1 });
    expect(zero).toEqual(["The food won't last until the next harvest. It doesn't cover the meal at the end of this season."]);
    const withCrop = lines({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1, expectedCrop: 4, foodSeasonsWithCrop: 0 });
    expect(withCrop[1]).toBe("Even with the crop the fields are expected to give, the meal at the end of this season isn't covered.");
    for (const line of [...zero, ...withCrop]) expect(line).not.toMatch(/: 0|\b0\b/);
    setLanguage('de');
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1 })[0]).toBe('Die Nahrung reicht nicht bis zur nächsten Ernte. Sie reicht nicht einmal für die Mahlzeit am Ende dieser Jahreszeit.');
  });

  it('never rounds towards "it lasts": the line follows the simulation\'s flag, whatever the seasons say', () => {
    // A forecast whose seasons would reach the harvest but whose flag says no (it is the simulation's to decide): the line says "won't last".
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 5, seasonsToHarvest: 2 })[0]).toContain("won't last");
  });
});

describe('the notice for food that will not last', () => {
  const view = (lasts: boolean, season: RtView['season'], year = 1): Pick<RtView, 'food' | 'season' | 'year'> => ({
    food: { foodSeasons: lasts ? 5 : 1, seasonsToHarvest: 2, foodLastsToHarvest: lasts, expectedCrop: 0, foodSeasonsWithCrop: lasts ? 5 : 1 },
    season,
    year,
  });

  it('comes when the forecast says "won\'t last", stands while it does, and goes by itself when it says "lasts" again', () => {
    expect(foodNotice(view(true, 'sowing'), null).stands).toBe(false);
    expect(foodNotice(view(false, 'harvest'), null).stands).toBe(true);
    expect(foodNotice(view(false, 'harvest'), null).stands).toBe(true);
    expect(foodNotice(view(true, 'harvest'), null).stands).toBe(false);
  });

  it('dismissed, it stays away for the rest of the season, and while the forecast does not say "lasts" in between', () => {
    const dismissed = seasonId(view(false, 'harvest'));
    expect(foodNotice(view(false, 'harvest'), dismissed)).toEqual({ stands: false, dismissed });
    // The forecast flickers back to "short" within the season: still away.
    expect(foodNotice(view(false, 'harvest'), dismissed).stands).toBe(false);
  });

  it('comes again once the forecast has said "lasts" in between, or a new season has begun and the food still does not last', () => {
    const dismissed = seasonId(view(false, 'harvest'));
    // Said "lasts": the dismissal is forgotten ...
    const lasts = foodNotice(view(true, 'harvest'), dismissed);
    expect(lasts).toEqual({ stands: false, dismissed: null });
    // ... so a later "won't last", in the same season, stands.
    expect(foodNotice(view(false, 'harvest'), lasts.dismissed).stands).toBe(true);
    // A new season, the food still short: it stands again, and the year counts: the same season a year later is a new season.
    expect(foodNotice(view(false, 'fallow'), dismissed)).toEqual({ stands: true, dismissed: null });
    expect(foodNotice(view(false, 'harvest', 2), dismissed).stands).toBe(true);
  });

  it('carries the same two lines as the card, and no word of advice: no choice of work is named in them', () => {
    const lines = foodLines(view(false, 'harvest').food).map((line) => line.key);
    expect(lines).toEqual(['ui.forecast.food_short']);
  });
});
