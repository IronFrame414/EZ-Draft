// EZD-3024 (AC-EZD-3024-1): the wall cascade rides in the lazy edit menu module, fetched once something is selected.
// A Delete pressed before that module has arrived waits for it and then asks, as any later Delete does: it never
// falls back to a delete that keeps the wall's openings. Its own file, so the module is not loaded before the test.
// The sample kitchen fixture (EZD-3001): its north wall hosts the window and the North wall run's 6 base and 4 upper
// boxes, 11 items. EZD-3014b: its 4 GFCI receptacles are hosted on it now (EZD-3008), so 15 items.
import {
  sampleKitchenModel,
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  type StoredObject,
} from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ConfirmOptions } from '../../components/states/confirm-controller';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { editMenuModule } from '../shared/edit-menu-module';
import { createEditController } from './edit-controller';

type Data = {
  geometry?: Record<string, unknown>;
  level?: string;
  attributes?: Record<string, unknown>;
};

const kitchen = sampleKitchenModel();
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const dataOf = (o: StoredObject) => o.data as Data;
const W = 145.5;
const NORTH = kitchen.find((o) => {
  if (o.type !== 'wall') return false;
  const g = dataOf(o).geometry as {
    start: { x: number; y: number };
    end: { x: number; y: number };
  };
  return g.start.x === 0 && g.start.y === D && g.end.x === W && g.end.y === D;
})!.id;
const run = kitchen.find(
  (o) => o.type === 'cabinet_run' && dataOf(o).attributes?.name === 'North wall',
)!;
const boxes = dataOf(run).attributes as { base: string[]; upper: string[] };
const WINDOW = kitchen.find(
  (o) => o.type === 'opening' && dataOf(o).geometry?.hostWallId === NORTH,
)!.id;
const receptacles = kitchen
  .filter((o) => o.type === 'device')
  .filter((o) => (dataOf(o).geometry as { host?: { wallId?: string } }).host?.wallId === NORTH)
  .map((o) => o.id);
const hosted = [WINDOW, ...boxes.base, ...boxes.upper, ...receptacles];

describe('EZD-3024 a Delete before the wall cascade has loaded', () => {
  it('waits for the module, asks with the count 15, and removes the wall and all 15 in one change', async () => {
    expect(receptacles).toHaveLength(4);
    expect(editMenuModule.peek()).toBeUndefined();
    const objects = new Map<string, ObjectValue>(
      kitchen.map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    );
    const store = createModelStore({ objects });
    const asked: ConfirmOptions[] = [];
    const confirm = vi.fn(async (o: ConfirmOptions) => {
      asked.push(o);
      return 'confirm' as const;
    });
    const edit = createEditController({
      store,
      selection: {
        getUi: () => ({ ids: [NORTH], selectMore: false }),
        subscribe: () => () => {},
        select: vi.fn(),
        clear: vi.fn(),
        selectTool: vi.fn(),
      } as never,
      drawing: null,
      handle: { getCursor: () => null, screenToModel: (s) => s, getViewCenter: () => null },
      canEdit: true,
      confirm,
      floors: { getState: () => ({ chosenId: floorId }) } as never,
    });
    edit.deleteSelection();
    // Nothing is deleted the old way while the module is on its way.
    expect(store.getState().objects.has(NORTH)).toBe(true);
    expect(store.getState().past).toHaveLength(0);
    await vi.waitFor(() => expect(store.getState().objects.has(NORTH)).toBe(false));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(asked[0]!.params).toEqual({ count: 15 });
    const after = store.getState().objects;
    for (const id of hosted) expect(after.has(id)).toBe(false);
    expect(store.getState().past).toHaveLength(1);
  });
});
