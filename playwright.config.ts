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
// every test that runs in a project asserts something there (no test ends early because it does not apply). Step 32c removed the turn
// page's specs: each spec of the game in real time keeps the projects its turn-based twin had (tests/unit/e2e-projects.test.ts).
const MAP_RT = spec('map-rt'); // the eight and the Nephilim fed by the game in real time with `?rtmap=1` (step 25b): where the map is shown
const RT_MAP_TURN = spec('map-turn'); // the view turned (Q and E, the right button, two fingers, `?yaw=`), the compass, a tap at two yaws: where the map is shown
const RT_FIXTURE_WALK = spec('pseudo-walk'); // every fixture in the pseudo-language: every project but phone-landscape-slow
const RT_CONTROLLER = spec('controller'); // the controller of the game in real time (step 28): one project, `desktop`; it tests no layout
const RT_SAVES = spec('saves'); // the saved games of the published versions on the real save slot (step 32c): one project, `desktop`; it tests no layout
const RT_PLAY_WIDE = spec('play-wide'); // step 32b: what the turn page's play.spec.ts asked of the play screen, asked of the game in real time: the gate's three sizes
const RT_PLAY = spec('play'); // the play screen of the game in real time (step 29a): the three sizes of the gate, an upright tablet and the two narrow windows
const RT_PLAY_COMPACT = spec('play-compact'); // the same screen in a wide window of 600 to 739 px high: one project, `desktop`, which opens its own window
const RT_ROTATE = spec('rotate'); // the upright phone only: the request to turn it hides every screen
const RT_SCREENS = spec('screens'); // the other screens of the game in real time (step 29c): where play runs, and (step 32c) on the slow phone, where the turn page's screens.spec.ts ran
const RT_SOUND = spec('sound'); // the sound of the game in real time (step 30): wherever the turn page's sound.spec.ts ran (step 32c), all but the upright phone (a phone fetches no recording)
const RT_MAP_PLAY = spec('map-play'); // the map joined to the play screen of the game in real time (step 29b): where play runs
const RT_INTERFACE = [spec('design'), spec('title')]; // the design screen and (step 32c) the title: not on the upright phone (rotate asserts the screens hidden there)
const RT_CLOSING = spec('closing'); // the finished ark behind the closing: every project that shows the map and the screens
const RT_MAP = spec('map'); // camera, mouse, keys, stillness: the gate's three sizes
const RT_FONTS = spec('fonts'); // the two typefaces: no change of face in view, and where each kind of text takes which face
const RT_MAP_TOUCH = spec('map-touch'); // two fingers: touch screens only
const RT_MAP_PHONE = spec('map-phone'); // the landscape phone's opening zoom
const RT_MAP_HEAVY = spec('map-heavy'); // the full paints and long observations: in the project map-heavy only
const RT_MAP_SMOKE = spec('map-smoke'); // the map on the slow phone only
const RT_MUSIC = spec('music'); // the album's recordings on the real files (step 34): the gate's three sizes; every other spec blocks them (fixtures.ts)
const RT_MUSIC_LOOP = spec('music-loop'); // the title's theme going round on its recording, one whole round of the real clock: in the project map-heavy only
const NOT_GATE = [RT_MAP_HEAVY, RT_MAP_SMOKE, RT_MUSIC_LOOP];
// The extra layout projects (no map suite) keep the layout, title, play screen, screens, sound, closing, fonts and fixture walk specs.
const layoutOnly = { testIgnore: [RT_PLAY_WIDE, RT_CONTROLLER, RT_SAVES, RT_PLAY_COMPACT, RT_ROTATE, RT_MAP, RT_MAP_TURN, MAP_RT, RT_MAP_TOUCH, RT_MAP_PHONE, RT_MAP_HEAVY, RT_MAP_SMOKE, RT_MUSIC, RT_MUSIC_LOOP] };

const projects: Project[] = [
  { name: 'desktop', testIgnore: [RT_ROTATE, RT_MAP_TOUCH, RT_MAP_PHONE, ...NOT_GATE], use: { ...common, viewport: { width: 1440, height: 900 } }, metadata: { rotateScreen: false } },
  { name: 'tablet', testIgnore: [RT_CONTROLLER, RT_SAVES, RT_PLAY_COMPACT, RT_ROTATE, RT_MAP_PHONE, ...NOT_GATE], use: { ...common, viewport: { width: 1180, height: 820 }, hasTouch: true }, metadata: { rotateScreen: false } },
  {
    name: 'phone-landscape',
    testIgnore: [RT_CONTROLLER, RT_SAVES, RT_PLAY_COMPACT, RT_ROTATE, ...NOT_GATE],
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
    // Every screen is hidden on a portrait phone; the rotate, pseudo-language and layout specs still run.
    testIgnore: [RT_PLAY_WIDE, RT_CONTROLLER, RT_SAVES, RT_PLAY, RT_MAP_PLAY, RT_SCREENS, RT_SOUND, RT_MUSIC, RT_PLAY_COMPACT, RT_CLOSING, RT_FONTS, ...RT_INTERFACE, RT_MAP, RT_MAP_TURN, MAP_RT, RT_MAP_TOUCH, RT_MAP_PHONE, ...NOT_GATE],
  },
  {
    // Stand-in for a low-end phone: the landscape phone with the CPU slowed down 6 times (tests/e2e/fixtures.ts).
    name: 'phone-landscape-slow',
    testIgnore: [RT_PLAY_WIDE, RT_CONTROLLER, RT_SAVES, RT_PLAY, RT_MAP_PLAY, RT_PLAY_COMPACT, RT_ROTATE, RT_CLOSING, RT_FONTS, RT_MAP, RT_MAP_TURN, MAP_RT, RT_MAP_TOUCH, RT_MAP_PHONE, RT_MAP_HEAVY, RT_FIXTURE_WALK, RT_MUSIC, RT_MUSIC_LOOP],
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
    testMatch: [RT_MAP_HEAVY, RT_MUSIC_LOOP],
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
