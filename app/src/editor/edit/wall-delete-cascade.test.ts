// EZD-3024 (2.5D build spec "Input and editing > Editing": "Deleting a wall deletes the openings, cabinets and devices
// it hosts; the user is warned with the count first"; AC-EZD-3024-1 to -4). The sample kitchen fixture (EZD-3001):
// its north wall hosts the window and the North wall run's 6 base and 4 upper boxes, 11 items. A real model store;
// the selection, the handle and the confirm dialog are fakes.
// EZD-3014b: the sample kitchen's wall devices are hosted on their walls now (EZD-3008), so the north wall also hosts
// its 4 GFCI receptacles: 1 + 6 + 4 + 4 = 15 items (AC-EZD-3024-1 counted 11 before they had a host).
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  sampleKitchenModel,
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  type StoredObject,
} from '@ezdraft/geometry';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ConfirmChoice, ConfirmOptions } from '../../components/states/confirm-controller';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createT, type Message } from '../../lib/messages';
import { catalogFor, type MessageKey } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { deleteHosted, wallDeleteChanges } from './wall-delete';
import { createEditController } from './edit-controller';
import { editMenuModule } from '../shared/edit-menu-module';

type Data = Record<string, unknown> & { geometry?: Record<string, unknown>; level?: string };

const toMap = (list: readonly StoredObject[]): Map<string, ObjectValue> =>
  new Map(
    list.map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );

const kitchen = sampleKitchenModel();
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const dataOf = (o: StoredObject) => o.data as Data;
const wallAt = (sx: number, sy: number, ex: number, ey: number) =>
  kitchen.find((o) => {
    if (o.type !== 'wall') return false;
    const g = dataOf(o).geometry as {
      start: { x: number; y: number };
      end: { x: number; y: number };
    };
    return g.start.x === sx && g.start.y === sy && g.end.x === ex && g.end.y === ey;
  })!.id;
const W = 145.5;
const NORTH = wallAt(0, D, W, D);
const WEST = wallAt(0, 0, 0, D);
const runNamed = (name: string) =>
  kitchen.find(
    (o) => o.type === 'cabinet_run' && (dataOf(o).attributes as { name: string }).name === name,
  )!;
const rows = (o: StoredObject) => dataOf(o).attributes as { base: string[]; upper: string[] };
const northRun = runNamed('North wall');
const WINDOW = kitchen.find(
  (o) => o.type === 'opening' && (dataOf(o).attributes as { kind: string }).kind === 'window',
)!.id;
const DOOR = kitchen.find(
  (o) => o.type === 'opening' && (dataOf(o).attributes as { kind: string }).kind === 'door',
)!.id;

const extraId = (n: number) =>
  `5a3d0000-0000-4000-8000-${(0xf00 + n).toString(16).padStart(12, '0')}`;
const device = (
  n: number,
  kind: string,
  point: { x: number; y: number },
  host: unknown,
): StoredObject => {
  const o: StoredObject = {
    id: extraId(n),
    type: 'device',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { geometry: { point, host }, status: 'new', level: floorId, attributes: { kind } },
  };
  // A fixture that did not parse would be skipped by the delete and prove nothing.
  expect(parseStoredObject(o).ok).toBe(true);
  return o;
};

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

function make(objects: Map<string, ObjectValue>, selected: string[], answer: ConfirmChoice) {
  const store = createModelStore({ objects });
  const asked: ConfirmOptions[] = [];
  const confirm = vi.fn(async (o: ConfirmOptions) => {
    asked.push(o);
    return answer;
  });
  const edit = createEditController({
    store,
    selection: selectionFake(selected),
    drawing: null,
    handle: { getCursor: () => null, screenToModel: (s) => s, getViewCenter: () => null },
    canEdit: true,
    confirm,
    floors: { getState: () => ({ chosenId: floorId }) } as never,
  });
  // The question is asked at once; the answer comes after a tick or two.
  const settle = async () => {
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
    await flush();
  };
  return { store, edit, confirm, asked, settle };
}

const t = createT('en', catalogFor('office', 'en') as Readonly<Record<MessageKey, Message>>);

const flush = () => new Promise((r) => setTimeout(r, 0));

const onWall = (wallId: string) =>
  kitchen
    .filter((o) => o.type === 'device')
    .filter((o) => (dataOf(o).geometry as { host?: { wallId?: string } }).host?.wallId === wallId)
    .map((o) => o.id);
const northReceptacles = onWall(NORTH);
const northHosted = [WINDOW, ...rows(northRun).base, ...rows(northRun).upper, ...northReceptacles];

describe('EZD-3024 deleting a wall deletes what it hosts', () => {
  // In the editor the module is fetched as soon as something is selected; here it is loaded before the tests.
  beforeAll(async () => {
    await editMenuModule.load();
  });

  it('fixture: the north wall run holds 6 base and 4 upper boxes, each hosted on the north wall', () => {
    expect(rows(northRun).base).toHaveLength(6);
    expect(rows(northRun).upper).toHaveLength(4);
    for (const id of [...rows(northRun).base, ...rows(northRun).upper]) {
      const box = kitchen.find((o) => o.id === id)!;
      expect((dataOf(box).geometry as { host: { wallId: string } }).host.wallId).toBe(NORTH);
    }
  });

  it('fixture: the north wall hosts its 4 GFCI receptacles (EZD-3014b)', () => {
    expect(northReceptacles).toHaveLength(4);
  });

  it('AC-EZD-3024-1: the north wall hosts 15 items; the dialog states 15, and confirming removes the wall and all 15 in one change', async () => {
    const objects = toMap(kitchen);
    expect(deleteHosted(objects, floorId, [NORTH])).toBe(15);
    const { store, edit, confirm, asked, settle } = make(objects, [NORTH], 'confirm');
    edit.deleteSelection();
    await settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(asked[0]!.params).toEqual({ count: 15 });
    expect(asked[0]!.message).toBe('office.selection.delete_hosted_message');
    expect(t(asked[0]!.message!, asked[0]!.params)).toBe(
      'This wall hosts 15 items. They will be deleted too.',
    );
    const after = store.getState().objects;
    expect(after.has(NORTH)).toBe(false);
    for (const id of northHosted) expect(after.has(id)).toBe(false);
    expect(store.getState().past).toHaveLength(1);
  });

  it('AC-EZD-3024-1: the change set holds the wall, the window, the 10 boxes and the 4 receptacles; the north run stays with empty rows', () => {
    const changes = wallDeleteChanges(toMap(kitchen), floorId, [NORTH], () => extraId(99));
    const removed = new Set(changes.filter((c) => c.value === null).map((c) => c.id));
    for (const id of [NORTH, ...northHosted]) expect(removed.has(id)).toBe(true);
    expect(removed.has(northRun.id)).toBe(false);
    const run = changes.find((c) => c.id === northRun.id)!.value!.data as {
      attributes: { base: string[]; upper: string[] };
    };
    expect(run.attributes.base).toEqual([]);
    expect(run.attributes.upper).toEqual([]);
    // The door on the west wall is not re-hosted onto anything and is not removed.
    expect(changes.some((c) => c.id === DOOR)).toBe(false);
  });

  it('AC-EZD-3024-2: one undo restores the wall and all 15 items with their offsets and heights unchanged', async () => {
    const objects = toMap(kitchen);
    const { store, edit, settle } = make(objects, [NORTH], 'confirm');
    edit.deleteSelection();
    await settle();
    store.undo();
    const back = store.getState().objects;
    for (const id of [NORTH, northRun.id, ...northHosted])
      expect(back.get(id)).toEqual(objects.get(id));
    const win = back.get(WINDOW)!.data as {
      geometry: { offset: number };
      attributes: { sillHeight: number };
    };
    expect(win.geometry.offset).toBe(108);
    expect(win.attributes.sillHeight).toBe(44);
    const upperOffsets = rows(northRun).upper.map(
      (id) => (back.get(id)!.data as { geometry: { offset: number } }).geometry.offset,
    );
    expect(upperOffsets).toEqual([0, 48, 66, 126]);
    const heights = rows(northRun).base.map(
      (id) => (back.get(id)!.data as { attributes: { height: number } }).attributes.height,
    );
    expect(heights).toEqual([34.5, 34.5, 34.5, 34.5, 34.5, 34.5]);
  });

  it('AC-EZD-3024-3: cancelling the dialog changes nothing', async () => {
    const objects = toMap(kitchen);
    const { store, edit, confirm, settle } = make(objects, [NORTH], 'cancel');
    edit.deleteSelection();
    await settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(store.getState().objects).toBe(objects);
    expect(store.getState().past).toHaveLength(0);
  });

  it('AC-EZD-3024-3: deleting a wall that hosts nothing shows no dialog and deletes at once', () => {
    // The demo part of the south wall hosts no opening, no cabinet and no device (EZD-3014b: the non-demo part hosts
    // the switch and a receptacle now).
    const SOUTH = wallAt(0, 0, 90, 0);
    const objects = toMap(kitchen);
    expect(deleteHosted(objects, floorId, [SOUTH])).toBe(0);
    const { store, edit, confirm } = make(objects, [SOUTH], 'confirm');
    edit.deleteSelection();
    expect(confirm).not.toHaveBeenCalled();
    expect(store.getState().objects.has(SOUTH)).toBe(false);
  });

  it('AC-EZD-3024-4: floor and ceiling devices near the wall and cabinets on other walls are not removed', async () => {
    const floorDevice = device(1, 'receptacle_floor', { x: 60, y: D - 6 }, { kind: 'floor' });
    const ceilingDevice = device(2, 'recessed_light', { x: 60, y: D - 6 }, { kind: 'ceiling' });
    const objects = toMap([...kitchen, floorDevice, ceilingDevice]);
    expect(deleteHosted(objects, floorId, [NORTH])).toBe(15);
    const { store, edit, settle } = make(objects, [NORTH], 'confirm');
    edit.deleteSelection();
    await settle();
    const after = store.getState().objects;
    expect(after.has(NORTH)).toBe(false);
    expect(after.get(floorDevice.id)).toEqual(objects.get(floorDevice.id));
    expect(after.get(ceilingDevice.id)).toEqual(objects.get(ceilingDevice.id));
    for (const name of ['Refrigerator', 'Pantry', 'Island']) {
      const run = runNamed(name);
      expect(after.get(run.id)).toEqual(objects.get(run.id));
      for (const id of [...rows(run).base, ...rows(run).upper])
        expect(after.get(id)).toEqual(objects.get(id));
    }
    expect(after.get(DOOR)).toEqual(objects.get(DOOR));
  });

  it('a device hosted on the wall is counted and removed; one on another wall stays', async () => {
    const onNorth = device(
      3,
      'receptacle_duplex',
      { x: 30, y: D },
      {
        kind: 'wall',
        wallId: NORTH,
        side: 'right',
        offset: 30,
        height: 42,
      },
    );
    const onWest = device(
      4,
      'receptacle_duplex',
      { x: 0, y: 40 },
      {
        kind: 'wall',
        wallId: WEST,
        side: 'left',
        offset: 40,
        height: 16,
      },
    );
    const objects = toMap([...kitchen, onNorth, onWest]);
    const { store, edit, asked, settle } = make(objects, [NORTH], 'confirm');
    edit.deleteSelection();
    await settle();
    expect(asked[0]!.params).toEqual({ count: 16 });
    const after = store.getState().objects;
    expect(after.has(onNorth.id)).toBe(false);
    expect(after.get(onWest.id)).toEqual(objects.get(onWest.id));
  });
});

// 11 Budgets (EZD-2080 R1): the cascade and its question are not in the editor's first download.
describe('EZD-3024 wall delete stays lazy', () => {
  it('a selection fetches the module the Delete of a hosting wall needs', async () => {
    const selected: string[] = [];
    const listeners = new Set<() => void>();
    const preload = vi.spyOn(editMenuModule, 'preload');
    createEditController({
      store: createModelStore({ objects: new Map() }),
      selection: {
        getUi: () => ({ ids: selected }),
        subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
      } as never,
      drawing: null,
      handle: { getCursor: () => null, screenToModel: (s) => s, getViewCenter: () => null },
      canEdit: true,
    });
    expect(preload).not.toHaveBeenCalled();
    selected.push('w1');
    for (const l of listeners) l();
    expect(preload).toHaveBeenCalledTimes(1);
    preload.mockRestore();
  });

  it('edit-changes.ts and edit-controller.ts import wall-hosted and wall-delete only as types or by import()', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    for (const file of ['edit-changes.ts', 'edit-controller.ts']) {
      const text = fs.readFileSync(path.join(__dirname, file), 'utf8');
      expect(text).not.toMatch(/^import (?!type )[^;]*from '\.\/wall-(hosted|delete)';/m);
    }
  });
});
