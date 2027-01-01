// EZD-3142 (AC-EZD-3142-1, -2, -3; 2.5D build spec "Rendering pipeline > Render worker": "Runs on the Mac to start;
// Cycles uses the Mac's GPU through Metal" and "One pinned Blender version"). The worker is run through its command
// (cli.ts run) with a temporary home folder, a config naming the committed fake program (fixtures/fake-blender.mjs,
// which reports the version FAKE_BLENDER_VERSION holds) and a fetch stub that records each route; no test starts
// Blender or calls the app.
import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blenderArgs, createBlenderRunner } from './blender-runner.ts';
import { BLENDER_DEVICE, BLENDER_VERSION, checkBlender, metalGpuLabel } from './blender-version.ts';
import { connect, run } from './cli.ts';
import type { Fetch } from './client.ts';
import { blenderPath, configPath, loadConfig, saveConfig } from './config.ts';
import type { Logger } from './logger.ts';

const FAKE = fileURLToPath(new URL('./fixtures/fake-blender.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../', import.meta.url));
const KEY = 'k'.repeat(43);
const ORIGIN = 'http://127.0.0.1:3999';

let home = '';
let calls: Array<{ route: string; body: unknown }> = [];
let lines: string[] = [];
const log: Logger = {
  info: (m) => lines.push(`info ${m}`),
  warn: (m) => lines.push(`warn ${m}`),
  error: (m) => lines.push(`error ${m}`),
};
let controller: AbortController;

// Answers heartbeat and claim (no job); the first claim stops the worker, as Ctrl+C would.
const fetchStub = (async (url: unknown, init?: { body?: unknown }) => {
  const route = new URL(String(url)).pathname;
  calls.push({ route, body: init?.body === undefined ? null : JSON.parse(String(init.body)) });
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
  if (route === '/api/worker/heartbeat') return json({ timeoutSeconds: 90, leaseExtended: false });
  if (route === '/api/worker/claim') {
    setTimeout(() => controller.abort(), 0);
    return json({ job: null });
  }
  if (route === '/api/worker/exchange') return json({ key: KEY, workerId: 'w1', company: 'Co' });
  return new Response('{}', { status: 404 });
}) as unknown as Fetch;

const withConfig = (blender: string | undefined) =>
  saveConfig({ url: ORIGIN, name: 'Office Mac', key: KEY, ...(blender !== undefined ? { blender } : {}) }, configPath(home));

const routes = () => calls.map((c) => c.route);

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'ezd-worker-3142-'));
  calls = [];
  lines = [];
  controller = new AbortController();
  delete process.env.FAKE_BLENDER_VERSION;
});
afterEach(async () => {
  delete process.env.FAKE_BLENDER_VERSION;
  await rm(home, { recursive: true, force: true });
});

describe('EZD-3142 AC-EZD-3142-1: the worker starts only with the pinned Blender version', () => {
  it('with the pinned version it starts, heartbeats with runner blender and a GPU label, and claims', async () => {
    process.env.FAKE_BLENDER_VERSION = BLENDER_VERSION;
    await withConfig(FAKE);
    expect(await run({ home, fetch: fetchStub, log, signal: controller.signal })).toBe(0);
    expect(routes()[0]).toBe('/api/worker/heartbeat');
    const beat = calls[0]!.body as { runner: string; gpuLabel: string | null; tiers: string[] };
    expect(beat.runner).toBe('blender');
    expect(typeof beat.gpuLabel).toBe('string');
    expect(beat.gpuLabel).toMatch(/\(Metal\)$/);
    expect(routes()).toContain('/api/worker/claim');
    expect(lines.filter((l) => l.startsWith('error'))).toEqual([]);
  });

  it('with another version it logs both versions and sends no heartbeat and no claim', async () => {
    process.env.FAKE_BLENDER_VERSION = '5.3.1';
    await withConfig(FAKE);
    expect(await run({ home, fetch: fetchStub, log, signal: controller.signal })).toBe(1);
    expect(calls).toEqual([]);
    const errors = lines.filter((l) => l.startsWith('error'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Blender 5.3.1');
    expect(errors[0]).toContain(`Blender ${BLENDER_VERSION}`);
  });

  it('with no program at the configured path it logs the pinned version and sends no claim', async () => {
    await withConfig(join(home, 'no-such-folder', 'Blender'));
    expect(await run({ home, fetch: fetchStub, log, signal: controller.signal })).toBe(1);
    expect(calls).toEqual([]);
    const errors = lines.filter((l) => l.startsWith('error'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/No Blender program was found/);
    expect(errors[0]).toContain(`Blender ${BLENDER_VERSION}`);
  });

  it('a program that reports no version counts as missing', async () => {
    // The fake exits 1 to --version when no version is set.
    expect(await checkBlender(FAKE)).toMatchObject({ ok: false, found: null });
    process.env.FAKE_BLENDER_VERSION = '5.2.10';
    expect(await checkBlender(FAKE)).toMatchObject({ ok: false, found: '5.2.10' });
    process.env.FAKE_BLENDER_VERSION = BLENDER_VERSION;
    expect(await checkBlender(FAKE)).toEqual({ ok: true, version: BLENDER_VERSION });
  });

  it('a worker with no Blender path keeps the stub runner (never sent production renders by the server)', async () => {
    await withConfig(undefined);
    expect(await run({ home, fetch: fetchStub, log, signal: controller.signal })).toBe(0);
    expect((calls[0]!.body as { runner: string }).runner).toBe('stub');
  });

  it('the GPU label names the Mac chip and Metal', () => {
    expect(metalGpuLabel('Apple M2 Pro')).toBe('Apple M2 Pro (Metal)');
    expect(metalGpuLabel('')).toBe('Mac GPU (Metal)');
    expect(createBlenderRunner({ program: FAKE, gpuLabel: 'Apple M4 (Metal)' }).gpu).toEqual({
      label: 'Apple M4 (Metal)',
      memoryGb: null,
    });
  });
});

describe('EZD-3142 AC-EZD-3142-2: no window, Metal, and one pinned version', () => {
  let folder = '';
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'ezdraft-job-'));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it('the runner command line carries the no-window flag and the Metal device choice after the folder', async () => {
    expect(BLENDER_DEVICE).toBe('METAL');
    await writeFile(join(folder, 'fake-mode.txt'), 'ok');
    await createBlenderRunner({ program: FAKE, gpuLabel: 'x' }).run({ tier: 'photoreal', folder, instruction: null, style: null });
    const args = JSON.parse((await readFile(join(folder, 'fake-calls.jsonl'), 'utf8')).trim()) as string[];
    expect(args).toContain('--background');
    expect(args.slice(args.indexOf('--') + 1)).toEqual([folder, '--device', 'METAL']);
    expect(blenderArgs('s.py', '/f')).toEqual([
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      's.py',
      '--',
      '/f',
      '--device',
      'METAL',
    ]);
  });

  it('the scene script reads the device choice and turns on GPU rendering through Metal', () => {
    const script = readFileSync(join(REPO, 'worker', 'blender', 'build_scene.py'), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('#'))
      .join('\n');
    expect(script).toMatch(/rest\[1\] != '--device'/);
    expect(script).toMatch(/DEVICES = \('METAL',\)/);
    expect(script).toMatch(/compute_device_type = DEVICE/);
    expect(script).toMatch(/scene\.cycles\.device = 'GPU'/);
    expect(script).toMatch(/fail\('no %s GPU device found' % DEVICE\)/);
    // The device names in use go to Blender's log (the field check reads it).
    expect(script).toMatch(/print\('build_scene: Cycles device %s: %s'/);
  });

  it('the pinned version is written in exactly one constant, and the Dependencies row matches it', async () => {
    expect(BLENDER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    const sources: string[] = [];
    const walk = async (dir: string) => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== 'node_modules') await walk(p);
        } else if (/\.(ts|mjs|py|json)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) sources.push(p);
      }
    };
    await walk(join(REPO, 'worker'));
    const holders = sources.filter((f) => readFileSync(f, 'utf8').includes(BLENDER_VERSION));
    expect(holders.map((f) => f.slice(REPO.length))).toEqual(['worker/src/blender-version.ts']);
    const text = readFileSync(join(REPO, 'worker/src/blender-version.ts'), 'utf8');
    expect(text.split(BLENDER_VERSION)).toHaveLength(2);
    expect(text).toContain(`export const BLENDER_VERSION = '${BLENDER_VERSION}';`);
    const arch = readFileSync(join(REPO, 'docs/architecture.md'), 'utf8');
    const dependencies = arch.slice(arch.indexOf('\n## Dependencies\n'), arch.indexOf('\n## Adding a dependency\n'));
    const rows = dependencies.split('\n').filter((l) => l.startsWith('| Blender |'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.split('|').map((c) => c.trim())[2]).toBe(`\`${BLENDER_VERSION}\``);
  });
});

describe('EZD-3142 AC-EZD-3142-3: the config refuses an empty or relative Blender path', () => {
  it('takes only a full path', () => {
    expect(blenderPath('/Applications/Blender.app/Contents/MacOS/Blender')).toBe('/Applications/Blender.app/Contents/MacOS/Blender');
    expect(blenderPath('')).toBeNull();
    expect(blenderPath('   ')).toBeNull();
    expect(blenderPath('Blender')).toBeNull();
    expect(blenderPath('Applications/Blender.app/Contents/MacOS/Blender')).toBeNull();
    expect(blenderPath('./Blender')).toBeNull();
    expect(blenderPath('../bin/blender')).toBeNull();
    expect(blenderPath('~/Blender')).toBeNull();
    expect(blenderPath(undefined)).toBeNull();
  });

  for (const bad of ['', 'Blender', 'bin/blender']) {
    it(`run refuses the saved path "${bad}" with its own message and sends nothing`, async () => {
      await withConfig(bad);
      expect(await loadConfig(configPath(home))).toMatchObject({ blender: bad });
      expect(await run({ home, fetch: fetchStub, log, signal: controller.signal })).toBe(1);
      expect(calls).toEqual([]);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^error The Blender path in the worker's settings is not a full path/);
    });

    it(`connect refuses --blender "${bad}" with exit 2 and calls nothing`, async () => {
      expect(await connect(['t'.repeat(43), '--url', ORIGIN, '--blender', bad], { home, fetch: fetchStub })).toBe(2);
      expect(calls).toEqual([]);
    });
  }

  it('connect saves a full Blender path and a later connect without one keeps it', async () => {
    expect(await connect(['t'.repeat(43), '--url', ORIGIN, '--blender', FAKE], { home, fetch: fetchStub })).toBe(0);
    expect((await loadConfig(configPath(home)))?.blender).toBe(FAKE);
    expect(await connect(['t'.repeat(43), '--url', ORIGIN], { home, fetch: fetchStub })).toBe(0);
    expect((await loadConfig(configPath(home)))?.blender).toBe(FAKE);
  });
});
