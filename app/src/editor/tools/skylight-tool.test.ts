// EZD-649 (AC-EZD-649-1 "A skylight placed on the RCP is in the drawing list of the plan and the RCP as a dashed
// rectangle with both diagonals, and survives reload"; phase-57 EZD-649 "Skylight and Tubular skylight placed on the
// RCP tab beside the attic hatch (EZD-507), a rectangle"; vault/build/assumptions/EZD-649.md Settled "Where skylights
// are placed and how they look", "RCP sheet optional"). Fixture: the 144 x 120 ROOM walls (tools test-utils) with the
// room drawn; no browser.
import { parseStoredObject, type DrawingItem, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import { rcpList } from '../ceiling/rcp';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { planDrawingList } from '../plan/batches';
import type { PlanPointerEvent } from '../plan/input';
import { DEVICE_TOOL_KINDS, createDeviceChoice } from './ceiling-device-tool';
import { deviceToolReceiver } from './ceiling-device-receiver';
import { placeCeilingDevice } from './fixture-tool';
import { F1, ROOM, idSeq, roomValue, uid } from './test-utils/fixtures';

const P = (x: number, y: number): Point => ({ x, y });
const at = P(72, 60);

function place(kind: 'skylight' | 'tubular') {
  const objects = new Map(ROOM);
  objects.set(uid(60), roomValue([P(0, 0), P(144, 0), P(144, 120), P(0, 120)], 'Family room', null));
  const store = createModelStore({ objects });
  const choice = createDeviceChoice();
  choice.set('access-panel', kind);
  const selected: string[][] = [];
  const receiver = deviceToolReceiver({
    store,
    tool: 'access-panel',
    choice,
    chosenFloor: () => F1,
    newStatus: () => 'new',
    newId: idSeq(900),
    select: (ids) => selected.push([...ids]),
    onMessage: () => undefined,
    place: placeCeilingDevice,
  });
  const before = new Set(store.getState().objects.keys());
  receiver({ kind: 'click', model: at } as unknown as PlanPointerEvent);
  const added = [...store.getState().objects.keys()].filter((id) => !before.has(id));
  return { store, added, selected };
}

const lines = (items: readonly DrawingItem[], id: string) =>
  items.filter(
    (i): i is Extract<DrawingItem, { kind: 'line' }> =>
      i.objectId.toLowerCase() === id.toLowerCase() && i.kind === 'line',
  );

/** Each line's ends, rounded and sorted, so the set of segments compares whatever the order. */
const segs = (ls: readonly Extract<DrawingItem, { kind: 'line' }>[]) =>
  ls
    .map((l) =>
      [l.from, l.to]
        .map((p) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`)
        .sort()
        .join(' '),
    )
    .sort();

function drawn(objects: Objects, id: string) {
  const floor = planDrawingList(objects, { extraItems: planDetailItems }, null, null)!;
  return { plan: lines(floor.items, id), rcp: lines(rcpList(floor, objects)!.items, id) };
}

describe('EZD-649 skylights in the Access panel tool, beside the attic hatch', () => {
  it('lists Skylight and Tubular skylight after the attic hatch', () => {
    expect(DEVICE_TOOL_KINDS['access-panel']).toEqual(['access_panel', 'attic_hatch', 'skylight', 'tubular']);
  });
});

describe('EZD-649 AC-1 a skylight placed on the RCP draws on the plan and the RCP and survives reload', () => {
  for (const kind of ['skylight', 'tubular'] as const) {
    it(`${kind}: a dashed rectangle with both diagonals, the same on the plan and the RCP, after reload too`, () => {
      const { store, added, selected } = place(kind);
      expect(added).toHaveLength(1);
      const id = added[0]!;
      expect(selected).toEqual([[id]]);
      const v = store.getState().objects.get(id)!;
      expect(v.type).toBe('skylight');
      const data = v.data as {
        status: string;
        attributes: { kind: string; width: number; depth: number; glazing: unknown };
        geometry: { center: Point; axis: Point };
      };
      expect(data.status).toBe('new');
      expect(data.attributes.kind).toBe(kind);
      expect(data.geometry.center).toEqual(at);
      expect(data.attributes.glazing).toBeNull();

      const { width: w, depth: d } = data.attributes;
      const x0 = at.x - w / 2;
      const x1 = at.x + w / 2;
      const y0 = at.y - d / 2;
      const y1 = at.y + d / 2;
      const want = segs(
        [
          [P(x0, y0), P(x1, y0)],
          [P(x1, y0), P(x1, y1)],
          [P(x1, y1), P(x0, y1)],
          [P(x0, y1), P(x0, y0)],
          [P(x0, y0), P(x1, y1)],
          [P(x1, y0), P(x0, y1)],
        ].map(([from, to]) => ({ kind: 'line', role: 'hidden', from, to }) as Extract<DrawingItem, { kind: 'line' }>),
      );

      const { plan, rcp } = drawn(store.getState().objects, id);
      expect(plan).toHaveLength(6);
      expect(plan.every((l) => l.role === 'hidden' && l.layer === 'new')).toBe(true);
      expect(segs(plan)).toEqual(want);
      expect(rcp).toEqual(plan);

      // Reload: the stored value (as JSON, as the database keeps it) reopens, parses and draws the same.
      const saved = JSON.parse(JSON.stringify([...store.getState().objects])) as [string, (typeof v)][];
      const reopened = new Map(saved);
      const back = reopened.get(id)!;
      const parsed = parseStoredObject({ id, type: back.type, schema_version: back.schemaVersion, data: back.data });
      expect(parsed.ok && parsed.object.type).toBe('skylight');
      const again = drawn(reopened, id);
      expect(again.plan).toEqual(plan);
      expect(again.rcp).toEqual(rcp);
    });
  }
});
