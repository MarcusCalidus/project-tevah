import { defineConfig } from '@playwright/test';
import type { Project } from '@playwright/test';

/** Viewports of CONTRIBUTING section 6, plus a portrait phone for the rotate screen. */
const common = { browserName: 'chromium' as const, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light' as const };

const projects: Project[] = [
  { name: 'desktop', use: { ...common, viewport: { width: 1440, height: 900 } }, metadata: { portrait: false } },
  { name: 'tablet', use: { ...common, viewport: { width: 1180, height: 820 }, hasTouch: true }, metadata: { portrait: false } },
  {
    name: 'phone-landscape',
    use: { ...common, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    metadata: { portrait: false },
  },
  {
    name: 'phone-portrait',
    use: { ...common, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    metadata: { portrait: true },
    // The title screen is hidden on a portrait phone; rotate, pseudo and layout specs still run.
    testIgnore: /title\.spec/,
  },
  {
    // Stand-in for a low-end phone: the landscape phone with the CPU slowed down 6 times (tests/e2e/fixtures.ts).
    name: 'phone-landscape-slow',
    use: {
      ...common,
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
      cpuThrottle: 6,
    },
    metadata: { portrait: false },
  },
];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : [['list']],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://127.0.0.1:4173' },
  projects,
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env['CI'],
    timeout: 60_000,
  },
});
