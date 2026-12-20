import { describe, expect, it } from 'vitest';
import { getMap, playerView } from '../../src/sim/index.ts';
import { parseMapHooks } from '../../src/app/map-hooks.ts';
import { arkShots, directionLabel, forestEdgeHex, homeShots, mapShots, regionsHex, ROUND_FIXTURES, ROUND_SCENES, ROUND_YAWS, roundPlain, roundOutRoot, ROUND_OWN_HOOKS, roundPlan, roundQuery, roundSheets, RoundError, settlementHex, titleShots, wrapYaw } from '../../tools/checkpoint/views.ts';
import { fixtureState } from '../../src/sim/fixtures.ts';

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
    // Since step 32e no query carries `screen=` (no page reads it): the stored game and the credits are reached through the title's own interface.
    for (const s of shots) expect(s.query, s.name).not.toMatch(/screen=/);
    expect(shots.find((s) => s.name === 'title-saved')?.before).toBe('stored');
    for (const name of ['credits', 'credits-scrolled']) expect(shots.find((s) => s.name === name)?.before).toBe('credits');
    expect(shots.filter((s) => s.before !== undefined)).toHaveLength(3);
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
          expect(p.query).toBe(`${ordinary?.query}&yaw=${p.yaw}`);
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
      for (const p of plain) expect(p.query).toMatch(new RegExp(`^fixture=${fixture}&still=1&quality=high&hex=\\d+&zoom=(0\\.53|1)&panel=none&yaw=(0|90)$`));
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
    expect(roundQuery('fixture=late&still=1', 135)).toBe('fixture=late&still=1&yaw=135');
    // Since step 26k the view turns without a hook of its own: no `turn` in any query of the round.
    expect(roundQuery('fixture=late&still=1', 135)).not.toMatch(/turn/);
  });
});

describe('the round mode’s filters (step 26a, second round)', () => {
  const map = getMap();
  const home = map.home;

  it('with no filter does exactly what the first round did: the three fixtures, every scene, eight directions, and the plain pictures', () => {
    const plan = roundPlan();
    expect(plan.filtered).toBe(false);
    expect(plan.sheets).toEqual(ROUND_FIXTURES.flatMap((f) => roundSheets(f)));
    expect(plan.plain).toEqual(ROUND_FIXTURES.flatMap((f) => roundPlain(f)));
    expect(roundPlan({})).toEqual(plan);
    expect(plan.sheets).toHaveLength(36);
    expect(plan.plain).toHaveLength(24);
    expect(plan.sheets.map((s) => s.file)).toEqual(ROUND_FIXTURES.flatMap((f) => roundSheets(f).map((s) => `${f}-${s.scene}-round.png`)));
    expect(plan.sheets.every((s) => s.pictures.length === 8)).toBe(true);
  });

  it('takes any known fixture, repeated or in a list, in the order asked, once each; it refuses an unknown one', () => {
    expect(roundPlan({ fixtures: ['start'] }).sheets.every((s) => s.fixture === 'start')).toBe(true);
    const two = roundPlan({ fixtures: ['complete', 'early', 'complete'], scenes: ['planning'] });
    expect(two.sheets.map((s) => [s.fixture, s.scene, s.file])).toEqual([
      ['complete', 'planning', 'complete-planning-round.png'],
      ['early', 'planning', 'early-planning-round.png'],
    ]);
    expect(() => roundPlan({ fixtures: ['late', 'nope'] })).toThrow(RoundError);
    expect(() => roundPlan({ fixtures: ['Late'] })).toThrow(/unknown fixture/);
  });

  it('takes scenes in the order of the list whatever the order asked, and refuses an unknown scene', () => {
    const plan = roundPlan({ fixtures: ['late'], scenes: ['nephilim', 'planning', 'market'] });
    expect(plan.sheets.map((s) => s.scene)).toEqual(['planning', 'market', 'nephilim']);
    expect(roundPlan({ fixtures: ['late'], scenes: [...ROUND_SCENES] }).sheets.map((s) => s.scene)).toEqual(roundSheets('late').map((s) => s.scene));
    expect(() => roundPlan({ scenes: ['planning', 'at-5'] })).toThrow(/unknown scene "at-5"/);
    expect(() => roundPlan({ scenes: ['Market'] })).toThrow(RoundError);
  });

  it('shoots fewer directions as a smaller sheet with its own file names; a yaw is wrapped as the page’s hook wraps it and the page reads it back', () => {
    const [sheet] = roundPlan({ fixtures: ['late'], scenes: ['ark'], yaws: [135, 90] }).sheets;
    expect(sheet?.file).toBe('late-ark-round-yaw135-yaw090.png');
    expect(sheet?.pictures.map((p) => [p.yaw, p.single])).toEqual([
      [135, 'late-ark-yaw135.png'],
      [90, 'late-ark-yaw090.png'],
    ]);
    for (const p of sheet?.pictures ?? []) expect(p.query).toMatch(/[^n]&yaw=(135|90)$/);
    for (const p of sheet?.pictures ?? []) expect(p.query).not.toMatch(/turn=/);
    const wrapped = roundPlan({ fixtures: ['late'], scenes: ['ark'], yaws: [-90, 450, 360, 90, 22.5, -22.1] }).sheets[0];
    expect(wrapped?.pictures.map((p) => p.yaw)).toEqual([270, 90, 0, 22.5, 337.9]);
    expect(wrapped?.pictures.map((p) => p.single.replace('late-ark-', ''))).toEqual(['yaw270.png', 'yaw090.png', 'yaw000.png', 'yaw022.5.png', 'yaw337.9.png']);
    for (const p of wrapped?.pictures ?? []) expect(parseMapHooks(`?${p.query}`).yaw, p.query).toBe(p.yaw);
    expect([wrapYaw(360), wrapYaw(-0.00001), wrapYaw(359.99999), wrapYaw(720.5)]).toEqual([0, 0, 0, 0.5]);
    expect(() => roundPlan({ yaws: [] })).toThrow(/at least one direction/);
  });

  it('all eight directions asked for by hand are the full sheet, with the usual file name', () => {
    const asked = roundPlan({ fixtures: ['complete'], scenes: ['planning'], yaws: [...ROUND_YAWS] }).sheets[0];
    expect(asked?.file).toBe('complete-planning-round-yaw000-yaw045-yaw090-yaw135-yaw180-yaw225-yaw270-yaw315.png');
    expect(asked?.pictures).toEqual(roundSheets('complete')[0]?.pictures);
  });

  it('has the plain tablet and phone pictures only in an unfiltered run or with --plain, for the fixtures asked for', () => {
    expect(roundPlan({ fixtures: ['late'] }).plain).toEqual([]);
    expect(roundPlan({ scenes: ['planning'] }).plain).toEqual([]);
    expect(roundPlan({ yaws: [0] }).plain).toEqual([]);
    expect(roundPlan({ fixtures: ['late', 'complete'], scenes: ['planning'], plain: true }).plain).toEqual([...roundPlain('late'), ...roundPlain('complete')]);
    expect(roundPlan({ plain: true }).plain).toEqual(roundPlan().plain);
  });

  it('aims at a hex as a thirteenth scene `at-<hex>`: only that scene unless scenes are asked too, at the page’s hex and zoom hooks, with extra hooks added', () => {
    const plain = roundPlan({ fixtures: ['late'], at: home });
    expect(plain.sheets.map((s) => [s.fixture, s.scene, s.file])).toEqual([['late', `at-${home}`, `late-at-${home}-round.png`]]);
    expect(plain.sheets[0]?.pictures.map((p) => p.yaw)).toEqual([...ROUND_YAWS]);
    expect(plain.sheets[0]?.pictures[3]?.query).toBe(`fixture=late&still=1&quality=high&hex=${home}&zoom=0.06&panel=none&yaw=135`);
    expect(plain.sheets[0]?.pictures[3]?.single).toBe(`late-at-${home}-yaw135.png`);
    expect(plain.plain).toEqual([]);
    const near = roundPlan({ fixtures: ['complete', 'late'], at: 17, zoom: 0.02, query: '?foo=1&bar=2', yaws: [0] });
    expect(near.sheets.map((s) => s.scene)).toEqual(['at-17', 'at-17']);
    expect(near.sheets.map((s) => s.fixture)).toEqual(['complete', 'late']);
    expect(near.sheets[0]?.pictures[0]?.query).toBe('fixture=complete&still=1&quality=high&hex=17&zoom=0.02&panel=none&foo=1&bar=2&yaw=0');
    expect(parseMapHooks(`?${near.sheets[0]?.pictures[0]?.query}`)).toMatchObject({ hex: 17, zoom: 0.02, still: true, yaw: 0, quality: 'high' });
    expect(roundPlan({ fixtures: ['late'], at: 3, zoom: 0 }).sheets[0]?.pictures[0]?.query).toContain('&zoom=0&');
    expect(roundPlan({ fixtures: ['late'], at: 3, zoom: 1 }).sheets[0]?.pictures[0]?.query).toContain('&zoom=1&');
    const both = roundPlan({ fixtures: ['late'], scenes: ['market'], at: 9, yaws: [90] });
    expect(both.sheets.map((s) => s.scene)).toEqual(['market', 'at-9']);
  });

  it('refuses --at without a fixture, a hex that is not on the map, a zoom outside 0 to 1, and --zoom or --query without --at', () => {
    expect(() => roundPlan({ at: home })).toThrow(/--at needs --fixture/);
    expect(() => roundPlan({ scenes: ['market'], at: home })).toThrow(RoundError);
    expect(() => roundPlan({ fixtures: ['late'], at: map.hexes.length })).toThrow(/hex id/);
    expect(() => roundPlan({ fixtures: ['late'], at: -1 })).toThrow(/hex id/);
    expect(() => roundPlan({ fixtures: ['late'], at: 1.5 })).toThrow(/hex id/);
    expect(() => roundPlan({ fixtures: ['late'], at: home, zoom: 1.2 })).toThrow(/--zoom/);
    expect(() => roundPlan({ fixtures: ['late'], at: home, zoom: -0.1 })).toThrow(/--zoom/);
    expect(() => roundPlan({ fixtures: ['late'], zoom: 0.2 })).toThrow(/--zoom goes with --at/);
    expect(() => roundPlan({ fixtures: ['late'], query: 'foo=1' })).toThrow(/--query goes with --at/);
  });

  it('refuses a run in which nothing is left to shoot', () => {
    // A scene that no fixture asked for has a place in: the start has no explored market or Nephilim.
    const none = ['start', 'early'].filter((f) => roundSheets(f as 'start').every((s) => s.scene !== 'nephilim' && s.scene !== 'market'));
    if (none.length > 0) expect(() => roundPlan({ fixtures: none, scenes: ['market', 'nephilim'] })).toThrow(/nothing to shoot/);
  });

  it('gives every single picture a name of its own across the plan, and keeps the scene names of the sheet files', () => {
    const plan = roundPlan();
    const singles = plan.sheets.flatMap((s) => s.pictures.map((p) => p.single));
    expect(new Set(singles).size).toBe(singles.length);
    expect(singles.every((f) => /^[a-z]+-[a-z-]+-yaw\d{3}\.png$/.test(f))).toBe(true);
    expect(singles).toContain('late-ark-work-yaw135.png');
  });
});

describe('the round mode’s query and output folder (step 26a, third round)', () => {
  const home = getMap().home;

  it('refuses in --query every hook the plan sets itself, naming the key, whatever its place or value', () => {
    expect([...ROUND_OWN_HOOKS].sort()).toEqual(['fixture', 'hex', 'lang', 'nosave', 'panel', 'quality', 'still', 'yaw', 'zoom']);
    for (const key of ROUND_OWN_HOOKS) {
      for (const query of [`${key}=1`, `rt=1&${key}=0`, `?${key}=x&rt=1`, `&${key}`]) {
        expect(() => roundPlan({ fixtures: ['late'], at: home, query }), `${query}`).toThrow(new RegExp(`--query cannot set "${key}"`));
      }
    }
  });

  it('lets other hooks through, in the query of every picture, before the yaw', () => {
    // Hooks the page still reads (step 32d took `rt=1` and `marks=` away with the turn-based page).
    const plan = roundPlan({ fixtures: ['late'], at: home, query: 'content=unchecked&seed=3', yaws: [90] });
    const query = plan.sheets[0]?.pictures[0]?.query ?? '';
    expect(query).toBe(`fixture=late&still=1&quality=high&hex=${home}&zoom=0.06&panel=none&content=unchecked&seed=3&yaw=90`);
    expect(parseMapHooks(`?${query}`)).toMatchObject({ yaw: 90, still: true, quality: 'high' });
    expect(Object.fromEntries(new URLSearchParams(query))).toMatchObject({ content: 'unchecked', seed: '3' });
    // A name that only contains a forbidden one is another hook.
    expect(() => roundPlan({ fixtures: ['late'], at: home, query: 'yaws=1&turns=2&hexes=3' })).not.toThrow();
  });

  it('writes the round mode to tools/out/checkpoint-round by default, to a variable outside docs/, and refuses one inside docs/', () => {
    const cwd = '/work/tevah';
    expect(roundOutRoot(undefined, cwd)).toEqual({ root: '/work/tevah/tools/out/checkpoint-round', fromDefault: true });
    expect(roundOutRoot('', cwd)).toEqual({ root: '/work/tevah/tools/out/checkpoint-round', fromDefault: true });
    expect(roundOutRoot('tools/out/step26a', cwd)).toEqual({ root: '/work/tevah/tools/out/step26a', fromDefault: false });
    expect(roundOutRoot('/tmp/elsewhere', cwd)).toEqual({ root: '/tmp/elsewhere', fromDefault: false });
    expect(roundOutRoot('docsx/out', cwd).root).toBe('/work/tevah/docsx/out');
    expect(roundOutRoot('/work/tevah-docs', cwd).fromDefault).toBe(false);
    for (const inside of ['docs', 'docs/', './docs/checkpoints', 'docs/checkpoints/x', '/work/tevah/docs', '/work/tevah/docs/checkpoints', 'tools/../docs/checkpoints']) {
      expect(() => roundOutRoot(inside, cwd), inside).toThrow(/never writes under docs\//);
    }
  });
});
