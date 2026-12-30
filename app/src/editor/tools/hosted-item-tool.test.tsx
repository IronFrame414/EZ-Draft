// EZD-3061 (AC-EZD-3061-1 to -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Input and editing > Placement
// behavior" "Ceiling item: clicking in plan places it at the room's ceiling height", "Tools by view" Plan "Ceiling
// light, Floor and ceiling items", "Generated views > Layers" (lights on Lighting, receptacles on Electrical); audit
// decision "Devices (reversal 3)": floor and ceiling devices keep a free plan position, not locked to a wall). The
// Plan's Ceiling light and Floor and ceiling items tools, through the real click receiver, the model store, the
// plan's drawing list and the Electrical feature that hosts their toolbar.
// Expected values from the AC and the spec's sample kitchen (96" walls, so a 96" ceiling; a soffit dropped 12" has its
// underside at 96 - 12 = 84"), never from the code.
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SNAP_SETTINGS,
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  SAMPLE_KITCHEN_INSIDE_WIDTH as W,
  moveSelection,
  parseStoredObject,
  sampleKitchenModel,
  type DrawingItem,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { devicePlanPoint, hostedDeviceHeight } from '@ezdraft/geometry/electrical';
import { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { RAIL_3D_TOOLS } from '../../lazy/scene-3d/rail-3d';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import { catalogFor } from '../../server/messages/catalog';
import { elements } from '../../../test-harness/projects-markup';
import { DeviceToolbar } from '../electrical/DeviceToolbar';
import { deviceKindLayer, layerOnWithArmedDevice } from '../electrical/DeviceTools';
import { createElectricalToolbar } from '../electrical/toolbar-state';
import { features } from '../features/index.generated';
import type { EditorFeatureContext, FeatureReady } from '../features/types';
import { createLayerSetting, type LayerPhase } from '../layers/layer-setting';
import { createModelLayerState } from '../layers/model-layer-state';
import { createModelStore, type ModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { planDrawingList } from '../plan/batches';
import type { PlanPointerReceiver } from '../plan/input';
import { createFeaturePage } from '../shared/feature-page';
import { editorRail } from '../selection/selection-controller';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { createDeviceChoice } from './ceiling-device-tool';
import { deviceReceiver } from './ceiling-device-receiver';
import { hostedItemPlacement, hostedItemReceiver } from './hosted-item-tool';
import { toolForKey } from './rail-mode';
import { idSeq, uid, WHO } from './test-utils/fixtures';
import { CEILING_LIGHT_RAIL_TOOL, FLOOR_CEILING_ITEMS_RAIL_TOOL } from './tool-defs';

const kitchen = sampleKitchenModel();
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const EAST_WALL = kitchen.filter((o) => o.type === 'wall')[2]!.id;
const SOFFIT_ID = '00000000-0000-4000-8000-000000003061';

function kitchenObjects(soffit = false): Objects {
  const objects = new Map<string, ObjectValue>();
  for (const o of kitchen)
    objects.set(o.id, {
      type: o.type,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: o.data as Record<string, unknown>,
    });
  if (soffit)
    // A 12" soffit along the north wall, 24" deep.
    objects.set(SOFFIT_ID, {
      type: 'soffit',
      schemaVersion: kitchen[0]!.schema_version,
      data: {
        geometry: {
          boundary: [
            { x: 0, y: D - 24 },
            { x: W, y: D - 24 },
            { x: W, y: D },
            { x: 0, y: D },
          ],
        },
        status: 'new',
        level: floorId,
        attributes: { dropHeight: 12, materials: {} },
      },
    });
  return objects;
}

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

const devices = (store: ModelStore) =>
  [...store.getState().objects.values()].filter((v) => v.type === 'device');

// The tool's toolbar, armed with its one item (as DeviceTools arms it), and the receiver its clicks go to.
function tool(
  store: ModelStore,
  item: 'ceiling-light' | 'floor-ceiling',
  kind?: string,
  first = 900,
) {
  const toolbar = createElectricalToolbar();
  toolbar.set({ armed: item, ...(kind === undefined ? {} : { kinds: { [item]: kind } }) });
  const receive: PlanPointerReceiver = hostedItemReceiver({
    store,
    toolbar,
    chosenFloor: () => floorId,
    newStatus: () => 'new',
    newId: idSeq(first),
    select: () => {},
    onMessage: () => {},
  });
  return (at: Point) => receive({ kind: 'click', model: at, screen: at } as never);
}

type Stored = {
  geometry: { point?: Point; host?: Record<string, unknown> };
  attributes: Record<string, unknown>;
};
const dataOf = (store: ModelStore, id: string) =>
  store.getState().objects.get(id)?.data as Stored | undefined;
const deviceOf = (store: ModelStore, id: string) =>
  parsed(store.getState().objects).find((o) => o.id === id)!;

describe('EZD-3061 AC-EZD-3061-1 a ceiling light clicked on the Plan', () => {
  it('inside the sample kitchen is stored with host ceiling at the clicked point, no height of its own, and reads 96"', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    const at = { x: 72, y: 84 };
    tool(store, 'ceiling-light')(at);
    const data = dataOf(store, uid(900))!;
    expect(data.attributes.kind).toBe('recessed_light');
    expect(data.geometry).toEqual({ point: at, host: { kind: 'ceiling' } });
    expect(data.attributes).not.toHaveProperty('height');
    expect(
      hostedDeviceHeight(deviceOf(store, uid(900)) as never, parsed(store.getState().objects)),
    ).toBe(96);
  });

  it('the same click under a soffit dropped 12" reads 84"', () => {
    const store = createModelStore({ objects: kitchenObjects(true) });
    const at = { x: 72, y: D - 12 };
    tool(store, 'ceiling-light')(at);
    expect(dataOf(store, uid(900))!.geometry).toEqual({ point: at, host: { kind: 'ceiling' } });
    expect(
      hostedDeviceHeight(deviceOf(store, uid(900)) as never, parsed(store.getState().objects)),
    ).toBe(84);
  });

  it('a pendant, the other ceiling light, is ceiling-hosted too', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    tool(store, 'ceiling-light', 'pendant')({ x: 50, y: 50 });
    const data = dataOf(store, uid(900))!;
    expect(data.attributes.kind).toBe('pendant');
    expect(data.geometry.host).toEqual({ kind: 'ceiling' });
  });
});

describe('EZD-3061 AC-EZD-3061-2 a floor receptacle clicked in open floor', () => {
  it('is stored with host floor at the clicked point, no wall and no offset; moving a wall does not move it', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    const at = { x: 72, y: 84 };
    tool(store, 'floor-ceiling', 'receptacle_floor')(at);
    const data = dataOf(store, uid(900))!;
    expect(data.attributes.kind).toBe('receptacle_floor');
    expect(data.geometry).toEqual({ point: at, host: { kind: 'floor' } });
    expect(data.attributes).not.toHaveProperty('height');
    expect(
      hostedDeviceHeight(deviceOf(store, uid(900)) as never, parsed(store.getState().objects)),
    ).toBe(0);

    // Move the east wall 12" east, as the Plan's move does; the walls change (the joined ones follow), no device does.
    const moved = moveSelection(parsed(store.getState().objects), [EAST_WALL], { x: 12, y: 0 });
    if (!moved.ok) throw new Error('wall move refused');
    expect(moved.changed.map((o) => o.id)).toContain(EAST_WALL);
    expect(moved.changed.every((o) => o.type === 'wall')).toBe(true);
    store.applyEdit(
      moved.changed.map((o) => ({
        id: o.id,
        value: {
          type: o.type,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: o.data as unknown as Record<string, unknown>,
        },
      })),
    );
    expect(dataOf(store, uid(900))!.geometry).toEqual({ point: at, host: { kind: 'floor' } });
    const after = parsed(store.getState().objects);
    expect(devicePlanPoint(deviceOf(store, uid(900)) as never, after)).toEqual(at);
  });

  it('the ceiling items of the tool (a fan, a smoke detector) are ceiling-hosted', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    tool(store, 'floor-ceiling', 'ceiling_fan', 900)({ x: 72, y: 84 });
    tool(store, 'floor-ceiling', 'smoke_detector', 901)({ x: 30, y: 30 });
    expect(dataOf(store, uid(900))!.geometry.host).toEqual({ kind: 'ceiling' });
    expect(dataOf(store, uid(901))!.geometry.host).toEqual({ kind: 'ceiling' });
  });

  it('a wall-only kind is not placed from the Plan', () => {
    expect(
      hostedItemPlacement(
        'receptacle_duplex',
        { x: 1, y: 1 },
        { level: floorId, newId: () => uid(1), status: 'new' },
      ),
    ).toBeNull();
  });
});

// The plan's drawing list, as the plan controller builds it (EZD-3040a device-layers.test.ts).
const phase = (): LayerPhase => ({ version: () => 0, subscribe: () => () => {} });
function drawnIds(objects: Objects, eyes: ReturnType<typeof createModelLayerState>): Set<string> {
  const layers = createLayerSetting(phase());
  layers.attachModelLayers(eyes, () => objects);
  const list = planDrawingList(
    objects,
    {
      extraItems: (objs, lvl, pt) =>
        planDetailItems(objs, lvl, pt, {
          circuits: { all: objects, circuit: null, homeRuns: false, switchLegs: true },
        }),
    },
    layers,
    floorId,
  );
  return new Set(
    (list?.items ?? [])
      .map((i: DrawingItem) => i.objectId)
      .filter((id): id is string => typeof id === 'string'),
  );
}

describe('EZD-3061 AC-EZD-3061-3 one undo step each, drawn under its layer', () => {
  it('each placement is one undo step', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    const before = devices(store).length;
    tool(store, 'ceiling-light', undefined, 900)({ x: 72, y: 84 });
    tool(store, 'floor-ceiling', 'receptacle_floor', 901)({ x: 40, y: 40 });
    expect(devices(store)).toHaveLength(before + 2);
    store.undo();
    expect(devices(store)).toHaveLength(before + 1);
    expect(store.getState().objects.has(uid(901))).toBe(false);
    expect(store.getState().objects.has(uid(900))).toBe(true);
    store.undo();
    expect(devices(store)).toHaveLength(before);
  });

  it('a ceiling light shows only while Lighting is on, a floor receptacle only while Electrical is on', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    tool(store, 'ceiling-light', undefined, 900)({ x: 72, y: 84 });
    tool(store, 'floor-ceiling', 'receptacle_floor', 901)({ x: 40, y: 40 });
    const objects = store.getState().objects;
    const light = uid(900);
    const floorReceptacle = uid(901);

    const all = drawnIds(objects, createModelLayerState());
    expect(all.has(light)).toBe(true);
    expect(all.has(floorReceptacle)).toBe(true);

    const noLighting = drawnIds(objects, createModelLayerState({ lighting: { visible: false } }));
    expect(noLighting.has(light)).toBe(false);
    expect(noLighting.has(floorReceptacle)).toBe(true);

    const noElectrical = drawnIds(
      objects,
      createModelLayerState({ electrical: { visible: false } }),
    );
    expect(noElectrical.has(light)).toBe(true);
    expect(noElectrical.has(floorReceptacle)).toBe(false);
  });

  it('turning a tool on arms its item, which turns its layer on', () => {
    expect(deviceKindLayer('recessed_light')).toBe('lighting');
    expect(deviceKindLayer('receptacle_floor')).toBe('electrical');
    const model = createModelLayerState({
      lighting: { visible: false },
      electrical: { visible: false },
    });
    const toolbar = createElectricalToolbar();
    const off = layerOnWithArmedDevice(toolbar, { modelLayers: () => model });
    toolbar.set({ armed: 'ceiling-light' });
    expect(model.get('lighting').visible).toBe(true);
    expect(model.get('electrical').visible).toBe(false);
    toolbar.set({ armed: 'floor-ceiling' });
    expect(model.get('electrical').visible).toBe(true);
    off();
  });
});

// ---- The rail tools and the toolbar they open ----

const key = (k: string, mods: Partial<ToolKeyEvent> = {}): ToolKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
  ...mods,
});

function drawing() {
  const store = createModelStore({ objects: kitchenObjects() });
  let receiver: PlanPointerReceiver | null = null;
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => 1,
    modelToScreen: (p) => p,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void (receiver = r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
  };
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    snapSettings: () => DEFAULT_SNAP_SETTINGS,
  });
  return { controller, receiver: () => receiver };
}

function ctxOf(tool: string): EditorFeatureContext {
  const controllers = {
    plan: { handle: { showObject: () => true, onContextMenu: () => () => {} } },
    selection: { select: () => {}, getUi: () => ({ ids: [] }), subscribe: () => () => {} },
    layers: { modelLayers: () => createModelLayerState() },
  } as unknown as FeatureReady['controllers'];
  const ready: FeatureReady = {
    session: { store: {} } as unknown as FeatureReady['session'],
    controllers,
    bindings: {},
    coarse: false,
    canEditModel: true,
    meshUrl: null,
    onMessage: () => {},
  };
  return {
    projectId: 'p1',
    tool,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    page: createFeaturePage(),
    ready,
    own: new Map<string, unknown>([['electrical', { floor: true, oneSelected: false }]]),
  };
}
const electrical = features.find((f) => f.id === 'electrical')!;

describe('EZD-3061 the Plan rail tools', () => {
  it('Ceiling light (Shift+G) and Floor and ceiling items (Shift+F) are Plan rail tools that leave presses to the toolbar', () => {
    const { controller, receiver } = drawing();
    expect(controller.keyDown(key('G', { shiftKey: true }))).toBe(true);
    expect(controller.getUi().tool).toBe('ceiling-light');
    expect(receiver()).toBeNull();
    expect(controller.keyDown(key('F', { shiftKey: true }))).toBe(true);
    expect(controller.getUi().tool).toBe('floor-ceiling-items');
    expect(controller.keyDown(key('Escape'))).toBe(true);
    expect(controller.getUi().tool).toBeNull();
    expect(toolForKey(key('G', { shiftKey: true }), true)).toBe('ceiling-light');
    expect(toolForKey(key('F', { shiftKey: true }), true)).toBe('floor-ceiling-items');
  });

  it('are labeled with the spec names, paused without the lock, absent without Edit model and off 3D', () => {
    const en = catalogFor('office', 'en');
    expect(en[CEILING_LIGHT_RAIL_TOOL.label]).toBe('Ceiling light');
    expect(en[FLOOR_CEILING_ITEMS_RAIL_TOOL.label]).toBe('Floor and ceiling items');
    const base = { editor: 'ready' as const, canvasFailed: false, controllerEnabled: true };
    const ids = editorRail({ ...base, canEdit: true })?.tools.map((t) => t.id);
    expect(ids).toContain('ceiling-light');
    expect(ids).toContain('floor-ceiling-items');
    const locked = editorRail({ ...base, canEdit: false, canEditModel: true });
    expect(locked?.paused).toEqual(
      expect.arrayContaining(['ceiling-light', 'floor-ceiling-items']),
    );
    expect(editorRail({ ...base, canEdit: false })?.tools.map((t) => t.id)).not.toContain(
      'ceiling-light',
    );
    expect(RAIL_3D_TOOLS).not.toContain('ceiling-light');
    expect(RAIL_3D_TOOLS).not.toContain('floor-ceiling-items');
  });

  it('each opens the device toolbar with its one item, not Electrical mode', () => {
    for (const [id, item] of [
      ['ceiling-light', 'ceiling-light'],
      ['floor-ceiling-items', 'floor-ceiling'],
    ] as const) {
      const c = ctxOf(id);
      expect(electrical.active(c)).toBe(true);
      const layer = electrical.planLayer?.(c) as ReactElement<{
        hostedItem?: string;
        placingOnly?: boolean;
      }>;
      expect(isValidElement(layer)).toBe(true);
      expect(layer.props.hostedItem).toBe(item);
      expect(electrical.leftPanelProps?.(c)).toEqual({});
      expect(electrical.inspector?.(c) ?? null).toBeNull();
    }
  });

  it('the toolbar shows only the tool’s item and its kinds', () => {
    const toolbar = createElectricalToolbar();
    toolbar.set({ armed: 'floor-ceiling' });
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <DeviceToolbar toolbar={toolbar} paused={false} placingOnly only="floor-ceiling" />
      </MessagesProvider>,
    );
    expect(elements(html, 'device-tool-floor-ceiling')).toHaveLength(1);
    for (const other of ['receptacle', 'light', 'fan', 'panel', 'circuit', 'ceiling-light'])
      expect(elements(html, `device-tool-${other}`), other).toHaveLength(0);
    for (const kind of ['receptacle_floor', 'ceiling_fan', 'smoke_detector'])
      expect(elements(html, `device-kind-${kind}`), kind).toHaveLength(1);
  });
});

// AC-EZD-3061-4: the Ceiling mode tools (EZD-507) are unchanged; their own tests (ceiling-devices.test.ts,
// ceiling-hvac.test.ts, ceiling-tools.test.ts) run unedited. Here the mode's click receiver still stores EZD-507's
// device object: the plan's own `device` with the click as its point and the tool's kind, and no host.
describe('EZD-3061 AC-EZD-3061-4 the Ceiling mode tools place the same device objects', () => {
  it('a Ceiling mode recessed light and smoke detector are free-point devices, as before', () => {
    const store = createModelStore({ objects: kitchenObjects() });
    const choice = createDeviceChoice();
    const click = (tool: 'recessed-light' | 'detector', first: number, at: Point) =>
      deviceReceiver({
        store,
        tool,
        choice,
        chosenFloor: () => floorId,
        newStatus: () => 'new',
        newId: idSeq(first),
        select: () => {},
        onMessage: () => {},
      })({ kind: 'click', model: at, screen: at } as never);
    click('recessed-light', 950, { x: 72, y: 84 });
    click('detector', 951, { x: 30, y: 30 });
    const light = store.getState().objects.get(uid(950));
    expect(light?.type).toBe('device');
    expect(light?.data).toEqual({
      geometry: { point: { x: 72, y: 84 } },
      status: 'new',
      level: floorId,
      attributes: { kind: 'recessed_light' },
    });
    const detector = store.getState().objects.get(uid(951));
    expect(detector?.type).toBe('device');
    expect(detector?.data).toEqual({
      geometry: { point: { x: 30, y: 30 } },
      status: 'new',
      level: floorId,
      attributes: { kind: 'smoke_detector' },
    });
  });
});
