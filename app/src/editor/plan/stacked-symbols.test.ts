// EZD-3085 (2.5D build spec "Generated views > Working plan": "Stacked symbols are offset with leaders, the same as on
// sheets"; ticket: "Only the symbols shown ... with the plan's visible layers are stacked together", "Selecting or
// dragging a moved symbol on the working plan acts on the device at its true location"; AC-EZD-3085-3, -4). Expected
// values: the sample kitchen's west wall switch (48") and receptacle (16") at offset 79 3/4", the wall along x 0 with
// the room on its right face, which is the wall's line, so offset s is plan point (0, s); the 10" rule moves the one
// with the larger id (EZD-3084 tie order) to (0, 89 3/4").
import { describe, expect, it, vi } from 'vitest';
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { existingDetailItems } from '../ceiling/detail-marks';
import type { PhaseFilter } from '../../lib/plan/phase-view';
import { createPickIndex } from '../selection/pick-index';
import { clickOutcome, initialMoveToolState, reduceMoveTool } from '../tools/move-tool';
import type { Objects } from '../model/patches';
import { planDrawingList } from './batches';

type Device = Extract<ModelObject, { type: 'device' }>;

function kitchen() {
  const stored = sampleKitchenModel();
  const objects: Objects = new Map(
    stored.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]),
  );
  const parsed = stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error('parse');
    return r.object;
  });
  const level = parsed.find((o) => o.type === 'floor')!.id;
  const west = parsed.find(
    (o) => o.type === 'wall' && o.data.geometry.start.x === 0 && o.data.geometry.end.x === 0,
  )!;
  const at79 = (kind: string) =>
    parsed.find(
      (o): o is Device =>
        o.type === 'device' &&
        o.data.attributes.kind === kind &&
        o.data.geometry.host?.kind === 'wall' &&
        o.data.geometry.host.wallId === west.id &&
        o.data.geometry.host.offset === 79.75,
    )!;
  const sw = at79('switch_single');
  const rec = at79('receptacle_duplex');
  const [stays, moves] = sw.id < rec.id ? [sw, rec] : [rec, sw];
  return { objects, parsed, level, sw, rec, stays, moves };
}

const details = { extraItems: (objs: readonly ModelObject[], _l: string, pt: number) => existingDetailItems(objs, pt) };
const hiding = (id: string): PhaseFilter => ({
  version: () => 1,
  shown: () => true,
  shownObject: (_type, _status, _kind, objectId) => objectId?.toLowerCase() !== id.toLowerCase(),
});

describe('EZD-3085 stacked symbols on the working plan', () => {
  it('AC-EZD-3085-3: the plan draws the same offset and leader as the sheets', () => {
    const { objects, moves } = kitchen();
    const list = planDrawingList(objects, details, null, null)!;
    expect(list.stackedSymbols).toEqual([{ id: moves.id, at: { x: 0, y: 89.75 }, trueAt: { x: 0, y: 79.75 } }]);
    expect(
      list.items.filter(
        (i) => i.objectId === moves.id && i.kind === 'line' && i.from.x === 0 && i.from.y === 79.75 && i.to.y === 89.75,
      ),
    ).toHaveLength(1);
  });

  it('AC-EZD-3085-3: with the switch hidden only the receptacle shows, at its true offset with no leader', () => {
    const { objects, sw, rec } = kitchen();
    const list = planDrawingList(objects, details, hiding(sw.id), null)!;
    expect(list.stackedSymbols).toBeUndefined();
    expect(list.items.some((i) => i.objectId === sw.id)).toBe(false);
    const alone = planDrawingList(
      new Map([...objects].filter(([id]) => id !== sw.id)),
      details,
      null,
      null,
    )!;
    const recItems = list.items.filter((i) => i.objectId === rec.id);
    expect(recItems.length).toBeGreaterThan(0);
    expect(recItems).toEqual(alone.items.filter((i) => i.objectId === rec.id));
    // No leader: no line of the receptacle runs along the wall face from its true place.
    expect(recItems.some((i) => i.kind === 'line' && i.from.y === 79.75 && i.to.y !== 79.75 && i.from.x === 0 && i.to.x === 0)).toBe(false);
  });

  it('AC-EZD-3085-4: the stored offsets are unchanged after the plan is drawn', () => {
    const { objects } = kitchen();
    const before = structuredClone([...objects]);
    planDrawingList(objects, details, null, null);
    expect([...objects]).toEqual(before);
  });

  it('a click on the moved symbol selects that device; a drag moves it from its true offset', async () => {
    const { objects, parsed, level, stays, moves } = kitchen();
    const index = createPickIndex();
    index.sync(objects, level, []);
    // The hosted-device pick module loads on first need.
    await vi.waitFor(() => expect(index.pick({ x: 1, y: 89.75 }, 2)).toContain(moves.id));
    expect(index.pick({ x: 1, y: 89.75 }, 2)).not.toContain(stays.id);
    expect(index.pick({ x: 1, y: 79.75 }, 2)).toContain(stays.id);
    expect(index.pick({ x: 1, y: 79.75 }, 2)).not.toContain(moves.id);
    // The Move tool: a press on the moved symbol and a release there, with no drag, selects it and moves nothing.
    const picked = index.pick({ x: 1, y: 89.75 }, 2);
    const pressed = reduceMoveTool(initialMoveToolState(), {
      type: 'press',
      at: { x: 1, y: 89.75 },
      selected: [],
      picked,
    });
    expect(pressed.select).toEqual([moves.id]);
    expect(reduceMoveTool(pressed.state, { type: 'release', at: { x: 1, y: 89.75 }, dragged: false }).commit).toBeNull();
    // A drag of 6" up the wall from the moved symbol moves the device from its stored 79 3/4" to 85 3/4".
    const moved = reduceMoveTool(pressed.state, { type: 'move', at: { x: 1, y: 95.75 } });
    const released = reduceMoveTool(moved.state, { type: 'release', at: { x: 1, y: 95.75 }, dragged: true });
    expect(released.commit).toEqual({ ids: [moves.id], delta: { x: 0, y: 6 }, drag: true });
    const outcome = clickOutcome(parsed, released.commit!.ids, released.commit!.delta);
    expect(outcome.ok).toBe(true);
    const changed = outcome.ok ? outcome.changed : [];
    expect(changed.map((o) => o.id)).toEqual([moves.id]);
    expect((changed[0] as Device).data.geometry.host).toMatchObject({ kind: 'wall', offset: 85.75 });
  });

  it('with the switch hidden the receptacle picks at its true place', async () => {
    const { objects, level, sw, rec } = kitchen();
    const index = createPickIndex();
    index.sync(objects, level, [], hiding(sw.id));
    await vi.waitFor(() => expect(index.pick({ x: 1, y: 79.75 }, 2)).toContain(rec.id));
    expect(index.pick({ x: 1, y: 89.75 }, 2)).not.toContain(rec.id);
  });

  it('when the stayed device moves away, the moved one is placed again at its true offset', async () => {
    const { objects, level, stays, moves } = kitchen();
    const index = createPickIndex();
    index.sync(objects, level, []);
    await vi.waitFor(() => expect(index.pick({ x: 1, y: 89.75 }, 2)).toContain(moves.id));
    const v = objects.get(stays.id)!;
    const data = structuredClone(v.data) as { geometry: { host: { offset: number } } };
    data.geometry.host.offset = 140;
    const next = new Map(objects);
    next.set(stays.id, { ...v, data: data as unknown as Record<string, unknown> });
    index.sync(next, level, [stays.id]);
    expect(index.pick({ x: 1, y: 79.75 }, 2)).toContain(moves.id);
    expect(index.pick({ x: 1, y: 89.75 }, 2)).not.toContain(moves.id);
  });
});
