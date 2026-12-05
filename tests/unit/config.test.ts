import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config.ts';
import vitest from '../../vitest.config.ts';

const read = (path: string) => readFileSync(path, 'utf8');

describe('the local gate matches CI (step 1b, point 6)', () => {
  it('forbids a left-over .only in Playwright and in Vitest, everywhere', () => {
    expect(playwright.forbidOnly).toBe(true);
    expect(vitest.test?.allowOnly).toBe(false);
  });

  it('never reuses a server that is already running', () => {
    const servers = [playwright.webServer].flat();
    expect(servers.length).toBeGreaterThan(0);
    for (const server of servers) expect(server?.reuseExistingServer, server?.command).toBe(false);
  });

  it('serves the deployed build and the pseudo-language build on different ports', () => {
    const urls = [playwright.webServer].flat().map((server) => server?.url);
    expect(new Set(urls).size).toBe(2);
    expect(playwright.use?.baseURL).toBe(urls[0]);
  });
});

describe('browser test projects (step 1b, point 5)', () => {
  const projects = playwright.projects ?? [];
  const named = (name: string) => projects.find((project) => project.name === name);

  it('has the three viewports, the upright phone, the throttled phone, and the devices that are not phones', () => {
    expect(projects.map((p) => p.name)).toEqual(
      expect.arrayContaining(['desktop', 'tablet', 'phone-landscape', 'phone-portrait', 'phone-landscape-slow', 'tablet-portrait', 'desktop-narrow', 'tablet-slide-over']),
    );
    expect(named('tablet-portrait')?.use?.viewport).toEqual({ width: 820, height: 1180 });
    expect(named('tablet-portrait')?.use?.hasTouch).toBe(true);
    expect(named('desktop-narrow')?.use?.viewport).toEqual({ width: 500, height: 800 });
    expect(named('desktop-narrow')?.use?.hasTouch).toBeFalsy();
  });

  it('expects the rotate screen on the upright phone only', () => {
    for (const project of projects) {
      expect(project.metadata?.['rotateScreen'], project.name).toBe(project.name === 'phone-portrait');
    }
  });
});

describe('style.css (step 1b, point 5)', () => {
  const css = read('src/app/style.css');

  it('shows the rotate screen only for a touch device without hover, with a small screen, held upright', () => {
    const query = /@media\s*([^{]*)\{\s*\.title-screen/.exec(css)?.[1] ?? '';
    for (const part of ['orientation: portrait', 'pointer: coarse', 'hover: none', 'max-device-width: 599px']) {
      expect(query, part).toContain(part);
    }
    expect(query).not.toMatch(/(^|[^-])max-width/);
  });

  it('turns off automatic text enlargement', () => {
    expect(css).toMatch(/-webkit-text-size-adjust:\s*100%/);
    expect(css).toMatch(/[^-]text-size-adjust:\s*100%/);
  });

  it('keeps the outer padding clear of the safe areas on all four sides', () => {
    for (const side of ['top', 'right', 'bottom', 'left']) expect(css).toContain(`env(safe-area-inset-${side})`);
  });
});

describe('CI (step 1b, point 9)', () => {
  const ci = read('.github/workflows/ci.yml');

  it('never cancels a run on main, only an older one on a pull request', () => {
    expect(ci).toMatch(/cancel-in-progress:\s*\$\{\{\s*github\.event_name == 'pull_request'\s*\}\}/);
    expect(ci).not.toMatch(/^\s{2}cancel-in-progress:\s*true/m);
  });

  it('runs the same gate as the laptop', () => {
    expect(ci).toContain('run: npm run gate');
  });
});

describe('package scripts and the gate', () => {
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

  it('runs every check in the one gate command', () => {
    const gate = pkg.scripts['gate'] ?? '';
    for (const part of ['npm run lint', 'npm run typecheck', 'npm run strings', 'content:sync -- --check', 'npm run test:unit', 'npm run campaign -- --quick', 'npm run build', 'npm run assets', 'npm run test:e2e']) {
      expect(gate, part).toContain(part);
    }
  });
});
