// EZD-3040b (AC-EZD-3040b-1, -2; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers":
// receptacles and switches are on the Electrical layer, "Ceiling and wall lights, fans" on Lighting; "Input and
// editing > Tools by view"; audit reversal 5 "modes become layers"; decision row 2 "keep all of them"): the device
// placing tools are chosen on the Plan without entering Electrical mode. E turns on the Plan's Devices tool; the
// device toolbar then shows its placing items over the plan, without the mode's left panel, load calc or status;
// a click with Receptacle armed places one receptacle as one undo step; arming Light turns the Lighting layer on.
// Electrical mode keeps its panel, load calc and Panel, Switch leg and Circuit items where they were.
// Expected values from the ticket, the ACs and the spec, never the code.
import { DEFAULT_SNAP_SETTINGS } from '@ezdraft/geometry';
import { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { RAIL_3D_TOOLS } from '../../lazy/scene-3d/rail-3d';
import { catalogFor } from '../../server/messages/catalog';
import { elements } from '../../../test-harness/projects-markup';
import { createSurfaceSetting } from '../ceiling/surface';
import { createFeaturePage } from '../shared/feature-page';
import { features } from '../features/index.generated';
import type { EditorFeatureContext, FeatureReady } from '../features/types';
import { createModelLayerState } from '../layers/model-layer-state';
import { createModelStore } from '../model/model-store';
import type { PlanPointerReceiver } from '../plan/input';
import { editorRail } from '../selection/selection-controller';
import { wireCeilingTools } from '../tools/ceiling-device-tool';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from '../tools/drawing-controller';
import { toolForKey } from '../tools/rail-mode';
import { F1, idSeq, uid, WHO } from '../tools/test-utils/fixtures';
import { DEVICES_RAIL_TOOL } from '../tools/tool-defs';
import { toolbarDeviceReceiver } from './device-toolbar';
import { DeviceToolbar } from './DeviceToolbar';
import { deviceKindLayer, layerOnWithArmedDevice } from './DeviceTools';
import { createReceiverSlot } from './receiver-slot';
import { electricalObjects } from './test-fixture';
import { createElectricalToolbar } from './toolbar-state';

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

function drawingFor(canEdit: boolean) {
  const store = createModelStore({ objects: electricalObjects() });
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
    viewer: { appUserId: WHO, canEdit },
    onMessage: () => {},
    snapSettings: () => DEFAULT_SNAP_SETTINGS,
  });
  return { controller, receiver: () => receiver };
}

// The editor feature context the Electrical feature reads, with the tool chosen.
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

function toolbarHtml(placingOnly: boolean): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <DeviceToolbar toolbar={createElectricalToolbar()} paused={false} placingOnly={placingOnly} />
    </MessagesProvider>,
  );
}

// The ticket's placing tools: receptacles, switches, lights and fans, low voltage.
const PLACING = ['receptacle', 'switch', 'light', 'fan', 'low-voltage'];
// The mode's tools the ticket keeps where they are: panel, circuits, switch legs.
const MODE_ONLY = ['panel', 'switch-leg', 'circuit'];

describe('EZD-3040b AC-EZD-3040b-1 E opens the device tools on the Plan', () => {
  it('E turns on the Plan Devices tool for an editor, which leaves the plan clicks to selection and the toolbar', () => {
    const { controller, receiver } = drawingFor(true);
    expect(controller.keyDown(key('e'))).toBe(true);
    expect(controller.getUi().tool).toBe('devices');
    expect(receiver()).toBeNull();
    expect(toolForKey(key('e'), true)).toBe('devices');
    expect(controller.keyDown(key('Escape'))).toBe(true);
    expect(controller.getUi().tool).toBeNull();
  });

  it('is a labeled button with key E on the Plan rail, paused without the lock, absent without Edit model and off 3D', () => {
    expect(DEVICES_RAIL_TOOL).toMatchObject({ id: 'devices', shortcut: 'E', label: 'office.tool.devices' });
    expect(catalogFor('office', 'en')['office.tool.devices']).toBe('Devices');
    const base = { editor: 'ready' as const, canvasFailed: false, controllerEnabled: true };
    expect(editorRail({ ...base, canEdit: true })?.tools.map((t) => t.id)).toContain('devices');
    const locked = editorRail({ ...base, canEdit: false, canEditModel: true });
    expect(locked?.paused).toContain('devices');
    expect(editorRail({ ...base, canEdit: false })?.tools.map((t) => t.id)).not.toContain('devices');
    expect(RAIL_3D_TOOLS).not.toContain('devices');
  });

  it('with Devices on, the toolbar is over the plan but the left panel, load calc and status stay out (no mode)', () => {
    const c = ctxOf('devices');
    expect(electrical.active(c)).toBe(true);
    const layer = electrical.planLayer?.(c) as ReactElement<{ placingOnly?: boolean }>;
    expect(isValidElement(layer)).toBe(true);
    expect(layer.props.placingOnly).toBe(true);
    expect(electrical.leftPanelProps?.(c)).toEqual({});
    expect(electrical.inspector?.(c) ?? null).toBeNull();
    expect(electrical.statusStart?.(c) ?? null).toBeNull();
  });

  it('the Plan toolbar shows the placing items, not the mode’s Panel, Switch leg and Circuit', () => {
    const html = toolbarHtml(true);
    for (const item of PLACING) expect(elements(html, `device-tool-${item}`), item).toHaveLength(1);
    for (const item of MODE_ONLY) expect(elements(html, `device-tool-${item}`), item).toHaveLength(0);
  });

  it('a plan click with Receptacle armed places one duplex receptacle at the click, and one undo takes it back', () => {
    const store = createModelStore({ objects: electricalObjects() });
    const devices = () => [...store.getState().objects.values()].filter((v) => v.type === 'device');
    const before = devices().length;
    const toolbar = createElectricalToolbar();
    toolbar.press('receptacle');
    // The toolbar's receiver goes in the editor's device slot; the one tool route carries it on the floor plan.
    const slot = createReceiverSlot();
    slot.setState({
      tool: toolbarDeviceReceiver({
        store,
        toolbar,
        chosenFloor: () => F1,
        newStatus: () => 'new',
        newId: idSeq(700),
        select: () => {},
        onMessage: () => {},
      }),
    });
    let routed: PlanPointerReceiver | null = null;
    const off = wireCeilingTools(createSurfaceSetting(), (r) => (routed = r), {}, true, slot);
    expect(routed).not.toBeNull();
    const at = { x: 40, y: 60 };
    routed!({ kind: 'click', model: at, screen: at } as never);
    off();
    expect(devices()).toHaveLength(before + 1);
    const placed = store.getState().objects.get(uid(700));
    expect(placed?.type).toBe('device');
    const data = placed?.data as { geometry: { point: unknown }; attributes: { kind: string } };
    expect(data.attributes.kind).toBe('receptacle_duplex');
    expect(data.geometry.point).toEqual(at);
    store.undo();
    expect(devices()).toHaveLength(before);
    expect(store.getState().objects.has(uid(700))).toBe(false);
  });
});

describe('EZD-3040b AC-EZD-3040b-2 picking a device tool turns its layer on; the mode keeps its parts', () => {
  it('choosing Light with the Lighting layer off turns Lighting on, and only Lighting', () => {
    const model = createModelLayerState({ lighting: { visible: false }, electrical: { visible: false } });
    const toolbar = createElectricalToolbar();
    const off = layerOnWithArmedDevice(toolbar, { modelLayers: () => model });
    toolbar.press('light');
    expect(model.get('lighting').visible).toBe(true);
    expect(model.get('electrical').visible).toBe(false);
    off();
  });

  it('choosing Receptacle with Electrical off turns Electrical on; a Fan turns Lighting on', () => {
    const model = createModelLayerState({ lighting: { visible: false }, electrical: { visible: false } });
    const toolbar = createElectricalToolbar();
    const off = layerOnWithArmedDevice(toolbar, { modelLayers: () => model });
    toolbar.press('receptacle');
    expect(model.get('electrical').visible).toBe(true);
    expect(model.get('lighting').visible).toBe(false);
    toolbar.press('fan');
    expect(model.get('lighting').visible).toBe(true);
    off();
  });

  it('turning the layer off again while the tool stays chosen leaves it off', () => {
    const model = createModelLayerState({ lighting: { visible: false } });
    const toolbar = createElectricalToolbar();
    const off = layerOnWithArmedDevice(toolbar, { modelLayers: () => model });
    toolbar.press('light');
    model.set('lighting', { visible: false });
    toolbar.set({ protection: 'gfci' });
    expect(model.get('lighting').visible).toBe(false);
    off();
  });

  it('the spec layers: lights and fans are Lighting, receptacles and switches Electrical', () => {
    expect(deviceKindLayer('recessed_light')).toBe('lighting');
    expect(deviceKindLayer('ceiling_fan')).toBe('lighting');
    expect(deviceKindLayer('receptacle_duplex')).toBe('electrical');
    expect(deviceKindLayer('switch_single')).toBe('electrical');
  });

  it('Electrical mode still opens its panel, load calc, status and Panel, Switch leg and Circuit tools', () => {
    const c = ctxOf('electrical');
    expect(electrical.active(c)).toBe(true);
    expect(electrical.leftPanelProps?.(c).electrical).toBeTruthy();
    expect(electrical.inspector?.(c)).toBeTruthy();
    expect(electrical.statusStart?.(c)).toBeTruthy();
    const layer = electrical.planLayer?.(c) as ReactElement<{ placingOnly?: boolean }>;
    expect(layer.props.placingOnly).toBe(false);
    const html = toolbarHtml(false);
    for (const item of [...PLACING, ...MODE_ONLY])
      expect(elements(html, `device-tool-${item}`), item).toHaveLength(1);
  });
});
