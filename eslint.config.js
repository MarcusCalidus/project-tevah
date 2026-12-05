import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import layers from './tools/eslint-rules/layers.ts';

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
].map((name) => ({
  name,
  message: 'src/sim is deterministic: no clock, timer, DOM or I/O (CONTRIBUTING section 5).',
}));

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'docs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { tevah: { rules: { layers } } },
    rules: {
      'tevah/layers': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['src/sim/**/*.ts'],
    rules: {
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
