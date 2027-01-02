// EZD-001 · app unit-test project (vault/plans/EZD-001.md Step 2, Step 6.2).
// include keeps EZD-016a's Playwright *.spec.ts out. environment node until a component ticket adds a DOM environment.
// testNamePattern reads the gate's scope grep (Q-0006; scripts/gate.mjs); maxWorkers 4 (Q-0019 read as 4 per Q-0114).
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // EZD-010b Step 6: first .tsx test; tsconfig jsx is preserve for Next.js, so Vite needs the automatic runtime.
  oxc: { jsx: { runtime: 'automatic' } },
  // EZD-1932: 'server-only' throws outside the react-server condition; tests run server code directly, so they get
  // the package's own empty module (the condition stays default so React keeps its client build for .tsx tests).
  resolve: {
    alias: [
      {
        find: /^server-only$/,
        replacement: fileURLToPath(new URL('./node_modules/server-only/empty.js', import.meta.url)),
      },
    ],
  },
  test: {
    environment: 'node',
    // EZD-016d Step 4: harness tests (T5, T6, T14) run in the app project.
    include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts'],
    testNamePattern: process.env.EZD_TEST_GREP ? new RegExp(process.env.EZD_TEST_GREP) : undefined,
    maxWorkers: 4,
    // EZD-004b: local Supabase values into process.env; testTimeout for database calls.
    globalSetup: ['test-harness/supabase-env.global-setup.ts'],
    testTimeout: 15000,
    // EZD-021 Step 2: the live-network guard in every test file; a blocked attempt fails the test.
    // EZD-252 Step 9: the error-alert write guard in every test file, after the network guard (order fixed).
    // EZD-2095: the shared job-queue lock for the locked test files that make job rows (locked-files.ts), last.
    setupFiles: [
      'test-harness/net-guard/vitest.setup.ts',
      'test-harness/errors/vitest.setup.ts',
      // EZD-2227: the plan's reference snap index, as lazy/reference provides it in the editor.
      'test-harness/plan/reference-index.setup.ts',
      'test-harness/jobs/vitest.setup.ts',
    ],
    // EZD-008a: tests send through the stub transport, never a live provider (CLAUDE.md rule 6).
    env: {
      EMAIL_TRANSPORT: 'stub',
      EMAIL_FROM: 'EZ Draft Test <test@example.test>',
      // EZD-024 Step 13: Sentry stub transport and the operator alert address (reserved test domain).
      SENTRY_TRANSPORT: 'stub',
      ALERT_EMAIL_TO: 'owner@example.test',
      // EZD-021 Step 3: tests run AI on the stub providers (CLAUDE.md rule 6).
      AI_MODE: 'stub',
      // EZD-5601 step 1: the test-only key set (version 1, 32 zero bytes).
      AI_KEY_ENCRYPTION_KEYS: '1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      // EZD-3149 (app/src/server/renders/ai-switch.ts): the AI render path's tests run with the switch on; the off
      // tests (ai-switch.test.ts and the ezd-3149 tests) turn it off with vi.stubEnv.
      AI_CLIENT_RENDERS: 'on',
    },
  },
});
