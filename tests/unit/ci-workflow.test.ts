import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config.ts';

/**
 * CI runs the gate in parts: one job for everything but the browser tests, several for the browser tests, and a job named `gate`
 * that is red unless all of them passed. This guard keeps the parts equal to the whole: nothing the local `npm run gate` runs can
 * be missing from CI, no browser project is dropped or run twice, and `gate` waits for every job and checks each result itself
 * (a skipped job counts as success for `needs`).
 */
const read = (path: string): string => readFileSync(path, 'utf8');
const workflow = parse(read('.github/workflows/ci.yml')) as Workflow;
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  'timeout-minutes'?: number;
  steps?: Step[];
  strategy?: { 'fail-fast'?: boolean; matrix: { include: { name: string; projects: string }[] } };
  concurrency?: { group: string; 'cancel-in-progress': boolean };
}
interface Workflow {
  jobs: Record<string, Job>;
  concurrency: { group: string; 'cancel-in-progress': string };
}

const jobs = workflow.jobs;
const lines = (job: Job): string[] => (job.steps ?? []).flatMap((step) => (step.run ?? '').split('\n').map((line) => line.trim()).filter(Boolean));
const npmLines = (job: Job): string[] => lines(job).filter((line) => line.startsWith('npm run '));
const needs = (job: Job): string[] => [job.needs ?? []].flat();

/** The commands of `npm run gate`, in order. */
const gateParts = (pkg.scripts['gate'] ?? '').split(' && ').map((part) => part.trim());
const browserPart = 'npm run test:e2e';
const beforeBrowser = gateParts.slice(0, gateParts.indexOf(browserPart));

describe('CI runs the whole gate, in parts', () => {
  it('has the local gate end with the browser tests, after the build and the asset check', () => {
    expect(gateParts.at(-1)).toBe(browserPart);
    expect(beforeBrowser.length).toBeGreaterThan(5);
  });

  it('has one job that runs every command of the gate before the browser tests, in the gate\'s order, and nothing else of npm', () => {
    const checks = jobs['checks'];
    expect(checks).toBeDefined();
    expect(npmLines(checks as Job)).toEqual(beforeBrowser);
  });

  it('has the browser jobs build and check what they test, as the gate does, then run only the browser tests', () => {
    const browser = jobs['browser'] as Job;
    const buildAndCheck = beforeBrowser.slice(beforeBrowser.indexOf('npm run clean'));
    const run = npmLines(browser);
    expect(run.slice(0, -1)).toEqual(buildAndCheck);
    expect(run.at(-1)).toBe(`${browserPart} -- \${{ matrix.projects }}`);
    expect(buildAndCheck).toEqual(['npm run clean', 'npm run build', 'npm run build:e2e', 'npm run assets']);
  });

  it('has every npm script that CI runs in package.json', () => {
    for (const job of Object.values(jobs)) {
      for (const line of npmLines(job)) {
        const name = /^npm run ([\w:-]+)/.exec(line)?.[1] ?? '';
        expect(pkg.scripts[name], line).toBeDefined();
      }
    }
  });
});

describe('the browser shards', () => {
  const browser = jobs['browser'] as Job;
  const shards = browser.strategy?.matrix.include ?? [];
  const named = (shard: { projects: string }): string[] => shard.projects.split(/\s+/).filter(Boolean);

  it('give every shard a name and projects, and only --project arguments', () => {
    expect(shards.length).toBeGreaterThan(1);
    for (const shard of shards) {
      expect(shard.name).toMatch(/^[a-z0-9-]+$/);
      const tokens = named(shard);
      expect(tokens.length, shard.name).toBeGreaterThan(0);
      for (const token of tokens) expect(token, shard.name).toMatch(/^--project=[a-z-]+$/);
    }
    expect(new Set(shards.map((shard) => shard.name)).size).toBe(shards.length);
  });

  it('run every project of playwright.config.ts exactly once, so every spec runs in every project it belongs to, once', () => {
    const wanted = (playwright.projects ?? []).map((project) => project.name ?? '').sort();
    const got = shards.flatMap(named).map((token) => token.slice('--project='.length)).sort();
    expect(got).toEqual(wanted);
    expect(new Set(got).size).toBe(got.length);
  });

  it('keeps every shard in the matrix, so that one that fails or is cancelled fails the job and its siblings still report', () => {
    expect(browser.strategy?.['fail-fast']).toBe(false);
  });

  it('uploads the Playwright report of every shard when it fails, under its own name', () => {
    const upload = (browser.steps ?? []).find((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(upload?.if).toBe('failure()');
    expect(String(upload?.with?.['name'])).toContain('${{ matrix.name }}');
    expect(String(upload?.with?.['path'])).toContain('playwright-report/');
    expect(String(upload?.with?.['path'])).toContain('test-results/');
  });
});

describe('the job named gate', () => {
  const gate = jobs['gate'] as Job;
  const others = Object.keys(jobs).filter((key) => key !== 'gate' && key !== 'deploy');

  it('exists under that name, because the repository requires a check called gate', () => {
    expect(gate).toBeDefined();
    expect(gate.name).toBe('gate');
  });

  it('needs every job but itself and the deploy', () => {
    expect(others.length).toBeGreaterThan(1);
    expect(needs(gate).sort()).toEqual([...others].sort());
  });

  it('runs even when a part failed, and checks every result for "success" itself (a skipped job counts as success for needs)', () => {
    expect(gate.if).toMatch(/always\(\)/);
    const script = lines(gate).join('\n');
    const env = Object.assign({}, ...(gate.steps ?? []).map((step) => step.env ?? {})) as Record<string, string>;
    for (const job of others) {
      expect(Object.values(env), job).toContain(`\${{ needs.${job}.result }}`);
    }
    for (const name of Object.keys(env)) expect(script, name).toMatch(new RegExp(`"\\$${name}" = "success"|"\\$\\{${name}\\}" = "success"`));
    expect(script).toContain('exit 1');
  });

  it('is what the deploy waits for, and the deploy runs only for a push to main and never cancels a running deploy', () => {
    const deploy = jobs['deploy'] as Job;
    expect(needs(deploy)).toEqual(['gate']);
    expect(deploy.if).toContain("github.event_name == 'push'");
    expect(deploy.if).toContain("github.ref == 'refs/heads/main'");
    expect(deploy.concurrency?.group).toBe('pages');
    expect(deploy.concurrency?.['cancel-in-progress']).toBe(false);
  });

  it('packages the site from the job that built and checked it', () => {
    const packaging = (jobs['checks']?.steps ?? []).find((step) => step.uses?.startsWith('actions/upload-pages-artifact@'));
    expect(packaging?.if).toContain("github.ref == 'refs/heads/main'");
    expect(packaging?.with?.['path']).toBe('dist');
  });
});

describe('time limits', () => {
  it('has a limit on every job, against a hung run', () => {
    for (const [key, job] of Object.entries(jobs)) expect(job['timeout-minutes'], key).toBeGreaterThan(0);
  });
});
