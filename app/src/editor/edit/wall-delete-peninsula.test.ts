// EZD-3059 (ticket spec_ref: "Deleting the attached wall leaves the run in place as an island (the run is not hosted
// by the wall, so the delete cascade of EZD-3024 does not remove it)"; AC-EZD-3059-3). ROOM's west wall W (uid(4))
// has a peninsula attached to it, starting at (0, 48) along +x with two boxes. Deleting W keeps the run where it is
// and both boxes, clears attachedWallId (kind island again), asks nothing (W hosts nothing) and is one undo step.
// With a door on W too, the dialog counts only the door (1), and confirming clears the peninsula in the same edit.
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ConfirmChoice, ConfirmOptions } from '../../components/states/confirm-controller';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { F1, ROOM, uid, withOpening } from '../tools/test-utils/fixtures';
import { createEditController } from './edit-controller';
import { deleteHosted, wallDeleteChanges } from './wall-delete';

const W = uid(4);
const RUN = uid(70);
const A = uid(71);
const B = uid(72);
const pt = (x: number, y: number): Point => ({ x, y });

const value = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});

const boxData = (offset: number, position: Point) => ({
  geometry: { host: { kind: 'run', runId: RUN }, offset, position, rotation: 0 },
  status: 'new',
  level: F1,
  attributes: {
    code: 'B24',
    boxType: 'base',
    width: 24,
    depth: 24,
    height: 34.5,
    faceLayout: 'door_1',
    hingeSide: 'left',
    finishedEnds: 'none',
    catalogItemId: null,
    finish: null,
    group: 'base',
    counter: true,
  },
});

function model(withDoor = false): Map<string, ObjectValue> {
  const m = new Map(withDoor ? withOpening(ROOM, 50, 'door', 4, pt(0, 100)) : ROOM);
  m.set(
    RUN,
    value('cabinet_run', {
      geometry: { hostWallId: null, start: pt(0, 48), axis: pt(1, 0) },
      level: F1,
      attributes: { name: 'Island', base: [A, B], upper: [], kind: 'peninsula', attachedWallId: W },
    }),
  );
  m.set(A, value('cabinet_box', boxData(0, pt(12, 60))));
  m.set(B, value('cabinet_box', boxData(24, pt(36, 60))));
  for (const [id, v] of m) {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok) throw new Error(`fixture ${v.type} ${id} does not parse: ${r.issue.issue}`);
  }
  return m;
}

function selectionFake(initial: string[]) {
  let ui = { ids: [...initial], selectMore: false };
  const listeners = new Set<() => void>();
  const set = (next: readonly string[]) => {
    ui = { ids: [...next], selectMore: false };
    for (const l of [...listeners]) l();
  };
  return {
    getUi: () => ui,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    select: vi.fn(set),
    clear: vi.fn(() => set([])),
    selectTool: vi.fn(),
  };
}

function make(objects: Map<string, ObjectValue>, answer: ConfirmChoice) {
  const store = createModelStore({ objects });
  const asked: ConfirmOptions[] = [];
  const confirm = vi.fn(async (o: ConfirmOptions) => {
    asked.push(o);
    return answer;
  });
  const edit = createEditController({
    store,
    selection: selectionFake([W]),
    drawing: null,
    handle: { getCursor: () => null, screenToModel: (s) => s, getViewCenter: () => null },
    canEdit: true,
    confirm,
    floors: { getState: () => ({ chosenId: F1 }) } as never,
  });
  return { store, edit, confirm, asked };
}

const attrs = (o: Map<string, ObjectValue> | ReadonlyMap<string, ObjectValue>) =>
  o.get(RUN)!.data.attributes as Record<string, unknown>;
const geometry = (o: ReadonlyMap<string, ObjectValue>, id: string) =>
  o.get(id)!.data.geometry as Record<string, unknown>;

describe('EZD-3059 deleting the wall a peninsula is attached to', () => {
  it('AC-EZD-3059-3 the run and its boxes stay where they are; attachedWallId is cleared and it is an island', () => {
    const objects = model();
    expect(deleteHosted(objects, F1, [W])).toBe(0);
    const changes = wallDeleteChanges(objects, F1, [W], () => uid(200));
    expect(changes.find((c) => c.id === W)?.value).toBeNull();
    expect(changes.some((c) => c.id === A || c.id === B)).toBe(false);
    const run = changes.find((c) => c.id === RUN)!.value!;
    const a = run.data.attributes as Record<string, unknown>;
    expect('attachedWallId' in a).toBe(false);
    expect(a.kind).toBe('island');
    expect(a.base).toEqual([A, B]);
    expect((run.data.geometry as { start: Point }).start).toEqual(pt(0, 48));
  });

  it('AC-EZD-3059-3 through Delete: no question, one edit, undo brings the wall and the attachment back', async () => {
    const { store, edit, confirm } = make(model(), 'confirm');
    edit.deleteSelection();
    await vi.waitFor(() => expect(store.getState().objects.has(W)).toBe(false));
    expect(confirm).not.toHaveBeenCalled();
    const after = store.getState().objects;
    expect(after.has(RUN) && after.has(A) && after.has(B)).toBe(true);
    expect(attrs(after).attachedWallId).toBeUndefined();
    expect(attrs(after).kind).toBe('island');
    expect(geometry(after, A).position).toEqual(pt(12, 60));
    expect(store.getState().past).toHaveLength(1);
    store.undo();
    expect(store.getState().objects.has(W)).toBe(true);
    expect(attrs(store.getState().objects).attachedWallId).toBe(W);
    expect(attrs(store.getState().objects).kind).toBe('peninsula');
  });

  it('AC-EZD-3059-3 with a door on the wall: the count is the door alone, and confirming clears the peninsula too', async () => {
    const objects = model(true);
    expect(deleteHosted(objects, F1, [W])).toBe(1);
    const { store, edit, asked } = make(objects, 'confirm');
    edit.deleteSelection();
    await vi.waitFor(() => expect(store.getState().objects.has(W)).toBe(false));
    expect(asked[0]!.params).toEqual({ count: 1 });
    const after = store.getState().objects;
    expect(after.has(uid(50))).toBe(false);
    expect(after.has(RUN) && after.has(A) && after.has(B)).toBe(true);
    expect(attrs(after).attachedWallId).toBeUndefined();
    expect(store.getState().past).toHaveLength(1);
  });

  it("the wall selected with one of the peninsula's boxes: Delete clears the attachment and removes no cabinet", () => {
    const changes = wallDeleteChanges(model(), F1, [W, B], () => uid(200));
    const run = changes.filter((c) => c.id === RUN);
    expect(run).toHaveLength(1);
    const a = run[0]!.value!.data.attributes as Record<string, unknown>;
    expect('attachedWallId' in a).toBe(false);
    expect(a.base).toEqual([A, B]);
    expect(changes.some((c) => c.id === A || c.id === B)).toBe(false);
  });
});
