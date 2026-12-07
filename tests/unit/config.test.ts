import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config.ts';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { PORT_OFFSETS, defaultPortBase, portBase } from '../../tools/lib/ports.ts';
import { deployedUrl, pseudoUrl } from '../e2e/ports.ts';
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

describe('other checkouts inside this one (step 1c)', () => {
  it('are not linted: a git worktree under .claude/worktrees has its own gate', async () => {
    const { ESLint } = await import('eslint');
    const eslint = new ESLint({ cwd: process.cwd() });
    expect(await eslint.isPathIgnored(`${process.cwd()}/.claude/worktrees/agent-x/src/art/sheet.ts`)).toBe(true);
    // ...but nothing else under .claude is skipped
    expect(await eslint.isPathIgnored(`${process.cwd()}/.claude/agents/probe.ts`)).toBe(false);
    expect(await eslint.isPathIgnored(`${process.cwd()}/src/art/sheet.ts`)).toBe(false);
  });
});

describe('ports (step 1c, point 10)', () => {
  it('gives the deployed build, the pseudo-language build and the checkpoint test three different ports', () => {
    const base = portBase({}, '/a');
    const ports = Object.values(PORT_OFFSETS).map((offset) => base + offset);
    expect(new Set(ports).size).toBe(ports.length);
    expect(deployedUrl).toBe(`http://127.0.0.1:${portBase() + PORT_OFFSETS.deployed}`);
    expect(pseudoUrl).toBe(`http://127.0.0.1:${portBase() + PORT_OFFSETS.pseudo}`);
    const urls = [playwright.webServer].flat().map((server) => server?.url);
    expect(urls).toEqual([deployedUrl, pseudoUrl]);
    expect([playwright.webServer].flat().map((server) => server?.command)[1]).toContain(`--port ${portBase() + PORT_OFFSETS.pseudo}`);
  });

  it('takes the base from TEVAH_PORT_BASE, or from the path of the checkout', () => {
    expect(portBase({ TEVAH_PORT_BASE: '5500' }, '/a')).toBe(5500);
    expect(portBase({ TEVAH_E2E_PORT: '5600' }, '/a')).toBe(5600);
    expect(portBase({ TEVAH_PORT_BASE: '5500', TEVAH_E2E_PORT: '5600' }, '/a')).toBe(5500);
    expect(portBase({}, '/a')).toBe(defaultPortBase('/a'));
    expect(() => portBase({ TEVAH_PORT_BASE: 'x' }, '/a')).toThrow();
    expect(() => portBase({ TEVAH_PORT_BASE: '80' }, '/a')).toThrow();
  });

  it('never starts at 5000 or 7000, which macOS uses', () => {
    for (let i = 0; i < 20_000; i++) expect([5000, 7000]).not.toContain(defaultPortBase(`/work/checkout-${i}`));
  });

  it('stops with a message that names TEVAH_PORT_BASE when a port is in use', async () => {
    const server = createServer();
    const taken = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)));
    try {
      const busy = spawnSync(process.execPath, ['tools/lib/port-free.ts', String(taken)], { encoding: 'utf8' });
      expect(busy.status).toBe(1);
      expect(busy.stderr).toContain('TEVAH_PORT_BASE');
      expect(busy.stderr).toContain(String(taken));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    expect(spawnSync(process.execPath, ['tools/lib/port-free.ts', String(taken)], { encoding: 'utf8' }).status).toBe(0);
  });

  it('gives two worktrees different default ports, in a range that holds the three servers', () => {
    const bases = ['/work/noahs-ark', '/work/noahs-ark/.claude/worktrees/agent-a1', '/work/noahs-ark/.claude/worktrees/agent-b2', '/work/noahs-ark/.claude/worktrees/agent-c3'].map((path) => defaultPortBase(path));
    expect(new Set(bases).size).toBe(bases.length);
    for (const base of bases) {
      expect(base).toBeGreaterThanOrEqual(4200);
      expect(base + 9).toBeLessThanOrEqual(9199);
    }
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

  it('does not cancel a run on main that is running, only an older run on a pull request', () => {
    expect(ci).toMatch(/cancel-in-progress:\s*\$\{\{\s*github\.event_name == 'pull_request'\s*\}\}/);
    expect(ci).not.toMatch(/^\s{2}cancel-in-progress:\s*true/m);
  });

  it('says in its comment that a pending run on main can still be replaced by a newer one', () => {
    expect(ci).toMatch(/pending/i);
    expect(ci).not.toMatch(/never cancelled/i);
  });

  it('runs the same gate as the laptop, in parts: tests/unit/ci-workflow.test.ts holds the parts equal to `npm run gate`', () => {
    // CI used to run `npm run gate` in one job; the browser tests are now split over several jobs (docs/development.md, "How CI runs the gate").
    expect(ci).toContain('npm run test:e2e -- ');
    expect(ci).toMatch(/^ {4}name: gate$/m);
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

  it('removes the build outputs, then builds both, before the asset check looks at them', () => {
    const gate = pkg.scripts['gate'] ?? '';
    const at = (part: string) => gate.indexOf(part);
    expect(at('npm run clean')).toBeGreaterThan(-1);
    expect(at('npm run clean')).toBeLessThan(at('npm run build &&'));
    expect(at('npm run build &&')).toBeLessThan(at('npm run build:e2e'));
    expect(at('npm run build:e2e')).toBeLessThan(at('npm run assets'));
    expect(at('npm run assets')).toBeLessThan(at('npm run test:e2e'));
    expect(pkg.scripts['clean']).toContain('dist-e2e');
  });
});
