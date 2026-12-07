import { describe, expect, it } from 'vitest';
import { contentIdOfEvent, endLabel, idleMembers, layoutFor, nextWithoutOrder, orderHex, parseHash, screenFor, shownAmount, stepHex, suggestedPlaces } from '../../src/ui/play/logic.ts';
import { contentItems } from '../../src/content/index.ts';
import { EVENT_IDS, WORSHIP_FORMATS, emptyPlan, getMap, neighbours } from '../../src/sim/index.ts';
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
    expect(screenFor('failed', 'design')).toBe('design');
    expect(screenFor('failed', 'skills')).toBe('failure');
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

describe('the arrow keys on the map', () => {
  const home = getMap().home;
  const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const;

  it('go to a neighbour, and never anywhere else', () => {
    for (const hex of getMap().hexes) {
      for (const key of KEYS) {
        const moved = stepHex(hex.index, key);
        expect(moved === hex.index || neighbours(hex.index).includes(moved), `${hex.index} ${key}`).toBe(true);
      }
    }
  });

  it('give the same hex for the same key from the same hex, every time', () => {
    for (const key of KEYS) {
      const first = stepHex(home, key);
      for (let i = 0; i < 3; i++) expect(stepHex(home, key)).toBe(first);
    }
  });

  it('go left and right along the row, and back again', () => {
    const right = stepHex(home, 'ArrowRight');
    expect(getMap().hexes[right]?.row).toBe(getMap().hexes[home]?.row);
    expect(stepHex(right, 'ArrowLeft')).toBe(home);
  });

  it('climb and descend in a straight line, and one step down undoes one step up only on a row of the same kind', () => {
    let at = home;
    const cols: number[] = [];
    for (let i = 0; i < 4; i++) {
      at = stepHex(at, 'ArrowUp');
      cols.push(getMap().hexes[at]?.col ?? -1);
    }
    expect(new Set(cols).size).toBe(1);
    for (let i = 0; i < 4; i++) at = stepHex(at, 'ArrowDown');
    expect(getMap().hexes[at]?.col).toBe(getMap().hexes[home]?.col);
    expect(getMap().hexes[at]?.row).toBe(getMap().hexes[home]?.row);
  });

  it('stay at the edge of the map', () => {
    const corner = getMap().hexes.find((h) => h.col === 0 && h.row === 0)?.index ?? 0;
    expect(stepHex(corner, 'ArrowLeft')).toBe(corner);
    expect(stepHex(corner, 'ArrowUp')).toBe(corner);
  });
});

describe('the label of the round button that ends the season', () => {
  const all: SeasonPlan['orders'] = Object.fromEntries(['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife'].map((m) => [m, { task: 'stay' as const }]));
  const plan = (orders: SeasonPlan['orders'], worship: SeasonPlan['worship'] = 'none'): SeasonPlan => ({ ...emptyPlan(), orders, worship });

  it('counts only the family members without an order, and says it first', () => {
    expect(endLabel(plan({}), ['hull'])).toEqual({ kind: 'idle', count: 8 });
    expect(endLabel(plan({ noah: { task: 'stay' } }, 'prayer'), [])).toEqual({ kind: 'idle', count: 7 });
    expect(Object.keys(endLabel(plan({}), []))).toEqual(['kind', 'count']);
  });

  it('then asks for the design, then for the worship evening, and is ready when nothing is left', () => {
    expect(endLabel(plan(all, 'prayer'), ['hull', 'door'])).toEqual({ kind: 'design' });
    expect(endLabel(plan(all, 'none'), [])).toEqual({ kind: 'worship' });
    expect(endLabel(plan(all, 'prayer'), [])).toEqual({ kind: 'ready' });
  });

  it('never carries a number for the evening, the design or readiness', () => {
    for (const label of [endLabel(plan(all, 'prayer'), ['hull']), endLabel(plan(all, 'none'), []), endLabel(plan(all, 'prayer'), [])]) expect(label).not.toHaveProperty('count');
  });
});

describe('the layout of the play screen', () => {
  it('is chosen by the window: phone by height, then full, compact, mid and narrow by width', () => {
    expect(layoutFor(844, 390)).toBe('phone');
    expect(layoutFor(1440, 900)).toBe('full');
    expect(layoutFor(1180, 820)).toBe('full');
    expect(layoutFor(820, 1180)).toBe('mid');
    expect(layoutFor(500, 800)).toBe('narrow');
    expect(layoutFor(320, 1180)).toBe('narrow');
    expect(layoutFor(1100, 500)).toBe('phone');
  });

  it('keeps the wide layout for 740 px high and more, and gives a laptop window of 600 to 739 px the compact one', () => {
    expect(layoutFor(1280, 740)).toBe('full');
    expect(layoutFor(1280, 739)).toBe('compact');
    expect(layoutFor(1366, 650)).toBe('compact');
    expect(layoutFor(1100, 600)).toBe('compact');
    expect(layoutFor(1280, 620)).toBe('compact');
    // Under 600 px high a wide window is laid out as the phone is, as is every window up to 500 px high.
    expect(layoutFor(1280, 599)).toBe('phone');
    expect(layoutFor(1280, 501)).toBe('phone');
    expect(layoutFor(1280, 500)).toBe('phone');
    expect(layoutFor(1920, 500)).toBe('phone');
  });

  it('keeps the width boundaries of the wide layouts', () => {
    expect(layoutFor(1100, 800)).toBe('full');
    expect(layoutFor(1099, 800)).toBe('mid');
    expect(layoutFor(1099, 650)).toBe('mid');
    expect(layoutFor(700, 800)).toBe('mid');
    expect(layoutFor(699, 800)).toBe('narrow');
    expect(layoutFor(1099, 501)).toBe('mid');
  });
});
