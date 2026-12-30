// EZD-3141 (AC-EZD-3141-1, -2, -3): the material plan from the bundle's materials file and model.glb's mesh names.
// Expected numbers are worked by hand from the ACs: inches x 0.0254, the EZD-3128 offset unit (one tile length plus
// grout across, two rows of tile width plus grout up, the second row shifted half of length plus grout) and the
// EZD-3129 slab layout (a vertical vein is a quarter turn counter-clockwise).
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BLENDER_OUTPUT, BlenderRunError, createBlenderRunner } from './blender-runner.ts';
import { fileURLToPath } from 'node:url';
import { imageFileIn } from './loop.ts';
import {
  BLENDER_NAME_MAX,
  MATERIAL_PLAN_FILE,
  glbMeshNames,
  materialPlan,
  meshNameOf,
  repeatsOn,
  writeMaterialPlan,
  type MaterialPlan,
  type PlanMaterial,
  type UvMap,
} from './material-plan.ts';

const IN = 0.0254;
const WALL = '0B1F0000-0000-4000-8000-000000000001';
const ROOM = '0B1F0000-0000-4000-8000-000000000002';
const RUN = '0B1F0000-0000-4000-8000-000000000003';
const BOX = '0B1F0000-0000-4000-8000-000000000004';

type Entry = {
  objectId: string;
  slot: string;
  partId: string | null;
  selectionId: string | null;
  zone: null;
  material: unknown;
};
const entry = (
  objectId: string,
  slot: string,
  material: unknown,
  partId: string | null = null,
): Entry => ({
  objectId,
  slot,
  partId,
  selectionId: material === 'neutral' ? null : 'sel',
  zone: null,
  material,
});
const fileOf = (entries: Entry[]) => ({ version: 1, entries });
const nameOf = (e: Entry) => meshNameOf(e);
const all = () => true;

const image24 = { type: 'image', imagePath: 'co/p/sel-a.png', width: 24, height: 24 };
const color = { type: 'color', hex: '#a1b2c3', sheen: 'eggshell' };
const tile = {
  type: 'tile',
  imagePath: 'co/p/sel-t.jpg',
  width: 12,
  length: 24,
  pattern: 'offset',
  groutWidth: 0.125,
  groutColor: '#d0d0c8',
};
const slab = (vein: 'horizontal' | 'vertical') => ({
  type: 'slab',
  imagePath: 'co/p/sel-s.jpg',
  width: 120,
  height: 60,
  vein,
  placement: { x: 6, y: 3 },
});

const planFor = (material: unknown): PlanMaterial => {
  const e = entry(ROOM, 'floor', material);
  return materialPlan(fileOf([e]), [nameOf(e)], all).plan.entries[0]!.material;
};
const at = (uv: UvMap, u: number, v: number) => [
  uv[0] * u + uv[1] * v + uv[2],
  uv[3] * u + uv[4] * v + uv[5],
];

describe('EZD-3141 AC-EZD-3141-1: image, color and neutral entries', () => {
  it('a 24 in. x 24 in. product image is 0.6096 m square and repeats 5 x 4 on a 120 in. x 96 in. surface', () => {
    const m = planFor(image24);
    expect(m.type).toBe('image');
    if (m.type !== 'image') return;
    expect(m.size.width).toBeCloseTo(0.6096, 12);
    expect(m.size.height).toBeCloseTo(0.6096, 12);
    expect(m.file).toBe('images/co/p/sel-a.png');
    const r = repeatsOn({ width: 120 * IN, height: 96 * IN }, m.size);
    expect(r.across).toBeCloseTo(5, 12);
    expect(r.up).toBeCloseTo(4, 12);
    // The texture scale: the surface's far corner, 3.048 m x 2.4384 m, is image coordinate (5, 4).
    const [s, t] = at(m.uv, 120 * IN, 96 * IN);
    expect(s).toBeCloseTo(5, 9);
    expect(t).toBeCloseTo(4, 9);
  });

  it('a color entry carries only its hex value', () => {
    expect(planFor(color)).toEqual({ type: 'color', hex: '#a1b2c3' });
  });

  it('an empty slot is neutral, with nothing else', () => {
    expect(planFor('neutral')).toEqual({ type: 'neutral' });
  });
});

describe('EZD-3141 AC-EZD-3141-2: tile and slab entries', () => {
  it('a 12 x 24 tile with 1/8 in. grout in the offset pattern carries the EZD-3128 unit in metres and the grout color', () => {
    const m = planFor(tile);
    expect(m.type).toBe('tile');
    if (m.type !== 'tile') return;
    expect(m.groutColor).toBe('#d0d0c8');
    expect(m.file).toBe('images/co/p/sel-t.jpg');
    const u = m.unit;
    expect(u.pattern).toBe('offset');
    expect(u.width).toBeCloseTo(24.125 * IN, 12); // 0.612775
    expect(u.height).toBeCloseTo(24.25 * IN, 12); // 0.61595
    expect(u.rotation).toBe(0);
    expect(u.tileLength).toBeCloseTo(0.6096, 12);
    expect(u.tileWidth).toBeCloseTo(0.3048, 12);
    expect(u.grout).toBeCloseTo(0.003175, 12);
    expect(u.tiles).toHaveLength(2);
    expect(u.tiles[0]!.x).toBeCloseTo(12 * IN, 12);
    expect(u.tiles[0]!.y).toBeCloseTo(6 * IN, 12);
    expect(u.tiles[1]!.x).toBeCloseTo(24.0625 * IN, 12);
    expect(u.tiles[1]!.y).toBeCloseTo(18.125 * IN, 12);
    // One unit of the surface is one unit image: (0.612775 m, 0.61595 m) is texture coordinate (1, 1).
    const [s, t] = at(m.uv, u.width, u.height);
    expect(s).toBeCloseTo(1, 9);
    expect(t).toBeCloseTo(1, 9);
  });

  it("the tile unit's pixel maps put a tile's centre at the middle of its image and the grout joint outside every tile", () => {
    const m = planFor(tile);
    if (m.type !== 'tile') throw new Error('not a tile');
    // 16 px per inch: 24.125 in. -> 386 px, 24.25 in. -> 388 px.
    expect(m.pixels).toEqual({ width: 386, height: 388 });
    const px = (inches: number) => inches * 16 - 0.5; // the pixel whose centre is at `inches`
    const hits = (x: number, y: number) =>
      m.paint
        .map((p) => at(p, px(x), px(y)))
        .filter(([s, t]) => s! >= 0 && s! <= 1 && t! >= 0 && t! <= 1);
    const centre = hits(12, 6);
    expect(centre).toHaveLength(1);
    expect(centre[0]![0]).toBeCloseTo(0.5, 9);
    expect(centre[0]![1]).toBeCloseTo(0.5, 9);
    // The vertical joint of the first row, 24 to 24.125 in. along, is grout.
    expect(hits(24.0625, 6)).toEqual([]);
    // The horizontal joint between the rows, 12 to 12.125 in. up, is grout.
    expect(hits(6, 12.0625)).toEqual([]);
  });

  it('a slab carries its real size and offset in metres, with a quarter turn only when the vein is vertical', () => {
    const v = planFor(slab('vertical'));
    expect(v.type).toBe('slab');
    if (v.type !== 'slab') return;
    expect(v.quarterTurns).toBe(1);
    expect(v.size.width).toBeCloseTo(120 * IN, 12);
    expect(v.size.height).toBeCloseTo(60 * IN, 12);
    expect(v.offset.x).toBeCloseTo(0.1524, 12);
    expect(v.offset.y).toBeCloseTo(0.0762, 12);
    expect(v.file).toBe('images/co/p/sel-s.jpg');
    // Turned counter-clockwise: the image's top-left corner lands at the offset, its width runs up the surface.
    const [s0, t0] = at(v.uv, 0.1524, 0.0762);
    expect(s0).toBeCloseTo(0, 9);
    expect(t0).toBeCloseTo(1, 9);
    const [s1, t1] = at(v.uv, 0.1524 + 60 * IN, 0.0762 + 120 * IN);
    expect(s1).toBeCloseTo(1, 9);
    expect(t1).toBeCloseTo(0, 9);

    const h = planFor(slab('horizontal'));
    if (h.type !== 'slab') throw new Error('not a slab');
    expect(h.quarterTurns).toBe(0);
    const [s2, t2] = at(h.uv, 0.1524 + 120 * IN, 0.0762 + 60 * IN);
    expect(s2).toBeCloseTo(1, 9);
    expect(t2).toBeCloseTo(1, 9);
  });
});

// A binary glTF of just a JSON chunk naming `names` as meshes.
function glb(names: string[]): Uint8Array {
  let json = JSON.stringify({
    asset: { version: '2.0' },
    meshes: names.map((name) => ({ name, primitives: [] })),
  });
  while (json.length % 4 !== 0) json += ' ';
  const body = new TextEncoder().encode(json);
  const out = new Uint8Array(20 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, body.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(body, 20);
  return out;
}

const keysDeep = (v: unknown): string[] =>
  typeof v !== 'object' || v === null
    ? []
    : Array.isArray(v)
      ? v.flatMap(keysDeep)
      : Object.entries(v).flatMap(([k, x]) => [k, ...keysDeep(x)]);

describe('EZD-3141 AC-EZD-3141-3: one entry per mesh, missing images, no cost or supplier', () => {
  it('names a mesh as the bundle does: lowercased object id | slot | lowercased part', () => {
    expect(meshNameOf({ objectId: RUN, slot: 'counter', partId: BOX })).toBe(
      '0b1f0000-0000-4000-8000-000000000003|counter|0b1f0000-0000-4000-8000-000000000004',
    );
    expect(meshNameOf({ objectId: ROOM, slot: 'floor', partId: null })).toBe(
      '0b1f0000-0000-4000-8000-000000000002|floor|',
    );
  });

  it('has exactly one entry per mesh name in the bundle, in its order; a mesh with no materials entry is neutral', () => {
    const floor = entry(ROOM, 'floor', image24);
    const wall = entry(WALL, 'faces.left', color);
    const counter = entry(RUN, 'counter', slab('horizontal'), BOX);
    const notInGlb = entry(BOX, 'box', color);
    const again = entry(ROOM, 'floor', color); // a second entry of a key: the first wins, as in the glTF
    const extra = '0b1f0000-0000-4000-8000-000000000009|body|';
    const names = [nameOf(wall), nameOf(floor), extra, nameOf(counter), nameOf(wall)];
    const parsed = glbMeshNames(glb(names));
    expect(parsed).toEqual(names);
    const { plan, warnings } = materialPlan(
      fileOf([floor, wall, counter, notInGlb, again]),
      parsed,
      all,
    );
    expect(warnings).toEqual([]);
    expect(plan.entries.map((e) => e.name)).toEqual([
      nameOf(wall),
      nameOf(floor),
      extra,
      nameOf(counter),
    ]);
    expect(plan.entries.map((e) => e.material.type)).toEqual(['color', 'image', 'neutral', 'slab']);
  });

  it('an image the materials file names but the folder lacks makes that entry neutral, with a warning', () => {
    const floor = entry(ROOM, 'floor', image24);
    const counter = entry(RUN, 'counter', slab('vertical'), BOX);
    const has = (p: string) => p === 'co/p/sel-s.jpg';
    const { plan, warnings } = materialPlan(
      fileOf([floor, counter]),
      [nameOf(floor), nameOf(counter)],
      has,
    );
    expect(plan.entries[0]!.material).toEqual({ type: 'neutral' });
    expect(plan.entries[1]!.material.type).toBe('slab');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('co/p/sel-a.png');
    expect(warnings[0]).toContain(nameOf(floor));
  });

  it('holds no cost, price, supplier, brand or product field even when the materials file has them', () => {
    const extras = {
      cost: 12.5,
      price: 99,
      supplier: 'Acme Tile',
      brand: 'Acme',
      productName: 'Calacatta',
      link: 'https://x',
    };
    const es = [
      entry(ROOM, 'floor', { ...image24, ...extras }),
      entry(WALL, 'faces.left', { ...color, ...extras }),
      entry(BOX, 'fronts', { ...tile, ...extras }),
      entry(RUN, 'counter', { ...slab('vertical'), ...extras }, BOX),
    ].map((e) => ({ ...e, ...extras }));
    const { plan } = materialPlan(fileOf(es), es.map(nameOf), all);
    expect(plan.entries.map((e) => e.material.type)).toEqual(['image', 'color', 'tile', 'slab']);
    const keys = new Set(keysDeep(plan));
    for (const k of Object.keys(extras)) expect(keys.has(k)).toBe(false);
    const text = JSON.stringify(plan);
    for (const word of ['Acme', 'Calacatta', 'https://', '12.5']) expect(text).not.toContain(word);
  });

  it("gives each entry Blender's 63-byte name, or null when two names cut the same", () => {
    const long = (end: string) =>
      `${WALL.toLowerCase()}|faceAreas.left.0b1f0000-0000-4000-8000-00000000${end}|`;
    const a = long('00a1');
    const b = long('00a2');
    const floor = `${ROOM.toLowerCase()}|floor|`;
    const { plan } = materialPlan(fileOf([]), [a, b, floor], all);
    expect(a.slice(0, BLENDER_NAME_MAX)).toBe(b.slice(0, BLENDER_NAME_MAX));
    expect(plan.entries.map((e) => e.short)).toEqual([null, null, floor]);
  });

  it('refuses a materials file of another version', () => {
    expect(() => materialPlan({ version: 2, entries: [] }, [], all)).toThrow();
  });
});

describe('EZD-3141 AC-EZD-3141-3: the worker writes the plan into the job folder and logs missing images', () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'ezdraft-job-'));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  const floor = entry(ROOM, 'floor', image24);
  const wall = entry(WALL, 'faces.left', { ...tile, imagePath: 'co/p/sel-t.png' });
  const setUp = async () => {
    await writeFile(join(folder, 'model.glb'), glb([nameOf(floor), nameOf(wall)]));
    await writeFile(join(folder, 'materials.json'), JSON.stringify(fileOf([floor, wall])));
    await mkdir(join(folder, 'images/co/p'), { recursive: true });
    await writeFile(join(folder, 'images/co/p/sel-t.png'), 'png');
  };

  it('writes material-plan.json with the missing image neutral and returns the warning', async () => {
    await setUp();
    const warnings = await writeMaterialPlan(folder, imageFileIn);
    expect(warnings).toHaveLength(1);
    expect(warnings![0]).toContain('co/p/sel-a.png');
    expect(warnings![0]).not.toContain(folder);
    const plan = JSON.parse(
      await readFile(join(folder, MATERIAL_PLAN_FILE), 'utf8'),
    ) as MaterialPlan;
    expect(plan.entries.map((e) => [e.name, e.material.type])).toEqual([
      [nameOf(floor), 'neutral'],
      [nameOf(wall), 'tile'],
    ]);
  });

  it("the Blender runner writes the plan before Blender starts and adds the warning to the job's log", async () => {
    await setUp();
    await writeFile(join(folder, 'fake-mode.txt'), 'ok');
    const warned: string[] = [];
    const log = { info: () => {}, warn: (m: string) => warned.push(m), error: () => {} };
    const fake = fileURLToPath(new URL('./fixtures/fake-blender.mjs', import.meta.url));
    const runner = createBlenderRunner({ program: fake, log });
    const result = await runner.run({ tier: 'photoreal', folder, instruction: null, style: null });
    expect(result.contentType).toBe('image/png');
    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain('co/p/sel-a.png');
    await expect(readFile(join(folder, MATERIAL_PLAN_FILE), 'utf8')).resolves.toContain(
      '"type":"tile"',
    );
    await expect(readFile(join(folder, BLENDER_OUTPUT))).resolves.toBeDefined();
  });

  it('a materials file that cannot be read fails the run before Blender starts', async () => {
    await writeFile(join(folder, 'model.glb'), glb([]));
    await writeFile(join(folder, 'materials.json'), '{not json');
    await writeFile(join(folder, 'fake-mode.txt'), 'ok');
    const fake = fileURLToPath(new URL('./fixtures/fake-blender.mjs', import.meta.url));
    const runner = createBlenderRunner({
      program: fake,
      log: { info() {}, warn() {}, error() {} },
    });
    const e = await runner
      .run({ tier: 'photoreal', folder, instruction: null, style: null })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BlenderRunError);
    expect((e as BlenderRunError).code).toBe('blender_materials_invalid');
    await expect(readFile(join(folder, 'fake-calls.jsonl'))).rejects.toThrow();
  });
});
