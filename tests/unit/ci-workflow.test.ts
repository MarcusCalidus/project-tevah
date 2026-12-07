import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config.ts';

/**
 * CI runs the gate in parts: one job for everything but the browser tests, several for the browser tests, and a job named `gate`
 * that is red unless all of them passed. This guard keeps the parts equal to the whole: nothing the local `npm run gate` runs can
 * be missing from CI, no browser project is dropped or run twice, nothing can be made optional (`continue-on-error`, `if`,
 * `exclude`, an `env` that changes how the tests run), and `gate` needs every job, runs always and reads every result itself.
 * `problems()` returns what is wrong with a workflow; the tests below run it on the real file (nothing wrong) and on copies
 * that each carry one way round the guard (each must be found).
 */
const read = (path: string): string => readFileSync(path, 'utf8');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  'continue-on-error'?: unknown;
  'working-directory'?: string;
  shell?: string;
}
interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  'timeout-minutes'?: number;
  'continue-on-error'?: unknown;
  'runs-on'?: string;
  env?: Record<string, string>;
  defaults?: unknown;
  steps?: Step[];
  strategy?: { 'fail-fast'?: boolean; matrix?: { include?: { name: string; projects: string }[]; [key: string]: unknown }; [key: string]: unknown };
  concurrency?: { group: string; 'cancel-in-progress': boolean };
}
interface Workflow {
  env?: unknown;
  defaults?: unknown;
  jobs: Record<string, Job>;
}

const load = (): Workflow => parse(read('.github/workflows/ci.yml')) as Workflow;
const clone = (workflow: Workflow): Workflow => structuredClone(workflow);

const lines = (job: Job): string[] => (job.steps ?? []).flatMap((step) => (step.run ?? '').split('\n').map((line) => line.trim()).filter(Boolean));
const npmLines = (job: Job): string[] => lines(job).filter((line) => line.startsWith('npm run '));
const needs = (job: Job): string[] => [job.needs ?? []].flat();

/** The commands of `npm run gate`, in order. */
const gateParts = (pkg.scripts['gate'] ?? '').split(' && ').map((part) => part.trim());
const browserPart = 'npm run test:e2e';
const beforeBrowser = gateParts.slice(0, gateParts.indexOf(browserPart));
const INSTALL = 'npx playwright install --with-deps chromium';
/** Commands that must have the browser installed (the unit test of the checkpoint script launches Chromium). */
const NEEDS_BROWSER = ['npm run test:unit', browserPart];
/** What may not be set on a step that runs a command: it would change how the gate's commands run. */
const FORBIDDEN_ENV = ['CI', 'TEVAH_E2E_WORKERS', 'TEVAH_PORT_BASE', 'PLAYWRIGHT_JSON_OUTPUT_NAME', 'PWTEST_SKIP_TEST_OUTPUT', 'NODE_OPTIONS'];

const gateStepOne = `echo "checks: $CHECKS, browser: $BROWSER"
if [ "$CHECKS" = "success" ] && [ "$BROWSER" = "success" ]; then exit 0; fi
echo "A part of the gate did not pass."
exit 1
`;
const gateStepThree = (count: number): string => `count=$(ls sums | wc -l | tr -d ' ')
cat sums/*
if [ "$count" != "${count}" ]; then echo "Expected ${count} checksum files, found $count."; exit 1; fi
if [ "$(cat sums/* | sort -u | wc -l | tr -d ' ')" != "2" ]; then echo "The builds differ between jobs."; exit 1; fi
`;

const runsCommand = (step: Step): boolean => /\bnpm\b|\bnpx\b|\bnode\b/.test(step.run ?? '');

/** Everything that is wrong with a workflow, as text. Empty for the real one. */
export function problems(workflow: Workflow, projectNames: string[]): string[] {
  const out: string[] = [];
  const jobs = workflow.jobs;
  const checks = jobs['checks'];
  const browser = jobs['browser'];
  const gate = jobs['gate'];
  const deploy = jobs['deploy'];
  if (workflow.env !== undefined || workflow.defaults !== undefined) out.push('the workflow sets env or defaults for every job');
  for (const [key, job] of Object.entries(jobs)) {
    if (job['continue-on-error'] !== undefined) out.push(`${key}: continue-on-error on the job`);
    if (job.env !== undefined) out.push(`${key}: env on the job`);
    if (job.defaults !== undefined) out.push(`${key}: defaults on the job`);
    if (job['runs-on'] !== 'ubuntu-latest') out.push(`${key}: runs-on is not ubuntu-latest`);
    if (!((job['timeout-minutes'] ?? 0) > 0)) out.push(`${key}: no time limit`);
    for (const step of job.steps ?? []) {
      if (step['continue-on-error'] !== undefined) out.push(`${key}: continue-on-error on a step (${step.name ?? step.run ?? step.uses})`);
      if (runsCommand(step)) {
        if (step.if !== undefined) out.push(`${key}: an if on a step that runs a command (${step.run})`);
        if (step['working-directory'] !== undefined || step.shell !== undefined) out.push(`${key}: working-directory or shell on a command step`);
        for (const name of Object.keys(step.env ?? {})) if (key !== 'gate' || FORBIDDEN_ENV.includes(name)) out.push(`${key}: env ${name} on a command step`);
      }
    }
  }
  if (!checks || !browser || !gate || !deploy) return [...out, 'a job of checks, browser, gate and deploy is missing'];

  // checks and browser run unconditionally
  if (checks.if !== undefined) out.push('an if on the checks job');
  if (browser.if !== undefined) out.push('an if on the browser job');

  // the commands of the gate
  if (JSON.stringify(npmLines(checks)) !== JSON.stringify(beforeBrowser)) out.push('checks does not run the gate\'s commands before the browser tests, in order');
  const buildAndCheck = beforeBrowser.slice(beforeBrowser.indexOf('npm run clean'));
  const browserLines = npmLines(browser);
  if (JSON.stringify(browserLines.slice(0, -1)) !== JSON.stringify(buildAndCheck)) out.push('the browser jobs do not build and check as the gate does');
  if (browserLines.at(-1) !== `${browserPart} -- \${{ matrix.projects }}`) out.push('the browser jobs do not end with the browser tests of their share');

  // the browser installed and the packages, before the commands that need them
  for (const [key, job] of [['checks', checks], ['browser', browser]] as const) {
    const steps = job.steps ?? [];
    const first = (predicate: (step: Step) => boolean): number => steps.findIndex(predicate);
    const install = first((step) => step.run?.trim() === INSTALL);
    const ci = first((step) => step.run?.trim() === 'npm ci');
    for (const command of NEEDS_BROWSER) {
      const at = first((step) => (step.run ?? '').split('\n').some((line) => line.trim().startsWith(command)));
      if (at < 0) continue;
      if (install < 0 || install > at) out.push(`${key}: ${command} runs without Playwright's browser installed before it (${INSTALL})`);
      if (ci < 0 || ci > at) out.push(`${key}: ${command} runs without npm ci before it`);
    }
    const node = steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    if (node?.with?.['node-version'] !== 26 || node?.with?.['cache'] !== 'npm') out.push(`${key}: Node 26 with the npm cache, as main has it, is not set up`);
  }

  // the matrix is exactly the listed shares, and they are all the projects, once
  const strategy = browser.strategy;
  if (strategy?.['fail-fast'] !== false) out.push('the browser matrix does not set fail-fast: false');
  if (Object.keys(strategy ?? {}).some((key) => !['fail-fast', 'matrix'].includes(key))) out.push('the browser strategy has more than fail-fast and matrix');
  const matrix = strategy?.matrix ?? {};
  if (Object.keys(matrix).some((key) => key !== 'include')) out.push('the matrix has more than include (exclude, or another axis)');
  const shares = matrix.include ?? [];
  for (const share of shares) {
    if (Object.keys(share).sort().join() !== 'name,projects') out.push(`share ${share.name}: more than name and projects`);
    if (!/^[a-z0-9-]+$/.test(share.name ?? '')) out.push(`share ${share.name}: a bad name`);
    const tokens = (share.projects ?? '').split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.some((token) => !/^--project=[a-z-]+$/.test(token))) out.push(`share ${share.name}: arguments other than --project=`);
  }
  if (new Set(shares.map((share) => share.name)).size !== shares.length) out.push('two shares have one name');
  const got = shares.flatMap((share) => (share.projects ?? '').split(/\s+/).filter(Boolean)).map((token) => token.slice('--project='.length)).sort();
  if (JSON.stringify(got) !== JSON.stringify([...projectNames].sort())) out.push('the shares do not run every project of playwright.config.ts exactly once');

  // the report of every share
  const upload = (browser.steps ?? []).find((step) => step.name === 'Upload the Playwright report');
  if (upload?.uses?.startsWith('actions/upload-artifact@') !== true || upload.if !== 'failure()' || !String(upload.with?.['name']).includes('${{ matrix.name }}')) out.push('a failing share does not upload its Playwright report under its own name');

  // gate
  if (gate.name !== 'gate') out.push('the job is not named gate');
  if (JSON.stringify(needs(gate).sort()) !== JSON.stringify(['browser', 'checks'])) out.push('gate does not need exactly checks and browser');
  if (JSON.stringify(Object.keys(jobs).filter((key) => key !== 'gate' && key !== 'deploy').sort()) !== JSON.stringify(needs(gate).sort())) out.push('a job other than the deploy is not needed by gate');
  if (gate.if !== '${{ always() }}') out.push('gate.if is not exactly ${{ always() }}');
  const gateSteps = gate.steps ?? [];
  const one = gateSteps[0];
  if (one?.run !== gateStepOne) out.push('the script of the first gate step is not the pinned one');
  if (JSON.stringify(one?.env) !== JSON.stringify({ CHECKS: '${{ needs.checks.result }}', BROWSER: '${{ needs.browser.result }}' })) out.push('the first gate step reads other results than checks and browser');
  if (gateSteps.length !== 3 || gateSteps[1]?.uses?.startsWith('actions/download-artifact@') !== true || gateSteps[1].with?.['pattern'] !== 'dist-sum-*') out.push('gate does not fetch the checksums');
  if (gateSteps[2]?.run !== gateStepThree(shares.length + 1)) out.push('the script that compares the checksums is not the pinned one');
  for (const step of gateSteps) if (step.if !== undefined) out.push('an if on a gate step');

  // every job writes its checksums for gate
  for (const [key, job, name] of [['checks', checks, 'dist-sum-checks'], ['browser', browser, 'dist-sum-${{ matrix.name }}']] as const) {
    if (!(job.steps ?? []).some((step) => step.uses?.startsWith('actions/upload-artifact@') && step.with?.['name'] === name && step.if === undefined)) out.push(`${key}: does not keep its checksums as ${name}`);
  }

  // deploy and the site
  if (JSON.stringify(needs(deploy)) !== JSON.stringify(['gate'])) out.push('the deploy does not wait for gate alone');
  if (!deploy.if?.includes("github.event_name == 'push'") || !deploy.if.includes("github.ref == 'refs/heads/main'")) out.push('the deploy is not limited to a push to main');
  if (deploy.concurrency?.group !== 'pages' || deploy.concurrency['cancel-in-progress'] !== false) out.push('a running deploy can be cancelled');
  const packaging = (checks.steps ?? []).find((step) => step.uses?.startsWith('actions/upload-pages-artifact@'));
  if (!packaging?.if?.includes("github.ref == 'refs/heads/main'") || packaging.with?.['path'] !== 'dist') out.push('the site is not packaged from dist/ of checks on main');
  return out;
}

const projectNames = (playwright.projects ?? []).map((project) => project.name ?? '');

describe('CI runs the whole gate, in parts', () => {
  it('has the local gate end with the browser tests, after the build and the asset check', () => {
    expect(gateParts.at(-1)).toBe(browserPart);
    expect(beforeBrowser.length).toBeGreaterThan(5);
    expect(beforeBrowser.slice(beforeBrowser.indexOf('npm run clean'))).toEqual(['npm run clean', 'npm run build', 'npm run build:e2e', 'npm run assets']);
  });

  it('finds nothing wrong with the workflow', () => {
    expect(problems(load(), projectNames)).toEqual([]);
  });

  it('has every npm script that CI runs in package.json', () => {
    for (const job of Object.values(load().jobs)) {
      for (const line of npmLines(job)) expect(pkg.scripts[/^npm run ([\w:-]+)/.exec(line)?.[1] ?? ''], line).toBeDefined();
    }
  });

  it('puts a gate command in no job that the guard does not read', () => {
    expect(Object.keys(load().jobs).sort()).toEqual(['browser', 'checks', 'deploy', 'gate']);
  });
});

describe('every way round the guard is found', () => {
  const found = (change: (workflow: Workflow) => void, text: RegExp): void => {
    const copy = clone(load());
    change(copy);
    expect(problems(copy, projectNames).join('\n')).toMatch(text);
  };
  const jobs = (workflow: Workflow) => workflow.jobs as Record<string, Job & { steps: Step[] }>;
  const testStep = (workflow: Workflow): Step => jobs(workflow)['browser']?.steps.find((step) => step.run?.startsWith('npm run test:e2e')) as Step;

  it('continue-on-error on a step or on the browser job', () => {
    found((w) => { testStep(w)['continue-on-error'] = true; }, /continue-on-error on a step/);
    found((w) => { (jobs(w)['browser'] as Job)['continue-on-error'] = true; }, /continue-on-error on the job/);
    found((w) => { (jobs(w)['checks'] as Job).steps?.forEach((step) => { if (step.run === 'npm run lint') step['continue-on-error'] = 'true'; }); }, /continue-on-error/);
  });

  it('an if on a step that runs a command, or on the checks or browser job', () => {
    found((w) => { testStep(w).if = 'false'; }, /an if on a step that runs a command/);
    found((w) => { (jobs(w)['browser'] as Job).if = "github.event_name == 'push'"; }, /an if on the browser job/);
    found((w) => { (jobs(w)['checks'] as Job).if = 'false'; }, /an if on the checks job/);
  });

  it('a matrix exclude, a second axis, or an entry that does not name only name and projects', () => {
    found((w) => { (jobs(w)['browser']?.strategy?.matrix as Record<string, unknown>)['exclude'] = [{ name: 'desktop' }]; }, /more than include/);
    found((w) => { (jobs(w)['browser']?.strategy?.matrix as Record<string, unknown>)['os'] = ['ubuntu-latest']; }, /more than include/);
    found((w) => { (jobs(w)['browser']?.strategy?.matrix?.include?.[0] as Record<string, unknown>)['grep'] = 'x'; }, /more than name and projects/);
    found((w) => { const first = jobs(w)['browser']?.strategy?.matrix?.include?.[0]; if (first) first.projects += ' --grep=x'; }, /arguments other than --project=/);
    found((w) => { jobs(w)['browser']?.strategy?.matrix?.include?.pop(); }, /every project .* exactly once/);
    found((w) => { const include = jobs(w)['browser']?.strategy?.matrix?.include; if (include?.[0]) include.push({ ...include[0], name: 'again' }); }, /every project .* exactly once/);
  });

  it('gate.if that only looks like always()', () => {
    found((w) => { (jobs(w)['gate'] as Job).if = '${{ !always() }}'; }, /gate\.if is not exactly/);
    found((w) => { (jobs(w)['gate'] as Job).if = 'always()'; }, /gate\.if is not exactly/);
    found((w) => { delete (jobs(w)['gate'] as { if?: string }).if; }, /gate\.if is not exactly/);
  });

  it('an env that changes how the tests run', () => {
    found((w) => { testStep(w).env = { CI: '' }; }, /env CI on a command step/);
    found((w) => { testStep(w).env = { TEVAH_E2E_WORKERS: '1' }; }, /env TEVAH_E2E_WORKERS/);
    found((w) => { (jobs(w)['browser'] as Job).env = { CI: '' }; }, /env on the job/);
    found((w) => { w.env = { CI: '' }; }, /sets env or defaults/);
    found((w) => { (jobs(w)['browser'] as Job).defaults = { run: { shell: 'true {0}' } }; }, /defaults on the job/);
    found((w) => { testStep(w).shell = 'true {0}'; }, /working-directory or shell/);
  });

  it('a gate script that can exit 0 whatever the results are', () => {
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).run = 'echo exit 1; exit 0\n'; }, /first gate step is not the pinned one/);
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).run = (jobs(w)['gate']?.steps[0]?.run ?? '').replace('"$BROWSER" = "success"', '"$BROWSER" != "x"'); }, /not the pinned one/);
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).env = { CHECKS: '${{ needs.checks.result }}', BROWSER: 'success' }; }, /reads other results/);
    found((w) => { (jobs(w)['gate']?.steps[2] as Step).run = 'exit 0\n'; }, /compares the checksums is not the pinned one/);
    found((w) => { (jobs(w)['gate'] as Job).needs = ['checks']; }, /gate does not need exactly/);
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).if = 'success()'; }, /an if on a gate step/);
  });

  it('the browser not installed before the unit tests or the browser tests, or a step dropped', () => {
    found((w) => { const steps = jobs(w)['checks']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npx playwright install --with-deps chromium'), 1); }, /npm run test:unit runs without Playwright's browser installed/);
    found((w) => { const steps = jobs(w)['browser']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npx playwright install --with-deps chromium'), 1); }, /npm run test:e2e runs without Playwright's browser installed/);
    found((w) => { const steps = jobs(w)['checks']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npm run strings'), 1); }, /does not run the gate's commands/);
    found((w) => { const steps = jobs(w)['browser']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npm run assets'), 1); }, /do not build and check/);
    found((w) => { const node = jobs(w)['checks']?.steps.find((step) => step.uses?.startsWith('actions/setup-node')); if (node?.with) node.with['node-version'] = 22; }, /Node 26 with the npm cache/);
  });

  it('the deploy waiting for something else, or able to cancel a running deploy', () => {
    found((w) => { (jobs(w)['deploy'] as Job).needs = ['checks']; }, /does not wait for gate alone/);
    found((w) => { (jobs(w)['deploy'] as Job).concurrency = { group: 'pages', 'cancel-in-progress': true }; }, /can be cancelled/);
  });

  it('a job without a time limit, or one that forgets to keep its checksums', () => {
    found((w) => { delete (jobs(w)['browser'] as { 'timeout-minutes'?: number })['timeout-minutes']; }, /no time limit/);
    found((w) => { const steps = jobs(w)['browser']?.steps ?? []; steps.splice(steps.findIndex((step) => step.uses?.startsWith('actions/upload-artifact') && step.name?.startsWith('Keep')), 1); }, /does not keep its checksums/);
  });
});
