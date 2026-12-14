import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import hidden from './tools/eslint-rules/hidden.ts';
import fixtureOnly from './tools/eslint-rules/fixture-only.ts';
import markers from './tools/eslint-rules/markers.ts';
import canvasText from './tools/eslint-rules/canvas-text.ts';
import importMetaEnv from './tools/eslint-rules/env.ts';
import layers from './tools/eslint-rules/layers.ts';
import network from './tools/eslint-rules/network.ts';
import sim from './tools/eslint-rules/sim.ts';
import simRt from './tools/eslint-rules/sim-rt.ts';
import skips from './tools/eslint-rules/skips.ts';
import vacuousTests from './tools/eslint-rules/vacuous-tests.ts';
import asWrittenRule from './tools/eslint-rules/as-written.ts';

const code = '{ts,js,mjs,cjs}';

const simRestrictedGlobals = [
  'Date',
  'performance',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'fetch',
  'process',
  // Reaching a forbidden global through another name or object.
  'globalThis',
  'self',
  'global',
  // Locale, clock-dependent formatting and random numbers.
  'Intl',
  'crypto',
  'queueMicrotask',
  // No clock or machine state under other names, and no GC-dependent behaviour.
  'Temporal',
  'WeakRef',
  'FinalizationRegistry',
].map((name) => ({
  name,
  message: 'src/sim is deterministic: no clock, timer, DOM or I/O (CONTRIBUTING section 5).',
}));

export default tseslint.config(
  { ignores: ['.claude/worktrees/**', 'dist/**', 'dist-e2e/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'docs/**', 'local/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      tevah: {
        rules: { layers, 'no-canvas-text': canvasText, 'no-network': network, 'no-skipped-tests': skips, 'no-vacuous-tests': vacuousTests, 'no-import-meta-env': importMetaEnv, 'no-marker-characters': markers, 'fixture-only': fixtureOnly, hidden, sim, 'sim-rt': simRt, 'as-written': asWrittenRule },
      },
    },
    rules: {
      'tevah/layers': ['error', { root: import.meta.dirname }],
      // No request to a remote host from anywhere: the game, a tool or a test. `src/` is stricter, see below.
      'tevah/no-network': ['error', { scope: 'tooling' }],
      'tevah/no-skipped-tests': ['error', { root: import.meta.dirname }],
      'tevah/no-vacuous-tests': 'error',
      'tevah/no-import-meta-env': ['error', { root: import.meta.dirname, allowed: 'src/i18n/index.ts' }],
      // A text shown as written comes from the generated credits data only: no cast to its types (tools/eslint-rules/as-written.ts).
      'tevah/as-written': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      // A suppression says why, on the same line.
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': 'allow-with-description', 'ts-ignore': 'allow-with-description', 'ts-nocheck': true, 'ts-check': false, minimumDescriptionLength: 10 },
      ],
    },
  },
  {
    files: [`src/**/*.${code}`],
    rules: {
      'tevah/no-network': ['error', { scope: 'src' }],
      'tevah/no-canvas-text': 'error',
      'tevah/no-marker-characters': 'error',
    },
  },
  {
    // The interface, the map, the art and the sound work from the player's view, never from the whole state.
    // The translation layer imports the simulation's id types for its key tables and is held to the same rule.
    files: [`src/{ui,render,art,audio,i18n}/**/*.${code}`],
    rules: { 'tevah/hidden': ['error', { root: import.meta.dirname }] },
  },
  {
    // The generated credits data is the one source of texts shown as written; tests hand the screen data of their own.
    files: ['src/ui/credits/data.ts', 'tests/**/*.ts'],
    rules: { 'tevah/as-written': 'off' },
  },
  {
    // The one file that makes the pseudo-language markers.
    files: ['src/i18n/index.ts'],
    rules: { 'tevah/no-marker-characters': 'off' },
  },
  {
    // Every browser spec takes `test` and `expect` from the fixture, which installs the recorder of late text.
    files: ['tests/e2e/**/*.ts'],
    rules: { 'tevah/fixture-only': 'error' },
  },
  {
    files: ['tests/e2e/fixtures.ts', 'tests/e2e/pseudo-check.ts'],
    rules: { 'tevah/fixture-only': 'off' },
  },
  {
    // The content index lists the links to wol.jw.org that the player may open (CONTRIBUTING section 1).
    files: [`src/content/**/*.${code}`],
    rules: { 'tevah/no-network': ['error', { scope: 'src', allowLinks: true, allowJwLiterals: true }] },
  },
  {
    // Tests of that code, and the rule definitions, name jw.org in their own text.
    files: ['tests/unit/**/*.ts', 'tools/eslint-rules/**/*.ts'],
    rules: { 'tevah/no-network': ['error', { scope: 'tooling', allowJwLiterals: true }] },
  },
  {
    // The TypeScript project, the layer rule and the string check know .ts only. Other extensions would escape them.
    files: ['src/**/*.{mts,cts,tsx,jsx}'],
    rules: {
      'no-restricted-syntax': ['error', { selector: 'Program', message: 'Files under src/ are .ts: other extensions (.mts, .cts, .tsx, .jsx) escape the type check, the layer rule and the string check.' }],
    },
  },
  {
    // The one place that may draw text on the canvas; it takes a text key.
    files: ['src/render/label.ts'],
    rules: { 'tevah/no-canvas-text': 'off' },
  },
  {
    files: [`src/sim/**/*.${code}`],
    rules: {
      'tevah/sim': 'error',
      'no-eval': ['error', { allowIndirect: false }],
      'no-new-func': 'error',
      'no-restricted-globals': ['error', ...simRestrictedGlobals],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Every random draw comes from the campaign seed.' },
        ...['Date', 'setTimeout', 'setInterval', 'setImmediate', 'performance', 'window', 'document'].map((property) => ({
          object: 'globalThis',
          property,
          message: 'src/sim is deterministic: no clock, timer or DOM.',
        })),
      ],
    },
  },
  {
    // The engine in real time: only + − × ÷ and the square root, no Math function whose last digit may differ between machines.
    files: [`src/sim/rt/**/*.${code}`],
    rules: { 'tevah/sim-rt': 'error' },
  },
);
