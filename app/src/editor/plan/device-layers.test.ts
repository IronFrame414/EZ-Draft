// EZD-3040a (AC-EZD-3040a-1, -2; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers":
// devices are on the Electrical layer, lights and fans on Lighting; audit reversal 5 "modes become layers"): the
// Plan draws every device at its plan point with its symbol whenever its layer is on, whatever tool is chosen. The
// drawing is the plan controller's own path (planDrawingList with the plan details' extra items, the lazy room-fields
// module the controller loads), with no Electrical tool in it. Selection is the real selection controller reading the
// layer setting's selectable filter.
// Expected values: the sample kitchen's stated device points (geometry fixtures/sample-kitchen.ts DEVICES and
// RECESSED: "`point` is where that puts it"); the symbol radii of vault/build/assumptions.md EZD-229 (4") and EZD-507
// (a ceiling fan's 12"); the letters S and S3 of EZD-602's switches (drawing/symbols.ts SYMBOL_TEXT).
import {
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  SAMPLE_KITCHEN_INSIDE_WIDTH as W,
  sampleKitchenModel,
  type DrawingItem,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import { createLayerSetting, type LayerPhase } from '../layers/layer-setting';
import { createModelLayerState, type ModelLayerState } from '../layers/model-layer-state';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import type { PlanPointerEvent, PlanPointerReceiver } from './input';
import { planDrawingList } from './batches';
import { createSelectionController, type SelectionDeps } from '../selection/selection-controller';
import type { DrawingUi } from '../tools/drawing-controller';

type Attrs = { kind?: string };
type DeviceGeometry = { point?: Point; host?: { kind: string } };

const kitchen = sampleKitchenModel();
const floorId = kitchen.find((o) => o.type === 'floor')!.id;
const level = (kitchen.find((o) => o.type === 'device')!.data as { level: string }).level;

// The sample kitchen has no ceiling fan; one is added at the room's middle, ceiling-hosted as its recessed lights.
const FAN_ID = '00000000-0000-4000-8000-00000000fa01';
const FAN_AT: Point = { x: 72, y: 84 };

// The devices' stated points, by id, before the wall-hosted ones lose them below.
const stated = new Map<string, { kind: string; at: Point }>();
for (const o of kitchen) {
  if (o.type !== 'device') continue;
  const d = o.data as { attributes: Attrs; geometry: DeviceGeometry };
  stated.set(o.id, { kind: d.attributes.kind!, at: d.geometry.point! });
}
stated.set(FAN_ID, { kind: 'ceiling_fan', at: FAN_AT });

// EZD-3013: a wall-hosted device need store no point; it is taken off every one here, so the drawn point can only be
// the one worked out from its host.
function model(): Objects {
  const objects = new Map<string, ObjectValue>();
  for (const o of kitchen) {
    let data = o.data as Record<string, unknown>;
    if (o.type === 'device') {
      const g = data.geometry as DeviceGeometry;
      if (g.host?.kind === 'wall') data = { ...data, geometry: { host: g.host } };
    }
    objects.set(o.id, { type: o.type, schemaVersion: o.schema_version, data });
  }
  objects.set(FAN_ID, {
    type: 'device',
    schemaVersion: kitchen[0]!.schema_version,
    data: {
      geometry: { point: FAN_AT, host: { kind: 'ceiling' } },
      status: 'new',
      level,
      attributes: { kind: 'ceiling_fan' },
    },
  });
  return objects;
}

const RECEPTACLES_AND_SWITCHES = [...stated]
  .filter(([, d]) => /^(receptacle|switch)_/.test(d.kind))
  .map(([id]) => id);
const LIGHTS_AND_FANS = [...stated]
  .filter(([, d]) => d.kind === 'recessed_light' || d.kind === 'ceiling_fan')
  .map(([id]) => id);

const phase = (): LayerPhase => ({ version: () => 0, subscribe: () => () => {} });

function setting(objects: Objects) {
  const layers = createLayerSetting(phase());
  const eyes = createModelLayerState();
  layers.attachModelLayers(eyes, () => objects);
  return { layers, eyes };
}

// What the plan draws, as the plan controller builds it: the plan details' marks of the shown objects on the open
// floor, with the circuit options the controller passes (the sample kitchen has no circuit or switch zone, so these
// add no marks; they keep the call the controller's).
function drawn(objects: Objects, layers: ReturnType<typeof setting>['layers']): DrawingItem[] {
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

// EZD-3085 (spec "Stacked symbols on flattened sheets" rule 2, the working plan "the same as on sheets"; EZD-3084 ties
// by id): wall devices sharing a stated point on the west wall (x 0, running south to north) draw 10" apart up the
// wall in id order; every other device draws at its stated point.
const drawnAt = (() => {
  const spots = new Map<number, string[]>();
  for (const [id, d] of stated)
    if (/^(receptacle|switch)_/.test(d.kind) && d.at.x === 0) spots.set(d.at.y, [...(spots.get(d.at.y) ?? []), id]);
  const out = new Map<string, Point>();
  for (const [y, ids] of spots) [...ids].sort().forEach((id, i) => out.set(id, { x: 0, y: y + 10 * i }));
  return (id: string, d: { at: Point }) => out.get(id) ?? d.at;
})();

const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
const circleOf = (items: DrawingItem[], id: string) =>
  items.filter(
    (i): i is Extract<DrawingItem, { kind: 'arc' }> =>
      i.objectId === id && i.kind === 'arc' && i.startAngle === 0 && i.endAngle === 360,
  );

describe('EZD-3040a devices on the Plan under their layers', () => {
  it('the sample kitchen gives receptacles, switches, recessed lights and the added fan', () => {
    const kinds = new Set([...stated.values()].map((d) => d.kind));
    for (const k of [
      'receptacle_duplex',
      'switch_single',
      'switch_3way',
      'recessed_light',
      'ceiling_fan',
    ])
      expect(kinds.has(k), k).toBe(true);
    expect(RECEPTACLES_AND_SWITCHES.length).toBeGreaterThan(0);
    expect(LIGHTS_AND_FANS.length).toBeGreaterThan(1);
  });

  it('AC-EZD-3040a-1 with Electrical and Lighting on, every receptacle, switch, light and fan draws its symbol at its plan point', () => {
    const objects = model();
    const { layers } = setting(objects);
    const items = drawn(objects, layers);
    const at = drawnAt;
    for (const [id, d] of stated) {
      const circles = circleOf(items, id);
      const r = d.kind === 'ceiling_fan' ? 12 : 4;
      expect(
        circles.some((c) => near(c.center, at(id, d)) && Math.abs(c.radius - r) < 1e-6),
        `${d.kind} ${id} at (${d.at.x}, ${d.at.y})`,
      ).toBe(true);
    }
    // A switch's circle carries its letters (S, S3) at its point.
    for (const [id, d] of stated) {
      const letters = d.kind === 'switch_single' ? 'S' : d.kind === 'switch_3way' ? 'S3' : null;
      if (letters === null) continue;
      expect(
        items.some(
          (i) => i.objectId === id && i.kind === 'text' && i.text === letters && near(i.at, at(id, d)),
        ),
        id,
      ).toBe(true);
    }
  });

  it("AC-EZD-3040a-1 the stated points are the sample kitchen walls' inside faces", () => {
    // North wall GFCI receptacles at y = D, the east wall's at x = W, the 3-way switch on the south wall at y = 0.
    const at = (kind: string) =>
      [...stated.values()].filter((d) => d.kind === kind).map((d) => d.at);
    expect(at('receptacle_duplex')).toContainEqual({ x: 8.75, y: D });
    expect(at('receptacle_duplex')).toContainEqual({ x: W, y: D - 42.75 });
    expect(at('switch_3way')).toEqual([{ x: W - 17.75, y: 0 }]);
  });

  it('AC-EZD-3040a-1 Electrical off hides every receptacle and switch and leaves every light and the fan', () => {
    const objects = model();
    const { layers, eyes } = setting(objects);
    eyes.set('electrical', { visible: false });
    const items = drawn(objects, layers);
    for (const id of RECEPTACLES_AND_SWITCHES)
      expect(
        items.some((i) => i.objectId === id),
        id,
      ).toBe(false);
    for (const id of LIGHTS_AND_FANS) {
      const d = stated.get(id)!;
      expect(
        circleOf(items, id).some((c) => near(c.center, d.at)),
        id,
      ).toBe(true);
    }
    // Back on, they return.
    eyes.set('electrical', { visible: true });
    const again = drawn(objects, layers);
    for (const id of RECEPTACLES_AND_SWITCHES)
      expect(circleOf(again, id).length, id).toBeGreaterThan(0);
  });

  it('Lighting off hides the lights and the fan and leaves the receptacles and switches', () => {
    const objects = model();
    const { layers, eyes } = setting(objects);
    eyes.set('lighting', { visible: false });
    const items = drawn(objects, layers);
    for (const id of LIGHTS_AND_FANS)
      expect(
        items.some((i) => i.objectId === id),
        id,
      ).toBe(false);
    for (const id of RECEPTACLES_AND_SWITCHES)
      expect(circleOf(items, id).length, id).toBeGreaterThan(0);
  });
});

// The selection harness of selection-rooms.test.ts (EZD-218): real model store and selection controller, the canvas
// handle and the drawing controller local fakes, at 8/3 px per inch.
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
  const layers = createLayerSetting(phase());
  const eyes: ModelLayerState = createModelLayerState();
  layers.attachModelLayers(eyes, () => store.getState().objects);
  let receiver: PlanPointerReceiver | null = null;
  const handle: SelectionDeps['handle'] = {
    getPixelsPerInch: () => PPI,
    screenToModel: toModel,
    setHoverMode: () => {},
    setHoverPicker: () => {},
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
  // A wall-hosted device picks at the point worked out from its host by a module the pick index loads on first need
  // (it stores no point here); clicking the east receptacle starts that load, and is repeated until it selects it.
  const east = stated.get(EAST_RECEPTACLE)!.at;
  await vi.waitFor(() => {
    selection.select([]);
    click(east);
    expect(selection.getUi().ids).toEqual([EAST_RECEPTACLE]);
  });
  selection.select([]);
  return { selection, eyes, click };
}

// Devices standing alone at their point (the west wall's switch and receptacle share one point, so a click there
// cycles between them).
const byKindAt = (kind: string, at: Point) =>
  [...stated].find(([, d]) => d.kind === kind && near(d.at, at))![0];
const EAST_RECEPTACLE = byKindAt('receptacle_duplex', { x: W, y: D - 42.75 });
const SOUTH_SWITCH = byKindAt('switch_3way', { x: W - 17.75, y: 0 });
const LIGHT = LIGHTS_AND_FANS.find((id) => stated.get(id)!.kind === 'recessed_light')!;

describe('EZD-3040a selecting devices on the Plan', () => {
  it('AC-EZD-3040a-2 clicking a receptacle, a switch, a light or the fan at its plan point selects it', async () => {
    const s = await selecting();
    for (const id of [EAST_RECEPTACLE, SOUTH_SWITCH, LIGHT, FAN_ID]) {
      s.selection.select([]);
      s.click(stated.get(id)!.at);
      expect(s.selection.getUi().ids, stated.get(id)!.kind).toEqual([id]);
    }
  });

  it('AC-EZD-3040a-2 with Electrical off its receptacles and switches are not picked by click or Select all; lights still are', async () => {
    const s = await selecting();
    // Both are picked while Electrical is on, so the clicks below test the layer alone.
    for (const id of [EAST_RECEPTACLE, SOUTH_SWITCH]) {
      s.selection.select([]);
      s.click(stated.get(id)!.at);
      expect(s.selection.getUi().ids, id).toEqual([id]);
    }
    s.eyes.set('electrical', { visible: false });
    for (const id of [EAST_RECEPTACLE, SOUTH_SWITCH]) {
      s.selection.select([]);
      s.click(stated.get(id)!.at);
      expect(s.selection.getUi().ids, id).not.toContain(id);
    }
    s.selection.select([]);
    s.click(stated.get(LIGHT)!.at);
    expect(s.selection.getUi().ids).toEqual([LIGHT]);
    s.selection.selectAll();
    const all = new Set(s.selection.getUi().ids);
    for (const id of RECEPTACLES_AND_SWITCHES) expect(all.has(id), id).toBe(false);
    for (const id of LIGHTS_AND_FANS) expect(all.has(id), id).toBe(true);
  });

  it('AC-EZD-3040a-2 with Lighting off a light and the fan are not picked; a receptacle still is', async () => {
    const s = await selecting();
    for (const id of [LIGHT, FAN_ID]) {
      s.selection.select([]);
      s.click(stated.get(id)!.at);
      expect(s.selection.getUi().ids, id).toEqual([id]);
    }
    s.eyes.set('lighting', { visible: false });
    for (const id of [LIGHT, FAN_ID]) {
      s.selection.select([]);
      s.click(stated.get(id)!.at);
      expect(s.selection.getUi().ids, id).not.toContain(id);
    }
    s.selection.select([]);
    s.click(stated.get(EAST_RECEPTACLE)!.at);
    expect(s.selection.getUi().ids).toEqual([EAST_RECEPTACLE]);
  });
});
