// EZD-3050 (AC-EZD-3050-1 to -4; 2.5D build spec "Input and editing > Tools by view", Elevation "Select, Electrical,
// Wall lights, Plumbing, Cabinet"; "Placement behavior": the click gives the offset, the height is the type's default):
// the Elevation screen's Wall lights and Plumbing tools, as their placement, their keys, their rail buttons and their
// cards (node environment).
// Expected values: the spec's mounting table (wall sconce 66", ice maker box 12"), the AC rows (a project
// mounting_wall_sconce of 60 places at 60), WALL_FIXTURE_HEIGHTS_IN (EZD-2044: shower head 80", handle 48"), and the
// sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts): the west wall runs south to north along x 0 from
// (0, 0) with the room on its right face (+x, not mirrored), and that face is the wall's line, so an elevation x of
// 100 is offset 100 and the plan point (0, 100). A shower head is a 6" circle whose back sits on the face (EZD-2044),
// so its centre is 3" into the room, (3, 100), and on a right face its axis runs with the wall, (0, 1).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { modelLayerOf } from '@ezdraft/geometry/drawing';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { elevationFaces, faceDevices } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { createSurfaceSetting } from '../../editor/ceiling/surface';
import { existingDetailItems } from '../../editor/ceiling/detail-marks';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { railToolsWithKeys } from '../../editor/help/rail-keys';
import { createFloorView } from '../../editor/floors/floors';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { editorRail } from '../../editor/selection/selection-controller';
import { createFeaturePage, type ElevationTool } from '../../editor/shared/feature-page';
import { DrawingRail, type RailScreen } from '../../editor/tools/DrawingRail';
import type { ElevationPlaceKind } from '../../editor/tools/tool-defs';
import {
  ELEVATION_ELECTRICAL_RAIL_TOOL,
  ELEVATION_PLUMBING_RAIL_TOOL,
  ELEVATION_WALL_LIGHTS_RAIL_TOOL,
  elevationRail,
} from './elevation-rail';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { MessageKey } from '../../server/messages/catalogs/en';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { ElevationPart, elevationToolKey, placeInElevation } from './ElevationView';

const NEW = 'd0000000-0000-4000-8000-0000000000c1';
const ELECTRICAL = ELEVATION_ELECTRICAL_RAIL_TOOL.id;
const LIGHTS = ELEVATION_WALL_LIGHTS_RAIL_TOOL.id;
const PLUMBING = ELEVATION_PLUMBING_RAIL_TOOL.id;

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

function kitchen(mounting: Record<string, unknown> = {}) {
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
  const westWall = model.find(
    (o) => o.type === 'wall' && o.data.geometry.start.x === 0 && o.data.geometry.end.x === 0,
  )!;
  const west = faces.find((f) => f.wallId === westWall.id)!;
  const selected: (readonly string[])[] = [];
  const messages: MessageKey[] = [];
  const modelLayers = createModelLayerState();
  let ids = 0;
  const base = {
    store,
    newId: () => (ids++ === 0 ? NEW : `d0000000-0000-4000-8000-0000000000d${ids}`),
    newStatus: () => 'new' as const,
    select: (s: readonly string[]) => selected.push(s),
    onMessage: (key: MessageKey) => messages.push(key),
  };
  const place = (x: number, kind: ElevationPlaceKind) =>
    placeInElevation(west, x, kind, { base, mounting, layers: modelLayers });
  return { store, west, selected, messages, modelLayers, place };
}

const hostOf = (store: Pick<ModelStore, 'getState'>, id: string) => {
  const v = store.getState().objects.get(id);
  return v === undefined
    ? undefined
    : {
        type: v.type,
        geometry: v.data.geometry as Record<string, unknown>,
        attributes: v.data.attributes as Record<string, unknown>,
      };
};

describe('EZD-3050 placing wall lights and plumbing in elevation', () => {
  it('AC-EZD-3050-1: a Wall lights click is a wall sconce on that wall at the click\'s offset and 66" to centre, as one undo step', () => {
    const k = kitchen();
    expect(k.west.mirrored).toBe(false);
    const before = k.store.getState().past.length;
    expect(k.place(100, 'wall_sconce')).toBe(NEW);
    expect(k.store.getState().past.length).toBe(before + 1);
    expect(hostOf(k.store, NEW)).toEqual({
      type: 'device',
      geometry: { host: { kind: 'wall', wallId: k.west.wallId, side: k.west.side, offset: 100, height: 66 } },
      attributes: { kind: 'wall_sconce' },
    });
    expect(k.messages).toEqual([]);
    expect(k.selected).toEqual([[NEW]]);
    k.store.undo();
    expect(k.store.getState().objects.has(NEW)).toBe(false);
  });

  it('AC-EZD-3050-1: with the project\'s mounting_wall_sconce set to 60 the sconce lands at 60"', () => {
    const k = kitchen({ mounting_wall_sconce: 60 });
    k.place(100, 'wall_sconce');
    expect(hostOf(k.store, NEW)?.geometry).toEqual({
      host: { kind: 'wall', wallId: k.west.wallId, side: k.west.side, offset: 100, height: 60 },
    });
  });

  it('AC-EZD-3050-2: a Plumbing click with Ice maker box is an ice maker box at the offset and 12", on the Plumbing layer in the elevation and on the Plan', () => {
    const k = kitchen();
    k.place(100, 'ice_maker_box');
    expect(hostOf(k.store, NEW)).toEqual({
      type: 'device',
      geometry: { host: { kind: 'wall', wallId: k.west.wallId, side: k.west.side, offset: 100, height: 12 } },
      attributes: { kind: 'ice_maker_box' },
    });
    const model = parsed(k.store);
    const drawn = faceDevices(model, k.west).find((d) => d.objectId === NEW);
    expect(drawn?.layer).toBe('plumbing');
    expect(drawn?.center).toEqual({ x: 100, y: 12 });
    const stored = [...k.store.getState().objects].map(([id, v]) => ({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    }));
    expect(modelLayerOf(stored.find((o) => o.id === NEW)! as never, stored as never)).toBe('plumbing');
    expect(devicePlanPoint(model.find((o) => o.id === NEW) as never, model)).toEqual({ x: 0, y: 100 });
    expect(existingDetailItems(model, 6).some((i) => i.objectId === NEW)).toBe(true);
  });

  it('AC-EZD-3050-3: a Plumbing click with Shower head is a shower head on that wall at 80" (WALL_FIXTURE_HEIGHTS_IN)', () => {
    const k = kitchen();
    const before = k.store.getState().past.length;
    expect(k.place(100, 'shower_head')).toBe(NEW);
    expect(k.store.getState().past.length).toBe(before + 1);
    const f = hostOf(k.store, NEW)!;
    expect(f.type).toBe('fixture');
    expect(f.geometry).toEqual({ center: { x: 3, y: 100 }, axis: { x: 0, y: 1 }, hostWallId: k.west.wallId });
    expect(f.attributes).toMatchObject({ kind: 'shower_head', height: 80 });
    const drawn = faceDevices(parsed(k.store), k.west).find((d) => d.objectId === NEW);
    expect(drawn?.layer).toBe('plumbing');
    expect(drawn?.center).toEqual({ x: 100, y: 80 });
  });

  it('a shower handle takes 48" (WALL_FIXTURE_HEIGHTS_IN)', () => {
    const k = kitchen();
    k.place(60, 'shower_handle');
    expect(hostOf(k.store, NEW)?.attributes).toMatchObject({ kind: 'shower_handle', height: 48 });
    expect(faceDevices(parsed(k.store), k.west).find((d) => d.objectId === NEW)?.center).toEqual({ x: 60, y: 48 });
  });

  it('AC-EZD-3050-4: a sconce placed while the Lighting layer is off turns it on; a plumbing item turns Plumbing on', () => {
    const k = kitchen();
    k.modelLayers.set('lighting', { visible: false });
    k.place(40, 'wall_sconce');
    expect(k.modelLayers.get('lighting').visible).toBe(true);
    k.modelLayers.set('plumbing', { visible: false });
    k.place(60, 'shower_head');
    expect(k.modelLayers.get('plumbing').visible).toBe(true);
  });

  it('a click outside the wall\'s inside length places nothing', () => {
    const k = kitchen();
    const before = k.store.getState().objects.size;
    expect(k.place(-0.5, 'shower_head')).toBeNull();
    expect(k.place(k.west.insideLength + 0.5, 'wall_sconce')).toBeNull();
    expect(k.store.getState().objects.size).toBe(before);
  });
});

const key = (k: string, over: Partial<KeyboardEvent> = {}) =>
  ({ key: k, code: '', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: null, ...over }) as KeyboardEvent;

describe('EZD-3050 the Wall lights key', () => {
  it('AC-EZD-3050-4: pressing L in the Elevation view selects Wall lights; E switches to Electrical, F to Plumbing; Esc leaves', () => {
    const tool = createFeaturePage('elevation').elevationTool;
    expect(elevationToolKey(tool, key('l'), false)).toBe(false);
    expect(tool.get().on).toBe(false);
    expect(elevationToolKey(tool, key('l'), true)).toBe(true);
    expect(tool.get()).toMatchObject({ on: true, tool: 'wall-lights' });
    expect(elevationToolKey(tool, key('e'), true)).toBe(true);
    expect(tool.get()).toMatchObject({ on: true, tool: 'electrical' });
    expect(elevationToolKey(tool, key('f'), true)).toBe(true);
    expect(tool.get()).toMatchObject({ on: true, tool: 'plumbing' });
    expect(elevationToolKey(tool, key('Escape'), true)).toBe(true);
    expect(tool.get().on).toBe(false);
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

function railFor(screen: RailScreen) {
  const spec = editorRail({
    editor: 'ready',
    canEdit: true,
    canEditModel: true,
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

describe('EZD-3050 the Elevation rail', () => {
  it('Wall lights (L) and Plumbing (F) follow Electrical, as the spec lists them', () => {
    const page = createFeaturePage('elevation');
    const html = railFor(elevationRail(page, DEFAULT_BINDINGS));
    expect(ids(html)).toEqual(['select', ELECTRICAL, LIGHTS, PLUMBING, 'elevation-cabinet', 'elevation-zones', 'check', 'help']);
    expect(button(html, LIGHTS)).toContain('aria-label="Wall lights"');
    expect(button(html, LIGHTS)).toContain('aria-keyshortcuts="L"');
    expect(button(html, PLUMBING)).toContain('aria-label="Plumbing"');
    expect(button(html, PLUMBING)).toContain('aria-keyshortcuts="F"');
    // EZD-3052: Cabinet (C) follows Plumbing.
    expect(button(html, 'elevation-cabinet')).toContain('aria-label="Cabinet"');
    expect(button(html, 'elevation-cabinet')).toContain('aria-keyshortcuts="C"');
  });

  it('a press switches between the placing tools; a press on the one that is on turns it off', () => {
    const page = createFeaturePage('elevation');
    const rail = () => elevationRail(page, DEFAULT_BINDINGS);
    expect(rail().onSelect(PLUMBING)).toBe(true);
    expect(page.elevationTool.get()).toMatchObject({ on: true, tool: 'plumbing' });
    expect(rail().activeId).toBe(PLUMBING);
    expect(button(railFor(rail()), PLUMBING)).toContain('aria-pressed="true"');
    rail().onSelect(LIGHTS);
    expect(page.elevationTool.get()).toMatchObject({ on: true, tool: 'wall-lights' });
    rail().onSelect(LIGHTS);
    expect(page.elevationTool.get().on).toBe(false);
    expect(rail().activeId).toBe('select');
  });
});

const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const slice = Object.fromEntries(
  Object.entries(office).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

function canvas(tool: ElevationTool): string {
  const page = createFeaturePage('elevation');
  page.elevationTool.set(tool);
  const store = createModelStore({
    objects: new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  const objects = store.getState().objects;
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
    ready: { controllers: { routed: store, layers }, bindings: DEFAULT_BINDINGS } as unknown as FeatureReady,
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

describe('EZD-3050 the tools\' cards', () => {
  it('Wall lights shows what it places and the hint; the drawing takes clicks', () => {
    const html = canvas({ on: true, kind: 'receptacle_duplex', tool: 'wall-lights' });
    expect(html).toContain('data-testid="elevation-wall-lights"');
    expect(html).toContain('Wall sconce');
    expect(html).toContain('Click the wall to place at its default height');
    expect(html).not.toContain('data-testid="elevation-electrical"');
    expect(html).toMatch(/data-testid="elevation-drawing"[^>]*data-placing="true"/);
  });

  it('Plumbing chooses among the ice maker box, shower head and shower handle, named from the screen\'s own messages', () => {
    const html = canvas({ on: true, kind: 'receptacle_duplex', tool: 'plumbing', plumbing: 'shower_head' });
    expect(html).toContain('data-testid="elevation-plumbing"');
    const options = [...html.matchAll(/<option value="([a-z_]+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
    expect(options).toEqual([
      ['ice_maker_box', 'Ice maker box'],
      ['shower_head', 'Shower head'],
      ['shower_handle', 'Shower handle'],
    ]);
    expect(html).toMatch(/<option value="shower_head" selected="">/);
  });
});
