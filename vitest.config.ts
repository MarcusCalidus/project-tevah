import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // A left-over `.only` fails the run, on a laptop as in CI.
    allowOnly: false,
  },
});
