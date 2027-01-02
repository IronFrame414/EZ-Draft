// EZD-007f section 3 and Step 13 (vault/plans/EZD-007f.md; Q-0045 (a)): the repo's first Playwright runner.
// testDir e2e; workers 4 (Q-0114); grep from the gate's EZD_TEST_GREP only when set (Q-0006; scripts/gate.mjs);
// baseURL 127.0.0.1 to match supabase/config.toml site_url (F7); one desktop project at the 04 desktop
// frame, 1600 x 1000. At load it reads the local stack's four `local.mjs env` values and EZD_TEST_DB_URL
// (DB_URL of `supabase status -o json`) into process.env, so the specs' harness and the web server use the
// same values. It never stores a gate hash (F6): the secret is the one `pnpm db:up` stored.
// EZD-016d Step 2 (vault/plans/EZD-016d.md): the four device projects of DEVICE_PROJECTS, each with a grep that
// repeats the gate scope (Q-0006); absolute paths so the root re-export works from either folder (PS V5);
// web server env with the secret key and test DB URL blanked (PS V4) and the stub outbox (EZD-008a); no
// extraHTTPHeaders, so the gate secret never reaches the browser (Q-0087).
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { DEVICE_PROJECTS, PERF_SPECS, projectGrep } from './test-harness/e2e/devices';
import { applyE2ePart, parseE2ePart } from './test-harness/e2e/e2e-part';
import { installNetGuard } from './test-harness/net-guard/net-guard.mjs';
import { stackReadError } from '../scripts/e2e/lane-database.mjs';

const NAMES = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_API_GATE_SECRET',
] as const;

// Repo root: the nearest folder upward from the working directory holding pnpm-workspace.yaml. Not
// import.meta.url: Playwright loads this file as CommonJS (app/package.json has no "type": "module").
function findRepoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

const repo = findRepoRoot();

const envRun = spawnSync(process.execPath, [path.join(repo, 'scripts', 'db', 'local.mjs'), 'env'], {
  cwd: repo,
  encoding: 'utf8',
});
// EZD-2047 AC-1: the error names the command, its exit code or "timed out", and the first lines of its stderr, so the
// check log shows whether the stack was stopped or only slow to answer; scripts/check.mjs retries on its first words.
if (envRun.status !== 0) {
  throw new Error(stackReadError('scripts/db/local.mjs env', envRun));
}
const values = JSON.parse(envRun.stdout.trim()) as Record<string, string>;

// EZD-172: the build lane's web port (3000 + 10 x lane; lane 0 = 3000), from `local.mjs lane`.
const laneRun = spawnSync(
  process.execPath,
  [path.join(repo, 'scripts', 'db', 'local.mjs'), 'lane'],
  {
    cwd: repo,
    encoding: 'utf8',
  },
);
if (laneRun.status !== 0) {
  throw new Error((laneRun.stderr ?? '').trim() || 'local.mjs lane failed');
}
const web = (JSON.parse(laneRun.stdout.trim()) as { web: number }).web;
const serverEnv: Record<string, string> = {};
for (const name of NAMES) {
  process.env[name] = values[name];
  serverEnv[name] = values[name];
}

const status = spawnSync(
  path.join(repo, 'node_modules', '.bin', 'supabase'),
  ['status', '-o', 'json'],
  {
    cwd: repo,
    encoding: 'utf8',
  },
);
if (status.status !== 0) {
  throw new Error(stackReadError('supabase status -o json', status));
}
const dbUrl = (JSON.parse(status.stdout.trim()) as Record<string, string>).DB_URL;
if (!dbUrl) throw new Error('supabase status -o json has no DB_URL');
process.env.EZD_TEST_DB_URL = dbUrl;

const app = path.join(repo, 'app');
const outbox = path.join(app, '.e2e', 'email-outbox');
process.env.EMAIL_STUB_DIR = outbox;
// EZD-024 Re-validation V8: the Sentry stub folder the web server writes and specs read.
const sentryOutbox = path.join(app, '.e2e', 'sentry-outbox');
process.env.SENTRY_STUB_DIR = sentryOutbox;

// EZD-021 Step 2 and V4: the AI stub folder and the app server's guard log, set at load like the outboxes, and
// the guard in the runner's own processes (spec code). The server gets the preload through NODE_OPTIONS as a
// file URL; no import.meta (this file is loaded as CommonJS).
const aiStub = path.join(app, '.e2e', 'ai-stub');
process.env.AI_STUB_DIR = aiStub;
const guardLog = path.join(app, '.e2e', 'net-guard.log');
process.env.EZD_NET_GUARD_LOG = guardLog;
const preloadUrl = pathToFileURL(path.join(app, 'test-harness', 'net-guard', 'preload.mjs')).href;
// EZD-2189: the server read hold folder (test-harness/e2e/server-read-hold.mjs): specs write holds, the server's
// preload waits on them.
const readHoldDir = path.join(app, '.e2e', 'server-read-hold');
process.env.EZD_SERVER_READ_HOLD_DIR = readHoldDir;
const readHoldPreloadUrl = pathToFileURL(
  path.join(app, 'test-harness', 'e2e', 'server-read-hold-preload.mjs'),
).href;
installNetGuard();

// 2026-12-30: on macOS every frame a trace films in WebKit (the iPad and phone projects) leaves a graphics buffer in the
// kernel until the Mac restarts; enough browser-test runs filled the kernel's compressed-page limit and the build Mac
// panicked (12-24, 12-27, 12-29). WebKit traces keep their page snapshots and drop the filmed frames; the failure
// screenshot (`screenshot` below) stays. Chromium does not do this and keeps the whole trace.
const traceFor = (use: (typeof DEVICE_PROJECTS)[number]['use']) =>
  use.defaultBrowserType === 'webkit'
    ? { ...use, trace: { mode: 'retain-on-failure' as const, screenshots: false } }
    : use;
// EZD-1993: a GitHub CI job runs one part of the browser tests (EZD_E2E_PART); unset runs them all.
const part = applyE2ePart(parseE2ePart(process.env.EZD_E2E_PART), [
  ...DEVICE_PROJECTS.map(({ name, use }) => ({
    name,
    use: traceFor(use),
    grep: projectGrep(name, process.env.EZD_TEST_GREP),
    testIgnore: PERF_SPECS,
  })),
  // EZD-207c D-Isolate: the perf specs run alone, after every device project.
  {
    name: 'perf',
    use: DEVICE_PROJECTS.find((p) => p.name === 'desktop')!.use,
    grep: projectGrep('desktop', process.env.EZD_TEST_GREP),
    testMatch: PERF_SPECS,
    workers: 1,
    dependencies: DEVICE_PROJECTS.map((p) => p.name),
  },
]);

export default defineConfig({
  testDir: path.join(app, 'e2e'),
  outputDir: path.join(app, 'test-results'),
  // EZD-1996: screenshot baselines (toHaveScreenshot) live under e2e/__screenshots__, named by device and platform.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}-{platform}{ext}',
  globalSetup: path.join(app, 'test-harness', 'e2e', 'global-setup.ts'),
  globalTeardown: path.join(app, 'test-harness', 'e2e', 'global-teardown.ts'),
  workers: 4,
  timeout: 60000,
  retries: 0,
  grep: process.env.EZD_TEST_GREP ? new RegExp(process.env.EZD_TEST_GREP) : undefined,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.join(app, 'playwright-report') }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${web}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: part.projects,
  ...(part.shard ? { shard: part.shard } : {}),
  webServer: {
    // EZD-380: idle connections stay open for an hour, longer than any run (CI job cap 45 min), so the server never closes one that route.fetch or the browser is about to reuse (Node's 6 s close reset W1 with ECONNRESET).
    command: `pnpm start -p ${web} -H 127.0.0.1 --keepAliveTimeout 3600000`,
    url: `http://127.0.0.1:${web}/api/health`,
    cwd: app,
    reuseExistingServer: !process.env.CI,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: serverEnv.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: serverEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      SUPABASE_API_GATE_SECRET: serverEnv.SUPABASE_API_GATE_SECRET,
      SUPABASE_SECRET_KEY: serverEnv.SUPABASE_SECRET_KEY,
      EZD_TEST_DB_URL: '',
      TURNSTILE_SITE_KEY: '',
      EMAIL_TRANSPORT: 'stub',
      EMAIL_FROM: 'EZ Draft Test <test@example.test>',
      EMAIL_STUB_DIR: outbox,
      SENTRY_TRANSPORT: 'stub',
      SENTRY_STUB_DIR: sentryOutbox,
      ALERT_EMAIL_TO: 'owner@example.test',
      // EZD-021 Step 2: AI stub mode, the guard preload and the settings that keep harmless calls quiet.
      AI_MODE: 'stub',
      // EZD-5601 step 1: the test-only key set (version 1, 32 zero bytes).
      AI_KEY_ENCRYPTION_KEYS: '1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      AI_STUB_DIR: aiStub,
      // EZD-3149 (app/src/server/renders/ai-switch.ts): the AI render specs run with AI client renders on.
      AI_CLIENT_RENDERS: 'on',
      // EZD-1711: billing on with the Stripe stub (no network) and the fixtures' test webhook secret
      // (app/src/server/billing/fixtures/stripe-events.ts TEST_WEBHOOK_SECRET). A company with no billing
      // account, every other spec's, is never limited.
      STRIPE_MODE: 'stub',
      STRIPE_WEBHOOK_SECRET: 'whsec_ezd1711_test_secret',
      EZD_NET_GUARD_LOG: guardLog,
      EZD_SERVER_READ_HOLD_DIR: readHoldDir,
      NODE_OPTIONS: `--import ${preloadUrl} --import ${readHoldPreloadUrl}`,
      NEXT_TELEMETRY_DISABLED: '1',
      npm_config_update_notifier: 'false',
    },
  },
});
