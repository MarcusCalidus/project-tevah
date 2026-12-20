import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config.ts';

/**
 * CI runs the gate in parts: one job for everything but the browser tests, several for the browser tests, and a job named `gate`
 * that is red unless all of them passed. This guard pins the whole workflow: `expectedWorkflow()` below holds every job, every
 * step (its `uses` with the version and `with`, or its exact `run` text, in order), the triggers, permissions, concurrency,
 * `needs`, `if`, `strategy` and time limits, and `problems()` reports any difference at all. A change to the workflow is
 * therefore always a deliberate change to this file, which a reviewer sees. What is not typed here but derived: the gate's
 * commands come from the `gate` script of package.json (a check added to the gate fails this test until CI has it), and the
 * shares of the browser matrix must together hold every project of playwright.config.ts exactly once.
 * The test cases at the end each carry one way round a weaker guard, and each must be found.
 */
const read = (path: string): string => readFileSync(path, 'utf8');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  [key: string]: unknown;
}
interface Job {
  steps: Step[];
  strategy?: { matrix?: { include?: { name: string; projects: string }[] } };
  [key: string]: unknown;
}
interface Workflow {
  jobs: Record<string, Job>;
  [key: string]: unknown;
}

/** The commands of `npm run gate`, in order. */
const gateParts = (pkg.scripts['gate'] ?? '').split(' && ').map((part) => part.trim());
const browserPart = 'npm run test:e2e';
const beforeBrowser = gateParts.slice(0, gateParts.indexOf(browserPart));
const buildAndCheck = beforeBrowser.slice(beforeBrowser.indexOf('npm run clean'));

const SHARES = [
  { name: 'desktop', projects: '--project=desktop' },
  { name: 'tablet', projects: '--project=tablet' },
  { name: 'phone-landscape', projects: '--project=phone-landscape' },
  { name: 'upright', projects: '--project=tablet-portrait --project=tablet-slide-over' },
  { name: 'narrow-and-slow', projects: '--project=desktop-narrow --project=phone-portrait --project=phone-landscape-slow --project=map-heavy' },
];

const checksumScript = (file: string): string => `set -euo pipefail
shopt -s inherit_errexit
mkdir -p sum
sum_of() {
  local files
  files=$(cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum) || return 1
  [ -n "$files" ] || return 1
  printf '%s\\n' "$files" | sha256sum | cut -d' ' -f1
}
dist=$(sum_of dist)
dist_e2e=$(sum_of dist-e2e)
[ -n "$dist" ] && [ -n "$dist_e2e" ]
printf 'dist %s\\ndist-e2e %s\\n' "$dist" "$dist_e2e" > sum/${file}.txt
`;
const gateOne = `echo "checks: $CHECKS, browser: $BROWSER"
if [ "$CHECKS" = "success" ] && [ "$BROWSER" = "success" ]; then exit 0; fi
echo "A part of the gate did not pass."
exit 1
`;
const gateThree = (count: number): string => `count=$(ls sums | wc -l | tr -d ' ')
cat sums/*
if [ "$count" != "${count}" ]; then echo "Expected ${count} checksum files, found $count."; exit 1; fi
for f in sums/*; do
  if ! grep -Eq '^dist [0-9a-f]{64}$' "$f" || ! grep -Eq '^dist-e2e [0-9a-f]{64}$' "$f" || [ "$(wc -l < "$f" | tr -d ' ')" != "2" ]; then echo "$f is not two checksums."; exit 1; fi
done
if [ "$(cat sums/* | sort -u | wc -l | tr -d ' ')" != "2" ]; then echo "The builds differ between jobs."; exit 1; fi
`;

const setup: Record<string, Json>[] = [{ uses: 'actions/checkout@v4' }, { uses: 'actions/setup-node@v4', with: { 'node-version': 26, cache: 'npm' } }, { run: 'npm ci' }, { run: 'npx playwright install --with-deps chromium' }];
const keep = (name: string): Record<string, Json> => ({ name: 'Keep the checksums for the gate job', uses: 'actions/upload-artifact@v4', with: { name, path: 'sum/', overwrite: true } });

/** The whole workflow as it must be. */
function expectedWorkflow(): Json {
  return {
    name: 'CI',
    on: { pull_request: null, push: { branches: ['main'] } },
    permissions: { contents: 'read' },
    concurrency: { group: 'ci-${{ github.ref }}', 'cancel-in-progress': "${{ github.event_name == 'pull_request' }}" },
    jobs: {
      checks: {
        name: 'checks',
        'runs-on': 'ubuntu-latest',
        'timeout-minutes': 45,
        steps: [
          ...setup,
          ...beforeBrowser.map((run) => ({ run })),
          { name: 'Checksum of both builds', run: checksumScript('checks') },
          keep('dist-sum-checks'),
          { name: 'Package dist/ for GitHub Pages', if: "github.event_name == 'push' && github.ref == 'refs/heads/main'", uses: 'actions/upload-pages-artifact@v3', with: { path: 'dist' } },
          { name: 'Keep the site for the itch.io package', uses: 'actions/upload-artifact@v4', with: { name: 'dist-site', path: 'dist', 'if-no-files-found': 'error', 'retention-days': 1, overwrite: true } },
        ],
      },
      browser: {
        name: 'browser (${{ matrix.name }})',
        'runs-on': 'ubuntu-latest',
        'timeout-minutes': 180,
        strategy: { 'fail-fast': false, matrix: { include: SHARES } },
        steps: [
          ...setup,
          ...buildAndCheck.map((run) => ({ run })),
          { name: 'Checksum of both builds', run: checksumScript('${{ matrix.name }}') },
          keep('dist-sum-${{ matrix.name }}'),
          { run: `${browserPart} -- \${{ matrix.projects }}` },
          {
            name: 'Upload the Playwright report',
            if: 'failure()',
            uses: 'actions/upload-artifact@v4',
            with: { name: 'playwright-report-${{ matrix.name }}', path: 'playwright-report/\ntest-results/\n', 'if-no-files-found': 'ignore', 'retention-days': 14, overwrite: true },
          },
        ],
      },
      gate: {
        name: 'gate',
        needs: ['checks', 'browser'],
        if: '${{ always() }}',
        'runs-on': 'ubuntu-latest',
        'timeout-minutes': 5,
        steps: [
          { name: 'Every part passed', env: { CHECKS: '${{ needs.checks.result }}', BROWSER: '${{ needs.browser.result }}' }, run: gateOne },
          { name: 'Fetch the checksums of the builds', uses: 'actions/download-artifact@v4', with: { pattern: 'dist-sum-*', path: 'sums', 'merge-multiple': true } },
          { name: 'Every job built the same files', run: gateThree(SHARES.length + 1) },
        ],
      },
      deploy: {
        needs: 'gate',
        if: "github.event_name == 'push' && github.ref == 'refs/heads/main'",
        'runs-on': 'ubuntu-latest',
        'timeout-minutes': 15,
        permissions: { pages: 'write', 'id-token': 'write' },
        environment: { name: 'github-pages', url: '${{ steps.deployment.outputs.page_url }}' },
        concurrency: { group: 'pages', 'cancel-in-progress': false },
        steps: [{ id: 'deployment', uses: 'actions/deploy-pages@v4' }],
      },
      itch: {
        needs: 'gate',
        if: "github.event_name == 'push' && github.ref == 'refs/heads/main'",
        'runs-on': 'ubuntu-latest',
        'timeout-minutes': 10,
        steps: [
          { uses: 'actions/checkout@v4' },
          { uses: 'actions/setup-node@v4', with: { 'node-version': 26 } },
          { name: 'Fetch the site that was checked', uses: 'actions/download-artifact@v4', with: { name: 'dist-site', path: 'dist' } },
          { run: 'npm run package:itch' },
          { name: 'Keep the ZIP for itch.io', uses: 'actions/upload-artifact@v4', with: { name: 'itch-${{ github.sha }}', path: 'out/itch/*.zip', 'if-no-files-found': 'error', 'retention-days': 90 } },
        ],
      },
    },
  };
}

/** Every path at which `actual` differs from `expected`, as text. */
function differences(expected: Json | undefined, actual: unknown, path = ''): string[] {
  if (expected === undefined || actual === undefined) return expected === actual ? [] : [`${path || 'workflow'}: ${expected === undefined ? 'is not expected' : 'is missing'}`];
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual)) return [`${path}: a list where there is none, or none where there is one`];
    const out = expected.length === actual.length ? [] : [`${path}: ${actual.length} entries, expected ${expected.length}`];
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) out.push(...differences(expected[i], actual[i], `${path}[${i}]`));
    return out;
  }
  if (typeof expected === 'object' && expected !== null) {
    if (typeof actual !== 'object' || actual === null) return [`${path}: not an object`];
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].flatMap((key) => differences((expected as Record<string, Json>)[key], (actual as Record<string, unknown>)[key], path ? `${path}.${key}` : key));
  }
  return expected === actual ? [] : [`${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`];
}

/** Everything that is wrong with a workflow, as text. Empty for the real one. */
export function problems(workflow: Workflow, projectNames: string[]): string[] {
  const out = differences(expectedWorkflow(), workflow);
  const shares = workflow.jobs['browser']?.strategy?.matrix?.include ?? [];
  const got = shares.flatMap((share) => (share.projects ?? '').split(/\s+/).filter(Boolean)).map((token) => token.slice('--project='.length)).sort();
  if (JSON.stringify(got) !== JSON.stringify([...projectNames].sort())) out.push('the shares do not run every project of playwright.config.ts exactly once');
  return out;
}

const load = (): Workflow => parse(read('.github/workflows/ci.yml')) as Workflow;
const clone = (workflow: Workflow): Workflow => structuredClone(workflow);
const projectNames = (playwright.projects ?? []).map((project) => project.name ?? '');
const lines = (job: Job): string[] => job.steps.flatMap((step) => (step.run ?? '').split('\n').map((line) => line.trim()).filter(Boolean));
const npmLines = (job: Job): string[] => lines(job).filter((line) => line.startsWith('npm run '));

describe('CI runs the whole gate, in parts', () => {
  it('has the local gate end with the browser tests, after the build and the asset check', () => {
    expect(gateParts.at(-1)).toBe(browserPart);
    expect(beforeBrowser.length).toBeGreaterThan(5);
    expect(buildAndCheck).toEqual(['npm run clean', 'npm run build', 'npm run build:e2e', 'npm run assets']);
  });

  it('is exactly the pinned workflow, and its shares hold every project once', () => {
    expect(problems(load(), projectNames)).toEqual([]);
  });

  it('has every npm script that CI runs in package.json, and the gate\'s commands in checks', () => {
    const jobs = load().jobs;
    for (const job of Object.values(jobs)) for (const line of npmLines(job)) expect(pkg.scripts[/^npm run ([\w:-]+)/.exec(line)?.[1] ?? ''], line).toBeDefined();
    expect(npmLines(jobs['checks'] as Job)).toEqual(beforeBrowser);
  });
});

describe('every way round the guard is found', () => {
  const jobs = (workflow: Workflow) => workflow.jobs as Record<string, Job>;
  const found = (change: (workflow: Workflow) => void, text: RegExp = /./): void => {
    const copy = clone(load());
    change(copy);
    const out = problems(copy, projectNames);
    expect(out.length).toBeGreaterThan(0);
    expect(out.join('\n')).toMatch(text);
  };
  const stepOf = (workflow: Workflow, job: string, run: string): Step => jobs(workflow)[job]?.steps.find((step) => step.run?.startsWith(run)) as Step;

  it('continue-on-error, an if, a step timeout or a working directory on a step, or continue-on-error on a job', () => {
    found((w) => { stepOf(w, 'browser', 'npm run test:e2e')['continue-on-error'] = true; }, /continue-on-error/);
    found((w) => { (jobs(w)['browser'] as Job)['continue-on-error'] = true; }, /continue-on-error/);
    found((w) => { stepOf(w, 'browser', 'npm run test:e2e').if = 'false'; }, /\.if/);
    found((w) => { (jobs(w)['browser'] as Job)['if'] = "github.event_name == 'push'"; }, /browser\.if/);
    found((w) => { (jobs(w)['checks'] as Job)['if'] = 'false'; }, /checks\.if/);
    found((w) => { stepOf(w, 'checks', 'npm run lint')['timeout-minutes'] = 1; }, /timeout-minutes/);
    found((w) => { stepOf(w, 'checks', 'npm run lint')['working-directory'] = 'tools'; }, /working-directory/);
    found((w) => { stepOf(w, 'checks', 'npm run lint').shell = 'true {0}'; }, /shell/);
  });

  it('a script that ignores the exit code of a command, or sets the environment for later steps', () => {
    found((w) => { const step = stepOf(w, 'checks', 'npm run lint'); step.run = `set +e\n${step.run}\nexit 0`; }, /run/);
    found((w) => { const step = stepOf(w, 'browser', 'npm run test:e2e'); step.run = `set +e\n${step.run}\nexit 0`; }, /run/);
    found((w) => { jobs(w)['browser']?.steps.splice(2, 0, { run: 'echo TEVAH_E2E_WORKERS=1 >> $GITHUB_ENV' }); }, /entries|run/);
    found((w) => { stepOf(w, 'browser', 'npm run test:e2e').env = { CI: '' }; }, /env/);
    found((w) => { stepOf(w, 'browser', 'npm run test:e2e').env = { TEVAH_E2E_WORKERS: '1' }; }, /env/);
    found((w) => { (jobs(w)['browser'] as Job)['env'] = { CI: '' }; }, /env/);
    found((w) => { w['env'] = { CI: '' }; }, /env/);
    found((w) => { w['defaults'] = { run: { shell: 'true {0}' } }; }, /defaults/);
    found((w) => { (jobs(w)['browser'] as Job)['defaults'] = { run: { shell: 'true {0}' } }; }, /defaults/);
  });

  it('an extra step or action, a changed checkout, and another Node', () => {
    found((w) => { jobs(w)['browser']?.steps.push({ uses: 'actions/cache@v4', with: { path: 'x', key: 'y' } }); }, /entries/);
    found((w) => { jobs(w)['checks']?.steps.push({ uses: 'actions/cache@v4' }); }, /entries/);
    found((w) => { (jobs(w)['checks']?.steps[0] as Step).with = { ref: 'main' }; }, /with/);
    found((w) => { (jobs(w)['checks']?.steps[1]?.with as Record<string, unknown>)['node-version'] = 22; }, /node-version/);
    found((w) => { (jobs(w)['checks']?.steps[1] as Step).uses = 'actions/setup-node@v3'; }, /uses/);
  });

  it('a matrix exclude, another axis, an extra field, or a dropped, doubled or changed share', () => {
    const matrix = (w: Workflow) => jobs(w)['browser']?.strategy?.matrix as Record<string, unknown> & { include: { name: string; projects: string }[] };
    found((w) => { matrix(w)['exclude'] = [{ name: 'desktop' }]; }, /exclude/);
    found((w) => { matrix(w)['os'] = ['ubuntu-latest']; }, /os/);
    found((w) => { (matrix(w).include[0] as Record<string, unknown>)['grep'] = 'x'; }, /grep/);
    found((w) => { (matrix(w).include[0] as { projects: string }).projects += ' --grep=x'; }, /projects/);
    found((w) => { matrix(w).include.pop(); }, /entries|exactly once/);
    found((w) => { matrix(w).include.push({ ...(matrix(w).include[0] as { name: string; projects: string }), name: 'again' }); }, /entries|exactly once/);
    found((w) => { (jobs(w)['browser']?.strategy as Record<string, unknown>)['fail-fast'] = true; }, /fail-fast/);
    found((w) => { (jobs(w)['browser']?.strategy as Record<string, unknown>)['max-parallel'] = 1; }, /max-parallel/);
  });

  it('a gate that is not always run, or whose scripts or inputs are changed', () => {
    found((w) => { (jobs(w)['gate'] as Job)['if'] = '${{ !always() }}'; }, /gate\.if/);
    found((w) => { (jobs(w)['gate'] as Job)['if'] = 'always()'; }, /gate\.if/);
    found((w) => { delete (jobs(w)['gate'] as Job)['if']; }, /gate\.if/);
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).run = 'echo exit 1; exit 0\n'; }, /run/);
    found((w) => { const step = jobs(w)['gate']?.steps[0] as Step; step.run = (step.run ?? '').replace('"$BROWSER" = "success"', '"$BROWSER" != "x"'); }, /run/);
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).env = { CHECKS: '${{ needs.checks.result }}', BROWSER: 'success' }; }, /BROWSER/);
    found((w) => { (jobs(w)['gate']?.steps[2] as Step).run = 'exit 0\n'; }, /run/);
    found((w) => { (jobs(w)['gate'] as Job)['needs'] = ['checks']; }, /needs/);
    found((w) => { (jobs(w)['gate']?.steps[0] as Step).if = 'success()'; }, /\.if/);
    found((w) => { (jobs(w)['gate'] as Job)['name'] = 'gate-ci'; }, /name/);
  });

  it('the commands of the gate missing, changed or reordered in checks or in the browser jobs', () => {
    found((w) => { const steps = jobs(w)['checks']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npm run strings'), 1); }, /entries|run/);
    found((w) => { const steps = jobs(w)['browser']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npm run assets'), 1); }, /entries|run/);
    found((w) => { const steps = jobs(w)['checks']?.steps ?? []; steps.splice(steps.findIndex((step) => step.run === 'npx playwright install --with-deps chromium'), 1); }, /entries|run/);
    found((w) => { const step = stepOf(w, 'checks', 'npm run test:unit'); step.run = 'npm run test:unit -- --passWithNoTests'; }, /run/);
    found((w) => { const steps = jobs(w)['checks']?.steps ?? []; const at = steps.findIndex((step) => step.run === 'npm run lint'); [steps[at], steps[at + 1]] = [steps[at + 1] as Step, steps[at] as Step]; }, /run/);
  });

  it('checksum steps that print a constant, an empty list, or an upload that cannot be replaced', () => {
    found((w) => { stepOf(w, 'checks', 'set -euo')['run'] = 'mkdir -p sum\necho "dist 0" > sum/checks.txt\necho "dist-e2e 0" >> sum/checks.txt\n'; }, /run/);
    found((w) => { (stepOf(w, 'browser', 'set -euo').run as string) = 'echo constant'; }, /run/);
    found((w) => { const step = jobs(w)['browser']?.steps.find((s) => s.name === 'Keep the checksums for the gate job') as Step; delete (step.with as Record<string, unknown>)['overwrite']; }, /overwrite/);
    found((w) => { const steps = jobs(w)['browser']?.steps ?? []; steps.splice(steps.findIndex((step) => step.name === 'Keep the checksums for the gate job'), 1); }, /entries|name/);
  });

  it('new triggers, wider permissions, a deploy that waits for something else or can be cancelled, a lost time limit', () => {
    found((w) => { (w['on'] as Record<string, unknown>)['schedule'] = [{ cron: '0 0 * * *' }]; }, /schedule/);
    found((w) => { (w['on'] as Record<string, unknown>)['workflow_dispatch'] = null; }, /workflow_dispatch/);
    found((w) => { ((w['on'] as Record<string, Record<string, string[]>>)['push'] as Record<string, string[]>)['branches'] = ['main', 'dev']; }, /branches/);
    found((w) => { (w['permissions'] as Record<string, string>)['contents'] = 'write'; }, /permissions/);
    found((w) => { (w['permissions'] as Record<string, string>)['pull-requests'] = 'write'; }, /permissions/);
    found((w) => { (jobs(w)['deploy'] as Job)['needs'] = ['checks']; }, /needs/);
    found((w) => { (jobs(w)['deploy'] as Job)['concurrency'] = { group: 'pages', 'cancel-in-progress': true }; }, /cancel-in-progress/);
    found((w) => { (jobs(w)['deploy'] as Job)['if'] = 'true'; }, /deploy\.if/);
    found((w) => { (jobs(w)['itch'] as Job)['needs'] = ['checks']; }, /itch\.needs/);
    found((w) => { (jobs(w)['itch'] as Job)['needs'] = ['gate', 'deploy']; }, /itch\.needs/);
    found((w) => { (jobs(w)['deploy'] as Job)['needs'] = ['gate', 'itch']; }, /deploy\.needs/);
    found((w) => { (jobs(w)['itch'] as Job)['if'] = 'true'; }, /itch\.if/);
    found((w) => { delete (jobs(w)['itch'] as Job)['if']; }, /itch\.if/);
    found((w) => { (jobs(w)['itch'] as Job)['if'] = "github.event_name == 'push'"; }, /itch\.if/);
    found((w) => { (jobs(w)['itch'] as Job)['continue-on-error'] = true; }, /continue-on-error/);
    found((w) => { (jobs(w)['itch']?.steps[3] as Step).run = 'npm run package:itch -- --site dist-e2e'; }, /run/);
    found((w) => { jobs(w)['itch']?.steps.splice(2, 0, { run: 'npm run clean && npm run build' }); }, /entries|run/);
    found((w) => { (jobs(w)['itch']?.steps[2]?.with as Record<string, unknown>)['name'] = 'github-pages'; }, /name/);
    found((w) => { (jobs(w)['itch']?.steps[4]?.with as Record<string, unknown>)['retention-days'] = 1; }, /retention-days/);
    found((w) => { jobs(w)['itch']?.steps.push({ run: 'butler push out/itch user/game:html5' }); }, /entries/);
    found((w) => { const steps = jobs(w)['checks']?.steps ?? []; steps.splice(steps.findIndex((step) => step.name === 'Keep the site for the itch.io package'), 1); }, /entries|name/);
    found((w) => { delete (jobs(w)['browser'] as Job)['timeout-minutes']; }, /timeout-minutes/);
    found((w) => { w['concurrency'] = { group: 'x', 'cancel-in-progress': true } as never; }, /concurrency/);
  });
});
