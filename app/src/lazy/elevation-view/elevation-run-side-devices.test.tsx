// EZD-3054 (decision "Spec Q9": devices are placed on an island or peninsula side in its elevation the same way as on
// a wall, hosted on the run and the side; ticket record; AC-EZD-3054-1 to -4; vault/build/assumptions/EZD-3054.md): the
// Electrical tool on a run side's elevation, the side's devices drawn at true height and on the Plan, and the run's
// move and delete carrying them (node environment). Expected values: the ticket (offset measured from the viewer's
// left end of the cabinets, height to centre, the receptacle default 16" from the mounting defaults, no over-counter
// rule on a run side) and the sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts): the island's boxes run
// x 37.75 to 109.75 (49.75 - 12, 72 long, no overhang) and y 81.75 (back, 169.5 - 75.75 - 12) to 105.75 (front, the
// axis's left, north). From the front the viewer's left is the east end, so offset 36 is x 109.75 - 36 = 73.75.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAP_SETTINGS,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { runSideDragFace, runSideElevation, runSideFaces, type RunSideElevation } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { existingDetailItems } from '../../editor/ceiling/detail-marks';
import { deleteChanges } from '../../editor/edit/edit-changes';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { createFloorView } from '../../editor/floors/floors';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import type { PlanPointerEvent } from '../../editor/plan/input';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { createDrawingController, type DrawingHandle } from '../../editor/tools/drawing-controller';
import { idSeq, WHEN, WHO } from '../../editor/tools/test-utils/fixtures';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { MessagesProvider } from '../../lib/messages';
import type { MessageParams } from '../../lib/messages/types';
import { catalogFor } from '../../server/messages/catalog';
import type { MessageKey } from '../../server/messages/catalogs/en';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { createDeviceDrag } from './elevation-drag';
import { ElevationPart, placeOnRunSide } from './ElevationView';

const NEW = 'd0000000-0000-4000-8000-0000000003a1';
const X0 = 49.75 - 12;
const BACK = 169.5 - 75.75 - 12;
const SIDES = ['front', 'back', 'left', 'right'] as const;

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

// The sample kitchen in a model store, its island's run id, and a device tool base that records what it is told.
function kitchen() {
  const store = createModelStore({
    objects: new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const model = parsed(store);
  const level = model.find((o) => o.type === 'floor')!.id;
  const runId = model.find((o) => o.type === 'cabinet_run' && o.data.attributes.name === 'Island')!.id;
  const messages: [MessageKey, MessageParams | undefined][] = [];
  const selected: (readonly string[])[] = [];
  const modelLayers = createModelLayerState();
  const base = {
    store,
    newId: () => NEW,
    newStatus: () => 'new' as const,
    select: (s: readonly string[]) => selected.push(s),
    onMessage: (key: MessageKey, params?: MessageParams) => messages.push([key, params]),
  };
  const side = (s: (typeof SIDES)[number]): RunSideElevation => runSideElevation(parsed(store), runId, s)!;
  const place = (s: (typeof SIDES)[number], x: number) =>
    placeOnRunSide(side(s), x, 'receptacle_duplex', { base, mounting: {}, layers: modelLayers });
  return { store, level, runId, messages, selected, modelLayers, side, place };
}

const hostOf = (store: Pick<ModelStore, 'getState'>, id: string) =>
  (store.getState().objects.get(id)?.data.geometry as { host?: unknown } | undefined)?.host;

const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const office = catalogFor('office', 'en');
const slice = Object.fromEntries(Object.entries(office).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))));

// The canvas showing the island's `side`, with the Electrical tool `on`.
function canvas(k: ReturnType<typeof kitchen>, side: (typeof SIDES)[number], on = false): string {
  const page = createFeaturePage('elevation');
  page.elevationTool.set({ on, kind: 'receptacle_duplex' });
  page.elevationFace.set({ runId: k.runId, side });
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  const objects = k.store.getState().objects;
  layers.attachModelLayers(createModelLayerState(), () => objects);
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: createFloorView(),
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    page,
    ready: { controllers: { routed: k.store, layers }, bindings: DEFAULT_BINDINGS } as unknown as FeatureReady,
    chosenView: 'elevation',
    shownView: 'elevation',
  } as unknown as EditorFeatureContext;
  return renderToStaticMarkup(
    <MessagesProvider
      language="en"
      messages={{ ...slice, 'office.ceiling.device.chooser': office['office.ceiling.device.chooser'] } as never}
    >
      <ElevationPart part="canvas" ctx={ctx} />
    </MessagesProvider>,
  );
}

const drawnDevices = (html: string) =>
  [...html.matchAll(/data-testid="elevation-device" data-object-id="([^"]+)"[^>]*data-x="([^"]+)" data-y="([^"]+)"/g)].map(
    (m) => [m[1], Number(m[2]), Number(m[3])],
  );

describe('EZD-3054 placing a device on an island side', () => {
  it('AC-EZD-3054-1: x 36 on the island front is a duplex on that run and side at offset 36, 16" to centre, no notice, one undo step', () => {
    const k = kitchen();
    const before = k.store.getState().past.length;
    expect(k.place('front', 36)).toBe(NEW);
    expect(hostOf(k.store, NEW)).toEqual({ kind: 'run_side', runId: k.runId, side: 'front', offset: 36, height: 16 });
    expect(k.store.getState().objects.get(NEW)?.data.attributes).toEqual({ kind: 'receptacle_duplex' });
    expect(k.store.getState().objects.get(NEW)?.data.level).toBe(k.level);
    expect(k.messages).toEqual([]);
    expect(k.selected).toEqual([[NEW]]);
    expect(k.store.getState().past.length).toBe(before + 1);
    k.store.undo();
    expect(k.store.getState().objects.has(NEW)).toBe(false);
  });

  it('a click in the cabinets frame but off them places nothing; the Electrical layer turns on when it was off', () => {
    const k = kitchen();
    expect(k.place('front', 72.5)).toBeNull();
    expect(k.place('left', 24.5)).toBeNull();
    expect(k.store.getState().objects.has(NEW)).toBe(false);
    k.modelLayers.set('electrical', { visible: false });
    expect(k.place('right', 12)).toBe(NEW);
    expect(hostOf(k.store, NEW)).toEqual({ kind: 'run_side', runId: k.runId, side: 'right', offset: 12, height: 16 });
    expect(k.modelLayers.get('electrical').visible).toBe(true);
  });

  it('with the tool on, the run side takes clicks and shows the tool card', () => {
    const k = kitchen();
    const html = canvas(k, 'front', true);
    expect(html).toMatch(/data-testid="elevation-drawing"[^>]*data-placing="true"/);
    expect(html).toContain('data-testid="elevation-electrical"');
    expect(canvas(k, 'front', false)).not.toContain('data-placing');
  });
});

describe('EZD-3054 drawing a run side device', () => {
  it('AC-EZD-3054-2: the receptacle draws on the front at (36, 16), on none of the other three sides, and on the Plan on the front edge', () => {
    const k = kitchen();
    k.place('front', 36);
    const [front, ...others] = SIDES.map((s) => drawnDevices(canvas(k, s)));
    expect(front).toEqual([[NEW, 36, 16]]);
    expect(others).toEqual([[], [], []]);
    const model = parsed(k.store);
    const device = model.find((o) => o.id === NEW)!;
    expect(devicePlanPoint(device as never, model)).toEqual({ x: X0 + 72 - 36, y: BACK + 24 });
    expect(existingDetailItems(model, 6).some((i) => i.objectId === NEW)).toBe(true);
  });
});

const PPI = 8 / 3;
const handle: DrawingHandle = {
  getCursor: () => null,
  getPixelsPerInch: () => PPI,
  modelToScreen: (p) => ({ x: p.x * PPI, y: -p.y * PPI }),
  onCameraChange: () => () => {},
  setPointerReceiver: () => {},
  setHoverMode: () => {},
  getHoveredWallId: () => null,
  wallAt: () => null,
};
const ev = (kind: PlanPointerEvent['kind'], at: Point): PlanPointerEvent => ({
  kind,
  model: at,
  screen: { x: at.x * PPI, y: -at.y * PPI },
  pointerType: 'mouse',
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
});
const NO_SNAP = {
  ...DEFAULT_SNAP_SETTINGS,
  endpoints: false,
  midpoints: false,
  faces: false,
  angles: false,
  increment: false,
};

describe('EZD-3054 the run carries its devices', () => {
  it('AC-EZD-3054-3: a Plan drag of the island 24" south moves the receptacle\'s plan point 24"; its offset and height stay', () => {
    const k = kitchen();
    k.place('front', 36);
    const before = devicePlanPoint(parsed(k.store).find((o) => o.id === NEW) as never, parsed(k.store))!;
    const controller = createDrawingController({
      handle,
      store: k.store,
      viewer: { appUserId: WHO, canEdit: true },
      onMessage: () => {},
      newId: idSeq(900),
      now: () => WHEN,
      snapSettings: () => NO_SNAP,
    });
    const past = k.store.getState().past.length;
    // A press on the island's middle box, dragged 24" south (more than 8" from every wall, so it stays an island).
    const from = { x: X0 + 36, y: BACK + 12 };
    controller.startDrag([k.runId], from);
    for (const f of [0.25, 0.5, 0.75, 1]) controller.dragPointer(ev('move', { x: from.x, y: from.y - 24 * f }));
    controller.dragPointer(ev('up', { x: from.x, y: from.y - 24 }));
    const model = parsed(k.store);
    const run = model.find((o) => o.id === k.runId)!;
    expect(run.type === 'cabinet_run' && run.data.geometry.start).toEqual({ x: X0, y: BACK - 24 });
    expect(devicePlanPoint(model.find((o) => o.id === NEW) as never, model)).toEqual({ x: before.x, y: before.y - 24 });
    expect(hostOf(k.store, NEW)).toEqual({ kind: 'run_side', runId: k.runId, side: 'front', offset: 36, height: 16 });
    expect(k.store.getState().past.length).toBe(past + 1);
  });

  it('AC-EZD-3054-3: deleting the run deletes the device and the run\'s boxes in the same step; one undo brings all back', () => {
    const k = kitchen();
    k.place('front', 36);
    const run = parsed(k.store).find((o) => o.id === k.runId)!;
    const members = run.type === 'cabinet_run' ? run.data.attributes.base : [];
    expect(members).toHaveLength(3);
    const changes = deleteChanges(k.store.getState().objects, k.level, [k.runId], idSeq(950));
    const gone = changes.filter((c) => c.value === null).map((c) => c.id);
    expect(new Set(gone)).toEqual(new Set([k.runId, NEW, ...members]));
    const past = k.store.getState().past.length;
    k.store.applyEdit(changes);
    expect(k.store.getState().past.length).toBe(past + 1);
    expect(k.store.getState().objects.has(NEW)).toBe(false);
    expect(k.store.getState().objects.has(k.runId)).toBe(false);
    k.store.undo();
    expect(hostOf(k.store, NEW)).toEqual({ kind: 'run_side', runId: k.runId, side: 'front', offset: 36, height: 16 });
    expect(k.store.getState().objects.has(k.runId)).toBe(true);
  });

  it('deleting another object leaves the run side device', () => {
    const k = kitchen();
    k.place('front', 36);
    const wall = parsed(k.store).find((o) => o.type === 'wall')!.id;
    const gone = deleteChanges(k.store.getState().objects, k.level, [wall], idSeq(950))
      .filter((c) => c.value === null)
      .map((c) => c.id);
    expect(gone).not.toContain(NEW);
  });
});

describe('EZD-3054 a peninsula\'s attached end', () => {
  it('AC-EZD-3054-4: the attached end is not in the picker and has no drawing to click; a device naming it is refused', () => {
    const k = kitchen();
    const objects = k.store.getState().objects;
    const west = parsed(k.store).find(
      (o) => o.type === 'wall' && o.data.geometry.start.x === 0 && o.data.geometry.end.x === 0,
    )!;
    const run = objects.get(k.runId)!;
    k.store.applyEdit([
      {
        id: k.runId,
        value: {
          ...run,
          data: {
            ...run.data,
            attributes: { ...(run.data.attributes as object), kind: 'peninsula', attachedWallId: west.id },
          },
        },
      },
    ]);
    const model = parsed(k.store);
    expect(runSideFaces(model, k.level).map((f) => f.side)).toEqual(['front', 'back', 'right']);
    expect(runSideElevation(model, k.runId, 'left')).toBeNull();
    // A drawing of the attached end handed in anyway (as the right end's, renamed) is refused by the placement.
    const fake = { ...k.side('right'), side: 'left' as const };
    expect(placeOnRunSide(fake, 12, 'receptacle_duplex', {
      base: {
        store: k.store,
        newId: () => NEW,
        newStatus: () => 'new',
        select: () => {},
        onMessage: (key) => k.messages.push([key, undefined]),
      },
      mounting: {},
    })).toBeNull();
    expect(k.store.getState().objects.has(NEW)).toBe(false);
    expect(k.messages.map((m) => m[0])).toEqual(['office.ceiling.device.place_failed']);
  });
});

describe('EZD-3054 select and drag on a run side', () => {
  it('a press on the front receptacle selects it and a drag of (5, 3) stores offset 41 and height 19 as one change', () => {
    const k = kitchen();
    k.place('front', 36);
    const picked: (readonly string[])[] = [];
    const drag = createDeviceDrag({
      store: k.store,
      selection: { select: (ids) => picked.push(ids), clear: () => {} },
    });
    const side = k.side('front');
    const devices = [{ objectId: NEW, objectType: 'device' as const, layer: 'electrical' as const, center: { x: 36, y: 16 }, items: [] }];
    expect(drag.press(runSideDragFace(side), devices, { x: 36, y: 16 }, { x: 0, y: 0 }, true)).toBe(NEW);
    expect(picked.at(-1)).toEqual([NEW]);
    drag.move({ x: 41, y: 19 }, { x: 50, y: 0 });
    const past = k.store.getState().past.length;
    expect(drag.release()).toBe(NEW);
    expect(hostOf(k.store, NEW)).toEqual({ kind: 'run_side', runId: k.runId, side: 'front', offset: 41, height: 19 });
    expect(k.store.getState().past.length).toBe(past + 1);
  });
});
