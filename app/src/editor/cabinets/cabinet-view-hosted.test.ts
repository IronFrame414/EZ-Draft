// EZD-3012b (AC-EZD-3012b-1 "The cabinet run screen opens a wall of hosted cabinets and shows its elevation and
// schedule from the run view"; ticket spec_ref "a member's x comes from its offset, never from the widths before it").
// Hand figures: a 120" back wall from (0,0) to (120,0), its thickness to the right, so its left face is the wall's line.
// The run lists B18, B24, B15 in that order, but each is hosted on the wall's left face at its own offset: B18 at 60,
// B24 at 0, B15 at 30. In offset order the screen reads B24 at x 0 (0-24), B15 at 30 (30-45), B18 at 60 (60-78):
// gaps of 6" and 15". The B18 is box 3 of 3 (its list place would make it 1 of 3).
// The sample kitchen's north wall (spec "Acceptance tests > Sample model"; AC-EZD-3012a-1): base row B18, RNG30, B18,
// DW24, SB36, B18 at x 0, 18, 48, 66, 90, 126.
import {
  parseStoredObject,
  sampleKitchenModel,
  traceCountertops,
  type ModelObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { boxInspectorView } from './box-inspector';
import { cabinetSchedule } from './cabinet-schedule';
import { cabinetView } from './cabinet-view';
import { runInspectorView } from './run-inspector';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
const RUN = 'b1000000-0000-4000-8000-000000000001';
const id = (n: number) => `b2000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const box = (n: number, code: string, width: number, offset: number): ModelObject =>
  ({
    id: id(n),
    type: 'cabinet_box',
    data: {
      geometry: { host: { kind: 'wall', wallId: WALL, side: 'left' }, offset },
      status: 'new',
      level: LEVEL,
      attributes: {
        code,
        boxType: 'base',
        width,
        depth: 24,
        height: 34.5,
        faceLayout: 'drawer_door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
        group: 'base',
        counter: true,
      },
    },
  }) as ModelObject;

const model = (): ModelObject[] => [
  { id: LEVEL, type: 'floor', data: { name: 'Floor 1', order: 1 } } as ModelObject,
  {
    id: WALL,
    type: 'wall',
    data: {
      geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
      status: 'new',
      level: LEVEL,
      attributes: {
        thickness: 4.5,
        thicknessSide: 'right',
        height: 96,
        topCutToCeiling: false,
        bearing: false,
        layers: [
          { material: 'drywall', thickness: 0.5 },
          { material: 'stud', thickness: 3.5 },
          { material: 'drywall', thickness: 0.5 },
        ],
      },
    },
  } as ModelObject,
  box(1, 'B18', 18, 60),
  box(2, 'B24', 24, 0),
  box(3, 'B15', 15, 30),
  {
    id: RUN,
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      level: LEVEL,
      attributes: { name: 'Back wall', base: [id(1), id(2), id(3)], upper: [] },
    },
  } as ModelObject,
];

describe('EZD-3012b the cabinet run screen reads the run view', () => {
  it('AC-EZD-3012b-1: a wall of hosted cabinets opens with its elevation at the offsets, gaps kept', () => {
    const objects = model();
    const view = cabinetView(objects, LEVEL)!;
    expect(view.run.id).toBe(RUN);
    expect(view.layout.base.map((s) => [s.code, s.x, s.width])).toEqual([
      ['B24', 0, 24],
      ['B15', 30, 15],
      ['B18', 60, 18],
    ]);
    expect(view.layout.chain.map((c) => [c.x, c.width])).toEqual([
      [0, 24],
      [30, 15],
      [60, 18],
    ]);
    // No countertop and no toe kick across the gaps; the toe kick's overall extent runs to the B18's end, 60 + 18.
    expect(view.layout.countertops.map((c) => [c.x, c.width])).toEqual([
      [0, 24],
      [30, 15],
      [60, 18],
    ]);
    expect(view.layout.toeKicks.map((k) => [k.x, k.width])).toEqual([
      [0, 24],
      [30, 15],
      [60, 18],
    ]);
    expect(view.layout.toeKick).toMatchObject({ x: 0, width: 78 });
  });

  it('AC-EZD-3012b-1: the run inspector finds the traced top on each side of each gap', () => {
    const plain = model();
    const pieces = traceCountertops(plain, LEVEL, { standard: 1.5, againstWall: 0 }).map(
      (data, i) =>
        ({
          id: `b3000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
          type: 'countertop_piece',
          data,
        }) as ModelObject,
    );
    // One piece per stretch: B24, B15 and B18 stand apart.
    expect(pieces).toHaveLength(3);
    const objects = [...plain, ...pieces];
    const view = cabinetView(objects, LEVEL)!;
    expect(runInspectorView(view, objects).countertopIds).toEqual(pieces.map((p) => p.id));
  });

  it('AC-EZD-3012b-1: the run inspector lists the boxes in offset order and the box inspector counts in it', () => {
    const objects = model();
    const view = cabinetView(objects, LEVEL)!;
    expect(runInspectorView(view, objects).codes).toEqual(['B24', 'B15', 'B18']);
    expect(boxInspectorView(view, objects, id(1))!.position).toEqual({ n: 3, of: 3 });
    expect(boxInspectorView(view, objects, id(2))!.position).toEqual({ n: 1, of: 3 });
    expect(boxInspectorView(view, objects, id(3))!.position).toEqual({ n: 2, of: 3 });
  });

  it('AC-EZD-3012b-1: the schedule counts each hosted box once, under its run', () => {
    expect(cabinetSchedule(model()).map((r) => [r.code, r.qty, r.runs])).toEqual([
      ['B15', 1, ['Back wall']],
      ['B18', 1, ['Back wall']],
      ['B24', 1, ['Back wall']],
    ]);
  });

  it('AC-EZD-3012b-1: the sample kitchen north wall opens at its offsets', () => {
    const objects = sampleKitchenModel().flatMap((o) => {
      const r = parseStoredObject(o);
      return r.ok ? [r.object] : [];
    });
    const level = objects.find((o) => o.type === 'floor')!.id;
    const north = objects.find(
      (o) => o.type === 'cabinet_run' && o.data.attributes.name === 'North wall',
    )!;
    const view = cabinetView(objects, level, north.id)!;
    expect(view.layout.base.map((s) => [s.code, s.x])).toEqual([
      ['B18', 0],
      ['RNG30', 18],
      ['B18', 48],
      ['DW24', 66],
      ['SB36', 90],
      ['B18', 126],
    ]);
    expect(runInspectorView(view, objects).codes).toEqual([
      'B18',
      'RNG30',
      'B18',
      'DW24',
      'SB36',
      'B18',
    ]);
  });
});
