import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import canvasText from './tools/eslint-rules/canvas-text.ts';
import importMetaEnv from './tools/eslint-rules/env.ts';
import layers from './tools/eslint-rules/layers.ts';
import network from './tools/eslint-rules/network.ts';
import sim from './tools/eslint-rules/sim.ts';
import skips from './tools/eslint-rules/skips.ts';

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
  { ignores: ['.claude/**', 'dist/**', 'dist-e2e/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'docs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      tevah: {
        rules: { layers, 'no-canvas-text': canvasText, 'no-network': network, 'no-skipped-tests': skips, 'no-import-meta-env': importMetaEnv, sim },
      },
    },
    rules: {
      'tevah/layers': ['error', { root: import.meta.dirname }],
      // No request to a remote host from anywhere: the game, a tool or a test. `src/` is stricter, see below.
      'tevah/no-network': ['error', { scope: 'tooling' }],
      'tevah/no-skipped-tests': ['error', { root: import.meta.dirname }],
      'tevah/no-import-meta-env': ['error', { root: import.meta.dirname, allowed: 'src/i18n/index.ts' }],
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
    },
  },
  {
    // The content index lists the links to wol.jw.org that the player may open (CONTRIBUTING section 1).
    files: [`src/content/**/*.${code}`],
    rules: { 'tevah/no-network': ['error', { scope: 'src', allowLinks: true }] },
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
);
