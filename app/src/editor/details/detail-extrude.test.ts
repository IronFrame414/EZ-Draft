// EZD-813 (AC-EZD-813-1 "A 10" × 1 3/4" closed profile extruded 48" gives a mesh with a 10 × 1 3/4 × 48 bounding box,
// saved with the detail"; AC-EZD-813-2 "an open profile leaves the button disabled"; S10 Extrude to 3D "Annotations,
// freehand marks, open lines stay 2D"; vault/build/assumptions/EZD-813.md Settled "Which profile; default length").
// The button itself, on a real page, is app/e2e/detail-extrude.spec.ts.
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  detailDataSchema,
  newDetailData,
  type DetailData,
  type DetailShape,
} from '@ezdraft/geometry';
import {
  defaultExtrudeLength,
  extrudeProfile,
  shownExtrusions,
  withExtrusion,
} from './detail-extrude';
import { extrusionGeometry, extrusionMeshes } from './detail-solid';
import { toImageRows } from './detail-offscreen';

const L1 = '22222222-2222-4222-8222-222222222222';
const L2 = '22222222-2222-4222-8222-222222222223';
const R = '66666666-6666-4666-8666-666666666661';
const C = '66666666-6666-4666-8666-666666666662';
const E1 = '77777777-7777-4777-8777-777777777771';
const E2 = '77777777-7777-4777-8777-777777777772';
const E3 = '77777777-7777-4777-8777-777777777773';
const E4 = '77777777-7777-4777-8777-777777777774';
const P = '88888888-8888-4888-8888-888888888881';
const X1 = '99999999-9999-4999-8999-999999999991';
const X2 = '99999999-9999-4999-8999-999999999992';

const detail = (shapes: DetailShape[]): DetailData => ({
  ...newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: L1,
    layerName: 'Layer 1',
  }),
  shapes,
});

// The shelf board's section: 10" deep, 1 3/4" thick.
const shelf: DetailShape = { id: R, role: 'cut', layer: L1, kind: 'rectangle', a: { x: 0, y: 0 }, b: { x: 10, y: 1.75 } };

const size = (b: Box3) => b.getSize(new Vector3());

describe('EZD-813 AC-EZD-813-1 a closed profile extruded to a 3D piece saved with the detail', () => {
  it('a 10" × 1 3/4" rectangle extruded 48" is a 10 × 1 3/4 × 48 mesh, and the extrusion is saved on the detail', () => {
    const d = detail([shelf]);
    const profile = extrudeProfile(d, []);
    expect(profile?.shapeId).toBe(R);
    const saved = withExtrusion(d, X1, profile!.shapeId, 48);
    // Saved with the detail: the stored detail data holds it and still parses.
    expect(detailDataSchema.safeParse(saved).success).toBe(true);
    expect(saved.extrusions).toEqual([{ id: X1, profileShapeId: R, length: 48 }]);
    // The mesh is built from the saved detail.
    const meshes = extrusionMeshes(saved);
    expect(meshes).toHaveLength(1);
    const box = new Box3().setFromObject(meshes[0]!);
    const s = size(box);
    expect(s.x).toBeCloseTo(10, 6);
    expect(s.y).toBeCloseTo(1.75, 6);
    expect(s.z).toBeCloseTo(48, 6);
  });

  it('a rectangle drawn from its far corner gives the same box', () => {
    const d = detail([{ ...shelf, a: { x: 10, y: 1.75 }, b: { x: 0, y: 0 } }]);
    const saved = withExtrusion(d, X1, extrudeProfile(d, [])!.shapeId, 48);
    const s = size(new Box3().setFromObject(extrusionMeshes(saved)[0]!));
    expect([s.x, s.y, s.z].map((v) => Math.round(v * 1000) / 1000)).toEqual([10, 1.75, 48]);
  });

  it('a loop of four lines is a closed profile; the extrusion names its first line', () => {
    const lines: DetailShape[] = [
      { id: E1, role: 'cut', layer: L1, kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
      { id: E2, role: 'cut', layer: L1, kind: 'line', a: { x: 10, y: 0 }, b: { x: 10, y: 1.75 } },
      { id: E3, role: 'cut', layer: L1, kind: 'line', a: { x: 10, y: 1.75 }, b: { x: 0, y: 1.75 } },
      { id: E4, role: 'cut', layer: L1, kind: 'line', a: { x: 0, y: 1.75 }, b: { x: 0, y: 0 } },
    ];
    const d = detail(lines);
    // A selected edge picks its loop.
    const profile = extrudeProfile(d, [E3]);
    expect(profile).not.toBeNull();
    const saved = withExtrusion(d, X1, profile!.shapeId, 48);
    const s = size(new Box3().setFromObject(extrusionMeshes(saved)[0]!));
    expect([s.x, s.y, s.z].map((v) => Math.round(v * 1000) / 1000)).toEqual([10, 1.75, 48]);
  });

  it('extruding the same profile again takes the new length (one piece per profile)', () => {
    const d = withExtrusion(detail([shelf]), X1, R, 48);
    const again = withExtrusion(d, X2, R, 36);
    expect(again.extrusions).toEqual([{ id: X1, profileShapeId: R, length: 36 }]);
  });

  it('three draws no bevel: the geometry box is exactly the profile by the length', () => {
    const g = extrusionGeometry(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 1.75 },
        { x: 0, y: 1.75 },
      ],
      48,
    );
    g.computeBoundingBox();
    expect(g.boundingBox!.min.toArray()).toEqual([0, 0, 0]);
    expect(g.boundingBox!.max.toArray()).toEqual([10, 1.75, 48]);
  });

  it('a piece whose profile shape is gone is not shown', () => {
    const d = withExtrusion(detail([shelf]), X1, R, 48);
    expect(shownExtrusions({ ...d, shapes: [] })).toEqual([]);
  });

  it('the default length is the longest measure in the profile part\'s size ("1 3/4 × 10 × 48" → 48)', () => {
    const d: DetailData = {
      ...detail([shelf]),
      parts: [
        {
          id: P,
          name: 'White oak shelf',
          size: '1 3/4 × 10 × 48',
          qty: 1,
          existing: false,
          libraryPartId: null,
          shapeIds: [R],
        },
      ],
    };
    expect(defaultExtrudeLength(d, extrudeProfile(d, [])!)).toBe(48);
    // No part holds the shape: the length is typed.
    expect(defaultExtrudeLength(detail([shelf]), extrudeProfile(detail([shelf]), [])!)).toBeNull();
  });
});

describe('EZD-813 AC-EZD-813-2 an open profile leaves Extrude off', () => {
  const open: DetailShape[] = [
    { id: E1, role: 'cut', layer: L1, kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
    {
      id: E2,
      role: 'cut',
      layer: L1,
      kind: 'polyline',
      closed: false,
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 1.75 },
        { x: 0, y: 1.75 },
      ],
    },
    {
      id: E3,
      role: 'cut',
      layer: L1,
      kind: 'stroke',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 1.75 },
        { x: 0, y: 0 },
      ],
    },
  ];

  it('open lines, an open polyline and a raw stroke give no profile', () => {
    expect(extrudeProfile(detail(open), [])).toBeNull();
    expect(extrudeProfile(detail(open), [E1])).toBeNull();
    expect(extrudeProfile(detail(open), [E2])).toBeNull();
    expect(extrudeProfile(detail(open), [E3])).toBeNull();
  });

  it('with an open shape selected beside a closed one, Extrude is off; with nothing selected the one closed shape is taken', () => {
    const d = detail([...open, shelf]);
    expect(extrudeProfile(d, [E2])).toBeNull();
    expect(extrudeProfile(d, [])?.shapeId).toBe(R);
  });

  it('two closed shapes and none selected: off until one is selected', () => {
    const circle: DetailShape = { id: C, role: 'cut', layer: L1, kind: 'circle', center: { x: 20, y: 0 }, radius: 1 };
    const d = detail([shelf, circle]);
    expect(extrudeProfile(d, [])).toBeNull();
    expect(extrudeProfile(d, [C])?.shapeId).toBe(C);
  });

  it('a closed shape on a hidden layer is not present', () => {
    const d: DetailData = {
      ...detail([{ ...shelf, layer: L2 }]),
      layers: [
        { id: L1, name: 'Layer 1', visible: true, locked: false },
        { id: L2, name: 'Layer 2', visible: false, locked: false },
      ],
    };
    expect(extrudeProfile(d, [])).toBeNull();
  });
});

describe('EZD-813 the viewer card shows the offscreen pixels', () => {
  it('flips rows to top first and turns linear colour into sRGB', () => {
    // 1 × 2: bottom row linear 0, top row linear 255 and 55 (55/255 = 0.216 linear is sRGB mid grey 0.5, 128).
    const pixels = Uint8Array.from([0, 0, 0, 255, 255, 55, 0, 255]);
    const rows = toImageRows({ width: 1, height: 2, pixels });
    expect([...rows.slice(0, 4)]).toEqual([255, 128, 0, 255]);
    expect([...rows.slice(4, 8)]).toEqual([0, 0, 0, 255]);
  });
});
