// EZD-1104b · worker unit tests (as packages/geometry/vitest.config.ts): Node, the gate's scope grep, 4 workers.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    testNamePattern: process.env.EZD_TEST_GREP ? new RegExp(process.env.EZD_TEST_GREP) : undefined,
    maxWorkers: 4,
  },
});
