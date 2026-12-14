import { describe, expect, it } from 'vitest';
import { fixtureState, getMap, playerView } from '../../src/sim/index.ts';
import { arkShots, forestEdgeHex, mapShots, regionsHex, settlementHex, titleShots } from '../../tools/checkpoint/views.ts';

describe('the map checkpoint’s views', () => {
  const map = getMap();
  const view = playerView(fixtureState('midgame'));

  it('shoots planning, middle, close and home in every viewport, and settlement, forest edge, regions and the ark once', () => {
    const shots = mapShots('midgame');
    expect(shots.filter((s) => s.everyViewport).map((s) => s.name)).toEqual(['planning', 'middle', 'close', 'home', 'player']);
    expect(shots.filter((s) => !s.everyViewport).map((s) => s.name)).toEqual(['settlement', 'forest-edge', 'regions', 'ark', 'ark-work']);
    // Every view but one closes the plan (`panel=none`); the one named `player` is the screen as the player gets it.
    for (const s of shots.filter((s) => s.name !== 'player')) expect(s.query).toMatch(/^fixture=midgame&still=1&quality=high&hex=\d+&zoom=(0|1|0?\.\d{1,4})&panel=none$/);
    expect(shots.find((s) => s.name === 'player')?.query).toBe('fixture=midgame&still=1&quality=high');
  });

  it('finds a settlement with a smith and tents, a standing forest beside open land, and a threatened region beside an unsafe one', () => {
    const s = settlementHex(map, view);
    expect(s !== null && map.smiths.includes(s) && map.tents.includes(s)).toBe(true);
    const f = forestEdgeHex(map, view);
    expect(f !== null && map.hexes[f]?.terrain === 'forest').toBe(true);
    const r = regionsHex(map, view);
    expect(r).not.toBeNull();
    expect(view.explored[r as number]).toBeGreaterThan(0);
  });
});

describe('the home step’s views', () => {
  it('shoots the home at the closest zoom in every viewport, and the market and the Nephilim once where the view has them', async () => {
    const { homeShots } = await import('../../tools/checkpoint/views.ts');
    expect(homeShots('start').map((s) => s.name)).toEqual(['home', 'player']);
    const mid = homeShots('midgame');
    expect(mid.map((s) => s.name)).toEqual(['home', 'market', 'nephilim', 'player']);
    expect(mid[0]?.everyViewport).toBe(true);
    expect(mid[0]?.query).toMatch(/hex=\d+&zoom=0&panel=none&toward=\d+$/);
    for (const s of mid.slice(1)) expect(s.everyViewport).toBe(false);
  });
});

describe('the ark step’s views', () => {
  it('shoots the building ground at a middle zoom and the bay under work up close; the complete ark in every viewport', () => {
    expect(arkShots('start').map((s) => s.name)).toEqual(['ark', 'player']);
    expect(arkShots('early').map((s) => s.name)).toEqual(['ark', 'ark-work', 'player']);
    expect(arkShots('early').every((s) => !s.everyViewport)).toBe(true);
    const done = arkShots('complete');
    expect(done.map((s) => [s.name, s.everyViewport])).toEqual([
      ['ark', true],
      ['ark-work', false],
      ['player', false],
    ]);
    for (const s of done.filter((s) => s.name !== 'player')) expect(s.query).toMatch(/^fixture=complete&still=1&quality=high&hex=\d+&zoom=(0|0?\.\d{1,4})&panel=none$/);
  });
});

describe('the title step’s views', () => {
  it('shoots the title with nothing stored, with a stored game and unchecked, and the credits at their top and scrolled, in every viewport', () => {
    const shots = titleShots();
    expect(shots.map((s) => s.name)).toEqual(['title', 'title-saved', 'title-unchecked', 'credits', 'credits-scrolled']);
    expect(shots.every((s) => s.everyViewport)).toBe(true);
    expect(shots.find((s) => s.name === 'title-unchecked')?.query).toBe('content=unchecked');
    for (const name of ['credits', 'credits-scrolled']) expect(shots.find((s) => s.name === name)?.query).toBe('fixture=start&screen=credits');
    expect(shots.find((s) => s.name === 'credits-scrolled')?.scroll).toBe('credits');
    expect(shots.filter((s) => s.scroll !== undefined)).toHaveLength(1);
  });
});
