import { describe, expect, it } from 'vitest';
import { fixtureState, getMap, playerView } from '../../src/sim/index.ts';
import { arkShots, directionLabel, forestEdgeHex, homeShots, mapShots, regionsHex, ROUND_FIXTURES, ROUND_YAWS, roundPlain, roundQuery, roundSheets, settlementHex, titleShots } from '../../tools/checkpoint/views.ts';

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

describe('the ordinary map checkpoint after step 26a', () => {
  it('shoots exactly the pictures it shot before the round mode: no yaw and no turn in any query, and the lists of names and sizes are those of the cases above', () => {
    for (const fixture of ['start', 'early', 'midgame', 'late', 'complete'] as const) {
      for (const s of [...mapShots(fixture), ...homeShots(fixture), ...arkShots(fixture)]) expect(s.query, `${fixture} ${s.name}`).not.toMatch(/yaw|turn/);
    }
    expect(mapShots('midgame').map((s) => [s.name, s.everyViewport])).toEqual([
      ['planning', true],
      ['middle', true],
      ['close', true],
      ['home', true],
      ['settlement', false],
      ['forest-edge', false],
      ['regions', false],
      ['ark', false],
      ['ark-work', false],
      ['player', true],
    ]);
    expect(homeShots('midgame').map((s) => s.name)).toEqual(['home', 'market', 'nephilim', 'player']);
    expect(arkShots('complete').map((s) => [s.name, s.everyViewport])).toEqual([
      ['ark', true],
      ['ark-work', false],
      ['player', false],
    ]);
  });
});

describe('the checkpoint from all round (step 26a)', () => {
  const SCENES = ['planning', 'middle', 'close', 'home', 'player', 'settlement', 'forest-edge', 'regions', 'ark', 'ark-work', 'market', 'nephilim'];

  it('looks in eight directions, 45 degrees apart from north, over midgame, late and complete', () => {
    expect([...ROUND_YAWS]).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect([...ROUND_FIXTURES]).toEqual(['midgame', 'late', 'complete']);
  });

  it('makes one sheet per scene and fixture, of the eight directions in order, each in the desktop picture of the ordinary checkpoint turned by the hooks', () => {
    for (const fixture of ROUND_FIXTURES) {
      const sheets = roundSheets(fixture);
      // Every scene the fixture has a place for, in the order of the list; none twice, none unknown.
      expect(sheets.map((s) => s.scene), fixture).toEqual(SCENES.filter((name) => sheets.some((s) => s.scene === name)));
      for (const must of ['planning', 'middle', 'close', 'home', 'player', 'settlement', 'forest-edge', 'regions', 'ark']) expect(sheets.map((s) => s.scene), `${fixture} has ${must}`).toContain(must);
      for (const sheet of sheets) {
        expect(sheet.file).toBe(`${fixture}-${sheet.scene}-round.png`);
        expect(sheet.pictures.map((p) => p.yaw)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
        const ordinary = [...mapShots(fixture), ...homeShots(fixture)].find((s) => s.name === sheet.scene);
        expect(ordinary, `${fixture} ${sheet.scene}`).toBeDefined();
        for (const p of sheet.pictures) {
          expect(p.query).toBe(`${ordinary?.query}&turn=1&yaw=${p.yaw}`);
          expect(p.query).toMatch(/^fixture=(midgame|late|complete)&still=1&quality=high/);
          // The one view that is the screen as the player gets it keeps its plan; the others close it.
          expect(/panel=none/.test(p.query)).toBe(sheet.scene !== 'player');
        }
      }
    }
  });

  it('has the market and the Nephilim in the sheets of midgame, where the view has them, and the whole map checkpoint besides', () => {
    const names = roundSheets('midgame').map((s) => s.scene);
    expect(names).toEqual(SCENES);
  });

  it('gives the tablet and the phone held sideways the planning view and the middle zoom from north and east only, as plain pictures', () => {
    for (const fixture of ROUND_FIXTURES) {
      const plain = roundPlain(fixture);
      expect(plain.map((p) => [p.viewport, p.file])).toEqual(
        (['tablet', 'phone-landscape'] as const).flatMap((viewport) => ['planning', 'middle'].flatMap((scene) => [0, 90].map((yaw) => [viewport, `${fixture}-${scene}-${viewport}-yaw${String(yaw).padStart(3, '0')}.png`]))),
      );
      expect(plain.map((p) => p.yaw)).toEqual([0, 90, 0, 90, 0, 90, 0, 90]);
      for (const p of plain) expect(p.query).toMatch(new RegExp(`^fixture=${fixture}&still=1&quality=high&hex=\\d+&zoom=(0\\.53|1)&panel=none&turn=1&yaw=(0|90)$`));
    }
  });

  it('names the file of every picture once, with no other extension than png', () => {
    const files = ROUND_FIXTURES.flatMap((f) => [...roundSheets(f).map((s) => s.file), ...roundPlain(f).map((p) => p.file)]);
    expect(new Set(files).size).toBe(files.length);
    expect(files.every((f) => /^[a-z]+-[a-z-]+-(round|tablet-yaw\d{3}|phone-landscape-yaw\d{3})\.png$/.test(f))).toBe(true);
  });

  it('labels each direction with its yaw and the way it faces, and builds the query from the hooks', () => {
    expect(ROUND_YAWS.map(directionLabel)).toEqual([
      'yaw 0° · faces north',
      'yaw 45° · faces north-east',
      'yaw 90° · faces east',
      'yaw 135° · faces south-east',
      'yaw 180° · faces south',
      'yaw 225° · faces south-west',
      'yaw 270° · faces west',
      'yaw 315° · faces north-west',
    ]);
    expect(roundQuery('fixture=late&still=1', 135)).toBe('fixture=late&still=1&turn=1&yaw=135');
  });
});
