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

// Which spec runs where (docs/development.md has the table). A spec a project does not name is ignored there.
const MAP = /map\.spec/;
const MAP_HEAVY = /map-heavy\.spec/;
const MAP_SMOKE = /map-smoke\.spec/;
const FIXTURE_WALK = /pseudo\.spec/;
const onlyGate = { testIgnore: [MAP_HEAVY, MAP_SMOKE] };
// The extra layout projects keep the layout, rotate, title and pseudo-language specs; no map suite, no fixture walk.
const layoutOnly = { testIgnore: [MAP, MAP_HEAVY, MAP_SMOKE, FIXTURE_WALK] };

const projects: Project[] = [
  { name: 'desktop', ...onlyGate, use: { ...common, viewport: { width: 1440, height: 900 } }, metadata: { rotateScreen: false } },
  { name: 'tablet', ...onlyGate, use: { ...common, viewport: { width: 1180, height: 820 }, hasTouch: true }, metadata: { rotateScreen: false } },
  {
    name: 'phone-landscape',
    ...onlyGate,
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
    testIgnore: [/title\.spec/, MAP_HEAVY, MAP_SMOKE],
  },
  {
    // Stand-in for a low-end phone: the landscape phone with the CPU slowed down 6 times (tests/e2e/fixtures.ts).
    name: 'phone-landscape-slow',
    testIgnore: [MAP, MAP_HEAVY, FIXTURE_WALK],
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
    testMatch: MAP_HEAVY,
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
