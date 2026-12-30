// EZD-3053 (decision "Spec Q9"; AC-EZD-3053-1 to -3): the sides of an island or peninsula run and each side's
// elevation. Hand figures from the sample kitchen (fixtures/sample-kitchen.ts): the island run starts at its back
// south-west corner and runs east (+x) with three base boxes B24, DB24, B24, 24" deep, at offsets 0, 24 and 48, so it
// is 72" long and 24" deep; its front is the axis's left (north). Its base height is the project default 34 1/2"
// (rule 2) and the counter 1 1/2" over it (rule 6): top at 36". The viewer's right on a side with outward normal n is
// (-n.y, n.x) (orientation.ts): from the front (n = +y) it is -x, so the front runs from the far end to the start (the
// last box first); from the back (n = -y) it is +x, model order; from the left (start) end (n = -x) it is -y, so the
// front edge is on the viewer's left; from the right (far) end (n = +x) it is +y, the back edge on the left.
// Dimension text is the length formatter's shape (face-dimensions.test.ts): 34 1/2" is 2' 10 1/2", 36" is 3' 0", 72" is 6' 0".
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type CabinetRunOverhang, type ModelObject } from '../schema';
import type { WallObject } from '../walls/wall';
import { runSideFaces } from './faces';
import { runSideElevation, type RunSideElevation } from './run-side-elevation';

function kitchen(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}
const levelOf = (objects: ModelObject[]) => objects.find((o) => o.type === 'floor')!.id;
const islandOf = (objects: ModelObject[]) =>
  objects.find((o) => o.type === 'cabinet_run' && o.data.attributes.name === 'Island')!;
const islandIds = (objects: ModelObject[]) => {
  const run = islandOf(objects);
  return run.type === 'cabinet_run' ? run.data.attributes.base : [];
};
const codeOf = (objects: ModelObject[], id: string) => {
  const o = objects.find((x) => x.id === id)!;
  return (o.data as unknown as { attributes: { code: string } }).attributes.code;
};

// The model with the island run's attributes changed by `edit`.
function withIsland(
  edit: (a: Extract<ModelObject, { type: 'cabinet_run' }>['data']['attributes']) => object,
): ModelObject[] {
  return kitchen().map((o) =>
    o.type === 'cabinet_run' && o.data.attributes.name === 'Island'
      ? ({ ...o, data: { ...o.data, attributes: edit(o.data.attributes) } } as ModelObject)
      : o,
  );
}
const overhang = (o: Partial<CabinetRunOverhang>): CabinetRunOverhang => ({
  front: 0,
  back: 0,
  left: 0,
  right: 0,
  ...o,
});

// The wall whose location line lies furthest west (smallest x) or east.
function wallAt(objects: ModelObject[], end: 'west' | 'east'): WallObject {
  const walls = objects.filter(
    (o): o is WallObject =>
      o.type === 'wall' && o.data.geometry.start.x === o.data.geometry.end.x,
  );
  return walls.sort((a, b) =>
    end === 'west'
      ? a.data.geometry.start.x - b.data.geometry.start.x
      : b.data.geometry.start.x - a.data.geometry.start.x,
  )[0]!;
}

const boxes = (e: RunSideElevation) => e.cabinets.map((c) => [c.objectId, c.x0, c.x1, c.bottom, c.top]);

describe('EZD-3053 runSideFaces', () => {
  it('AC-EZD-3053-1: the sample island gives four sides, front and back 72" wide, the ends 24" wide', () => {
    const objects = kitchen();
    const run = islandOf(objects);
    expect(
      runSideFaces(objects, levelOf(objects)).map((f) => [f.runId, f.side, f.kind, f.runName, f.width, f.height]),
    ).toEqual([
      [run.id, 'front', 'island', 'Island', 72, 36],
      [run.id, 'back', 'island', 'Island', 72, 36],
      [run.id, 'left', 'island', 'Island', 24, 36],
      [run.id, 'right', 'island', 'Island', 24, 36],
    ]);
  });

  it('AC-EZD-3053-2: a peninsula attached at its left (start) end gives front, back and right only', () => {
    const plain = kitchen();
    const west = wallAt(plain, 'west');
    const objects = withIsland((a) => ({ ...a, kind: 'peninsula', attachedWallId: west.id }));
    expect(runSideFaces(objects, levelOf(objects)).map((f) => f.side)).toEqual(['front', 'back', 'right']);
    expect(runSideElevation(objects, islandOf(objects).id, 'left')).toBeNull();
    expect(runSideElevation(objects, islandOf(objects).id, 'right')).not.toBeNull();
  });

  it('a peninsula attached at its far end loses its right end instead; one with no wall keeps all four', () => {
    const east = wallAt(kitchen(), 'east');
    const atEast = withIsland((a) => ({ ...a, kind: 'peninsula', attachedWallId: east.id }));
    expect(runSideFaces(atEast, levelOf(atEast)).map((f) => f.side)).toEqual(['front', 'back', 'left']);
    const free = withIsland((a) => ({ ...a, kind: 'peninsula' }));
    expect(runSideFaces(free, levelOf(free)).map((f) => f.side)).toEqual(['front', 'back', 'left', 'right']);
  });

  it('a wall run gives no sides, and another level lists none', () => {
    const objects = withIsland((a) => ({ ...a, kind: 'wall' }));
    expect(runSideFaces(objects, levelOf(objects))).toEqual([]);
    expect(runSideFaces(kitchen(), '00000000-0000-4000-8000-00000000ffff')).toEqual([]);
  });
});

describe('EZD-3053 runSideElevation', () => {
  it('AC-EZD-3053-1: the front shows B24, DB24, B24 far end first, 72" wide, boxes to 34 1/2" on a 4" toe kick, counter to 36"', () => {
    const objects = kitchen();
    const [a, b, c] = islandIds(objects) as [string, string, string];
    const e = runSideElevation(objects, islandOf(objects).id, 'front')!;
    expect(e.width).toBe(72);
    expect(boxes(e)).toEqual([
      [c, 0, 24, 0, 34.5],
      [b, 24, 48, 0, 34.5],
      [a, 48, 72, 0, 34.5],
    ]);
    expect(e.cabinets.map((x) => codeOf(objects, x.objectId))).toEqual(['B24', 'DB24', 'B24']);
    expect(e.cabinets.map((x) => x.toeKick)).toEqual([4, 4, 4]);
    // The front shows doors and drawers: the drawer base has three drawer faces.
    expect(e.cabinets[1]!.faces.filter((f) => f.kind === 'drawer')).toHaveLength(3);
    expect(e.cabinets[0]!.faces.some((f) => f.kind === 'door')).toBe(true);
    expect(e.counters.map((k) => [k.x0, k.x1, k.bottom, k.top])).toEqual([[0, 72, 34.5, 36]]);
    expect(e.counters[0]!.cabinetIds).toEqual([c, b, a]);
    expect(e.floorLine.from.y).toBe(0);
    expect(e.floorLine.from.x).toBeLessThan(0);
    expect(e.floorLine.to.x).toBeGreaterThan(72);
    expect(e.top).toBe(36);
  });

  it('AC-EZD-3053-1: the back shows the same boxes in the reverse order, as plain panels', () => {
    const objects = kitchen();
    const [a, b, c] = islandIds(objects) as [string, string, string];
    const e = runSideElevation(objects, islandOf(objects).id, 'back')!;
    expect(e.width).toBe(72);
    expect(boxes(e)).toEqual([
      [a, 0, 24, 0, 34.5],
      [b, 24, 48, 0, 34.5],
      [c, 48, 72, 0, 34.5],
    ]);
    for (const x of e.cabinets) {
      expect(x.faces.map((f) => [f.kind, f.x, f.y, f.width, f.height])).toEqual([
        ['panel', x.x0, 4, 24, 30.5],
      ]);
    }
    expect(e.counters.map((k) => [k.x0, k.x1, k.top])).toEqual([[0, 72, 36]]);
  });

  it('AC-EZD-3053-1: each end is 24" wide with a plain panel box to 34 1/2" and the counter at 36"', () => {
    const objects = kitchen();
    const [a, , c] = islandIds(objects) as [string, string, string];
    const left = runSideElevation(objects, islandOf(objects).id, 'left')!;
    const right = runSideElevation(objects, islandOf(objects).id, 'right')!;
    expect(left.width).toBe(24);
    expect(right.width).toBe(24);
    expect(boxes(left)).toEqual([[a, 0, 24, 0, 34.5]]);
    expect(boxes(right)).toEqual([[c, 0, 24, 0, 34.5]]);
    for (const e of [left, right]) {
      expect(e.cabinets[0]!.faces.map((f) => f.kind)).toEqual(['panel']);
      expect(e.counters.map((k) => [k.x0, k.x1, k.bottom, k.top])).toEqual([[0, 24, 34.5, 36]]);
    }
  });

  it('AC-EZD-3053-3: with overhang back 12 the ends show the slab 36" wide and the back has the counter in front', () => {
    const objects = withIsland((a) => ({ ...a, overhang: overhang({ back: 12 }) }));
    const id = islandOf(objects).id;
    const left = runSideElevation(objects, id, 'left')!;
    const right = runSideElevation(objects, id, 'right')!;
    expect(left.width).toBe(36);
    expect(right.width).toBe(36);
    // From the left end the back is on the viewer's right; from the right end on their left.
    expect(left.cabinets.map((c) => [c.x0, c.x1])).toEqual([[0, 24]]);
    expect(right.cabinets.map((c) => [c.x0, c.x1])).toEqual([[12, 36]]);
    for (const e of [left, right]) expect(e.counters.map((k) => [k.x0, k.x1, k.top])).toEqual([[0, 36, 36]]);

    const back = runSideElevation(objects, id, 'back')!;
    expect(back.width).toBe(72);
    expect(back.counters.map((k) => [k.x0, k.x1, k.towardViewer])).toEqual([[0, 72, 12]]);
    // Drawn after the panels: the counter's items come last before the dimensions.
    const counterId = back.counters[0]!.items[0]!;
    const lastPanel = back.cabinets[back.cabinets.length - 1]!.items.at(-1)!;
    expect(back.items.indexOf(counterId)).toBeGreaterThan(back.items.indexOf(lastPanel));
    expect(runSideElevation(objects, id, 'front')!.counters[0]!.towardViewer).toBe(0);
  });

  it('end overhangs widen the front and back: left 6 and right 10 make 88", the front mirrored', () => {
    const objects = withIsland((a) => ({ ...a, overhang: overhang({ left: 6, right: 10 }) }));
    const [a, , c] = islandIds(objects) as [string, string, string];
    const id = islandOf(objects).id;
    const front = runSideElevation(objects, id, 'front')!;
    // Front: the far (right) end is on the viewer's left, so its 10" comes first: x = 82 - u.
    expect(front.width).toBe(88);
    expect(boxes(front)[0]).toEqual([c, 10, 34, 0, 34.5]);
    expect(boxes(front)[2]).toEqual([a, 58, 82, 0, 34.5]);
    expect(front.counters.map((k) => [k.x0, k.x1])).toEqual([[0, 88]]);
    // Back: the start (left) end on the viewer's left: x = 6 + u.
    const back = runSideElevation(objects, id, 'back')!;
    expect(boxes(back)[0]).toEqual([a, 6, 30, 0, 34.5]);
    expect(back.counters.map((k) => [k.x0, k.x1])).toEqual([[0, 88]]);
    // The ends keep the run's 24" depth (no front or back overhang).
    expect(runSideElevation(objects, id, 'left')!.width).toBe(24);
  });

  it("the run's own base height sets the boxes and the counter", () => {
    const objects = withIsland((a) => ({ ...a, baseHeight: 40.5 }));
    const e = runSideElevation(objects, islandOf(objects).id, 'front')!;
    expect(e.cabinets.map((c) => c.top)).toEqual([40.5, 40.5, 40.5]);
    expect(e.counters[0]!.top).toBe(42);
  });

  it('dimensions: base height 34 1/2, counter height 36 and the overall length 72', () => {
    const objects = kitchen();
    const e = runSideElevation(objects, islandOf(objects).id, 'front')!;
    expect(e.dimensions.map((d) => [d.kind, d.length])).toEqual([
      ['base_cabinet_height', 34.5],
      ['counter_height', 36],
      ['inside_length', 72],
    ]);
    expect(e.dimensions.map((d) => d.text)).toEqual([`2' 10 1/2"`, `3' 0"`, `6' 0"`]);
    const end = runSideElevation(objects, islandOf(objects).id, 'right')!;
    expect(end.dimensions.find((d) => d.kind === 'inside_length')!.length).toBe(24);
  });

  it('a wall run or a missing run has no run side elevation', () => {
    const objects = kitchen();
    const north = objects.find((o) => o.type === 'cabinet_run' && o.data.attributes.name === 'North wall')!;
    expect(runSideElevation(objects, north.id, 'front')).toBeNull();
    expect(runSideElevation(objects, '00000000-0000-4000-8000-00000000ffff', 'front')).toBeNull();
  });
});
