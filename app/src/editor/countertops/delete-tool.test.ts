// EZD-2113 (S04b Controls "Delete / Backspace | Global | Deletes selected piece, seam or cutout"; AC-EZD-2113-1, -2,
// -3). On the EZD-412 two-run L kitchen (test-fixture), Trace makes A (back wall, 144 x 25 1/2 = 3672 sq in) and B
// (left return, 25 1/2 x 63). A seam on A at x = 100 (EZD-413 worked example) makes A 100 x 25 1/2, B 44 x 25 1/2
// and the old B becomes C; taking the seam out gives back A 144 x 25 1/2 (3672 sq in = 25.5 sq ft) and B, two rows
// in the top schedule. A 30 x 16 sink placed on A leaves the top's area 3672 sq in (as built, countertopPieceAreaSqIn is
// the outline area; assumption EZD-2113), which it still reads once the sink is deleted.
// AC-EZD-2113-4 (the gate passes): the gate's test step runs this file with packages/geometry countertops/
// seam.test.ts, and its e2e step runs app/e2e/countertops-delete.spec.ts; the gate passes only when all three do.
import { countertopScheduleRows, countertopSeamCount, parseStoredObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../model/model-store';
import { modelObjects } from '../cabinets/cabinet-view';
import { countertopSeamChanges } from './seam-tool';
import { countertopCutoutChanges } from './cutout-tool';
import { countertopPieces, countertopTraceChanges, countertopTraceDefaults } from './trace-tool';
import {
  countertopCanDelete,
  countertopCutoutDeleteChanges,
  countertopPieceDeleteChanges,
  countertopSeamDeleteChanges,
  countertopSeamOfEdge,
} from './delete-tool';
import { CT_FLOOR, ctId as id, twoRunModel } from './test-fixture';

const counter = (start: number) => {
  let n = start;
  return () => id(n++);
};

function traced() {
  const store = createModelStore({ objects: twoRunModel() });
  const r = countertopTraceChanges(
    modelObjects(store.getState().objects),
    CT_FLOOR,
    countertopTraceDefaults(null),
    counter(100),
  );
  store.applyEdit(r.changes);
  return store;
}
type Store = ReturnType<typeof traced>;

const objectsOf = (store: Store) => modelObjects(store.getState().objects);
const pieces = (store: Store) => countertopPieces(objectsOf(store), CT_FLOOR);
const size = (o: readonly Point[]) => {
  const xs = o.map((p) => p.x);
  const ys = o.map((p) => p.y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
};
const listed = (store: Store) =>
  pieces(store)
    .map((p) => ({ id: p.id, label: p.data.attributes.label, size: size(p.data.geometry.outline) }))
    .sort((a, b) => a.label.localeCompare(b.label));
const schedule = (store: Store) =>
  countertopScheduleRows(pieces(store).map((p) => p.data))
    .map((r) => [r.label, r.areaSqIn] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));
const allValid = (store: Store) =>
  [...store.getState().objects.entries()].every(
    ([oid, v]) => parseStoredObject({ id: oid, type: v.type, schema_version: v.schemaVersion, data: v.data }).ok,
  );

function seamed() {
  const store = traced();
  store.applyEdit(countertopSeamChanges(objectsOf(store), CT_FLOOR, { x: 100.2, y: 12 }, 0.5, counter(200)).changes);
  return store;
}
const seamIdOf = (store: Store) =>
  pieces(store)
    .flatMap((p) => p.data.attributes.edges)
    .find((e) => e.seamId !== undefined)!.seamId!;

describe('EZD-2113 Delete a seam', () => {
  it('AC-EZD-2113-1: the two pieces read as one again, one schedule row with the joined area; one undo brings the seam back', () => {
    const store = seamed();
    expect(listed(store).map((p) => p.label)).toEqual(['A', 'B', 'C']);
    const before = store.getState().objects;
    const seam = seamIdOf(store);
    const r = countertopSeamDeleteChanges(objectsOf(store), CT_FLOOR, seam);
    expect(r.id).toBe(id(100));
    store.applyEdit(r.changes);
    expect(listed(store)).toEqual([
      { id: id(100), label: 'A', size: [144, 25.5] },
      { id: id(101), label: 'B', size: [25.5, 63] },
    ]);
    expect(schedule(store).map(([l]) => l)).toEqual(['A', 'B']);
    expect(schedule(store)[0]![1]).toBeCloseTo(3672, 9);
    expect(countertopSeamCount(pieces(store).map((p) => p.data))).toBe(0);
    expect(pieces(store).find((p) => p.id === id(100))!.data.geometry.outline).toHaveLength(4);
    expect(allValid(store)).toBe(true);

    store.undo();
    expect(store.getState().objects).toEqual(before);
    expect(listed(store).map((p) => p.label)).toEqual(['A', 'B', 'C']);
    expect(countertopSeamCount(pieces(store).map((p) => p.data))).toBe(1);
  });

  it('a selected edge is a seam only when it carries one', () => {
    const store = seamed();
    const a = pieces(store).find((p) => p.id === id(100))!;
    const k = a.data.attributes.edges.findIndex((e) => e.seamId !== undefined);
    expect(countertopSeamOfEdge(objectsOf(store), id(100), k)).toBe(seamIdOf(store));
    expect(countertopSeamOfEdge(objectsOf(store), id(100), (k + 1) % 4)).toBeNull();
    expect(countertopSeamOfEdge(objectsOf(store), id(100), null)).toBeNull();
  });
});

describe('EZD-2113 Delete a cutout', () => {
  it('AC-EZD-2113-2: the cutout is gone and the area reads its value without it; one undo brings it back', () => {
    const store = traced();
    const placed = countertopCutoutChanges(
      objectsOf(store),
      CT_FLOOR,
      { x: 50, y: 12 },
      { kind: 'sink', width: 30, depth: 16 },
      counter(300),
      0.5,
    );
    expect(placed.cutoutId).not.toBeNull();
    store.applyEdit(placed.changes);
    const a = () => pieces(store).find((p) => p.id === id(100))!.data;
    expect(a().attributes.cutouts).toHaveLength(1);
    const withCutout = store.getState().objects;

    expect(store.applyEdit(countertopCutoutDeleteChanges(objectsOf(store), id(100), placed.cutoutId!))).toHaveLength(1);
    expect(a().attributes.cutouts ?? []).toEqual([]);
    expect(schedule(store)[0]).toEqual(['A', 3672]);
    expect(allValid(store)).toBe(true);

    store.undo();
    expect(store.getState().objects).toEqual(withCutout);
    expect(a().attributes.cutouts?.map((c) => c.id)).toEqual([placed.cutoutId]);
  });

  it('a cutout that is not there deletes nothing', () => {
    expect(countertopCutoutDeleteChanges(objectsOf(traced()), id(100), id(999))).toEqual([]);
  });
});

describe('EZD-2113 Delete a piece', () => {
  it('AC-EZD-2113-3: the piece, its edges and its schedule row are gone; one undo brings it back', () => {
    const store = traced();
    const before = store.getState().objects;
    store.applyEdit(countertopPieceDeleteChanges(objectsOf(store), CT_FLOOR, id(100)));
    expect(store.getState().objects.has(id(100))).toBe(false);
    // The left return is lettered A again, the only row in the schedule.
    expect(listed(store)).toEqual([{ id: id(101), label: 'A', size: [25.5, 63] }]);
    expect(schedule(store).map(([l]) => l)).toEqual(['A']);
    expect(allValid(store)).toBe(true);
    store.undo();
    expect(store.getState().objects).toEqual(before);
  });

  it("deleting one side of a seam leaves no seam: the other piece's seam side becomes an open end", () => {
    const store = seamed();
    // B (id 201) is the 44" part right of the seam.
    store.applyEdit(countertopPieceDeleteChanges(objectsOf(store), CT_FLOOR, id(201)));
    expect(listed(store).map((p) => [p.id, p.label])).toEqual([
      [id(100), 'A'],
      [id(101), 'B'],
    ]);
    expect(countertopSeamCount(pieces(store).map((p) => p.data))).toBe(0);
    const a = pieces(store).find((p) => p.id === id(100))!.data;
    const end = a.attributes.edges.find((_, i) => {
      const p = a.geometry.outline[i]!;
      const q = a.geometry.outline[(i + 1) % a.geometry.outline.length]!;
      return p.x === 100 && q.x === 100;
    });
    expect(end).toEqual({ kind: 'exposed', overhang: 0, backsplashHeight: null, profileId: null });
    expect(allValid(store)).toBe(true);
  });

  it('a piece that is not there deletes nothing', () => {
    expect(countertopPieceDeleteChanges(objectsOf(traced()), CT_FLOOR, id(999))).toEqual([]);
  });
});

// EZD-2169 (AC-EZD-2169-2): the tablet bar's Delete is live exactly when the Delete key would delete: Edit model and
// the lock, no outline drawn, chip typed into or corner dragged, and a cutout, seam edge or piece picked.
describe('EZD-2169 countertopCanDelete', () => {
  const base = { editing: true, busy: false, cutout: false, seam: false, piece: false };
  it('is off with nothing picked', () => {
    expect(countertopCanDelete(base)).toBe(false);
  });
  it('is on with a cutout, a seam edge or a piece picked', () => {
    expect(countertopCanDelete({ ...base, cutout: true, piece: true })).toBe(true);
    expect(countertopCanDelete({ ...base, seam: true, piece: true })).toBe(true);
    expect(countertopCanDelete({ ...base, piece: true })).toBe(true);
  });
  it('is off without Edit model and the lock, or while drawing, typing or dragging', () => {
    expect(countertopCanDelete({ ...base, editing: false, piece: true })).toBe(false);
    expect(countertopCanDelete({ ...base, busy: true, piece: true })).toBe(false);
  });
});
