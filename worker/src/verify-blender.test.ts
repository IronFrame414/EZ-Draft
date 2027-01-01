// EZD-3148 (AC-EZD-3148-1, -2, -3; 2.5D build spec "Render worker": "One pinned Blender version. Upgrades are tested on
// a fixed set of scenes first."). verify-blender runs with the committed fake program (fixtures/fake-blender.mjs),
// never Blender. The fake writes the image FAKE_BLENDER_IMAGE names, so every expected count below comes from how the
// test builds its images: a 64 x 48 image is 3072 pixels, and a reference with 48 of them changed differs in 48
// (48 / 3072 = 1.5625%, printed 1.56%).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLENDER_VERSION } from './blender-version.ts';
import { main } from './cli.ts';
import { glbMeshNames, materialPlan, writeMaterialPlan } from './material-plan.ts';
import { imageFileIn } from './loop.ts';
import { decodePng, REFERENCES_FOLDER, SCENES, SCENES_DIR, verifyBlender } from './verify-blender.ts';

const FAKE = fileURLToPath(new URL('./fixtures/fake-blender.mjs', import.meta.url));
const VERSION_SOURCE = fileURLToPath(new URL('./blender-version.ts', import.meta.url));

// ---- A plain PNG writer for the test's own images (RGB, 8 bits), with a chosen row filter.
type Rgb = [number, number, number];
function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}
function png(w: number, h: number, px: (x: number, y: number) => Rgb, filter = 0): Buffer {
  const stride = w * 3;
  const rows: number[][] = [];
  for (let y = 0; y < h; y++) rows.push(Array.from({ length: w }, (_, x) => px(x, y)).flat());
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = filter;
    for (let i = 0; i < stride; i++) {
      const x = rows[y]![i]!;
      const a = i >= 3 ? rows[y]![i - 3]! : 0;
      const b = y > 0 ? rows[y - 1]![i]! : 0;
      const c = i >= 3 && y > 0 ? rows[y - 1]![i - 3]! : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const pred = [0, a, b, (a + b) >> 1, paeth][filter]!;
      raw[y * (stride + 1) + 1 + i] = (x - pred) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ]);
}

const base = (x: number, y: number): Rgb => [(x * 4) & 0xff, (y * 5) & 0xff, (x * y) & 0xff];
// The first 48 pixels of row 10 changed in red: 48 differing pixels.
const changed = (x: number, y: number): Rgb => {
  const [r, g, b] = base(x, y);
  return y === 10 && x < 48 ? [(r + 1) & 0xff, g, b] : [r, g, b];
};
const RENDER = png(64, 48, base);

let work = '';
let scenes = '';
let out = '';
let runs = '';
let lines: string[] = [];
const print = (l: string) => lines.push(l);

async function treeHash(dir: string): Promise<string> {
  const h = createHash('sha256');
  const walk = async (d: string) => {
    for (const e of (await readdir(d, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = join(d, e.name);
      if (e.isDirectory()) await walk(f);
      else h.update(`${relative(dir, f)}\0`).update(await readFile(f));
    }
  };
  await walk(dir);
  return h.digest('hex');
}

const ran = async () => (await readFile(runs, 'utf8').catch(() => '')).split('\n').filter(Boolean);

beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'ezd-3148-'));
  scenes = join(work, 'scenes');
  out = join(work, 'out');
  runs = join(work, 'runs.txt');
  lines = [];
  await cp(SCENES_DIR, scenes, { recursive: true, filter: (src) => !src.includes(`${join('scenes', 'output')}`) });
  await writeFile(join(work, 'render.png'), RENDER);
  process.env.FAKE_BLENDER_IMAGE = join(work, 'render.png');
  process.env.FAKE_BLENDER_LOG = runs;
  process.env.FAKE_BLENDER_VERSION = '5.3.1';
  delete process.env.FAKE_BLENDER_FAIL;
});
afterEach(async () => {
  delete process.env.FAKE_BLENDER_IMAGE;
  delete process.env.FAKE_BLENDER_LOG;
  delete process.env.FAKE_BLENDER_VERSION;
  delete process.env.FAKE_BLENDER_FAIL;
  vi.unstubAllGlobals();
  await rm(work, { recursive: true, force: true });
});

async function withReferences(refs: Record<string, Buffer>) {
  await mkdir(join(scenes, REFERENCES_FOLDER), { recursive: true });
  for (const [name, bytes] of Object.entries(refs)) await writeFile(join(scenes, REFERENCES_FOLDER, `${name}.png`), bytes);
}

describe('EZD-3148 AC-EZD-3148-1 verify-blender renders the three scenes in a fixed order', () => {
  it('the fixed scenes are neutral, materials and preview, in that order', () => {
    expect(SCENES.map((s) => s.name)).toEqual(['1-neutral', '2-materials', '3-preview']);
  });

  it('writes three images and prints one line each with status, size and the differing share', async () => {
    await withReferences({ '1-neutral': png(64, 48, base), '2-materials': png(64, 48, changed) });
    const report = await verifyBlender({ program: FAKE, scenesDir: scenes, outDir: out, tmpRoot: work, print });
    expect((await ran()).map((n) => n.replace(/-[^-]+$/, ''))).toEqual([
      'ezdraft-verify-1-neutral',
      'ezdraft-verify-2-materials',
      'ezdraft-verify-3-preview',
    ]);
    expect((await readdir(out)).sort()).toEqual(['1-neutral.png', '2-materials.png', '3-preview.png']);
    for (const s of SCENES) expect(await readFile(join(out, `${s.name}.png`))).toEqual(RENDER);
    expect(lines).toEqual([
      `Rendering 3 fixed scenes with Blender 5.3.1. The pinned version is ${BLENDER_VERSION}.`,
      '1-neutral: done, 64 x 48, 0 of 3072 pixels differ from the reference (0.00%)',
      '2-materials: done, 64 x 48, 48 of 3072 pixels differ from the reference (1.56%)',
      '3-preview: done, 64 x 48, no reference image',
      `Images are in ${out}. Compare them with the references before changing the pinned version.`,
    ]);
    expect(report.exitCode).toBe(0);
  });

  it('a scene the program fails is reported failed and the others still run', async () => {
    process.env.FAKE_BLENDER_FAIL = '2-materials';
    const report = await verifyBlender({ program: FAKE, scenesDir: scenes, outDir: out, tmpRoot: work, print });
    expect(await ran()).toHaveLength(3);
    expect(lines.slice(1, 4)).toEqual([
      '1-neutral: done, 64 x 48, no reference image',
      '2-materials: failed (blender_exit_nonzero)',
      '3-preview: done, 64 x 48, no reference image',
    ]);
    expect((await readdir(out)).sort()).toEqual(['1-neutral.png', '3-preview.png']);
    expect(report.exitCode).toBe(1);
  });

  it('a reference of another size, or one that is not a PNG, is named and not compared', async () => {
    await withReferences({ '1-neutral': png(32, 16, base), '2-materials': Buffer.from('not a png') });
    await verifyBlender({ program: FAKE, scenesDir: scenes, outDir: out, tmpRoot: work, print });
    expect(lines.slice(1, 3)).toEqual([
      '1-neutral: done, 64 x 48, the reference is 32 x 16, so pixels were not compared',
      '2-materials: done, 64 x 48, the reference image could not be read',
    ]);
  });

  it('a program that is not there fails every scene', async () => {
    const report = await verifyBlender({ program: join(work, 'no-blender'), scenesDir: scenes, outDir: out, tmpRoot: work, print });
    expect(lines[0]).toBe(`Rendering 3 fixed scenes. The program did not report a Blender version. The pinned version is ${BLENDER_VERSION}.`);
    expect(lines.slice(1, 4)).toEqual(SCENES.map((s) => `${s.name}: failed (blender_start_failed)`));
    expect(report.exitCode).toBe(1);
  });

  it('reads PNG rows written with each filter the same', () => {
    const want = decodePng(png(64, 48, changed, 0));
    expect([want.width, want.height]).toEqual([64, 48]);
    expect(Array.from(want.pixels.subarray(0, 4))).toEqual([0, 0, 0, 65535]);
    // Pixel (5, 10): red 20 + 1, green 50, blue 50, each 8-bit value x 257.
    const at = (10 * 64 + 5) * 4;
    expect(Array.from(want.pixels.subarray(at, at + 4))).toEqual([21 * 257, 50 * 257, 50 * 257, 65535]);
    for (const f of [1, 2, 3, 4]) expect(decodePng(png(64, 48, changed, f)).pixels).toEqual(want.pixels);
  });
});

describe('EZD-3148 AC-EZD-3148-2 the committed scenes are jobs the worker takes, with no server and no key', () => {
  it.each(SCENES.map((s) => s.name))('%s: every mesh has a materials entry and every image is in the folder', async (name) => {
    const folder = join(work, name);
    await cp(join(SCENES_DIR, name), folder, { recursive: true });
    const meshes = glbMeshNames(new Uint8Array(readFileSync(join(folder, 'model.glb'))));
    const file = JSON.parse(readFileSync(join(folder, 'materials.json'), 'utf8')) as unknown;
    expect(materialPlan(file, meshes, () => true).plan.entries).toHaveLength(meshes.length);
    expect(await writeMaterialPlan(folder, imageFileIn)).toEqual([]);
  });

  it('runs from the command line with an empty home folder and never calls fetch', async () => {
    const home = join(work, 'home');
    await mkdir(home);
    const fetchSpy = vi.fn(async () => {
      throw new Error('no network');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const before = process.env.HOME;
    process.env.HOME = home;
    try {
      expect(await main(['verify-blender', FAKE, '--out', out], { home, tmpRoot: work, print })).toBe(0);
    } finally {
      process.env.HOME = before;
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await readdir(home)).toEqual([]);
    expect(lines.filter((l) => / done, /.test(l))).toHaveLength(3);
  });
});

describe('EZD-3148 AC-EZD-3148-3 the exit code and the pin', () => {
  it('exits 0 when every scene rendered, however many pixels differ', async () => {
    await withReferences({ '1-neutral': png(64, 48, changed), '2-materials': png(64, 48, changed), '3-preview': png(64, 48, changed) });
    expect(await main(['verify-blender', FAKE, '--out', out], { tmpRoot: work, print })).toBe(0);
  });

  it('exits non-zero only when a scene failed to render', async () => {
    process.env.FAKE_BLENDER_FAIL = '3-preview';
    expect(await main(['verify-blender', FAKE, '--out', out], { tmpRoot: work, print })).toBe(1);
  });

  it('no path, a path that is not full, or an extra word answers usage with exit 2 and renders nothing', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await main(['verify-blender'], { tmpRoot: work, print })).toBe(2);
    expect(await main(['verify-blender', 'Blender', '--out', out], { tmpRoot: work, print })).toBe(2);
    expect(await main(['verify-blender', FAKE, 'extra'], { tmpRoot: work, print })).toBe(2);
    expect(await main(['verify-blender', FAKE, '--nope'], { tmpRoot: work, print })).toBe(2);
    err.mockRestore();
    expect(await ran()).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('leaves the pin constant, its source and the committed scenes as they were', async () => {
    const source = await readFile(VERSION_SOURCE, 'utf8');
    const pinned = BLENDER_VERSION;
    const committed = await treeHash(SCENES_DIR);
    process.env.FAKE_BLENDER_VERSION = '9.9.9';
    await main(['verify-blender', FAKE, '--out', out], { tmpRoot: work, print });
    expect(await readFile(VERSION_SOURCE, 'utf8')).toBe(source);
    const again = (await import('./blender-version.ts')).BLENDER_VERSION;
    expect(again).toBe(pinned);
    expect(source).toContain(`export const BLENDER_VERSION = '${pinned}';`);
    expect(await treeHash(SCENES_DIR)).toBe(committed);
  });
});
