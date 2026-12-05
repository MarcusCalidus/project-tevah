import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // A left-over `.only` fails the run, on a laptop as in CI.
    allowOnly: false,
    // No test measures time. Whole campaigns are played in some of them, and a busy machine or a slow CI runner
    // must not turn a correct result red: the default of five seconds was too short under load.
    testTimeout: 60_000,
  },
});
