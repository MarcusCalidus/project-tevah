import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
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
    expect(said(m.gives)).toEqual(['Beams: about 15']);
    expect(said(m.takes)).toEqual(['Logs: about 15']);
    setLanguage('de');
    expect(said(model(outlook('hewer', ['hew'], [amount('beams', 15)], [amount('logs', 15)])).gives)).toEqual(['Balken: etwa 15']);
  });

  it('a feller: logs on a pile for the standing timber it takes, with the fraction kept to a tenth', () => {
    const m = model(outlook('feller', ['fell'], [amount('pile_logs', 5.24, { hex: 7 })], [amount('timber', 5.24, { hex: 7 })]));
    expect(said(m.gives)).toEqual(['Logs on a pile: about 5.2']);
    expect(said(m.takes)).toEqual(['Standing timber: about 5.2']);
  });

  it('a hauler: loads come in whole, so the line gives the range, not the mean alone', () => {
    const m = model(outlook('hauler', ['haul'], [amount('logs', 12, { low: 8, high: 16 })], [amount('pile_logs', 12, { low: 8, high: 16, hex: 3 })]));
    expect(said(m.gives)).toEqual(['Logs: about 8 to 16']);
    expect(said(m.takes)).toEqual(['Logs on a pile: about 8 to 16']);
    setLanguage('de');
    expect(said(model(outlook('hauler', ['haul'], [amount('logs', 12, { low: 8, high: 16 })], [])).gives)).toEqual(['Stämme: etwa 8 bis 16']);
  });

  it('a range that the rounding makes one number is one number; a range from nothing says "0 to ..."', () => {
    expect(said(model(outlook('hauler', ['haul'], [amount('logs', 6, { low: 6, high: 6.04 })], [])).gives)).toEqual(['Logs: about 6']);
    expect(said(model(outlook('hauler', ['haul'], [amount('logs', 2, { low: 0, high: 4 })], [])).gives)).toEqual(['Logs: about 0 to 4']);
  });

  it('a small amount is never made into more than it is: 0.4 is 0.4, and what would show as 0 says "under 0.1"', () => {
    expect(said(model(outlook('hewer', ['hew'], [amount('beams', 0.4)], [amount('logs', 0.04)])).gives)).toEqual(['Beams: about 0.4']);
    const small = model(outlook('hewer', ['hew'], [amount('beams', 0.4)], [amount('logs', 0.04)]));
    expect(said(small.takes)).toEqual(['Logs: under 0.1']);
    setLanguage('de');
    expect(said(model(outlook('hewer', ['hew'], [amount('beams', 0.4)], [amount('logs', 0.04)])).takes)).toEqual(['Stämme: weniger als 0,1']);
  });

  it('an amount that is exactly nothing is left out; a season that gives and takes nothing says so in one line', () => {
    const half = model(outlook('farmer', ['farm', 'hew'], [amount('sown', 0), amount('crop', 0), amount('beams', 4)], [amount('logs', 4)]));
    expect(said(half.gives)).toEqual(['Beams: about 4']);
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
    expect(said(coating.gives)).toEqual(['Hull frame: about 5 built in']);
    setLanguage('de');
    expect(said(model(outlook('pitch_worker', ['coat'], [amount('stage', 5, { stage: 'frame' })], [amount('pitch', 5)])).gives)).toEqual(['Rumpfrahmen: etwa 5 verbaut']);
  });

  it('the crop a season gives is "expected" (sowing and tending add to what the fields will bring); the crop a harvest takes is the crop', () => {
    const sowing = model(outlook('farmer', ['farm'], [amount('sown', 10), amount('crop', 9.9)], []));
    expect(said(sowing.gives)).toEqual(['Sown: about 10', 'Expected crop: about 9.9']);
    const harvest = model(outlook('farmer', ['farm'], [amount('larder', 12)], [amount('crop', 12)]));
    expect(said(harvest.gives)).toEqual(['Food: about 12']);
    expect(said(harvest.takes)).toEqual(['Crop: about 12']);
  });

  it('a storekeeper: food from the larder into the ark\'s stores', () => {
    const m = model(outlook('storekeeper', ['store'], [amount('stores', 6)], [amount('larder', 6)]));
    expect(said(m.gives)).toEqual(["Food in the ark's stores: about 6"]);
    expect(said(m.takes)).toEqual(['Food: about 6']);
  });

  it('a tar gatherer: raw tar on a pile, nothing taken', () => {
    const m = model(outlook('tar_gatherer', ['gather_tar'], [amount('pile_raw_tar', 8, { hex: 5 })], []));
    expect(said(m.gives)).toEqual(['Raw tar on a pile: about 8']);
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
    const keys = [...keysOf(model(outlook('farmer', ['farm', 'hew'], [amount('sown', 3), amount('crop', 3)], [amount('logs', 1, { low: 0, high: 2 })])).gives[0]!), 'ui.rt.brings.range', 'ui.rt.brings.about', 'ui.rt.brings.under', 'ui.rt.brings.title', 'ui.rt.brings.pace_note', 'ui.rt.brings.tasks_label', 'ui.rt.brings.no_work', 'ui.rt.brings.nothing', 'ui.outlook.gives_title', 'ui.outlook.takes_title'];
    expect(keys.filter((key) => !(key in english))).toEqual([]);
  });

  it('an amount of exactly 1 reads right for every resource in both languages: the name comes first, so no noun is counted ("1 logs")', () => {
    // [resource, English given, English taken, German given, German taken]
    const table: readonly (readonly [RtOutlookAmount['resource'], string, string, string, string])[] = [
      ['logs', 'Logs', 'Logs', 'Stämme', 'Stämme'],
      ['beams', 'Beams', 'Beams', 'Balken', 'Balken'],
      ['raw_tar', 'Raw tar', 'Raw tar', 'Teer (roh)', 'Teer (roh)'],
      ['pitch', 'Prepared tar', 'Prepared tar', 'Teer (gekocht)', 'Teer (gekocht)'],
      ['larder', 'Food', 'Food', 'Nahrung', 'Nahrung'],
      ['stores', "Food in the ark's stores", "Food in the ark's stores", 'Nahrung im Archenvorrat', 'Nahrung im Archenvorrat'],
      ['pile_logs', 'Logs on a pile', 'Logs on a pile', 'Stämme auf einem Haufen', 'Stämme auf einem Haufen'],
      ['pile_raw_tar', 'Raw tar on a pile', 'Raw tar on a pile', 'Teer (roh) auf einem Haufen', 'Teer (roh) auf einem Haufen'],
      ['timber', 'Standing timber', 'Standing timber', 'Stehende Stämme', 'Stehende Stämme'],
      ['sown', 'Sown', 'Sown', 'Ausgesät', 'Ausgesät'],
      ['tended', 'Tended', 'Tended', 'Gepflegt', 'Gepflegt'],
      ['crop', 'Expected crop', 'Crop', 'Erwartete Ernte', 'Ernte'],
    ];
    expect(table.length + 1).toBe(OUTLOOK_RESOURCES.filter((resource) => rtBringsGivenKey(resource) !== null).length);
    const one = (resource: RtOutlookAmount['resource']): BringsModel => model(outlook('farmer', ['farm'], [amount(resource, 1)], [amount(resource, 1)]));
    for (const [resource, enGiven, enTaken, deGiven, deTaken] of table) {
      setLanguage('en');
      expect([said(one(resource).gives), said(one(resource).takes)], resource).toEqual([[`${enGiven}: about 1`], [`${enTaken}: about 1`]]);
      setLanguage('de');
      expect([said(one(resource).gives), said(one(resource).takes)], resource).toEqual([[`${deGiven}: etwa 1`], [`${deTaken}: etwa 1`]]);
    }
    const stage = model(outlook('joiner', ['join'], [amount('stage', 1, { stage: 'frame' })], [amount('beams', 1)]));
    setLanguage('en');
    expect(said(stage.gives)).toEqual(['Hull frame: about 1 built in']);
    setLanguage('de');
    expect(said(stage.gives)).toEqual(['Rumpfrahmen: etwa 1 verbaut']);
  });

  it('every amount is worded as "about" (a range inside it), and what is small but not nothing as "under 0.1", in both languages', () => {
    for (const lang of ['en', 'de'] as const) {
      setLanguage(lang);
      const about = lang === 'en' ? 'about' : 'etwa';
      const under = lang === 'en' ? 'under 0.1' : 'weniger als 0,1';
      const m = model(outlook('farmer', ['farm', 'store'], [amount('sown', 10), amount('crop', 2, { low: 1, high: 3 }), amount('tended', 0.01), amount('stage', 7.25, { stage: 'frame' })], [amount('larder', 6)]));
      const all = [...m.gives, ...m.takes].map((line) => say(line));
      expect(all.length).toBe(5);
      for (const line of all) expect(line, line).toMatch(new RegExp(`: (${about} |${under})`));
      expect(all[1]).toContain(lang === 'en' ? 'about 1 to 3' : 'etwa 1 bis 3');
      expect(all[2]).toContain(under);
      // Never a bare number after the name.
      for (const line of all) expect(line).not.toMatch(/: \d/);
    }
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
    // Not even this season's meal, with or without the crop: the two lines do not say the same twice. The first stops at the harvest, the
    // second says that a crop is expected and that the meal is not covered even with it: nothing true is left out.
    expect(withCrop).toEqual(["The food won't last until the next harvest.", "Even with the crop the fields are expected to give, the meal at the end of this season isn't covered."]);
    expect(withCrop.join(' ').split('meal at the end of this season').length - 1).toBe(1);
    // The crop would cover this season's meal: both lines say something of their own, the first with its note of the meal.
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 3, expectedCrop: 4, foodSeasonsWithCrop: 2 })).toEqual([
      "The food won't last until the next harvest. It doesn't cover the meal at the end of this season.",
      'With the crop the fields are expected to give, seasons the food lasts: 2.',
    ]);
    for (const line of [...zero, ...withCrop]) expect(line).not.toMatch(/: 0|\b0\b/);
    setLanguage('de');
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1, expectedCrop: 4, foodSeasonsWithCrop: 0 })[0]).toBe('Die Nahrung reicht nicht bis zur nächsten Ernte.');
    expect(lines({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1 })[0]).toBe('Die Nahrung reicht nicht bis zur nächsten Ernte. Sie deckt die Mahlzeit am Ende dieser Jahreszeit nicht.');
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

describe('the style sheet makes no separator between the lines of what a role brings', () => {
  it('no rule for the lines (an item, a group, a label, the box) puts content of its own before or after them: no comma, bullet or rule made in CSS', () => {
    const css = readFileSync(new URL('../../../src/ui/rt/rt.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // Each innermost block with its selector (a rule inside a media query is found as well).
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? '').trim(), body: m[2] ?? '' }));
    const brings = rules.filter((rule) => rule.selector.includes('.rt-brings'));
    expect(brings.some((rule) => rule.selector.includes('.rt-brings-item'))).toBe(true);
    for (const rule of brings) expect(rule.body, rule.selector).not.toMatch(/(^|[;\s])content\s*:/);
    // Nor through a pseudo-element on the box's children by another name.
    for (const rule of rules) if (/::?(before|after|marker)/.test(rule.selector) && /rt-brings/.test(rule.selector)) throw new Error(`a pseudo-element on ${rule.selector}`);
  });
});
