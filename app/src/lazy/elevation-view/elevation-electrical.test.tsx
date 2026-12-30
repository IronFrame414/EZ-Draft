// EZD-3049 (AC-EZD-3049-1 to -4; 2.5D build spec "Input and editing > Placement behavior": "Device in elevation:
// clicking the wall places the item at the click's offset and its default height, not the click's height"; "Tools by
// view", Elevation "Select, Electrical"; behavior tests 4 and 5): the Elevation screen's Electrical tool, as its
// placement, its keys, its rail button and its card (node environment). The click's page point to elevation x in the
// browser is e2e/elevation-view.spec.ts.
// Expected values: the spec's mounting table (receptacle 16", switch 48"), the over-counter row (counter top + 6", 42"
// at a 36" counter, as a GFCI, with the notice "Over the counter: set to 42" and changed to GFCI"), the AC rows, and the
// sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts): the north wall runs west to east along y D from
// (0, D) with the room on its right face (not mirrored) and a B18 base at 0-18 under a 36" counter; the west wall runs
// south to north along x 0 from (0, 0), room on its right face (not mirrored), no cabinets; the east wall's room face
// is mirrored.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  parseStoredObject,
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  type ModelObject,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { elevationFaces, type ElevationFace } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { createSurfaceSetting } from '../../editor/ceiling/surface';
import { existingDetailItems } from '../../editor/ceiling/detail-marks';
import { elevationRail } from '../../editor/features/elevation';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { railToolsWithKeys } from '../../editor/help/rail-keys';
import { createFloorView } from '../../editor/floors/floors';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { editorRail } from '../../editor/selection/selection-controller';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { DrawingRail, type RailScreen } from '../../editor/tools/DrawingRail';
import { ELEVATION_ELECTRICAL_RAIL_TOOL } from '../../editor/tools/tool-defs';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { createT, MessagesProvider } from '../../lib/messages';
import type { MessageParams } from '../../lib/messages/types';
import { catalogFor } from '../../server/messages/catalog';
import { en, type MessageKey } from '../../server/messages/catalogs/en';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { ElevationPart, elevationToolKey, placeInElevation } from './ElevationView';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const NEW = 'd0000000-0000-4000-8000-0000000000c1';
const ELECTRICAL = ELEVATION_ELECTRICAL_RAIL_TOOL.id;

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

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
  const faces = elevationFaces(model, level);
  const wallWhere = (test: (g: { start: { x: number; y: number }; end: { x: number; y: number } }) => boolean) => {
    const w = model.find((o) => o.type === 'wall' && test(o.data.geometry as never));
    if (w === undefined) throw new Error('wall');
    return w.id;
  };
  const faceOf = (wallId: string) => faces.find((f) => f.wallId === wallId)!;
  const north = faceOf(wallWhere((g) => g.start.y === D && g.end.y === D));
  const west = faceOf(wallWhere((g) => g.start.x === 0 && g.end.x === 0));
  const mirrored = faces.find((f) => f.mirrored)!;
  const messages: [MessageKey, MessageParams | undefined][] = [];
  const selected: (readonly string[])[] = [];
  const modelLayers = createModelLayerState();
  let ids = 0;
  const base = {
    store,
    newId: () => (ids++ === 0 ? NEW : `d0000000-0000-4000-8000-0000000000d${ids}`),
    newStatus: () => 'new' as const,
    select: (s: readonly string[]) => selected.push(s),
    onMessage: (key: MessageKey, params?: MessageParams) => messages.push([key, params]),
  };
  const place = (face: ElevationFace, x: number, kind: Parameters<typeof placeInElevation>[2] = 'receptacle_duplex') =>
    placeInElevation(face, x, kind, { base, mounting: {}, layers: modelLayers });
  return { store, north, west, mirrored, messages, selected, modelLayers, place };
}

const hostOf = (store: Pick<ModelStore, 'getState'>, id: string) => {
  const v = store.getState().objects.get(id);
  return v === undefined
    ? undefined
    : {
        host: (v.data.geometry as { host?: unknown }).host,
        attributes: v.data.attributes as Record<string, unknown>,
      };
};

const say = (key: MessageKey, params?: MessageParams) => createT('en', en)(key, params);

describe('EZD-3049 placing a device in elevation', () => {
  it('AC-EZD-3049-1 (behavior test 4): a receptacle clicked over the north wall\'s first B18 counter is a GFCI at that offset and 42" to centre, with the notice', () => {
    const k = kitchen();
    expect(k.north.mirrored).toBe(false);
    // The click's height is not an input: the elevation x alone places it.
    expect(k.place(k.north, 9)).toBe(NEW);
    expect(hostOf(k.store, NEW)?.host).toEqual({
      kind: 'wall',
      wallId: k.north.wallId,
      side: k.north.side,
      offset: 9,
      height: 42,
    });
    expect(hostOf(k.store, NEW)?.attributes).toEqual({ kind: 'receptacle_gfci' });
    expect(k.messages).toHaveLength(1);
    expect(say(...k.messages[0]!)).toBe('Over the counter: set to 42" and changed to GFCI');
    expect(k.selected).toEqual([[NEW]]);
  });

  it('AC-EZD-3049-2 (behavior test 5): on the west wall away from counters a receptacle is a duplex at 16" with no notice', () => {
    const k = kitchen();
    k.place(k.west, 100);
    expect(hostOf(k.store, NEW)?.host).toEqual({
      kind: 'wall',
      wallId: k.west.wallId,
      side: k.west.side,
      offset: 100,
      height: 16,
    });
    expect(hostOf(k.store, NEW)?.attributes).toEqual({ kind: 'receptacle_duplex' });
    expect(k.messages).toEqual([]);
  });

  it('AC-EZD-3049-3: on a mirrored face of inside length 120", x 30 stores offset 90, and a switch there stores height 48', () => {
    const k = kitchen();
    const face: ElevationFace = { ...k.mirrored, insideLength: 120, frame: { offset: 120, along: -1 } };
    k.place(face, 30, 'switch_single');
    expect(hostOf(k.store, NEW)?.host).toMatchObject({ wallId: face.wallId, side: face.side, offset: 90, height: 48 });
    expect(hostOf(k.store, NEW)?.attributes).toEqual({ kind: 'switch_single' });
  });

  it('every kind of the tool takes its default height away from counters (spec mounting table)', () => {
    const want = {
      receptacle_duplex: 16,
      receptacle_gfci: 16,
      receptacle_dedicated: 48,
      switch_single: 48,
      switch_3way: 48,
      switch_dimmer: 48,
    } as const;
    for (const [kind, height] of Object.entries(want)) {
      const k = kitchen();
      k.place(k.west, 50, kind as keyof typeof want);
      expect(hostOf(k.store, NEW)?.host, kind).toMatchObject({ offset: 50, height });
      expect(hostOf(k.store, NEW)?.attributes, kind).toEqual({ kind });
    }
  });

  it('AC-EZD-3049-4: each placement is one undo step, and the device shows on the Plan at the wall point of its offset', () => {
    const k = kitchen();
    const before = k.store.getState().past.length;
    k.place(k.west, 100);
    expect(k.store.getState().past.length).toBe(before + 1);
    const model = parsed(k.store);
    const device = model.find((o) => o.id === NEW)!;
    // The west wall's room face is its line, x 0, from (0, 0) north.
    expect(devicePlanPoint(device as never, model)).toEqual({ x: 0, y: 100 });
    expect(existingDetailItems(model, 6).some((i) => i.objectId === NEW)).toBe(true);
    k.store.undo();
    expect(k.store.getState().objects.has(NEW)).toBe(false);
    expect(existingDetailItems(parsed(k.store), 6).some((i) => i.objectId === NEW)).toBe(false);
  });

  it('a click outside the wall\'s inside length places nothing', () => {
    const k = kitchen();
    const before = k.store.getState().objects.size;
    expect(k.place(k.west, -0.5)).toBeNull();
    expect(k.place(k.west, k.west.insideLength + 0.5)).toBeNull();
    expect(k.store.getState().objects.size).toBe(before);
    expect(k.messages).toEqual([]);
  });

  it('a device placed while the Electrical layer is off turns it on, so it shows at once', () => {
    const k = kitchen();
    k.modelLayers.set('electrical', { visible: false });
    k.place(k.west, 40);
    expect(k.modelLayers.get('electrical').visible).toBe(true);
  });
});

const key = (k: string, over: Partial<KeyboardEvent> = {}) =>
  ({ key: k, code: '', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: null, ...over }) as KeyboardEvent;

describe('EZD-3049 the Electrical tool\'s keys', () => {
  it('E selects the tool while the viewer may edit; Esc and V leave it', () => {
    const tool = createFeaturePage('elevation').elevationTool;
    expect(elevationToolKey(tool, key('e'), false)).toBe(false);
    expect(tool.get().on).toBe(false);
    expect(elevationToolKey(tool, key('e'), true)).toBe(true);
    expect(tool.get().on).toBe(true);
    expect(elevationToolKey(tool, key('Escape'), true)).toBe(true);
    expect(tool.get().on).toBe(false);
    elevationToolKey(tool, key('e'), true);
    expect(elevationToolKey(tool, key('v'), true)).toBe(true);
    expect(tool.get().on).toBe(false);
    // Esc with the tool off is not the tool's.
    expect(elevationToolKey(tool, key('Escape'), true)).toBe(false);
  });

  it('a company\'s Devices key turns it on in place of E', () => {
    const tool = createFeaturePage('elevation').elevationTool;
    const bindings = { ...DEFAULT_BINDINGS, devices: 'Shift+Q' };
    expect(elevationToolKey(tool, key('e'), true, bindings)).toBe(false);
    expect(elevationToolKey(tool, key('Q', { shiftKey: true }), true, bindings)).toBe(true);
    expect(tool.get().on).toBe(true);
  });
});

const office = catalogFor('office', 'en');
const renderAll = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={office as never}>
      {ui}
    </MessagesProvider>,
  );
const noop = () => {};
const ids = (html: string) => [...html.matchAll(/data-rail-tool="([a-z0-9-]+)"/g)].map((m) => m[1]!);
const button = (html: string, id: string) =>
  new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>`).exec(html)?.[0] ?? '';

function railFor(who: 'edit' | 'paused' | 'view', screen: RailScreen | null) {
  const spec = editorRail({
    editor: 'ready',
    canEdit: who === 'edit',
    canEditModel: who !== 'view',
    canvasFailed: false,
    controllerEnabled: true,
  })!;
  return renderAll(
    <DrawingRail
      drawing={null}
      selection={null}
      rail={{ ...spec, tools: railToolsWithKeys(spec.tools, DEFAULT_BINDINGS) }}
      surface={createSurfaceSetting()}
      check={{ shortcut: 'Shift+C', onRun: noop }}
      help={{ shortcut: '?', onOpen: noop }}
      bindings={DEFAULT_BINDINGS}
      screen={screen}
    />,
  );
}

describe('EZD-3049 the Elevation rail', () => {
  it('AC-EZD-3049-4: Select and Electrical (E) for Edit model, paused without the lock; a viewer without Edit model has no Electrical tool', () => {
    const page = createFeaturePage('elevation');
    const edit = railFor('edit', elevationRail(page, DEFAULT_BINDINGS));
    // EZD-3050: Wall lights and Plumbing follow Electrical.
    expect(ids(edit)).toEqual(['select', ELECTRICAL, 'elevation-wall-lights', 'elevation-plumbing', 'check', 'help']);
    const b = button(edit, ELECTRICAL);
    expect(b).toContain('aria-label="Electrical"');
    expect(b).toContain('aria-keyshortcuts="E"');
    expect(b).not.toContain('data-rail-paused');
    expect(button(railFor('paused', elevationRail(page, DEFAULT_BINDINGS)), ELECTRICAL)).toContain(
      'data-rail-paused',
    );
    const view = railFor('view', elevationRail(page, DEFAULT_BINDINGS));
    expect(ids(view)).not.toContain(ELECTRICAL);
    expect(ids(view)).toContain('select');
  });

  it('a press turns the tool on and shows it pressed; a second press or Select turns it off', () => {
    const page = createFeaturePage('elevation');
    const rail = () => elevationRail(page, DEFAULT_BINDINGS);
    expect(rail().onSelect(ELECTRICAL)).toBe(true);
    expect(page.elevationTool.get().on).toBe(true);
    expect(button(railFor('edit', rail()), ELECTRICAL)).toContain('aria-pressed="true"');
    expect(rail().onSelect(ELECTRICAL)).toBe(true);
    expect(page.elevationTool.get().on).toBe(false);
    rail().onSelect(ELECTRICAL);
    expect(rail().onSelect('select')).toBe(true);
    expect(page.elevationTool.get().on).toBe(false);
    // Check and Help do what they do on Plan.
    expect(rail().onSelect('check')).toBe(false);
  });
});

// The Elevation screen's messages, as its lazy part has them, and the editor's own (the chooser's label).
const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const slice = Object.fromEntries(
  Object.entries(office).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

function canvas(on: boolean, mayEdit: boolean): string {
  const k = kitchen();
  const page = createFeaturePage('elevation');
  page.elevationTool.set({ on, kind: 'switch_3way' });
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  const objects = k.store.getState().objects;
  layers.attachModelLayers(createModelLayerState(), () => objects);
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: createFloorView(),
    mayEdit,
    defaults: null,
    canManageDefaults: false,
    page,
    ready: { controllers: { routed: k.store, layers }, bindings: DEFAULT_BINDINGS } as unknown as FeatureReady,
    chosenView: 'elevation',
    shownView: 'elevation',
  } as unknown as EditorFeatureContext;
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={{ ...slice, 'office.ceiling.device.chooser': office['office.ceiling.device.chooser'] } as never}>
      <ElevationPart part="canvas" ctx={ctx} />
    </MessagesProvider>,
  );
}

describe('EZD-3049 the Electrical tool on the canvas', () => {
  it('with the tool on, the card chooses among the six wall device kinds and the drawing takes clicks', () => {
    const html = canvas(true, true);
    expect(html).toContain('data-testid="elevation-electrical"');
    expect(html).toContain('Kind to place');
    const options = [...html.matchAll(/<option value="([a-z0-9_]+)"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(options).toEqual([
      'receptacle_duplex',
      'receptacle_gfci',
      'receptacle_dedicated',
      'switch_single',
      'switch_3way',
      'switch_dimmer',
    ]);
    expect(html).toMatch(/<option value="switch_3way" selected="">/);
    expect(html).toContain('Click the wall to place at its default height');
    expect(html).toMatch(/data-testid="elevation-drawing"[^>]*data-placing="true"/);
  });

  it('with the tool off, or without the edit lock, a click on the drawing places nothing', () => {
    expect(canvas(false, true)).not.toContain('data-testid="elevation-electrical"');
    expect(canvas(false, true)).not.toContain('data-placing');
    expect(canvas(true, false)).not.toContain('data-placing');
  });
});
