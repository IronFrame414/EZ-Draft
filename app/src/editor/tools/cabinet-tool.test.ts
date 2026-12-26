// EZD-3057 (AC-EZD-3057-1, -3, -4): the Plan's Cabinet tool in the drawing controller, with a real model store and a
// local fake canvas handle (as fixtures-tool.test.ts). Expected values from the acceptance criteria: with B24 picked,
// a click 10" off the inside face of an empty 120" north wall at 60" from its start adds one box at offset 48, in one
// undo step; a click farther off than its 24" depth changes nothing; C turns the tool on and Esc leaves it; it is a
// labeled button on the Plan rail.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SNAP_SETTINGS, type Point } from '@ezdraft/geometry';
import { cabinetFromCatalog } from '@ezdraft/geometry/cabinets';
import type { CabinetChoice } from '../cabinets/cabinet-tool';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { editorRail, PAUSED_TOOL_IDS } from '../selection/selection-controller';
import { catalogFor } from '../../server/messages/catalog';
import { createDrawingController, type DrawingHandle, type ToolKeyEvent } from './drawing-controller';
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

// One wall, the north wall of a room below it: east to west at y = 96, thickness to its right (north), so the stored
// line is the inside face (uid(10)).
function setup(canEdit = true) {
  const store = createModelStore({
    objects: withWalls(baseObjects(), 10, [pt(120, 96), pt(0, 96)], false, 'right'),
  });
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
    controller.setCabinetChoice(B24);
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
    expect(CABINET_RAIL_TOOL).toMatchObject({ id: 'cabinet', label: 'office.tool.cabinet', shortcut: 'C' });
    expect((catalogFor('office', 'en') as Record<string, unknown>)['office.tool.cabinet']).toBe('Cabinet');
    const base = { editor: 'ready' as const, canvasFailed: false, controllerEnabled: true };
    const ids = editorRail({ ...base, canEdit: true })?.tools.map((t) => t.id) ?? [];
    // With Cased opening and Garage door at the rail's end (DrawingRail atEnd), so the full rail keeps its order.
    expect(ids.slice(ids.indexOf('revision-cloud'))).toEqual([
      'revision-cloud',
      'cabinet',
      'cased-opening',
      'garage-door',
      'devices', // EZD-3040b: the Plan's Devices tool, last of the end group
      'measure',
    ]);
    expect(editorRail({ ...base, canEdit: false })?.tools.map((t) => t.id)).not.toContain('cabinet');
    expect(PAUSED_TOOL_IDS).toContain('cabinet');
  });
});
