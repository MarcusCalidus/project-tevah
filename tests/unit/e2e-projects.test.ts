import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config.ts';

/**
 * Which browser spec runs in which project is decided by patterns in playwright.config.ts. A pattern that
 * matches a second file by accident can leave a spec in no project at all: `/screens\.spec/` also matched
 * `rotate-screens.spec`, and its 46 tests ran nowhere while every run stayed green.
 */
const files = readdirSync('tests/e2e')
  .filter((name) => name.endsWith('.spec.ts'))
  .map((name) => `/checkout/tests/e2e/${name}`);

const projects = playwright.projects ?? [];

/** The patterns of a project's testMatch or testIgnore; anything but a regular expression fails the test that asks. */
function patterns(value: unknown): unknown[] {
  return value === undefined ? [] : [value].flat();
}

function runsIn(project: (typeof projects)[number], file: string): boolean {
  const match = patterns(project.testMatch) as RegExp[];
  const ignore = patterns(project.testIgnore) as RegExp[];
  return (match.length === 0 || match.some((p) => p.test(file))) && !ignore.some((p) => p.test(file));
}

function projectsOf(name: string): string[] {
  const file = files.find((f) => f.endsWith(`/${name}`));
  if (file === undefined) throw new Error(`no spec ${name}`);
  return projects.filter((project) => runsIn(project, file)).map((project) => project.name ?? '');
}

describe('which browser spec runs in which project', () => {
  it('uses regular expressions only, so that this test can read every pattern', () => {
    const all = projects.flatMap((project) => [...patterns(project.testMatch), ...patterns(project.testIgnore)]);
    expect(all.length).toBeGreaterThan(0);
    for (const pattern of all) expect(pattern).toBeInstanceOf(RegExp);
  });

  it('runs every spec file in at least one project', () => {
    expect(files.length).toBeGreaterThan(10);
    const nowhere = files.filter((file) => !projects.some((project) => runsIn(project, file)));
    expect(nowhere).toEqual([]);
  });

  it('has no pattern that matches more than one spec file, or none', () => {
    const all = projects.flatMap((project) => [...patterns(project.testMatch), ...patterns(project.testIgnore)]) as RegExp[];
    const wrong = [...new Set(all.map((p) => p.source))]
      .map((source) => ({ source, matched: files.filter((file) => new RegExp(source).test(file)).length }))
      .filter((entry) => entry.matched !== 1);
    expect(wrong).toEqual([]);
  });

  it('keeps the upright phone\'s checks of the screens on the upright phone, and the screens\' own specs off it', () => {
    expect(projectsOf('rotate-screens.spec.ts')).toEqual(['phone-portrait']);
    expect(projectsOf('map-rotate.spec.ts')).toEqual(['phone-portrait']);
    for (const name of ['screens.spec.ts', 'design.spec.ts', 'title.spec.ts', 'play.spec.ts']) {
      expect(projectsOf(name), name).not.toContain('phone-portrait');
      expect(projectsOf(name).length, name).toBeGreaterThan(0);
    }
  });

  it('runs the map fed by the game in real time (step 25b) where the map suite runs', () => {
    expect(projectsOf('map-rt.spec.ts')).toEqual(projectsOf('map.spec.ts'));
    expect(projectsOf('map-rt.spec.ts')).toEqual(['desktop', 'tablet', 'phone-landscape']);
  });

  it('runs the controller of the game in real time (step 28) on the desktop only: it tests the controller, not a layout', () => {
    expect(projectsOf('rt-controller.spec.ts')).toEqual(['desktop']);
  });

  it('runs the play screen of the game in real time (step 29a) in the gate\'s three sizes, on an upright tablet and in the narrow windows, its compact window on the desktop, and its rotate request on the upright phone', () => {
    expect(projectsOf('rt-play.spec.ts')).toEqual(['desktop', 'tablet', 'phone-landscape', 'tablet-portrait', 'desktop-narrow', 'tablet-slide-over']);
    expect(projectsOf('rt-play-compact.spec.ts')).toEqual(['desktop']);
    // The other screens of the game in real time (step 29c) run where its play screen runs.
    expect(projectsOf('rt-screens.spec.ts')).toEqual(projectsOf('rt-play.spec.ts'));
    expect(projectsOf('rt-rotate.spec.ts')).toEqual(['phone-portrait']);
  });

  it('runs the sound of the game in real time (step 30) in the gate\'s three sizes, beside the turn-based sound spec', () => {
    expect(projectsOf('rt-sound.spec.ts')).toEqual(['desktop', 'tablet', 'phone-landscape']);
    expect(projectsOf('sound.spec.ts')).toContain('desktop');
  });

  it('runs each twin under ?rt=1 that step 32b wrote where its turn-based twin runs', () => {
    for (const [rt, twin] of [
      ['rt-design.spec.ts', 'design.spec.ts'],
      ['rt-play-wide.spec.ts', 'play.spec.ts'],
      ['rt-closing.spec.ts', 'closing.spec.ts'],
      ['rt-map.spec.ts', 'map.spec.ts'],
      ['rt-fonts.spec.ts', 'fonts.spec.ts'],
      ['rt-map-touch.spec.ts', 'map-touch.spec.ts'],
      ['rt-map-turn.spec.ts', 'map-turn.spec.ts'],
      ['rt-map-turn.spec.ts', 'map-marks.spec.ts'],
      ['rt-map-phone.spec.ts', 'map-phone.spec.ts'],
      ['rt-map-heavy.spec.ts', 'map-heavy.spec.ts'],
      ['rt-map-smoke.spec.ts', 'map-smoke.spec.ts'],
      ['rt-pseudo-walk.spec.ts', 'pseudo-walk.spec.ts'],
      ['rt-layout.spec.ts', 'layout.spec.ts'],
      ['rt-layout.spec.ts', 'rotate.spec.ts'],
      ['rt-layout.spec.ts', 'prod.spec.ts'],
    ] as const) expect(projectsOf(rt), rt).toEqual(projectsOf(twin));
  });

  it('runs the view\'s turning under ?rt=1 in the three sizes, whatever becomes of its twins', () => {
    expect(projectsOf('rt-map-turn.spec.ts')).toEqual(['desktop', 'tablet', 'phone-landscape']);
  });

  it('runs the title screen\'s translated-text test in every project but the heavy map one, as on main', () => {
    const expected = projects.map((project) => project.name ?? '').filter((name) => name !== 'map-heavy');
    expect(projectsOf('pseudo.spec.ts')).toEqual(expected);
  });
});
