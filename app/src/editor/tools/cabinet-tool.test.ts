// EZD-3057 (AC-EZD-3057-1, -3, -4): the Plan's Cabinet tool in the drawing controller, with a real model store and a
// local fake canvas handle (as fixtures-tool.test.ts). Expected values from the acceptance criteria: with B24 picked,
// a click 10" off the inside face of an empty 120" north wall at 60" from its start adds one box at offset 48, in one
// undo step; a click farther off than its 24" depth changes nothing; C turns the tool on and Esc leaves it; it is a
// labeled button on the Plan rail.
// EZD-3058 (AC-EZD-3058-1, -4): a B24 in open floor is one island run at the project's island height, one undo step;
// the sample kitchen's island (B24, DB24, B24) rebuilt by three clicks is one 72" run whose boxes read 34 1/2" high.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAP_SETTINGS,
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  parseStoredObject,
  sampleKitchenModel,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import {
  cabinetFromCatalog,
  hostedCabinetHeights,
  type CabinetRunMember,
} from '@ezdraft/geometry/cabinets';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { CabinetChoice } from '../cabinets/cabinet-tool';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { editorRail, PAUSED_TOOL_IDS } from '../selection/selection-controller';
import { catalogFor } from '../../server/messages/catalog';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { CABINET_RAIL_TOOL } from './tool-defs';
import { baseObjects, idSeq, uid, withWalls, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const NO_SNAP = () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false });

function ev(kind: PlanPointerEvent['kind'], p: Point, pointerType = 'mouse') {
  return {
    kind,
    model: p,
    screen: toScreen(p),
    pointerType,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  } as PlanPointerEvent;
}

const key = (k: string): ToolKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
});

const B24: CabinetChoice = {
  id: uid(900),
  code: 'B24',
  name: 'Base cabinet',
  attributes: cabinetFromCatalog({
    id: uid(900),
    model: 'B24',
    subcategory: 'base',
    width: 24,
    depth: 24,
    height: 34.5,
    installSpecs: { group: 'base', counter: true },
  })!,
};

const W3030: CabinetChoice = {
  id: uid(901),
  code: 'W3030',
  name: 'Wall cabinet',
  attributes: cabinetFromCatalog({
    id: uid(901),
    model: 'W3030',
    subcategory: 'wall',
    width: 30,
    depth: 12,
    height: 30,
    installSpecs: { group: 'wall', counter: false },
  })!,
};

// One wall, the north wall of a room below it: east to west at y = 96, thickness to its right (north), so the stored
// line is the inside face (uid(10)).
function setup(
  canEdit = true,
  objects: Map<string, ObjectValue> = withWalls(
    baseObjects(),
    10,
    [pt(120, 96), pt(0, 96)],
    false,
    'right',
  ),
  islandBaseHeight?: () => number | null,
  defaults?: () => Readonly<Record<string, unknown>>,
) {
  const store = createModelStore({ objects });
  let receiver: PlanPointerReceiver | null = null;
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => PPI,
    modelToScreen: toScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void (receiver = r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
  };
  const msgs: string[] = [];
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit },
    onMessage: (k) => void msgs.push(k),
    newId: idSeq(100),
    snapSettings: NO_SNAP,
    ...(islandBaseHeight === undefined ? {} : { islandBaseHeight }),
    ...(defaults === undefined ? {} : { defaults }),
  });
  const click = (p: Point) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(ev('down', p));
    receiver(ev('up', p));
  };
  const boxes = () => [...store.getState().objects].filter(([, v]) => v.type === 'cabinet_box');
  return { store, controller, click, msgs, boxes };
}

describe('EZD-3057 Cabinet tool on the Plan', () => {
  it('AC-EZD-3057-1: with B24 picked, a click 10" off the wall at 60" adds one hosted box at 48, one undo step', () => {
    const { store, controller, click, boxes } = setup();
    expect(controller.keyDown(key('c'))).toBe(true);
    expect(controller.getUi().tool).toBe('cabinet');
    controller.setCabinetChoice(B24);
    expect(controller.getUi().cabinetChoice).toBe(B24.id);
    click(pt(60, 86));
    expect(boxes()).toHaveLength(1);
    const [id, v] = boxes()[0]!;
    expect(id).toBe(uid(100));
    expect(v.data).toMatchObject({
      geometry: { host: { kind: 'wall', wallId: uid(10), side: 'left' }, offset: 48 },
      attributes: { code: 'B24', group: 'base', catalogItemId: B24.id },
    });
    store.undo();
    expect(boxes()).toHaveLength(0);
  });

  it('AC-EZD-3057-3: a click farther off than the depth changes nothing in the model', () => {
    const { store, controller, click, msgs } = setup();
    controller.selectTool('cabinet');
    // EZD-3058: a base cabinet there starts an island run, so the wall cabinet W3030 (12" deep) shows the rule.
    controller.setCabinetChoice(W3030);
    const before = store.getState().objects;
    click(pt(60, 60));
    expect(store.getState().objects).toBe(before);
    expect(msgs).toEqual(['office.cabinet_tool.not_near']);
  });

  it('AC-EZD-3057-2: a click where no side fits shows the EZD-3020 refusal and adds nothing', () => {
    const { controller, click, msgs, boxes } = setup();
    controller.selectTool('cabinet');
    controller.setCabinetChoice(B24);
    for (const x of [108, 84, 60, 36, 12]) click(pt(x, 86));
    expect(boxes()).toHaveLength(5);
    click(pt(60, 86));
    expect(boxes()).toHaveLength(5);
    expect(msgs).toEqual(['office.cabinets.placement.no_room']);
  });

  it('a click with nothing picked adds nothing and asks for a pick', () => {
    const { controller, click, msgs, boxes } = setup();
    controller.selectTool('cabinet');
    click(pt(60, 86));
    expect(boxes()).toHaveLength(0);
    expect(msgs).toEqual(['office.cabinet_tool.pick_first']);
  });

  it('AC-EZD-3057-4: C turns it on and Esc leaves it; the pick is dropped when it comes on again', () => {
    const { controller } = setup();
    expect(controller.keyDown(key('c'))).toBe(true);
    expect(controller.getUi().tool).toBe('cabinet');
    controller.setCabinetChoice(B24);
    expect(controller.keyDown(key('Escape'))).toBe(true);
    expect(controller.getUi().tool).toBeNull();
    controller.keyDown(key('c'));
    expect(controller.getUi().cabinetChoice ?? null).toBeNull();
  });

  it('AC-EZD-3057-4: needs Edit model: C does nothing for a viewer', () => {
    const { controller } = setup(false);
    expect(controller.keyDown(key('c'))).toBe(false);
    expect(controller.getUi().tool).toBeNull();
  });

  it('AC-EZD-3057-4: a labeled button on the Plan rail in its end group, paused for a viewer without the lock', () => {
    expect(CABINET_RAIL_TOOL).toMatchObject({
      id: 'cabinet',
      label: 'office.tool.cabinet',
      shortcut: 'C',
    });
    expect((catalogFor('office', 'en') as Record<string, unknown>)['office.tool.cabinet']).toBe(
      'Cabinet',
    );
    const base = { editor: 'ready' as const, canvasFailed: false, controllerEnabled: true };
    const ids = editorRail({ ...base, canEdit: true })?.tools.map((t) => t.id) ?? [];
    // With Cased opening and Garage door at the rail's end (DrawingRail atEnd), so the full rail keeps its order.
    expect(ids.slice(ids.indexOf('revision-cloud'))).toEqual([
      'revision-cloud',
      'cabinet',
      'cased-opening',
      'garage-door',
      'devices', // EZD-3040b: the Plan's Devices tool
      'ceiling-light', // EZD-3061: the Plan's Ceiling light tool
      'floor-ceiling-items', // EZD-3061: the Floor and ceiling items tool, last of the end group
      'measure',
    ]);
    expect(editorRail({ ...base, canEdit: false })?.tools.map((t) => t.id)).not.toContain(
      'cabinet',
    );
    expect(PAUSED_TOOL_IDS).toContain('cabinet');
  });
});

const DB24: CabinetChoice = {
  id: uid(902),
  code: 'DB24',
  name: 'Drawer base',
  attributes: cabinetFromCatalog({
    id: uid(902),
    model: 'DB24',
    subcategory: 'drawer_base',
    width: 24,
    depth: 24,
    height: 34.5,
    installSpecs: { group: 'base', counter: true },
  })!,
};

const parsed = (store: ReturnType<typeof createModelStore>): ModelObject[] =>
  [...store.getState().objects].flatMap(([id, v]) => {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    return r.ok ? [r.object] : [];
  });

describe('EZD-3058 island runs from the Cabinet tool', () => {
  it('AC-EZD-3058-1: B24 in open floor is one island run at the project island height, one undo step', () => {
    const { store, controller, click, boxes } = setup(true, undefined, () => 36);
    controller.selectTool('cabinet');
    controller.setCabinetChoice(B24);
    // 60" off the north wall's face, far past B24's 24" depth.
    click(pt(60, 36));
    const runs = [...store.getState().objects].filter(([, v]) => v.type === 'cabinet_run');
    expect(runs).toHaveLength(1);
    expect(boxes()).toHaveLength(1);
    const [runId, run] = runs[0]!;
    const [boxId, box] = boxes()[0]!;
    expect(run.data).toMatchObject({
      geometry: { hostWallId: null, axis: { x: 1, y: 0 }, start: { x: 48, y: 24 } },
      attributes: { kind: 'island', baseHeight: 36, base: [boxId], upper: [] },
    });
    expect(box.data).toMatchObject({
      geometry: {
        host: { kind: 'run', runId },
        offset: 0,
        position: { x: 60, y: 36 },
        rotation: 0,
      },
      attributes: { code: 'B24', group: 'base' },
    });
    store.undo();
    expect(
      [...store.getState().objects].filter(([, v]) => v.type.startsWith('cabinet')),
    ).toHaveLength(0);
  });

  it('AC-EZD-3058-1: with no project value the run stores 34 1/2"', () => {
    const { store, controller, click } = setup();
    controller.selectTool('cabinet');
    controller.setCabinetChoice(B24);
    click(pt(60, 36));
    const run = [...store.getState().objects].find(([, v]) => v.type === 'cabinet_run')![1];
    expect(run.data).toMatchObject({ attributes: { baseHeight: 34.5 } });
  });

  it('AC-EZD-3058-1: the editor passes the project Defaults; the run stores their island_base_height', () => {
    // As session/create-controllers.ts wires it: one Defaults reader, read when the click lands.
    let values: Record<string, unknown> = { island_base_height: 30 };
    const { store, controller, click } = setup(true, undefined, undefined, () => values);
    controller.selectTool('cabinet');
    controller.setCabinetChoice(B24);
    values = { island_base_height: 36 };
    click(pt(60, 36));
    const run = [...store.getState().objects].find(([, v]) => v.type === 'cabinet_run')![1];
    expect(run.data).toMatchObject({ attributes: { baseHeight: 36 } });
  });

  it('AC-EZD-3058-1: a Defaults value that is not a positive number stores 34 1/2"', () => {
    const { store, controller, click } = setup(true, undefined, undefined, () => ({
      island_base_height: '36',
    }));
    controller.selectTool('cabinet');
    controller.setCabinetChoice(B24);
    click(pt(60, 36));
    const run = [...store.getState().objects].find(([, v]) => v.type === 'cabinet_run')![1];
    expect(run.data).toMatchObject({ attributes: { baseHeight: 34.5 } });
  });

  it('AC-EZD-3058-4: sample kitchen, B24, DB24 and B24 by three clicks are one 72" island run, all 34 1/2" high', () => {
    // The sample kitchen without its own island run and boxes, so the clicks rebuild it in the same place.
    const sample = sampleKitchenModel();
    const island = sample.find(
      (o) =>
        o.type === 'cabinet_run' &&
        (o.data as { attributes: { kind?: string } }).attributes.kind === 'island',
    )!;
    const islandIds = new Set([
      island.id,
      ...(island.data as { attributes: { base: string[] } }).attributes.base,
    ]);
    const objects = new Map<string, ObjectValue>(
      sample
        .filter((o) => !islandIds.has(o.id))
        .map((o) => [
          o.id,
          {
            type: o.type,
            schemaVersion: o.schema_version,
            data: o.data as Record<string, unknown>,
          },
        ]),
    );
    const before = parsed(createModelStore({ objects })).filter(
      (o) => o.type === 'cabinet_run',
    ).length;
    const { store, controller, click } = setup(true, objects);
    controller.selectTool('cabinet');
    // The prototype island's first box centre (assumptions/EZD-3007.md): 75 3/4" plus half a depth off the north face.
    const y = SAMPLE_KITCHEN_INSIDE_DEPTH - 75.75;
    controller.setCabinetChoice(B24);
    click(pt(49.75, y)); // 37 3/4 to 61 3/4
    controller.setCabinetChoice(DB24);
    click(pt(66.75, y)); // 5" past the east end: 61 3/4 to 85 3/4
    controller.setCabinetChoice(B24);
    click(pt(90.75, y)); // 5" past the east end: 85 3/4 to 109 3/4
    const all = parsed(store);
    const runs = all.filter((o) => o.type === 'cabinet_run');
    expect(runs).toHaveLength(before + 1);
    const run = runs.find((o) => !objects.has(o.id))!;
    const members = all.filter(
      (o): o is CabinetRunMember =>
        o.type === 'cabinet_box' &&
        (o.data.geometry?.host as { runId?: string } | undefined)?.runId?.toLowerCase() ===
          run.id.toLowerCase(),
    );
    expect(members.map((m) => m.data.attributes.code)).toEqual(['B24', 'DB24', 'B24']);
    const length = Math.max(
      ...members.map((m) => m.data.geometry!.offset + m.data.attributes.width),
    );
    expect(length).toBe(72);
    expect((run.data as { attributes: { base: string[] } }).attributes.base).toEqual(
      members.map((m) => m.id),
    );
    // The prototype's box centres (assumptions/EZD-3007.md).
    expect(members.map((m) => m.data.geometry!.position)).toEqual([
      { x: 49.75, y: 93.75 },
      { x: 73.75, y: 93.75 },
      { x: 97.75, y: 93.75 },
    ]);
    for (const m of members)
      expect(hostedCabinetHeights(m, 'base', all)).toEqual({ bottom: 0, top: 34.5 });
  });
});
