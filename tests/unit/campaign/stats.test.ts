import { describe, expect, it } from 'vitest';
import { TASKS, UNITY_WORDS } from '../../../src/sim/index.ts';
import type { TaskId, UnityWord } from '../../../src/sim/index.ts';
import { bandOf, emptyStocks, emptyTasks, maxOf, median, minOf, summarizeThird, thirdOf, toBands } from '../../../tools/campaign/stats.ts';
import type { SeasonRecord } from '../../../tools/campaign/types.ts';

function season(turn: number, tasks: Partial<Record<TaskId, number>>, stocks: Partial<ReturnType<typeof emptyStocks>> = {}, unity: UnityWord = 'close'): SeasonRecord {
  return {
    turn,
    tasks: { ...emptyTasks(), ...tasks },
    stocks: { ...emptyStocks(), ...stocks },
    unity,
    regionsThreatened: 1,
    regionsUnsafe: 2,
    maxHaulCost: turn % 5,
    larderShort: turn === 1,
    started: [],
    finished: [],
    learned: [],
  };
}

describe('campaign statistics', () => {
  it('median, min and max', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(minOf([3, 1, 2])).toBe(1);
    expect(maxOf([3, 1, 2])).toBe(3);
    expect(minOf([])).toBeNull();
  });

  it('puts five years in a band', () => {
    expect(bandOf(0)).toBe(0);
    expect(bandOf(19)).toBe(0);
    expect(bandOf(20)).toBe(1);
    expect(bandOf(41)).toBe(2);
  });

  it('groups seasons into bands and sums them', () => {
    const seasons = [
      ...Array.from({ length: 20 }, (_, i) => season(i, { farm: 3, stay: 5 }, { larder: i === 19 ? 7 : 0 }, i < 10 ? 'close' : 'steady')),
      season(20, { fell: 8 }, { beams: 4 }),
    ];
    const bands = toBands(seasons);
    expect(bands).toHaveLength(2);
    const first = bands[0];
    expect(first?.firstYear).toBe(1);
    expect(first?.seasons).toBe(20);
    expect(first?.memberSeasons.farm).toBe(60);
    expect(first?.memberSeasons.stay).toBe(100);
    expect(first?.stocksEnd.larder).toBe(7);
    expect(first?.emptySeasons.larder).toBe(19);
    expect(first?.unityWords).toMatchObject({ close: 10, steady: 10 });
    expect(first?.regionsThreatened).toBe(20);
    expect(first?.regionsUnsafe).toBe(40);
    expect(first?.maxHaulCost).toBe(4);
    expect(first?.larderShortSeasons).toBe(1);
    expect(bands[1]).toMatchObject({ firstYear: 6, seasons: 1, stocksEnd: { beams: 4 } });
    for (const b of bands) {
      expect(Object.keys(b.memberSeasons)).toEqual([...TASKS]);
      expect(Object.keys(b.unityWords)).toEqual([...UNITY_WORDS]);
    }
  });

  it('no seasons, no bands', () => {
    expect(toBands([])).toEqual([]);
  });

  it('divides bands into thirds', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => thirdOf(i, 6))).toEqual([0, 0, 1, 1, 2, 2]);
    expect([0, 1, 2].map((i) => thirdOf(i, 3))).toEqual([0, 1, 2]);
    expect(thirdOf(0, 1)).toBe(0);
  });

  it('names the bottleneck of a third', () => {
    const rich = toBands(Array.from({ length: 60 }, (_, i) => season(i, { farm: 4, fell: 2, stay: 2 }, { beams: 10, pitch: i < 30 ? 0 : 5, larder: 50 })));
    const [first, second, third] = [0, 1, 2].map((t) => summarizeThird([rich], t));
    expect(first).toMatchObject({ topTask: 'farm', emptiestStock: 'logsPiles', idleShare: 0.25 });
    expect(second?.topTask).toBe('farm');
    expect(third?.emptiestStock).toBe('logsPiles');
    const none = summarizeThird([], 0);
    expect(none).toMatchObject({ topTask: null, emptiestStock: null, idleShare: 0 });
  });
});
