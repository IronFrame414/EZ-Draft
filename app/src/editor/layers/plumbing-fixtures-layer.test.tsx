// EZD-3041 (AC-EZD-3041-1, -2, -3; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers":
// the Plumbing layer holds fixtures, supplies and drains, and ice maker boxes; ticket "appliances such as the range
// stay off it ... choosing [the Fixtures tool] turns the Plumbing layer on"; vault/build/assumptions/EZD-3041.md).
// The drawing is the plan controller's own path (planDrawingList with the plan details' extra items, as
// device-layers.test.ts); selection and hover are the real selection controller reading the layer setting's
// selectable filter, its hover picker the one the plan's Select hover calls.
// Expected values: the sample kitchen (geometry fixtures/sample-kitchen.ts) and the default sizes of EZD-234 (toilet
// 20" x 28", sink 33" x 22", range 30" x 26", microwave 30" x 16"), placed by hand in the open floor south of the
// island so none overlaps another object; the ice maker box takes the south wall receptacle's stated point
// (W - 42.75, 0).
import {
  CURRENT_SCHEMA_VERSION,
  SAMPLE_KITCHEN_INSIDE_WIDTH as W,
  sampleKitchenModel,
  type DrawingItem,
  type FixtureKind,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { planDrawingList } from '../plan/batches';
import type { HoverPicker } from '../plan/hover';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createSelectionController, type SelectionDeps } from '../selection/selection-controller';
import type { DrawingUi } from '../tools/drawing-controller';
import { fixtureChoice, placeFixture } from '../tools/fixture-tool';
import { applyChanges } from '../tools/test-utils/fixtures';
import {
  createLayerSetting,
  plumbingOnWithFixturesTool,
  type LayerPhase,
  type LayerSetting,
} from './layer-setting';
import { createModelLayerState } from './model-layer-state';

const kitchen = sampleKitchenModel();
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const level = (kitchen.find((o) => o.type === 'device')!.data as { level: string }).level;

const id = (n: number) => `00000000-0000-4000-8000-0000000041${n.toString(16).padStart(2, '0')}`;
const SINK = id(1);
const TOILET = id(2);
const RANGE = id(3);
const MICROWAVE = id(4);
const WATER = id(5);
const DRAIN = id(6);
const ELECTRIC = id(7);
const PLACED_TOILET = id(8);

const AT: Record<string, Point> = {
  [TOILET]: { x: 25, y: 25 },
  [SINK]: { x: 70, y: 25 },
  [RANGE]: { x: 115, y: 25 },
  [MICROWAVE]: { x: 60, y: 45 },
  [WATER]: { x: 12, y: 100 },
  [DRAIN]: { x: 24, y: 100 },
  [ELECTRIC]: { x: 36, y: 100 },
};

// The south wall receptacle (stated at (W - 42.75, 0)) becomes the ice maker box.
const ICE_MAKER = kitchen.find((o) => {
  if (o.type !== 'device') return false;
  const p = (o.data as { geometry: { point: Point } }).geometry.point;
  return p.x === W - 42.75 && p.y === 0;
})!.id;
AT[ICE_MAKER] = { x: W - 42.75, y: 0 };

const PLUMBING = [SINK, TOILET, WATER, DRAIN, ICE_MAKER];

function place(objects: Map<string, ObjectValue>, objectId: string, kind: FixtureKind, at: Point) {
  const change = placeFixture(fixtureChoice(kind), at, {
    level,
    objects: [],
    newId: () => objectId,
  });
  expect(change, kind).not.toBeNull();
  return applyChanges(objects, [change!]);
}

function point(objects: Map<string, ObjectValue>, objectId: string, kind: 'water' | 'drain' | 'electric') {
  objects.set(objectId, {
    type: 'utility_point',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { point: AT[objectId] },
      status: 'new',
      level,
      attributes:
        kind === 'electric'
          ? { kind, volts: 240, amps: 30, servesObjectId: null }
          : { kind, volts: null, amps: null, servesObjectId: null },
    },
  });
}

function model(): Map<string, ObjectValue> {
  let objects = new Map<string, ObjectValue>();
  for (const o of kitchen) {
    let data = o.data as Record<string, unknown>;
    if (o.id === ICE_MAKER)
      data = { ...data, attributes: { kind: 'ice_maker_box' } };
    objects.set(o.id, { type: o.type, schemaVersion: o.schema_version, data });
  }
  objects = place(objects, TOILET, 'toilet', AT[TOILET]!);
  objects = place(objects, SINK, 'sink', AT[SINK]!);
  objects = place(objects, RANGE, 'range', AT[RANGE]!);
  objects = place(objects, MICROWAVE, 'microwave', AT[MICROWAVE]!);
  point(objects, WATER, 'water');
  point(objects, DRAIN, 'drain');
  point(objects, ELECTRIC, 'electric');
  return objects;
}

const phase = (): LayerPhase => ({ version: () => 0, subscribe: () => () => {} });

function setting(objects: () => Objects) {
  const layers = createLayerSetting(phase());
  const eyes = createModelLayerState();
  layers.attachModelLayers(eyes, objects);
  return { layers, eyes };
}

function drawn(objects: Objects, layers: LayerSetting): DrawingItem[] {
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
  return list?.items ?? [];
}

const has = (items: DrawingItem[], objectId: string) =>
  items.some((i) => i.objectId.toLowerCase() === objectId.toLowerCase());

const WALL_AND_CABINET_TYPES = new Set([
  'wall',
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
  'countertop_piece',
]);

describe('EZD-3041 plumbing items on the Plan under the Plumbing layer', () => {
  it('AC-EZD-3041-1 with Plumbing on, the sink, toilet, water point, drain point and ice maker box are drawn', () => {
    const objects = model();
    const { layers } = setting(() => objects);
    const items = drawn(objects, layers);
    for (const objectId of PLUMBING) expect(has(items, objectId), objectId).toBe(true);
    // The ice maker box draws its EZD-3030 symbol, the 6" x 4" box with IM, centred on its point.
    const at = AT[ICE_MAKER]!;
    expect(
      items.some(
        (i) =>
          i.objectId === ICE_MAKER &&
          i.kind === 'text' &&
          i.text === 'IM' &&
          Math.abs(i.at.x - at.x) < 1e-6 &&
          Math.abs(i.at.y - at.y) < 1e-6,
      ),
    ).toBe(true);
    const corners = items.flatMap((i) => (i.objectId === ICE_MAKER && i.kind === 'line' ? [i.from] : []));
    expect(corners).toContainEqual({ x: at.x - 3, y: at.y - 2 });
    expect(corners).toContainEqual({ x: at.x + 3, y: at.y + 2 });
  });

  it('AC-EZD-3041-1 with Plumbing off none of the five is drawn, and walls and cabinets are unchanged', () => {
    const objects = model();
    const { layers, eyes } = setting(() => objects);
    const before = drawn(objects, layers);
    eyes.set('plumbing', { visible: false });
    const after = drawn(objects, layers);
    for (const objectId of PLUMBING) expect(has(after, objectId), objectId).toBe(false);
    const ofWallsAndCabinets = (items: DrawingItem[]) =>
      items.filter((i) => WALL_AND_CABINET_TYPES.has(objects.get(i.objectId)?.type ?? ''));
    const kept = ofWallsAndCabinets(after);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept).toEqual(ofWallsAndCabinets(before));
    for (const [oid, v] of objects)
      if (v.type === 'wall' || v.type === 'cabinet_box') expect(has(after, oid), oid).toBe(true);
  });

  it('AC-EZD-3041-2 a range and a microwave are not hidden by the Plumbing layer; an electric point is not on it', () => {
    const objects = model();
    const { layers, eyes } = setting(() => objects);
    expect(has(drawn(objects, layers), ELECTRIC)).toBe(true);
    eyes.set('plumbing', { visible: false });
    const items = drawn(objects, layers);
    for (const objectId of [RANGE, MICROWAVE, ELECTRIC]) expect(has(items, objectId), objectId).toBe(true);
    // Electrical off hides the electric point, so it sits on Electrical.
    eyes.set('plumbing', { visible: true });
    eyes.set('electrical', { visible: false });
    expect(has(drawn(objects, layers), ELECTRIC)).toBe(false);
    expect(has(drawn(objects, layers), RANGE)).toBe(true);
  });
});

// The selection harness of device-layers.test.ts (EZD-3040a), at 8/3 px per inch, with the hover picker the
// controller hands the plan kept.
const PPI = 8 / 3;
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const toModel = (s: Point): Point => ({ x: s.x / PPI, y: -s.y / PPI });

function ev(kind: PlanPointerEvent['kind'], p: Point): PlanPointerEvent {
  return {
    kind,
    model: p,
    screen: toScreen(p),
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  };
}

async function selecting() {
  const store = createModelStore({ objects: model() });
  const { layers, eyes } = setting(() => store.getState().objects);
  let receiver: PlanPointerReceiver | null = null;
  let picker: HoverPicker | null = null;
  const handle: SelectionDeps['handle'] = {
    getPixelsPerInch: () => PPI,
    screenToModel: toModel,
    setHoverMode: () => {},
    setHoverPicker: (p) => void (picker = p),
    setBodyLookup: () => {},
    setOutlineLookup: () => {},
    setSelectedIds: () => {},
  };
  const drawing: NonNullable<SelectionDeps['drawing']> = {
    getUi: (): DrawingUi => ({
      enabled: true,
      tool: null,
      pick: null,
      boxes: [],
      gapMessage: null,
      lastLength: null,
      doorTarget: null,
      openingWidth: null,
      entry: null,
      fixtureChoice: null,
      utilities: null,
    }),
    keyDown: () => false,
    selectTool: () => {},
    startDrag: () => {},
    dragPointer: () => {},
  };
  const selection = createSelectionController({
    handle,
    store,
    drawing,
    setReceiver: (r) => void (receiver = r),
    phase: layers.selectable,
  });
  const click = (p: Point) => {
    receiver?.(ev('down', p));
    receiver?.(ev('up', p));
  };
  const hover = (p: Point) => picker?.(toScreen(p)) ?? null;
  // A wall-hosted device picks at the point worked out from its host by a module the pick index loads on first need;
  // the ice maker box is clicked until it selects.
  await vi.waitFor(() => {
    selection.select([]);
    click(AT[ICE_MAKER]!);
    expect(selection.getUi().ids).toEqual([ICE_MAKER]);
  });
  selection.select([]);
  return { selection, eyes, click, hover };
}

describe('EZD-3041 picking and hovering plumbing items', () => {
  it('AC-EZD-3041-1 with Plumbing on each of the five is picked and hovered at its point', async () => {
    const s = await selecting();
    for (const objectId of PLUMBING) {
      // Hovered before the click: after a click at the same spot the hover shows the next object a click there picks.
      expect(s.hover(AT[objectId]!)?.toLowerCase(), objectId).toBe(objectId.toLowerCase());
      s.selection.select([]);
      s.click(AT[objectId]!);
      expect(s.selection.getUi().ids, objectId).toEqual([objectId]);
    }
  });

  it('AC-EZD-3041-1 with Plumbing off none of the five is picked, hovered or in Select all; the range still is', async () => {
    const s = await selecting();
    s.eyes.set('plumbing', { visible: false });
    for (const objectId of PLUMBING) {
      expect(s.hover(AT[objectId]!)?.toLowerCase(), objectId).not.toBe(objectId.toLowerCase());
      s.selection.select([]);
      s.click(AT[objectId]!);
      expect(s.selection.getUi().ids, objectId).not.toContain(objectId);
    }
    s.selection.select([]);
    s.click(AT[RANGE]!);
    expect(s.selection.getUi().ids).toEqual([RANGE]);
    s.selection.selectAll();
    const all = new Set(s.selection.getUi().ids.map((i) => i.toLowerCase()));
    for (const objectId of PLUMBING) expect(all.has(objectId.toLowerCase()), objectId).toBe(false);
    for (const objectId of [RANGE, MICROWAVE, ELECTRIC])
      expect(all.has(objectId.toLowerCase()), objectId).toBe(true);
  });
});

// The drawing UI's tool, as the drawing shell reports it.
function toolUi() {
  let tool: string | null = null;
  const listeners = new Set<() => void>();
  return {
    getUi: () => ({ tool }),
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    choose(next: string | null) {
      tool = next;
      for (const l of [...listeners]) l();
    },
  };
}

describe('EZD-3041 the Fixtures tool turns the Plumbing layer on', () => {
  it('AC-EZD-3041-3 choosing the Fixtures tool with Plumbing off turns it on, and a placed toilet appears at once', () => {
    let objects = model();
    const { layers, eyes } = setting(() => objects);
    const ui = toolUi();
    const off = plumbingOnWithFixturesTool(ui, layers);
    eyes.set('plumbing', { visible: false });
    ui.choose('wall');
    expect(eyes.get('plumbing').visible).toBe(false);
    ui.choose('fixtures');
    expect(eyes.get('plumbing').visible).toBe(true);
    expect(layers.get().plumbingEye).toBe(true);
    objects = place(objects, PLACED_TOILET, 'toilet', { x: 25, y: 120 });
    expect(has(drawn(objects, layers), PLACED_TOILET)).toBe(true);
    off();
  });

  it('turning Plumbing off while the Fixtures tool stays chosen keeps it off until the tool is chosen again', () => {
    const objects = model();
    const { layers, eyes } = setting(() => objects);
    const ui = toolUi();
    const off = plumbingOnWithFixturesTool(ui, layers);
    ui.choose('fixtures');
    eyes.set('plumbing', { visible: false });
    ui.choose('fixtures');
    expect(eyes.get('plumbing').visible).toBe(false);
    ui.choose(null);
    ui.choose('fixtures');
    expect(eyes.get('plumbing').visible).toBe(true);
    off();
    eyes.set('plumbing', { visible: false });
    ui.choose(null);
    ui.choose('fixtures');
    expect(eyes.get('plumbing').visible).toBe(false);
  });
});
