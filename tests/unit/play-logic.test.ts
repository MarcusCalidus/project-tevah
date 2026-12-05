import { describe, expect, it } from 'vitest';
import { contentIdOfEvent, idleMembers, nextWithoutOrder, orderHex, parseHash, screenFor, shownAmount, suggestedPlaces } from '../../src/ui/play/logic.ts';
import { contentItems } from '../../src/content/index.ts';
import { EVENT_IDS, WORSHIP_FORMATS, emptyPlan } from '../../src/sim/index.ts';
import type { GameEvent, SeasonPlan } from '../../src/sim/index.ts';

const withOrders = (orders: SeasonPlan['orders']): SeasonPlan => ({ ...emptyPlan(), orders });

describe('orders and plans', () => {
  it('names the hex of an order, and none for staying', () => {
    expect(orderHex({ task: 'fell', hex: 7 })).toBe(7);
    expect(orderHex({ task: 'stay' })).toBeNull();
    expect(orderHex(undefined)).toBeNull();
  });

  it('lists the members without an order, in the order of the household', () => {
    const plan = withOrders({ noah: { task: 'stay' }, shem: { task: 'fell', hex: 3 } });
    expect(idleMembers(plan)).toEqual(['noah_wife', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']);
  });

  it('finds the next member without an order, wrapping round, or stays with the one who is chosen', () => {
    const plan = withOrders({ noah: { task: 'stay' }, noah_wife: { task: 'stay' } });
    expect(nextWithoutOrder(plan, 'noah')).toBe('shem');
    expect(nextWithoutOrder(plan, 'japheth_wife')).toBe('shem');
    const full = withOrders(Object.fromEntries(['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife'].map((m) => [m, { task: 'stay' }])));
    expect(nextWithoutOrder(full, 'ham')).toBe('ham');
  });

  it('suggests each place once: the other orders first, then last season, then the fixed places', () => {
    const plan = withOrders({ noah: { task: 'fell', hex: 5 }, shem: { task: 'farm', hex: 9 }, ham: { task: 'fell', hex: 5 } });
    const last = withOrders({ japheth: { task: 'explore', hex: 11 }, shem: { task: 'farm', hex: 9 } });
    expect(suggestedPlaces(plan, last, 'shem', [1, 5, 2])).toEqual([5, 9, 11, 1, 2]);
    expect(suggestedPlaces(plan, null, 'noah', [], 1)).toEqual([9]);
  });
});

describe('content of events', () => {
  const event = (id: GameEvent['id'], params: GameEvent['params'] = {}): GameEvent => ({ id, params });

  it('finds the content item of every kind of event, so that the mark and the link can be shown', () => {
    const ids = new Set(contentItems.map((item) => item.id));
    for (const id of EVENT_IDS) {
      if (id === 'worship' || id === 'warn_response') continue;
      expect(ids.has(contentIdOfEvent(event(id))), id).toBe(true);
    }
    for (const kind of ['ridicule', 'indifference']) expect(ids.has(contentIdOfEvent(event('warn_response', { kind }))), kind).toBe(true);
    for (const format of WORSHIP_FORMATS) {
      const topics = format === 'prepare' ? ['ridicule', 'violence'] : format === 'prayer' ? [undefined] : ['creation', 'garden', 'promise', 'abel', 'enoch', 'ark_instructions'];
      for (const topic of topics) {
        const params = topic === undefined ? { format } : { format, topic };
        expect(ids.has(contentIdOfEvent(event('worship', params))), `${format} ${String(topic)}`).toBe(true);
      }
    }
  });
});

describe('screens', () => {
  it('reads the hash', () => {
    expect(parseHash('#design')).toBe('design');
    expect(parseHash('#play')).toBe('play');
    expect(parseHash('#nonsense')).toBeNull();
    expect(parseHash('')).toBeNull();
  });

  it('lets the status decide which screen shows', () => {
    expect(screenFor('no_campaign', 'design')).toBe('menu');
    expect(screenFor('playing', 'design')).toBe('design');
    expect(screenFor('failed', 'design')).toBe('failure');
    expect(screenFor('failed', 'play')).toBe('failure');
    expect(screenFor('failed', 'menu')).toBe('menu');
    expect(screenFor('failed', 'restore')).toBe('restore');
    expect(screenFor('playing', 'failure')).toBe('play');
    expect(screenFor('playing', 'complete')).toBe('play');
    expect(screenFor('complete', 'complete')).toBe('complete');
    expect(screenFor('no_campaign', 'notes')).toBe('notes');
    expect(screenFor('complete', 'notes')).toBe('notes');
  });

  it('shows an amount with one decimal at most', () => {
    expect(shownAmount(12.34)).toBe(12.3);
    expect(shownAmount(3)).toBe(3);
  });
});
