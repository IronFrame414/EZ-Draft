// EZD-3062 (2.5D build spec "Input and editing > Placement behavior": "Door or window: clicking a wall centers the
// opening at the click, clamped to the wall, and refused if it overlaps another opening"; "Model data > Opening" kind
// cased opening; "Undo and redo cover every model change"; AC-EZD-3062-1 to -4; vault/build/assumptions/EZD-3062.md).
// Real model store over the P210a fixtures, a fake canvas handle (as opening-controller.test.ts). The tool previews at
// the kind's starting width (36", a door's), so the clamp numbers are those of a 36" opening on a 120" wall: a click at
// 5" centres it at 18" (0 to 36), at 118" at 102" (84 to 120). The 32" numbers of the criteria are proved on the
// placement rule itself in packages/geometry/src/openings/click-placement.test.ts.
import type { OpeningObject, Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { MessageKey } from '../../server/messages/catalog';
import { DEFAULT_KEYS } from '../../lib/defaults/shortcut-keys';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { DRIVERS } from './controller/registry';
import { isOpeningTool, openingKindOfTool } from './controller/opening';
import { createDrawingController, type DrawingHandle, type ToolKeyEvent } from './drawing-controller';
import { initialOpeningToolState } from './index';
import { openingsOn } from './model-changes';
import { CASED_OPENING_TOOL, DOOR_TOOL, DRAWING_RAIL_TOOLS, DRAWING_TOOLS } from './tool-defs';
import { baseObjects, F1, idSeq, uid, WHEN, WHO, withWalls } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });

// A 120" by 96" room; its first wall uid(1) runs (0,0) to (120,0), inside length 120".
const room = () => withWalls(baseObjects(), 1, [pt(0, 0), pt(120, 0), pt(120, 96), pt(0, 96)], true);

function setup() {
  const store = createModelStore({ objects: room() });
  const receivers: Array<PlanPointerReceiver | null> = [];
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => PPI,
    modelToScreen: toScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void receivers.push(r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => uid(1),
  };
  const messages: MessageKey[] = [];
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: (m) => void messages.push(m),
    newId: idSeq(100),
    now: () => WHEN,
  });
  const ev = (kind: PlanPointerEvent['kind'], x: number): PlanPointerEvent => ({
    kind,
    model: pt(x, 2),
    screen: toScreen(pt(x, 2)),
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  });
  const click = (x: number) => {
    for (const k of ['move', 'down', 'up'] as const) {
      const r = receivers.at(-1);
      if (!r) throw new Error('no pointer receiver');
      r(ev(k, x));
    }
  };
  const openings = (): OpeningObject[] => openingsOn(store.getState().objects, F1);
  return { store, controller, click, openings, messages };
}

const key = (k: string, shiftKey = false): ToolKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey,
  defaultPrevented: false,
  target: null,
});

describe('EZD-3062 Cased opening tool', () => {
  it('is a rail tool before Garage door, with the door typed bar, its key Shift+O, driving the opening reducer with kind cased_opening', () => {
    const ids = DRAWING_RAIL_TOOLS.map((t) => t.id);
    // EZD-3040b: the Plan's Devices tool follows them, last.
    // EZD-3061: and the Ceiling light and Floor and ceiling items tools after Devices.
    expect(ids.slice(-5)).toEqual([
      'cased-opening',
      'garage-door',
      'devices',
      'ceiling-light',
      'floor-ceiling-items',
    ]);
    expect(DRAWING_RAIL_TOOLS.find((t) => t.id === 'cased-opening')).toEqual({
      kind: 'tool',
      id: 'cased-opening',
      icon: 'crop_square',
      label: 'office.tool.cased_opening',
    });
    expect(DRAWING_TOOLS['cased-opening']).toBe(CASED_OPENING_TOOL);
    expect(CASED_OPENING_TOOL.fields).toEqual(DOOR_TOOL.fields);
    expect(DRIVERS['cased-opening']).toBeDefined();
    expect(openingKindOfTool('cased-opening')).toBe('cased_opening');
    expect(isOpeningTool({ id: 'cased-opening', state: initialOpeningToolState('cased_opening') })).toBe(true);
    expect(DEFAULT_KEYS['cased-opening']).toBe('Shift+O');

    const { controller } = setup();
    expect(controller.keyDown(key('O', true))).toBe(true);
    expect(controller.getUi().tool).toBe('cased-opening');
  });

  it('AC-EZD-3062-1, -3: a click centres it at the click, clamped to the wall; kind cased opening, no swing, no hand, sill 0, no number', () => {
    const at = (x: number) => {
      const s = setup();
      s.controller.selectTool('cased-opening');
      s.click(x);
      expect(s.openings()).toHaveLength(1);
      return s.openings()[0]!;
    };
    const mid = at(60);
    expect(mid.data.geometry.offset).toBeCloseTo(60, 6);
    expect(mid.data.geometry.center.x).toBeCloseTo(60, 6);
    expect(mid.data.geometry.hostWallId).toBe(uid(1));
    expect(mid.data.attributes).toMatchObject({
      kind: 'cased_opening',
      width: 36,
      swing: null,
      hand: null,
      sillHeight: 0,
    });
    expect(mid.data.attributes.number).toBeUndefined();
    expect(at(5).data.geometry.offset).toBeCloseTo(18, 6);
    expect(at(118).data.geometry.offset).toBeCloseTo(102, 6);
  });

  it('AC-EZD-3062-2: a door clicked over a placed window is refused with a message and adds nothing; clear of it, it is placed', () => {
    const { controller, click, openings, messages, store } = setup();
    controller.selectTool('window');
    click(60);
    expect(openings().map((o) => [o.data.attributes.kind, o.data.attributes.width])).toEqual([['window', 36]]);
    expect(openings()[0]!.data.geometry.offset).toBeCloseTo(60, 6);

    controller.selectTool('door');
    const before = store.getState().past.length;
    // 36" door at 80": 62 to 98 overlaps the window's 42 to 78.
    click(80);
    expect(openings()).toHaveLength(1);
    expect(store.getState().past).toHaveLength(before);
    expect(messages.at(-1)).toBe('office.tools.opening.overlap');

    // At 100": 82 to 118 is clear of it.
    click(100);
    expect(openings()).toHaveLength(2);
    const door = openings().find((o) => o.data.attributes.kind === 'door')!;
    expect(door.data.geometry.offset).toBeCloseTo(100, 6);
  });

  it('AC-EZD-3062-2: a cased opening clicked over a window is refused the same way', () => {
    const { controller, click, openings, messages } = setup();
    controller.selectTool('window');
    click(60);
    controller.selectTool('cased-opening');
    click(80);
    expect(openings()).toHaveLength(1);
    expect(messages.at(-1)).toBe('office.tools.opening.overlap');
  });

  it('AC-EZD-3062-4: each placement is one undo step, and one undo takes back only that placement', () => {
    const { controller, click, openings, store } = setup();
    const base = store.getState().past.length;
    controller.selectTool('door');
    click(30);
    expect(store.getState().past).toHaveLength(base + 1);
    controller.selectTool('cased-opening');
    click(90);
    expect(store.getState().past).toHaveLength(base + 2);
    expect(store.getState().past.at(-1)!.patches).toHaveLength(1);
    expect(openings().map((o) => o.data.attributes.kind).sort()).toEqual(['cased_opening', 'door']);

    store.undo();
    expect(openings().map((o) => o.data.attributes.kind)).toEqual(['door']);
    store.undo();
    expect(openings()).toEqual([]);
    store.redo();
    store.redo();
    expect(openings().map((o) => o.data.attributes.kind).sort()).toEqual(['cased_opening', 'door']);
  });
});
