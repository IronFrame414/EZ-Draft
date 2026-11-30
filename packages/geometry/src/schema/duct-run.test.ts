// EZD-743 (AC-EZD-743-1, -2; vault/build/assumptions/EZD-743.md Settled "Duct run data, drawing and wording"): the
// duct_run type. Expected values from the settled row: kind supply or return; two or more points; a size typed as a
// round diameter (8") or width x height (14" x 8"); the ids of the equipment and register at its ends; an end follows
// its register or equipment when that moves. By hand: a run (0, 0) → (0, 60) → (96, 60) whose end is on a register
// moved 24" east and 6" south ends at (120, 66); its start and corner stay.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  OBJECT_TYPES,
  ductPlanWidth,
  ductRunFollow,
  ductSizeLabel,
  fileRefs,
  parseModelDocument,
  parseStoredObject,
  type DuctRunData,
  type ModelObject,
} from './index';
import v7 from './samples/v7.json';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const AH = 'a0000000-0000-4000-8000-000000000001';
const REG = 'a0000000-0000-4000-8000-000000000002';
const RUN = 'a0000000-0000-4000-8000-000000000003';

const data = (): DuctRunData => ({
  geometry: {
    points: [
      { x: 0, y: 0 },
      { x: 0, y: 60 },
      { x: 96, y: 60 },
    ],
  },
  status: 'new',
  level: LEVEL,
  attributes: { kind: 'supply', size: { shape: 'round', diameter: 8 }, startId: AH, endId: REG },
});

const parse = (d: unknown) =>
  parseStoredObject({ id: RUN, type: 'duct_run', schema_version: CURRENT_SCHEMA_VERSION, data: d });

describe('EZD-743 duct_run schema', () => {
  it('is a model type and v7.json holds one that parses', () => {
    expect(OBJECT_TYPES).toContain('duct_run');
    const objs = (v7 as { objects: { type: string }[] }).objects;
    expect(objs.some((o) => o.type === 'duct_run')).toBe(true);
    expect(parseModelDocument(structuredClone(v7)).ok).toBe(true);
  });

  it('takes a round or a rectangular size, supply or return, and null ends', () => {
    expect(parse(data()).ok).toBe(true);
    const rect = data();
    rect.attributes = {
      kind: 'return',
      size: { shape: 'rectangular', width: 14, height: 8 },
      startId: null,
      endId: null,
    };
    expect(parse(rect).ok).toBe(true);
  });

  it('refuses one point, a zero size, an unknown kind or shape, and extra keys', () => {
    type Loose = { geometry: Record<string, unknown>; attributes: Record<string, unknown> };
    const bad = (change: (d: Loose) => void) => {
      const d = structuredClone(data()) as unknown as Loose;
      change(d);
      return parse(d).ok;
    };
    expect(bad((d) => (d.geometry.points = [{ x: 0, y: 0 }]))).toBe(false);
    expect(bad((d) => (d.attributes.size = { shape: 'round', diameter: 0 }))).toBe(false);
    expect(bad((d) => (d.attributes.size = { shape: 'oval', diameter: 8 }))).toBe(false);
    expect(bad((d) => (d.attributes.size = { shape: 'round', width: 8 }))).toBe(false);
    expect(bad((d) => (d.attributes.kind = 'exhaust'))).toBe(false);
    expect(bad((d) => (d.attributes.startId = 'not-a-uuid'))).toBe(false);
    expect(bad((d) => (d.attributes.cfm = 100))).toBe(false);
  });

  it('holds no file ids', () => {
    const r = parse(data());
    expect(r.ok && fileRefs(r.object)).toEqual([]);
  });
});

describe('EZD-743 duct size and plan width', () => {
  it('labels 8" round as 8"Ø and 14" x 8" as 14"x8"', () => {
    expect(ductSizeLabel({ shape: 'round', diameter: 8 })).toBe('8"Ø');
    expect(ductSizeLabel({ shape: 'rectangular', width: 14, height: 8 })).toBe('14"x8"');
    expect(ductSizeLabel({ shape: 'round', diameter: 6.5 })).toBe('6.5"Ø');
  });

  it('draws round at its diameter and rectangular at its width', () => {
    expect(ductPlanWidth({ shape: 'round', diameter: 8 })).toBe(8);
    expect(ductPlanWidth({ shape: 'rectangular', width: 14, height: 8 })).toBe(14);
  });
});

describe('EZD-743 AC-EZD-743-2 an end follows its register', () => {
  const run = (): Extract<ModelObject, { type: 'duct_run' }> => ({
    id: RUN,
    type: 'duct_run',
    data: data(),
  });

  it('moving the register moves only the run end on it', () => {
    const [moved] = ductRunFollow([run()], new Map([[REG, { x: 24, y: 6 }]]));
    expect(moved!.data.geometry.points).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 60 },
      { x: 120, y: 66 },
    ]);
  });

  it('moving the air handler moves the start; ids match without case', () => {
    const [moved] = ductRunFollow([run()], new Map([[AH, { x: -12, y: 0 }]]));
    expect(moved!.data.geometry.points[0]).toEqual({ x: -12, y: 0 });
    expect(moved!.data.geometry.points[2]).toEqual({ x: 96, y: 60 });
    const upper = run();
    upper.data.attributes.endId = REG.toUpperCase();
    expect(ductRunFollow([upper], new Map([[REG, { x: 1, y: 0 }]]))).toHaveLength(1);
  });

  it('leaves out runs on no moved object, and runs in skip', () => {
    expect(ductRunFollow([run()], new Map([[RUN, { x: 1, y: 1 }]]))).toEqual([]);
    expect(ductRunFollow([run()], new Map([[REG, { x: 1, y: 1 }]]), new Set([RUN]))).toEqual([]);
  });
});
