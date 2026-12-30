// EZD-3060 (AC-EZD-3060-1 to -3; 2.5D build spec "Tools by view" Plan "Room line"; "Rooms and areas": "a room
// boundary can be closed with a non-wall room line the user draws"): the Room line tool. Expected values from the AC
// text: a 240" x 120" inside rectangle split by a line from the midpoint of one long wall's inside face to the other's
// is two rooms of 120 x 120 / 144 = 100.0 SF; without the line it is one room of 240 x 120 / 144 = 200.0 SF.
// The walls are drawn counter-clockwise with their thickness to the right (outside), so their lines are the inside
// faces: the long walls' inside midpoints are (120, 0) and (120, 120).
import {
  buildDrawingList,
  parseStoredObject,
  roomAreaTenthsSqFt,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAN_SCALE } from '../../lib/plan/plan-scale';
import { deleteChanges } from '../edit/edit-changes';
import { objectLayers, objectVisible } from '../layers/layer-setting';
import type { PhaseFilter } from '../../lib/plan/phase-view';
import { createModelStore } from '../model/model-store';
import { planAnnotation, planDrawingList } from '../plan/batches';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createPickIndex } from '../selection/pick-index';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { roomLineChanges } from './model-changes';
import { initialRoomLineState, onWallLines, reduceRoomLine } from './room-line-tool';
import { DRAWING_RAIL_TOOLS, DRAWING_TOOLS, type ToolInput } from './tool-defs';
import {
  applyChanges,
  baseObjects,
  F1,
  idSeq,
  roomsOf,
  WHEN,
  WHO,
  wallsOf,
  withWalls,
} from './test-utils/fixtures';
import type { ObjectValue } from '../../lib/outbox/model-api';

const PPI = 8 / 3;
const p = (x: number, y: number): Point => ({ x, y });
const toScreen = (q: Point): Point => ({ x: q.x * PPI, y: -q.y * PPI });

const box = () => withWalls(baseObjects(), 1, [p(0, 0), p(240, 0), p(240, 120), p(0, 120)], true);
const areas = (o: ReadonlyMap<string, ObjectValue>) =>
  roomsOf(o)
    .map((r) => roomAreaTenthsSqFt(r.data.geometry.boundary))
    .sort((a, b) => a - b);
const roomLinesOf = (o: ReadonlyMap<string, ObjectValue>) =>
  [...o].filter(([, v]) => v.type === 'room_line');

function ev(kind: PlanPointerEvent['kind'], x: number, y: number): PlanPointerEvent {
  return {
    kind,
    model: p(x, y),
    screen: toScreen(p(x, y)),
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  };
}

const ke = (key: string, over: Partial<ToolKeyEvent> = {}): ToolKeyEvent => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
  ...over,
});

function setup(objects: Map<string, ObjectValue> = box()) {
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
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    newId: idSeq(100),
    now: () => WHEN,
  });
  const send = (e: PlanPointerEvent) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(e);
  };
  const click = (x: number, y: number) => {
    send(ev('down', x, y));
    send(ev('up', x, y));
  };
  const objects_ = () => store.getState().objects;
  return { store, controller, send, click, objects: objects_ };
}

function run(inputs: ToolInput[]) {
  let s = initialRoomLineState();
  const placed = [];
  let exit = false;
  for (const i of inputs) {
    const step = reduceRoomLine(s, i, F1);
    s = step.state;
    if (step.place !== null) placed.push(step.place);
    exit ||= step.exit;
  }
  return { state: s, placed, exit };
}

describe('EZD-3060 the Room line tool steps', () => {
  it('the first press starts, the second ends and places the line; Esc drops a started line, then ends the tool', () => {
    const r = run([
      { type: 'press', at: p(120, 0) },
      { type: 'release', at: p(120, 0) },
      { type: 'move', at: p(120, 60) },
      { type: 'press', at: p(120, 120) },
    ]);
    expect(r.placed).toEqual([{ geometry: { start: p(120, 0), end: p(120, 120) }, level: F1 }]);
    expect(r.state.start).toBeNull();
    expect(r.exit).toBe(false);

    const dropped = run([{ type: 'press', at: p(120, 0) }, { type: 'escape' }]);
    expect(dropped.placed).toEqual([]);
    expect(dropped.state.start).toBeNull();
    expect(dropped.exit).toBe(false);
    expect(run([{ type: 'escape' }]).exit).toBe(true);
  });

  it('two presses at one point place nothing (a line of no length closes nothing)', () => {
    const r = run([
      { type: 'press', at: p(120, 0) },
      { type: 'press', at: p(120, 0) },
    ]);
    expect(r.placed).toEqual([]);
    expect(r.state.start).toEqual(p(120, 0));
  });

  it('a typed length ends the line that far toward the pointer; a typed angle turns it as the wall tool does', () => {
    const toward = run([
      { type: 'press', at: p(120, 0) },
      { type: 'move', at: p(120, 50) },
      { type: 'typed', values: { length: 120, angle: null } },
    ]);
    expect(toward.placed).toHaveLength(1);
    expect(toward.placed[0]!.geometry.end.x).toBeCloseTo(120, 9);
    expect(toward.placed[0]!.geometry.end.y).toBeCloseTo(120, 9);

    // 90 degrees from +x, turned toward the pointer above: straight up.
    const turned = run([
      { type: 'press', at: p(120, 0) },
      { type: 'move', at: p(150, 30) },
      { type: 'typed', values: { length: 120, angle: 90 } },
    ]);
    expect(turned.placed[0]!.geometry.end.x).toBeCloseTo(120, 9);
    expect(turned.placed[0]!.geometry.end.y).toBeCloseTo(120, 9);

    expect(run([{ type: 'typed', values: { length: 120, angle: null } }]).placed).toEqual([]);
  });
});

describe('EZD-3060 AC-EZD-3060-1 a room line splits a room, and deleting it gives the room back', () => {
  it('AC-EZD-3060-1 a line between the long walls\u2019 inside midpoints makes two rooms of 100.0 SF; deleting it, one of 200.0 SF', () => {
    const { controller, click, objects } = setup();
    controller.selectTool('room-line');
    click(120, 0);
    click(120, 120);
    const after = objects();
    const lines = roomLinesOf(after);
    expect(lines).toHaveLength(1);
    expect((lines[0]![1].data as { geometry: unknown }).geometry).toEqual({
      start: p(120, 0),
      end: p(120, 120),
    });
    expect(areas(after)).toEqual([100, 100]);

    const lineId = lines[0]![0];
    const gone = applyChanges(new Map(after), deleteChanges(after, F1, [lineId], idSeq(300)));
    expect(roomLinesOf(gone)).toEqual([]);
    expect(areas(gone)).toEqual([200]);
  });

  it('AC-EZD-3060-1 with centred 4 1/2" walls the inside faces are off the wall lines: a line between their midpoints still splits the room', () => {
    // Wall lines 2 1/4" outside the 240" x 120" inside rectangle (half the 4 1/2" wall), so the faces bound it.
    const h = 2.25;
    const centred = withWalls(
      baseObjects(),
      1,
      [p(-h, -h), p(240 + h, -h), p(240 + h, 120 + h), p(-h, 120 + h)],
      true,
      'center',
    );
    const { controller, click, objects } = setup(centred);
    controller.selectTool('room-line');
    click(120, 0);
    click(120, 120);
    const lines = roomLinesOf(objects());
    expect(lines).toHaveLength(1);
    // Each end is stored square onto its wall's line, where the room outline joins it.
    expect((lines[0]![1].data as { geometry: unknown }).geometry).toEqual({
      start: p(120, -h),
      end: p(120, 120 + h),
    });
    expect(areas(objects())).toEqual([100, 100]);
  });

  it('onWallLines keeps an end that is on no wall, and a line that would lose its length', () => {
    const walls = wallsOf(box());
    const free = { geometry: { start: p(60, 60), end: p(180, 60) }, level: F1 };
    expect(onWallLines(free, walls)).toEqual(free);
    const across = { geometry: { start: p(120, 0), end: p(120, 120) }, level: F1 };
    expect(onWallLines(across, walls)).toEqual(across);
  });

  it('AC-EZD-3060-1 roomLineChanges alone writes the line and both rooms', () => {
    const changes = roomLineChanges(
      box(),
      'room-line-1',
      { geometry: { start: p(120, 0), end: p(120, 120) }, level: F1 },
      idSeq(200),
    );
    expect(changes[0]!.id).toBe('room-line-1');
    expect(changes[0]!.value?.type).toBe('room_line');
    expect(areas(applyChanges(box(), changes))).toEqual([100, 100]);
  });
});

describe('EZD-3060 AC-EZD-3060-2 one undo step; Esc after the first click changes nothing', () => {
  it('AC-EZD-3060-2 drawing a room line is one undo step', () => {
    const { store, controller, click, objects } = setup();
    const before = objects();
    controller.selectTool('room-line');
    click(120, 0);
    click(120, 120);
    expect(roomLinesOf(objects())).toHaveLength(1);
    expect(store.getState().past).toHaveLength(1);
    store.undo();
    expect(objects()).toEqual(before);
    expect(store.getState().past).toHaveLength(0);
    store.redo();
    expect(roomLinesOf(objects())).toHaveLength(1);
    expect(areas(objects())).toEqual([100, 100]);
  });

  it('AC-EZD-3060-2 Esc after the first click leaves the model unchanged and the tool on; a second Esc ends it', () => {
    const { store, controller, click, objects } = setup();
    const before = objects();
    controller.selectTool('room-line');
    click(120, 0);
    expect(controller.keyDown(ke('Escape'))).toBe(true);
    expect(objects()).toBe(before);
    expect(store.getState().past).toHaveLength(0);
    expect(controller.getUi().tool).toBe('room-line');
    // The next click starts a new line, not an end to the dropped one.
    click(120, 120);
    expect(roomLinesOf(objects())).toEqual([]);
    controller.keyDown(ke('Escape'));
    controller.keyDown(ke('Escape'));
    expect(controller.getUi().tool).toBeNull();
    expect(objects()).toBe(before);
  });
});

describe('EZD-3060 AC-EZD-3060-3 the button and the keyboard path', () => {
  it('AC-EZD-3060-3 the rail has a labeled Room line button right after Wall, with its key', () => {
    const ids = DRAWING_RAIL_TOOLS.map((t) => t.id);
    expect(ids[ids.indexOf('wall') + 1]).toBe('room-line');
    const tool = DRAWING_RAIL_TOOLS.find((t) => t.id === 'room-line')!;
    expect(tool.label).toBe('office.tool.room_line');
    expect(tool.shortcut).toBe('I');
    // The Wall tool's typed bar: Length and Angle.
    expect(DRAWING_TOOLS['room-line'].fields.map((f) => f.id)).toEqual(
      DRAWING_TOOLS.wall.fields.map((f) => f.id),
    );
  });

  it('AC-EZD-3060-3 I picks the tool; after the first point a typed length and Enter place the line, as the Wall tool', () => {
    const { controller, send, click, objects } = setup();
    expect(controller.keyDown(ke('i'))).toBe(true);
    expect(controller.getUi().tool).toBe('room-line');
    click(120, 0);
    send(ev('move', 120, 40));
    controller.typed({ length: 120, angle: null });
    const lines = roomLinesOf(objects());
    expect(lines).toHaveLength(1);
    const g = (lines[0]![1].data as { geometry: { end: Point } }).geometry;
    expect(g.end.x).toBeCloseTo(120, 9);
    expect(g.end.y).toBeCloseTo(120, 9);
    expect(areas(objects())).toEqual([100, 100]);
  });
});

describe('EZD-3060 a room line is drawn, picked and deleted like any object, never as a wall', () => {
  const withLine = () =>
    applyChanges(
      box(),
      roomLineChanges(
        box(),
        'room-line-1',
        { geometry: { start: p(120, 0), end: p(120, 120) }, level: F1 },
        idSeq(200),
      ),
    );

  it('the working plan draws it as one thin dashed line on the Rooms layer; the sheets\u2019 drawing list leaves it out', () => {
    const o = withLine();
    const plan = planDrawingList(o, {}, null, null)!;
    const items = plan.items.filter((i) => i.objectId === 'room-line-1');
    expect(items).toEqual([
      {
        kind: 'line',
        role: 'hidden',
        layer: 'rooms',
        objectId: 'room-line-1',
        from: p(120, 0),
        to: p(120, 120),
        dash: true,
      },
    ]);
    const parsed: ModelObject[] = [];
    for (const [id, v] of o) {
      const r = parseStoredObject({
        id,
        type: v.type,
        schema_version: v.schemaVersion,
        data: v.data,
      });
      if (r.ok) parsed.push(r.object);
    }
    const sheet = buildDrawingList(
      { objects: parsed },
      { level: F1, dimensionTextPt: 8, roomHatch: null, roomLabelPt: 10 },
    );
    expect(sheet.items.some((i) => i.objectId === 'room-line-1')).toBe(false);
  });

  it('a click on the line picks it; the Rooms eye hides it', () => {
    const o = withLine();
    const index = createPickIndex({ annotation: () => planAnnotation(DEFAULT_PLAN_SCALE) });
    index.sync(o, F1, []);
    expect(index.has('room-line-1')).toBe(true);
    expect(index.pick(p(120.5, 60), 1)[0]).toBe('room-line-1');

    // The Rooms eye off: the filter the plan, hover, pick and snap read (layer-setting.ts objectVisible).
    expect(objectLayers('room_line', undefined)).toEqual(['rooms']);
    const roomsOff: PhaseFilter = {
      version: () => 2,
      shown: () => true,
      shownObject: (type, status, kind) =>
        objectVisible({ existing: true, demo: true, new: true }, false, type, status, kind),
    };
    const hidden = createPickIndex({ annotation: () => planAnnotation(DEFAULT_PLAN_SCALE) });
    hidden.sync(o, F1, [], roomsOff);
    expect(hidden.has('room-line-1')).toBe(false);
    expect(
      planDrawingList(o, {}, roomsOff, null)!.items.some((i) => i.objectId === 'room-line-1'),
    ).toBe(false);
  });
});
