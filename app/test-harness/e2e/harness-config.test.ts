// EZD-016d T5, T6, T14 (vault/plans/EZD-016d.md section 4). The config and setup are imported dynamically and
// process.env is snapshotted and restored in finally, because the Playwright config overwrites the Vitest gate
// secret with the one `pnpm db:up` stored (PS V3).
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, test, vi } from 'vitest';

type AnyRecord = Record<string, unknown>;

function snapshotEnv(): () => void {
  const saved = { ...process.env };
  return () => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    for (const [k, v] of Object.entries(saved)) process.env[k] = v;
  };
}

const norm = (p: string) => p.replace(/\\/g, '/');

describe('EZD-016d harness config', () => {
  // T5 (AC-EZD-016d-1): Step 1; 04 line 7; S17/S18; Q-0053; Q-0088; Q-0114; 7f; EZD-008a; Step 2.3; Q-0087; PS V4.
  test('EZD-016d done when: the browser runner has desktop, iPad landscape, Surface and phone projects at their sizes @smoke', async () => {
    const restore = snapshotEnv();
    try {
      const grepAtImport = process.env.EZD_TEST_GREP;
      const devicesMod = await import('./devices');
      const config = (await import('../../playwright.config')).default as unknown as AnyRecord;
      const secretAfterImport = process.env.SUPABASE_API_GATE_SECRET;
      const secretKeyAfterImport = process.env.SUPABASE_SECRET_KEY;

      // (a) projects
      const projects = config.projects as AnyRecord[];
      expect(projects.map((p) => p.name)).toEqual([
        'desktop',
        'ipad-landscape',
        'surface',
        'phone',
        'perf',
      ]);
      const useOf = (name: string) => projects.find((p) => p.name === name)!.use as AnyRecord;

      const desktop = useOf('desktop');
      expect(desktop.defaultBrowserType).toBe('chromium');
      expect(desktop.viewport).toEqual({ width: 1600, height: 1000 });
      expect(desktop.deviceScaleFactor).toBe(1);
      expect(desktop.hasTouch).toBe(false);
      expect(desktop.isMobile).toBe(false);

      const ipad = useOf('ipad-landscape');
      expect(ipad.defaultBrowserType).toBe('webkit');
      expect(ipad.viewport).toEqual({ width: 1180, height: 820 });
      expect(ipad.deviceScaleFactor).toBe(2);
      expect(ipad.hasTouch).toBe(true);
      expect(ipad.isMobile).toBe(true);

      const surface = useOf('surface');
      expect(surface.defaultBrowserType).toBe('chromium');
      expect(surface.viewport).toEqual({ width: 1440, height: 960 });
      expect(surface.deviceScaleFactor).toBe(2);
      expect(surface.hasTouch).toBe(true);
      expect(surface.isMobile).toBe(false);
      expect(surface.channel).toBeUndefined();

      const phone = useOf('phone');
      expect(phone.defaultBrowserType).toBe('webkit');
      expect(phone.viewport).toEqual({ width: 390, height: 844 });
      expect(phone.hasTouch).toBe(true);
      expect(phone.isMobile).toBe(true);

      // (b) per-project grep repeats the gate scope
      for (const p of projects) {
        expect(p.grep).toBeInstanceOf(RegExp);
        expect((p.grep as RegExp).source).toBe(
          devicesMod.projectGrep(
            (p.name === 'perf' ? 'desktop' : p.name) as 'desktop',
            grepAtImport,
          ).source,
        );
      }

      // (b2) EZD-207c D-Isolate: the perf project runs the perf specs alone, after the device projects
      const perf = projects.find((p) => p.name === 'perf')!;
      expect(perf.testMatch).toBe(devicesMod.PERF_SPECS);
      expect(perf.workers).toBe(1);
      expect(perf.dependencies).toEqual(['desktop', 'ipad-landscape', 'surface', 'phone']);
      expect(perf.use).toEqual(useOf('desktop'));
      for (const p of projects.filter((q) => q.name !== 'perf')) {
        expect(p.testIgnore, String(p.name)).toBe(devicesMod.PERF_SPECS);
      }

      // (c) runner
      expect(config.workers).toBe(4);
      expect(config.retries).toBe(0);
      expect(config.timeout).toBe(60000);
      const topUse = (config.use ?? {}) as AnyRecord;
      // EZD-172 E1: the web port is the lane's (3000 + 10 x lane; lane 0 = 3000).
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
      const laneMod = (await import(
        /* @vite-ignore */ pathToFileURL(path.join(repoRoot, 'scripts', 'db', 'lane.mjs')).href
      )) as {
        readLane: (env?: NodeJS.ProcessEnv) => number;
        laneAppPorts: (lane: number) => { web: number; perf: number };
      };
      const web = laneMod.laneAppPorts(laneMod.readLane(process.env)).web;
      expect(topUse.baseURL).toBe(`http://127.0.0.1:${web}`);
      const webServer = config.webServer as AnyRecord;
      expect(webServer.url).toBe(`http://127.0.0.1:${web}/api/health`);
      // EZD-380: the web server keeps idle connections for 3600000 ms (vault/plans/EZD-380.md D-Keep).
      expect(webServer.command).toBe(
        `pnpm start -p ${web} -H 127.0.0.1 --keepAliveTimeout 3600000`,
      );
      for (const key of ['testDir', 'outputDir', 'globalSetup']) {
        expect(typeof config[key]).toBe('string');
        expect(path.isAbsolute(config[key] as string)).toBe(true);
      }
      expect(typeof webServer.cwd).toBe('string');
      expect(path.isAbsolute(webServer.cwd as string)).toBe(true);
      expect(norm(config.globalSetup as string).endsWith('test-harness/e2e/global-setup.ts')).toBe(
        true,
      );

      // (d) server env
      const env = webServer.env as Record<string, string>;
      expect(env.EMAIL_TRANSPORT).toBe('stub');
      expect(env.EMAIL_FROM).toBe('EZ Draft Test <test@example.test>');
      expect(norm(env.EMAIL_STUB_DIR).endsWith('app/.e2e/email-outbox')).toBe(true);
      expect(typeof env.SUPABASE_API_GATE_SECRET).toBe('string');
      expect(env.SUPABASE_API_GATE_SECRET.length).toBeGreaterThan(0);
      expect(env.SUPABASE_API_GATE_SECRET === secretAfterImport).toBe(true);
      // EZD-009 (plan Step 6, plan-gap round 3): the job run started on enqueue reads the secret key in the
      // web server, so it is the local stack's published key from `local.mjs env`, never in a NEXT_PUBLIC_ value.
      expect(env.SUPABASE_SECRET_KEY.length).toBeGreaterThan(0);
      expect(env.SUPABASE_SECRET_KEY === secretKeyAfterImport).toBe(true);
      expect(env.EZD_TEST_DB_URL).toBe('');
      for (const [k, v] of Object.entries(env)) {
        if (k.startsWith('NEXT_PUBLIC_')) {
          expect(v === env.SUPABASE_API_GATE_SECRET).toBe(false);
          expect(v === env.SUPABASE_SECRET_KEY).toBe(false);
        }
      }

      // (e) no browser headers
      expect(topUse.extraHTTPHeaders).toBeUndefined();
      for (const p of projects) {
        expect(((p.use ?? {}) as AnyRecord).extraHTTPHeaders).toBeUndefined();
      }
    } finally {
      restore();
    }
  }, 60000);

  // T6 (AC-EZD-016d-1): Step 1; Q-0006; scripts/gate.mjs line 45; Q-0088.
  test('EZD-016d T6 routing regexes send each test to its tagged devices inside the gate scope @smoke', async () => {
    const { projectGrep } = await import('./devices');
    const ALL = ['desktop', 'ipad-landscape', 'surface', 'phone'] as const;
    const A: string | undefined = undefined;
    const B = '(?:EZD-0\\d{2}[a-z]?(?![0-9]))|@smoke';
    const C = '(?:EZD-1\\d{2}[a-z]?(?![0-9]))|@smoke';
    const D = '';

    const runsIn = (text: string, scope: string | undefined): string[] =>
      ALL.filter((p) => projectGrep(p, scope).test(`${p} e2e/x.spec.ts ${text}`));

    const cases: Array<{ text: string; scopes: Array<string | undefined>; expected: string[] }> = [
      // untagged and single-tag cases
      { text: 'EZD-007 x', scopes: [A, B, D], expected: ['desktop'] },
      { text: 'EZD-007 x', scopes: [C], expected: [] },
      { text: 'EZD-026b x @phone', scopes: [A, B, D], expected: ['phone'] },
      { text: 'EZD-026b x @phone', scopes: [C], expected: [] },
      { text: 'EZD-014 x @surface', scopes: [A, B, D], expected: ['surface'] },
      { text: 'EZD-014 x @surface', scopes: [C], expected: [] },
      { text: 'EZD-101 x @ipad', scopes: [C], expected: ['ipad-landscape'] },
      { text: 'EZD-101 x @ipad', scopes: [B], expected: [] },
      // multi-tag cases
      {
        text: 'EZD-016a x @smoke @desktop @ipad @surface @phone',
        scopes: [A, B, C, D],
        expected: ['desktop', 'ipad-landscape', 'surface', 'phone'],
      },
      {
        text: 'EZD-016a x @desktop @ipad',
        scopes: [A, B, D],
        expected: ['desktop', 'ipad-landscape'],
      },
      {
        text: 'EZD-032 x @desktop @ipad @surface @smoke',
        scopes: [A, B, C, D],
        expected: ['desktop', 'ipad-landscape', 'surface'],
      },
    ];

    for (const c of cases) {
      for (const scope of c.scopes) {
        expect(runsIn(c.text, scope), `${c.text} with scope ${JSON.stringify(scope)}`).toEqual(
          c.expected,
        );
      }
    }

    // (d) an empty scope gives the same results as unset, for every case text
    for (const text of [...new Set(cases.map((c) => c.text))]) {
      expect(runsIn(text, D), text).toEqual(runsIn(text, A));
    }
  });

  // T14 (AC-EZD-016d-1, added L-012): Step 3; PS Step 6; 16c SEED_PROJECT_COUNT 200; EZD-008a clearStubOutboxDir.
  test('EZD-016d T14 global setup refuses a missing secret, outbox or seed and empties the outbox', async () => {
    const { default: globalSetup, seedMissing } = await import('./global-setup');

    // (b) seedMissing
    const full = { tenant1: true, josh: true, tenant2: true, tenant1Projects: 200 };
    expect(seedMissing(full)).toBe(false);
    expect(seedMissing({ ...full, tenant1: false })).toBe(true);
    expect(seedMissing({ ...full, josh: false })).toBe(true);
    expect(seedMissing({ ...full, tenant2: false })).toBe(true);
    expect(seedMissing({ ...full, tenant1Projects: 199 })).toBe(true);
    expect(seedMissing({ ...full, tenant1Projects: 201 })).toBe(true);

    const restore = snapshotEnv();
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ezd016d-'));
    try {
      // (a) empty gate secret
      process.env.SUPABASE_API_GATE_SECRET = '';
      process.env.EMAIL_STUB_DIR = path.join(tmp, 'unused');
      await expect(globalSetup()).rejects.toThrow('Gate secret missing: run pnpm db:up');

      // (a2) secret set, outbox name deleted
      process.env.SUPABASE_API_GATE_SECRET = 'x';
      delete process.env.EMAIL_STUB_DIR;
      await expect(globalSetup()).rejects.toThrow('EMAIL_STUB_DIR missing');

      // EZD-024 V8: global setup also needs the Sentry stub folder (input only; no assertion changed)
      process.env.SENTRY_STUB_DIR = path.join(tmp, 'sentry-outbox');
      // EZD-021 V4: global setup also needs the AI stub folder and the guard log (input only; no assertion changed)
      process.env.AI_STUB_DIR = path.join(tmp, 'ai-stub');
      process.env.EZD_NET_GUARD_LOG = path.join(tmp, 'net-guard.log');

      // (c) existing outbox: .json removed, other files kept
      const outbox = path.join(tmp, 'outbox');
      mkdirSync(outbox);
      writeFileSync(path.join(outbox, 'old.json'), '{}');
      writeFileSync(path.join(outbox, 'keep.txt'), 'keep');
      process.env.EMAIL_STUB_DIR = outbox;
      await expect(globalSetup()).resolves.toBeUndefined();
      expect(existsSync(path.join(outbox, 'old.json'))).toBe(false);
      expect(existsSync(path.join(outbox, 'keep.txt'))).toBe(true);

      // (c2) outbox that does not exist yet
      const fresh = path.join(tmp, 'not-yet', 'outbox');
      process.env.EMAIL_STUB_DIR = fresh;
      await expect(globalSetup()).resolves.toBeUndefined();
      expect(existsSync(fresh)).toBe(true);
    } finally {
      restore();
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30000);
});

describe('EZD-034 harness config', () => {
  // T10 (AC-EZD-034-2): Q-0243 (c); Step 9. The browser web server gets no site key, so no widget loads.
  test('EZD-034 T10 the Playwright web server env has TURNSTILE_SITE_KEY set to an empty string', async () => {
    const restore = snapshotEnv();
    try {
      const config = (await import('../../playwright.config')).default as unknown as AnyRecord;
      const env = (config.webServer as AnyRecord).env as Record<string, string>;
      expect(env.TURNSTILE_SITE_KEY).toBe('');
    } finally {
      restore();
    }
  }, 30000);
});

describe('EZD-2047 harness config', () => {
  // AC-EZD-2047-1: when the config cannot read the local stack, its error names the failed command, its exit code or
  // "timed out", and the first lines of its stderr. spawnSync is stubbed: no real stack is asked.
  type Spawned = { status: number | null; signal: string | null; stdout: string; stderr: string };
  const okEnv = JSON.stringify({ NEXT_PUBLIC_SUPABASE_URL: 'http://stub.invalid', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'p', SUPABASE_SECRET_KEY: 's', SUPABASE_API_GATE_SECRET: 'g' });
  async function loadWith(answer: (args: string[]) => Spawned): Promise<unknown> {
    const restore = snapshotEnv();
    vi.resetModules();
    vi.doMock('node:child_process', async (orig) => ({
      ...(await orig<typeof import('node:child_process')>()),
      spawnSync: (_cmd: string, args: string[]) => answer(args),
    }));
    try {
      await import('../../playwright.config');
      return null;
    } catch (e) {
      return e;
    } finally {
      vi.doUnmock('node:child_process');
      vi.resetModules();
      restore();
    }
  }
  const ok = (stdout: string): Spawned => ({ status: 0, signal: null, stdout, stderr: '' });

  test('EZD-2047 a failed local.mjs env names the command, its exit code and its stderr', async () => {
    const e = await loadWith((args) => (args.at(-1) === 'env'
      ? { status: 1, signal: null, stdout: '', stderr: 'supabase status failed (exit 1)\nfailed to inspect container health\n' }
      : ok('{"web":3000}')));
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toBe('Local Supabase is not running: run pnpm db:up (scripts/db/local.mjs env exited 1; stderr: supabase status failed (exit 1) | failed to inspect container health)');
  }, 30000);

  test('EZD-2047 a local.mjs env past its time limit reads as timed out', async () => {
    const e = await loadWith((args) => (args.at(-1) === 'env'
      ? { status: 1, signal: null, stdout: '', stderr: 'supabase status -o json did not finish within 2 min: killed it (SIGKILL)\n' }
      : ok('{"web":3000}')));
    expect((e as Error).message).toMatch(/^Local Supabase is not running: run pnpm db:up \(scripts\/db\/local\.mjs env timed out; stderr: supabase status -o json did not finish within 2 min/);
  }, 30000);

  test('EZD-2047 a failed supabase status names that command, its exit code and its stderr', async () => {
    const e = await loadWith((args) => (args[0] === 'status'
      ? { status: 1, signal: null, stdout: '', stderr: 'Error: No such container: supabase_db_ezdraft\n' }
      : args.at(-1) === 'lane' ? ok('{"web":3000}') : ok(okEnv)));
    expect((e as Error).message).toBe('Local Supabase is not running: run pnpm db:up (supabase status -o json exited 1; stderr: Error: No such container: supabase_db_ezdraft)');
  }, 30000);
});
