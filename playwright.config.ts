import { defineConfig } from '@playwright/test';
import type { Project } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { deployedUrl, port, pseudoUrl } from './tests/e2e/ports.ts';
import { PORT_OFFSETS, portBase } from './tools/lib/ports.ts';

/**
 * Viewports of CONTRIBUTING section 6, plus a portrait phone for the rotate screen, and three devices
 * that are narrow or upright but are not phones and must show the normal page.
 * `rotateScreen` in the metadata says whether the rotate screen must be shown.
 */
// Only in the main Playwright process (not in a worker, and not when Vitest reads this file): if a port of the
// gate is taken, say how to get out instead of Playwright's bare "already used".
if (process.env['TEST_WORKER_INDEX'] === undefined && process.env['VITEST'] === undefined) {
  const check = spawnSync(process.execPath, ['tools/lib/port-free.ts', String(port), String(portBase() + PORT_OFFSETS.pseudo)], { encoding: 'utf8', cwd: import.meta.dirname });
  if (check.status !== 0) throw new Error(check.stderr.trim() || 'a port of the gate is in use; set TEVAH_PORT_BASE');
}

const common = { browserName: 'chromium' as const, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light' as const };

/**
 * The pattern for one spec file, anchored at both ends: a bare /screens\.spec/ also matches rotate-screens.spec,
 * and a spec that two patterns claim can end up in no project at all (tests/unit/e2e-projects.test.ts).
 */
const spec = (name: string): RegExp => new RegExp(`(^|[\\\\/])${name}\\.spec\\.ts$`);

// Which spec runs where (docs/development.md has the table). A spec a project does not name is ignored there, so that
// every test that runs in a project asserts something there (no test ends early because it does not apply).
const MAP = spec('map'); // camera, mouse, keys, stillness: where the map is shown
const RT_MAP_TURN = spec('rt-map-turn'); // map-turn.spec's twin (and map-marks.spec's tap at two yaws) under `?rt=1` (step 32b, phase 3): as MAP_TURN
const MAP_TURN = spec('map-turn'); // the view turned (Q and E, the right button, two fingers, `?yaw=`), and the compass: where the map is shown, as map.spec
const MAP_MARKS = spec('map-marks'); // the marks of the game in real time with `?marks=`, and the ground point of a tap: where the map is shown, as map.spec
const MAP_RT = spec('map-rt'); // the eight and the Nephilim fed by the game in real time with `?rtmap=1` (step 25b): where the map is shown, as map.spec
const MAP_TOUCH = spec('map-touch'); // two fingers: touch screens only
const MAP_PHONE = spec('map-phone'); // the landscape phone's opening zoom
const MAP_ROTATE = spec('map-rotate'); // the upright phone: the rotate screen hides the map
const MAP_HEAVY = spec('map-heavy');
const MAP_SMOKE = spec('map-smoke');
const FIXTURE_WALK = spec('pseudo-walk'); // every fixture in the pseudo-language: every project but phone-landscape-slow
const RT_FIXTURE_WALK = spec('rt-pseudo-walk'); // its twin under `?rt=1` (step 32b): as FIXTURE_WALK
const TITLE = spec('title');
const PLAY = spec('play'); // the play screen: the three sizes of the gate only
const CLOSING = spec('closing'); // the finished ark behind the closing: every project that shows the map and the screens
const FONTS = spec('fonts'); // the two typefaces: no change of face in view, and where each kind of text takes which face
const PLAY_NARROW = spec('play-narrow'); // the play screen on an upright tablet and in narrow windows: the three layout projects only
const INTERFACE = [spec('screens'), spec('design'), spec('sound'), TITLE]; // not on the upright phone, where rotate-screens.spec asserts that they are hidden
const ROTATE_SCREENS = spec('rotate-screens'); // the upright phone only
const PLAY_COMPACT = spec('play-compact'); // the play screen in a wide window of 600 to 739 px high (a laptop's browser): one project, `desktop`, which opens its own windows
const RT_CONTROLLER = spec('rt-controller'); // the controller of the game in real time behind `?rt=1` (step 28): one project, `desktop`; it tests no layout
const RT_SAVES = spec('rt-saves'); // the saved games of the published versions on the real save slot (step 32c): one project, `desktop`; it tests no layout
const RT_PLAY_WIDE = spec('rt-play-wide'); // step 32b: what play.spec.ts asked of the play screen, asked of the game in real time: where play.spec.ts runs
const RT_PLAY = spec('rt-play'); // the play screen of the game in real time (step 29a): the three sizes of the gate, an upright tablet and the two narrow windows
const RT_PLAY_COMPACT = spec('rt-play-compact'); // the same screen in a wide window of 600 to 739 px high: one project, `desktop`, which opens its own window
const RT_ROTATE = spec('rt-rotate'); // the same screen on an upright phone: only the request to turn it
const RT_SCREENS = spec('rt-screens'); // the other screens of the game in real time (step 29c): where rt-play runs
const RT_SOUND = spec('rt-sound'); // the sound of the game in real time (step 30): the gate's three sizes (a phone fetches no recording)
const RT_MAP_PLAY = spec('rt-map-play'); // the map joined to the play screen of the game in real time (step 29b): where rt-play runs
// Step 32b: the twins under `?rt=1` of the turn page's specs, each where its twin runs.
const RT_INTERFACE = [spec('rt-design')]; // design.spec's twin: as INTERFACE, not on the upright phone (rt-rotate asserts the screens hidden there)
const RT_CLOSING = spec('rt-closing'); // closing.spec's twin: as CLOSING
const RT_MAP = spec('rt-map'); // map.spec's twin: as MAP, the gate's three sizes
const RT_FONTS = spec('rt-fonts'); // fonts.spec's twin: as FONTS
const RT_MAP_TOUCH = spec('rt-map-touch'); // map-touch.spec's twin: as MAP_TOUCH
const RT_MAP_PHONE = spec('rt-map-phone'); // map-phone.spec's twin: as MAP_PHONE
const RT_MAP_HEAVY = spec('rt-map-heavy'); // map-heavy.spec's twin: in the project map-heavy only
const RT_MAP_SMOKE = spec('rt-map-smoke'); // map-smoke.spec's twin: on the slow phone only
const NOT_GATE = [MAP_HEAVY, RT_MAP_HEAVY, MAP_SMOKE, RT_MAP_SMOKE, PLAY_NARROW];
// The extra layout projects (no map suite) keep the layout, rotate, title, pseudo-language title and fixture walk specs.
const layoutOnly = { testIgnore: [PLAY, RT_PLAY_WIDE, PLAY_COMPACT, RT_CONTROLLER, RT_SAVES, RT_PLAY_COMPACT, RT_SOUND, RT_ROTATE, ROTATE_SCREENS, MAP, RT_MAP, MAP_TURN, RT_MAP_TURN, MAP_MARKS, MAP_RT, MAP_TOUCH, RT_MAP_TOUCH, MAP_PHONE, RT_MAP_PHONE, MAP_ROTATE, MAP_HEAVY, RT_MAP_HEAVY, MAP_SMOKE, RT_MAP_SMOKE] };

const projects: Project[] = [
  { name: 'desktop', testIgnore: [ROTATE_SCREENS, RT_ROTATE, MAP_TOUCH, RT_MAP_TOUCH, MAP_PHONE, RT_MAP_PHONE, MAP_ROTATE, ...NOT_GATE], use: { ...common, viewport: { width: 1440, height: 900 } }, metadata: { rotateScreen: false } },
  { name: 'tablet', testIgnore: [PLAY_COMPACT, RT_CONTROLLER, RT_SAVES, RT_PLAY_COMPACT, RT_ROTATE, ROTATE_SCREENS, MAP_PHONE, RT_MAP_PHONE, MAP_ROTATE, ...NOT_GATE], use: { ...common, viewport: { width: 1180, height: 820 }, hasTouch: true }, metadata: { rotateScreen: false } },
  {
    name: 'phone-landscape',
    testIgnore: [PLAY_COMPACT, RT_CONTROLLER, RT_SAVES, RT_PLAY_COMPACT, RT_ROTATE, ROTATE_SCREENS, MAP_ROTATE, ...NOT_GATE],
    use: { ...common, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    metadata: { rotateScreen: false },
  },
  {
    // An iPad held upright: touch, but not a phone.
    name: 'tablet-portrait',
    ...layoutOnly,
    use: { ...common, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    metadata: { rotateScreen: false },
  },
  {
    // A narrow desktop window: taller than wide, mouse.
    name: 'desktop-narrow',
    ...layoutOnly,
    use: { ...common, viewport: { width: 500, height: 800 } },
    metadata: { rotateScreen: false },
  },
  {
    // An iPad in Slide Over: a narrow, tall window (320 px) on a screen that is 820 px wide, touch.
    name: 'tablet-slide-over',
    ...layoutOnly,
    use: { ...common, viewport: { width: 320, height: 1180 }, screen: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    metadata: { rotateScreen: false },
  },
  {
    name: 'phone-portrait',
    use: { ...common, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    metadata: { rotateScreen: true },
    // The title screen is hidden on a portrait phone; rotate, pseudo and layout specs still run.
    testIgnore: [PLAY, RT_PLAY_WIDE, PLAY_COMPACT, RT_CONTROLLER, RT_SAVES, RT_PLAY, RT_MAP_PLAY, RT_SCREENS, RT_SOUND, RT_PLAY_COMPACT, CLOSING, RT_CLOSING, FONTS, RT_FONTS, ...INTERFACE, ...RT_INTERFACE, MAP, RT_MAP, MAP_TURN, RT_MAP_TURN, MAP_MARKS, MAP_RT, MAP_TOUCH, RT_MAP_TOUCH, MAP_PHONE, RT_MAP_PHONE, ...NOT_GATE],
  },
  {
    // Stand-in for a low-end phone: the landscape phone with the CPU slowed down 6 times (tests/e2e/fixtures.ts).
    name: 'phone-landscape-slow',
    testIgnore: [PLAY, RT_PLAY_WIDE, PLAY_NARROW, PLAY_COMPACT, RT_CONTROLLER, RT_SAVES, RT_PLAY, RT_MAP_PLAY, RT_SCREENS, RT_SOUND, RT_PLAY_COMPACT, RT_ROTATE, CLOSING, RT_CLOSING, FONTS, RT_FONTS, ROTATE_SCREENS, MAP, RT_MAP, MAP_TURN, RT_MAP_TURN, MAP_MARKS, MAP_RT, MAP_TOUCH, RT_MAP_TOUCH, MAP_PHONE, RT_MAP_PHONE, MAP_ROTATE, MAP_HEAVY, RT_MAP_HEAVY, FIXTURE_WALK, RT_FIXTURE_WALK],
    use: {
      ...common,
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
      cpuThrottle: 6,
    },
    metadata: { rotateScreen: false },
  },
  {
    // The full paints at medium quality and the long observations: one at a time, in one project (serial in the spec).
    name: 'map-heavy',
    testMatch: [MAP_HEAVY, RT_MAP_HEAVY],
    use: { ...common, viewport: { width: 1440, height: 900 } },
    metadata: { rotateScreen: false },
  },
];

/** Workers: TEVAH_E2E_WORKERS wins; CI has 4 cores and software rendering, so two; locally half the cores. */
function workerCount(): number {
  const wanted = Number(process.env['TEVAH_E2E_WORKERS']);
  if (Number.isInteger(wanted) && wanted > 0) return wanted;
  return process.env['CI'] ? 2 : Math.max(1, Math.floor(availableParallelism() / 2));
}

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // Never allow a left-over `.only`, on a laptop as in CI: the local gate must match CI.
  forbidOnly: true,
  retries: 0,
  workers: workerCount(),
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : [['list']],
  // Specs that open the 3D map set their own, longer limit (a software renderer paints slowly); a limit is not a check.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // The deployed build is the default; specs that need ?lang=xx switch to the pseudo-language build.
  use: { baseURL: deployedUrl },
  projects,
  // Never reuse a server that is already running: it may serve an old build. If a port is taken, Playwright
  // stops with "already used"; set TEVAH_PORT_BASE to run beside another server (docs/development.md).
  webServer: [
    {
      command: `npm run preview -- --port ${port}`,
      url: deployedUrl,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run build:e2e && npm run preview:e2e -- --port ${portBase() + PORT_OFFSETS.pseudo}`,
      url: pseudoUrl,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
