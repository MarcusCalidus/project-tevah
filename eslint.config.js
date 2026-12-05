import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import canvasText from './tools/eslint-rules/canvas-text.ts';
import layers from './tools/eslint-rules/layers.ts';
import network from './tools/eslint-rules/network.ts';
import sim from './tools/eslint-rules/sim.ts';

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
].map((name) => ({
  name,
  message: 'src/sim is deterministic: no clock, timer, DOM or I/O (CONTRIBUTING section 5).',
}));

export default tseslint.config(
  { ignores: ['dist/**', 'dist-e2e/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'docs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { tevah: { rules: { layers, 'no-canvas-text': canvasText, 'no-network': network, sim } } },
    rules: {
      'tevah/layers': ['error', { root: import.meta.dirname }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: [`src/**/*.${code}`],
    rules: {
      'tevah/no-network': 'error',
      'tevah/no-canvas-text': 'error',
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
