// EZD-3036 (AC-EZD-3036-1 to -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers":
// "Working views (Plan, Elevation, 3D) can show all layers or any combination"; "UI requirements > Screen layout"):
// the Plan's left panel lists the ten model layers, and a hidden layer's objects are not drawn, picked, hovered or
// snapped to. The model is the sample kitchen (geometry fixtures/sample-kitchen.ts): five wall cabinets, base and tall
// boxes, walls, a door, a window and devices. Names and order come from the AC text and the spec's Layers table; the
// count of five wall cabinets from AC-EZD-3036-2.
import {
  MODEL_LAYERS,
  modelLayerOf,
  sampleKitchenModel,
  type ModelLayer,
  type ObjectStatus,
  type StoredObject,
  type WallObject,
} from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { PhaseEyes } from '../../lib/plan/phase-view';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { createHoverIndex } from '../plan/hover';
import { planDrawingList } from '../plan/batches';
import { createPickIndex } from '../selection/pick-index';
import { snapWalls } from '../tools/controller/core';
import { toModelObjects } from '../tools/object-change';
import { createLayerSetting, type LayerPhase } from './layer-setting';
import { LeftPanel } from './LeftPanel';
import { createModelLayerState, modelLayersFor } from './model-layer-state';
import { showAllModelLayers, toggleModelLayer } from './sections/model-layers';

const kitchen = sampleKitchenModel();
const objects = new Map<string, ObjectValue>(
  kitchen.map((o) => [
    o.id,
    { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
  ]),
);
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const layerOf = (id: string): ModelLayer | null =>
  modelLayerOf(
    kitchen.find((o) => o.id === id)!,
    kitchen as StoredObject[],
  );
const attrs = (o: StoredObject) =>
  (o.data as { attributes?: Record<string, unknown> }).attributes ?? {};
const boxes = (boxType: string) =>
  kitchen.filter((o) => o.type === 'cabinet_box' && attrs(o).boxType === boxType).map((o) => o.id);
const wallCabinets = boxes('wall');
const baseCabinets = boxes('base');

// Every Phase eye on, so only the model layer eyes decide.
function phase(): LayerPhase {
  const eyes: PhaseEyes = { existing: true, demo: true, new: true };
  return {
    get: () => ({ eyes }),
    version: () => 0,
    setEye: (_s: ObjectStatus, _on: boolean) => {},
    subscribe: () => () => {},
  };
}

function setting() {
  const layers = createLayerSetting(phase());
  const model = createModelLayerState();
  layers.attachModelLayers(model, () => objects);
  return { layers, model };
}

// What the plan draws: the ids of its drawing items and of the objects it hands the drawing's extra marks (the plan
// details draw devices from these; cabinet boxes get their plan marks there with EZD-3039).
const drawnIds = (layers: ReturnType<typeof setting>['layers']) => {
  const handed: string[] = [];
  const list = planDrawingList(
    objects,
    {
      extraItems: (objs) => {
        for (const o of objs) handed.push(o.id);
        return [];
      },
    },
    layers,
    floorId,
  );
  return new Set([...(list?.items ?? []).map((i) => i.objectId), ...handed]);
};

const pickIndex = (layers: ReturnType<typeof setting>['layers']) => {
  const index = createPickIndex();
  index.sync(objects, floorId, [], layers);
  return index;
};

const render = (layers: ReturnType<typeof setting>['layers'], applyEdit = vi.fn()) => {
  const store = createModelStore({ objects });
  const ui = { ids: [] as string[], selectMore: false };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <LeftPanel
        store={{ getState: store.getState, subscribe: store.subscribe, applyEdit }}
        layers={layers}
        selection={{ getUi: () => ui, subscribe: () => () => {}, select: () => {} }}
        showObject={() => true}
        canEdit
      />
    </MessagesProvider>,
  );
};

// The opening tags of the buttons that carry a model layer, in page order.
const layerButtons = (html: string) =>
  [...html.matchAll(/<button([^>]*data-model-layer="[^"]*"[^>]*)>(.*?)<\/button>/g)].map((m) => ({
    attrs: m[1]!,
    text: m[2]!.replace(/<[^>]*>/g, ''),
  }));
const attr = (attrs: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1];

describe('EZD-3036 Plan layer panel', () => {
  it('AC-EZD-3036-1 lists ten layer buttons by name in the spec order, each pressed while shown', () => {
    const { layers } = setting();
    const rows = layerButtons(render(layers));
    expect(rows.map((r) => r.text)).toEqual([
      'Walls',
      'Demo',
      'Doors and windows',
      'Base cabinets',
      'Wall cabinets',
      'Tall cabinets',
      'Electrical',
      'Lighting',
      'Plumbing',
      'Dimensions',
    ]);
    expect(rows.map((r) => attr(r.attrs, 'data-model-layer'))).toEqual([...MODEL_LAYERS]);
    for (const r of rows) {
      expect(attr(r.attrs, 'type')).toBe('button');
      expect(attr(r.attrs, 'aria-pressed')).toBe('true');
      // The name is the button's text, so it is the accessible name (no aria-label overrides it).
      expect(attr(r.attrs, 'aria-label')).toBeUndefined();
    }
  });

  it('AC-EZD-3036-1 a hidden layer is not pressed; there is one Plumbing row and one Dimensions row', () => {
    const { layers, model } = setting();
    model.set('wall_cabinets', { visible: false });
    const html = render(layers);
    const rows = layerButtons(html);
    expect(rows.map((r) => attr(r.attrs, 'aria-pressed'))).toEqual(
      MODEL_LAYERS.map((id) => (id === 'wall_cabinets' ? 'false' : 'true')),
    );
    expect(html.match(/data-testid="layer-row-plumbing"/g)).toHaveLength(1);
    expect(html.match(/data-testid="layer-row-dimensions"/g)).toHaveLength(1);
    expect(html.match(/>Plumbing</g)).toHaveLength(1);
    expect(html.match(/>Dimensions</g)).toHaveLength(1);
    // The overlay rows the spec does not name stay; the Plumbing and Dimensions locks stay.
    expect(html).toContain('data-testid="layer-row-mechanical"');
    expect(html).toContain('data-testid="layer-row-rooms"');
    expect(html).toContain('data-testid="layer-lock-plumbing"');
    expect(html).toContain('data-testid="layer-lock-dimensions"');
    expect(html).toContain('data-testid="model-layers-show-all"');
  });

  it('the sample kitchen has five wall cabinets and some base cabinets', () => {
    expect(wallCabinets).toHaveLength(5);
    expect(baseCabinets.length).toBeGreaterThan(0);
    for (const id of wallCabinets) expect(layerOf(id)).toBe('wall_cabinets');
  });

  it('AC-EZD-3036-2 Wall cabinets off removes the five wall cabinets from the drawing, hover and pick; on restores them', () => {
    const { layers, model } = setting();
    // Hover and pick read the selection filter (layers.selectable, through the pick index).
    const pickable = (id: string) => {
      const v = objects.get(id)!;
      const d = v.data as { status?: unknown; attributes?: { kind?: unknown } };
      return layers.selectable.shownObject!(v.type, d.status, d.attributes?.kind, id);
    };
    const before = drawnIds(layers);
    for (const id of [...wallCabinets, ...baseCabinets]) {
      expect(before.has(id), id).toBe(true);
      expect(pickable(id), id).toBe(true);
    }

    const v0 = layers.version();
    toggleModelLayer(model, 'wall_cabinets');
    expect(layers.version()).not.toBe(v0);
    const hidden = drawnIds(layers);
    for (const id of wallCabinets) {
      expect(hidden.has(id), id).toBe(false);
      expect(pickable(id), id).toBe(false);
    }
    for (const id of baseCabinets) {
      expect(hidden.has(id), id).toBe(true);
      expect(pickable(id), id).toBe(true);
    }

    toggleModelLayer(model, 'wall_cabinets');
    const again = drawnIds(layers);
    for (const id of wallCabinets) {
      expect(again.has(id), id).toBe(true);
      expect(pickable(id), id).toBe(true);
    }
  });

  it('AC-EZD-3036-2 a hidden layer leaves the pick index: Doors and windows off takes the door and window out', () => {
    const { layers, model } = setting();
    const openings = kitchen.filter((o) => o.type === 'opening').map((o) => o.id);
    expect(openings).toHaveLength(2);
    const shown = pickIndex(layers);
    for (const id of openings) expect(shown.has(id), id).toBe(true);
    model.set('doors_windows', { visible: false });
    const hidden = pickIndex(layers);
    for (const id of openings) expect(hidden.has(id), id).toBe(false);
    expect(hidden.all().length).toBe(shown.all().length - 2);
  });

  it('AC-EZD-3036-3 with only Walls and Electrical on, the drawing holds walls and devices and nothing of the other eight', () => {
    const { layers, model } = setting();
    for (const id of MODEL_LAYERS)
      model.set(id, { visible: id === 'walls' || id === 'electrical' });
    const drawn = [...drawnIds(layers)];
    const drawnLayers = new Set(drawn.map(layerOf));
    expect(drawnLayers.has('walls')).toBe(true);
    expect(drawnLayers.has('electrical')).toBe(true);
    for (const id of MODEL_LAYERS)
      if (id !== 'walls' && id !== 'electrical') expect(drawnLayers.has(id), id).toBe(false);
    const devices = drawn.filter((id) => kitchen.find((o) => o.id === id)!.type === 'device');
    expect(devices.length).toBeGreaterThan(0);

    showAllModelLayers(model);
    for (const id of MODEL_LAYERS) expect(model.get(id).visible, id).toBe(true);
    const all = new Set([...drawnIds(layers)].map(layerOf));
    for (const id of [
      'walls',
      'doors_windows',
      'base_cabinets',
      'wall_cabinets',
      'electrical',
    ] as const)
      expect(all.has(id), id).toBe(true);
  });

  it('AC-EZD-3036-4 a wall on a hidden layer is not a snap target or hovered', () => {
    const { layers, model } = setting();
    const c = { phase: { ...pickFilter(layers), newObjectStatus: () => 'existing' as const } };
    const models = toModelObjects(objects, floorId);
    const walls = models.filter((m): m is WallObject => m.type === 'wall');
    const shownWalls = walls.filter((w) => layerOf(w.id) === 'walls');
    expect(shownWalls.length).toBeGreaterThan(0);
    expect(snapWalls(c, models).map((w) => w.id)).toEqual(
      expect.arrayContaining(shownWalls.map((w) => w.id)),
    );
    const hover = createHoverIndex();
    expect(hover.sync(objects, floorId, [], layers)).toBe(walls.length);

    model.set('walls', { visible: false });
    const snapIds = snapWalls(c, models).map((w) => w.id);
    for (const w of shownWalls) expect(snapIds).not.toContain(w.id);
    expect(createHoverIndex().sync(objects, floorId, [], layers)).toBe(
      walls.length - shownWalls.length,
    );
  });

  it('AC-EZD-3036-4 no eye changes the model: every row and Show all leave the objects as they were, with no edit', () => {
    const { layers, model } = setting();
    const store = createModelStore({ objects });
    const applyEdit = vi.fn();
    const before = store.getState().objects;
    render(layers, applyEdit);
    for (const id of MODEL_LAYERS) toggleModelLayer(model, id);
    layers.setPlumbingEye(true);
    layers.setDimensionsEye(false);
    showAllModelLayers(model);
    render(layers, applyEdit);
    expect(applyEdit).not.toHaveBeenCalled();
    expect(store.getState().objects).toBe(before);
  });
});

describe('EZD-3036 the old Plumbing and Dimensions eyes are the layers', () => {
  it('setPlumbingEye and setDimensionsEye set the model layer rows, and the rows set the old eyes', () => {
    const { layers, model } = setting();
    layers.setPlumbingEye(false);
    expect(model.get('plumbing').visible).toBe(false);
    expect(layers.get().plumbingEye).toBe(false);
    model.set('dimensions', { visible: false });
    expect(layers.get().dimensionsEye).toBe(false);
    showAllModelLayers(model);
    expect(layers.get().plumbingEye).toBe(true);
    expect(layers.get().dimensionsEye).toBe(true);
  });

  it('the snapshot is the same object until something changes', () => {
    const { layers, model } = setting();
    const a = layers.get();
    model.set('walls', { visible: false });
    expect(layers.get()).toBe(a);
    model.set('plumbing', { visible: false });
    expect(layers.get()).not.toBe(a);
  });

  it('a layer turned off through the Plan is off in the session store 3D reads', () => {
    const session = {};
    const layers = createLayerSetting(phase());
    layers.attachModelLayers(modelLayersFor(session), () => objects);
    toggleModelLayer(layers.modelLayers(), 'base_cabinets');
    expect(modelLayersFor(session).get('base_cabinets').visible).toBe(false);
  });
});

// The layer filter as the drawing gets it (create-controllers.ts): shown objects, by id.
function pickFilter(layers: ReturnType<typeof setting>['layers']) {
  return {
    version: () => layers.version(),
    shown: (s: unknown) => layers.shown(s),
    shownObject: (type: string, status: unknown, kind?: unknown, id?: string) =>
      layers.shownObject!(type, status, kind, id),
    subscribe: (l: () => void) => layers.subscribe(l),
  };
}
