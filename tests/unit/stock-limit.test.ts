import { describe, expect, it } from 'vitest';
import { setLanguage, t } from '../../src/i18n/index.ts';
import { stockLimitLines } from '../../src/i18n/keys.ts';
import type { OutlookAmount } from '../../src/sim/index.ts';

const take = (resource: OutlookAmount['resource'], amount = 4): OutlookAmount => ({ resource, amount, exact: true, hex: null, stage: null, skill: null, set: null });

describe('the line for a stock that is short names the stock the order takes from', () => {
  setLanguage('en');

  it('names logs and says what to do first', () => {
    expect(stockLimitLines([take('logs')])).toEqual([t('ui.outlook.limit.stock_named', { stock: t('ui.outlook.stock.logs') }), t('ui.outlook.stock_help.logs')]);
  });

  it('names each of the stocks, with a hint only where one kind of work makes the stock', () => {
    for (const [resource, help] of [['beams', true], ['raw_tar', true], ['pitch', true], ['larder', false]] as const) {
      const lines = stockLimitLines([take(resource)]);
      expect(lines[0]).toContain(t(`ui.outlook.stock.${resource}`));
      expect(lines.length).toBe(help ? 2 : 1);
    }
  });

  it('names a stock that is empty too (the commonest case for a first game), with its hint', () => {
    expect(stockLimitLines([take('logs', 0)])).toEqual([t('ui.outlook.limit.stock_named', { stock: t('ui.outlook.stock.logs') }), t('ui.outlook.stock_help.logs')]);
  });

  it('takes the first stock among the takes, skipping a take that is no stock', () => {
    expect(stockLimitLines([take('stage'), take('beams')])[0]).toContain(t('ui.outlook.stock.beams'));
  });

  it('falls back to the general line when no stock is among the takes', () => {
    expect(stockLimitLines([])).toEqual([t('ui.outlook.limit.stock')]);
  });
});
