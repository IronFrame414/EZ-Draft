// EZD-2114 AC-EZD-2114-2, -3: a selected duct run is reshaped by dragging a corner (one edit), an end tied to a
// register or equipment stays tied, Delete removes the run in one undo step, and without Edit model or the lock the run
// shows no handles and is not changed. Expected values from vault/build/assumptions/EZD-743.md (Settled: an ordered
// list of points with straight segments; the ids of the equipment and register at its ends; an end follows its
// register; the size label centred on the longest segment), vault/build/assumptions/EZD-2114.md (a tied end has no
// handle) and EZD-731 (air handler 22" x 22", supply register 10" x 4").
// By hand: the tied run is (0, 0) -> (0, 60) -> (96, 60), start on the air handler at (0, 0), end on the register at
// (96, 60), so only its corner (0, 60) has a handle. Dragging that corner to (0, 84) gives (0, 0) -> (0, 84) ->
// (96, 60); its segments are 84" and sqrt(96^2 + 24^2) = 98.95", so its label sits at the middle of the second,
// (48, 72). Moving the register 24" east afterwards puts the run's end at (120, 60), the corner staying at (0, 84).
// The free run (200, 0) -> (260, 0) -> (260, 48) has no end tied, so all three points have handles.
// AC-EZD-2114-4 (the gate passes): the gate's test step runs this file with selection/pick-index.duct-run.test.ts,
// inspector/kinds/DuctRunPanel.test.tsx, overlay.test.ts and the geometry package's selection/duct-run-shape.test.ts,
// and its e2e step runs e2e/duct-run-edit.spec.ts and e2e/duct-runs.spec.ts against the real editor page.
import { NO_NUMBERS, type ModelObject, type Point } from '@ezdraft/geometry';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { editMenuModule } from '../shared/edit-menu-module';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createEditController } from '../edit/edit-controller';
import { ductRunItems } from '../mechanical/duct-drawing';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createDrawingController, type DrawingHandle, type ToolKeyEvent } from './drawing-controller';
import { mechanicalChoice, placeFixture } from './fixture-tool';
import { ductRunChange, mechanicalOn, moveEditChanges } from './model-changes';
import { clickOutcome } from './move-tool';
import { fixedPoint, resizeByPoint, resizeHandles } from './selection-edit';
import { applyChanges, baseObjects, F1, idSeq, uid, WHEN, WHO } from './test-utils/fixtures';

// EZD-3024: Delete waits for the edit menu module (the wall cascade) until it has loaded; the editor fetches it once
// something is selected. It is loaded before these tests, which select before the controller exists.
beforeAll(async () => {
  await editMenuModule.load();
});

const AH = uid(1);
const REG = uid(2);
const RUN = uid(4);
const FREE = uid(5);

const pt = (x: number, y: number): Point => ({ x, y });

const hvac = (id: string, kind: 'air_handler' | 'supply', x: number, y: number) => {
  const c = placeFixture(mechanicalChoice(kind), { x, y }, {
    level: F1,
    objects: [],
    newId: () => id,
    status: 'new',
  });
  expect(c).not.toBeNull();
  return c!;
};

const runChange = (id: string, points: Point[], startId: string | null, endId: string | null) =>
  ductRunChange({
    id,
    type: 'duct_run',
    data: {
      geometry: { points },
      status: 'new',
      level: F1,
      attributes: { kind: 'supply', size: { shape: 'round', diameter: 8 }, startId, endId },
    },
  });

function world(): Map<string, ObjectValue> {
  return applyChanges(baseObjects(), [
    hvac(AH, 'air_handler', 0, 0),
    hvac(REG, 'supply', 96, 60),
    runChange(RUN, [pt(0, 0), pt(0, 60), pt(96, 60)], AH, REG),
    runChange(FREE, [pt(200, 0), pt(260, 0), pt(260, 48)], null, null),
  ]);
}

type Run = Extract<ModelObject, { type: 'duct_run' }>;
const runOf = (objects: Map<string, ObjectValue> | ReturnType<typeof createModelStore>, id: string): Run => {
  const map = objects instanceof Map ? objects : objects.getState().objects;
  const r = mechanicalOn(map, F1).find((o) => o.type === 'duct_run' && o.id === id);
  expect(r).toBeDefined();
  return r as Run;
};

describe('EZD-2114 duct run point handles', () => {
  it('AC-EZD-2114-2 a run tied at both ends has a handle on its corner only', () => {
    const models = mechanicalOn(world(), F1);
    const hs = resizeHandles(models, [RUN]);
    expect(hs).toEqual([{ kind: 'duct', id: RUN, index: 1, at: pt(0, 60) }]);
  });

  it('a run with free ends has a handle on every point', () => {
    const models = mechanicalOn(world(), F1);
    expect(resizeHandles(models, [FREE]).map((h) => h.at)).toEqual([
      pt(200, 0),
      pt(260, 0),
      pt(260, 48),
    ]);
    expect(resizeHandles(models, [FREE, RUN])).toEqual([]);
  });

  it('AC-EZD-2114-2 dragging the corner moves that point alone and keeps both ends tied', () => {
    const models = mechanicalOn(world(), F1);
    const h = resizeHandles(models, [RUN])[0]!;
    expect(fixedPoint(models, h)).toEqual(pt(0, 0));
    const r = resizeByPoint(models, h, pt(0, 84));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed).toHaveLength(1);
    const moved = r.changed[0] as Run;
    expect(moved.data.geometry.points).toEqual([pt(0, 0), pt(0, 84), pt(96, 60)]);
    expect(moved.data.attributes.startId).toBe(AH);
    expect(moved.data.attributes.endId).toBe(REG);
  });

  it('a point dropped on its neighbour is refused', () => {
    const models = mechanicalOn(world(), F1);
    const h = resizeHandles(models, [RUN])[0]!;
    const r = resizeByPoint(models, h, pt(0, 0));
    expect(r.ok).toBe(false);
  });
});

// The drawing controller over a real store, its canvas a local fake (as drawing-controller.test.ts).
const PPI = 8 / 3;
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });

function ev(kind: PlanPointerEvent['kind'], x: number, y: number): PlanPointerEvent {
  return {
    kind,
    model: pt(x, y),
    screen: toScreen(pt(x, y)),
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  };
}

function withSelection(ids: string[], canEdit = true) {
  const store = createModelStore({ objects: world() });
  const receivers: Array<PlanPointerReceiver | null> = [];
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => PPI,
    modelToScreen: toScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void receivers.push(r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
  };
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit },
    onMessage: () => {},
    newId: idSeq(100),
    now: () => WHEN,
  });
  const listeners = new Set<() => void>();
  const link = {
    getUi: () => ({ ids, selectMore: false }),
    select: vi.fn(),
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
  controller.attachSelection(link as unknown as Parameters<typeof controller.attachSelection>[0]);
  for (const l of [...listeners]) l();
  const claim = (kind: PlanPointerEvent['kind'], x: number, y: number) =>
    controller.claimSelectPointer(ev(kind, x, y));
  return { store, controller, claim };
}

describe('EZD-2114 corner drag in the drawing controller', () => {
  it('AC-EZD-2114-2 the selected run shows its corner handle; a drag is one edit and the run redraws', () => {
    const a = withSelection([RUN]);
    const rest = a.controller.getFrame()?.selection;
    expect(rest?.handles).toEqual([pt(0, 60)]);
    expect(rest?.active).toBeNull();
    const spy = vi.spyOn(a.store, 'applyEdit');
    expect(a.claim('down', 0, 60)).toBe(true);
    expect(a.claim('move', 0, 66)).toBe(true);
    expect(a.claim('move', 0, 84)).toBe(true);
    expect(a.controller.getUi().entry).toBeNull();
    const live = a.controller.getFrame()?.selection;
    expect(live?.active).toBe(0);
    expect(live?.handles).toEqual([pt(0, 84)]);
    expect(spy).not.toHaveBeenCalled();
    expect(a.claim('up', 0, 84)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const run = runOf(a.store, RUN);
    expect(run.data.geometry.points).toEqual([pt(0, 0), pt(0, 84), pt(96, 60)]);
    expect(run.data.attributes.startId).toBe(AH);
    expect(run.data.attributes.endId).toBe(REG);

    // The plan and the M1.0 sheet both draw ductRunItems: two sides of two segments and the label at (48, 72).
    const items = ductRunItems([run], F1, 7).filter((i) => i.objectId === RUN);
    expect(items.filter((i) => i.kind === 'line')).toHaveLength(4);
    const label = items.find((i) => i.kind === 'text');
    expect(label?.kind === 'text' ? label.at : null).toEqual(pt(48, 72));

    // Undo puts the corner back in one step.
    a.store.undo();
    expect(runOf(a.store, RUN).data.geometry.points).toEqual([pt(0, 0), pt(0, 60), pt(96, 60)]);
  });

  it('AC-EZD-2114-2 after a corner drag the tied end still follows its register', () => {
    const a = withSelection([RUN]);
    a.claim('down', 0, 60);
    a.claim('move', 0, 66);
    a.claim('move', 0, 84);
    a.claim('up', 0, 84);
    const objects = a.store.getState().objects;
    const moved = clickOutcome(mechanicalOn(objects, F1), [REG], { x: 24, y: 0 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const changes = moveEditChanges(objects, F1, moved.changed, idSeq(50), NO_NUMBERS);
    const after = changes.find((c) => c.id === RUN);
    expect((after!.value!.data as { geometry: { points: unknown } }).geometry.points).toEqual([
      pt(0, 0),
      pt(0, 84),
      pt(120, 60),
    ]);
  });

  it('AC-EZD-2114-3 without Edit model or the lock the run shows no handles and a drag changes nothing', () => {
    const v = withSelection([RUN], false);
    const s = v.controller.getFrame()?.selection;
    expect(s?.handles).toEqual([]);
    const spy = vi.spyOn(v.store, 'applyEdit');
    expect(v.claim('down', 0, 60)).toBe(false);
    v.claim('move', 0, 84);
    v.claim('up', 0, 84);
    expect(spy).not.toHaveBeenCalled();
    expect(runOf(v.store, RUN).data.geometry.points).toEqual([pt(0, 0), pt(0, 60), pt(96, 60)]);
  });
});

function key(k: string): ToolKeyEvent {
  return {
    key: k,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    target: null,
  };
}

function editFor(canEdit: boolean) {
  const onCommit = vi.fn();
  const store = createModelStore({ objects: world(), onCommit });
  const ui = { ids: [RUN], selectMore: false };
  const selection = {
    getUi: () => ui,
    subscribe: () => () => {},
    select: vi.fn(),
    clear: vi.fn(),
    selectTool: vi.fn(),
  };
  const handle = {
    getCursor: () => null,
    screenToModel: (s: Point) => s,
    getViewCenter: () => pt(0, 0),
  };
  const edit = createEditController({ store, selection, drawing: null, handle, canEdit, newId: idSeq(100) });
  return { store, edit, onCommit };
}

describe('EZD-2114 Delete on a duct run', () => {
  it('AC-EZD-2114-2 Delete removes the selected run in one undo step; its air handler and register stay', () => {
    const s = editFor(true);
    const before = s.store.getState().objects.get(RUN);
    expect(s.edit.keyDown(key('Delete'))).toBe(true);
    expect(s.onCommit).toHaveBeenCalledTimes(1);
    const objects = s.store.getState().objects;
    expect(objects.has(RUN)).toBe(false);
    expect(objects.has(AH)).toBe(true);
    expect(objects.has(REG)).toBe(true);
    s.store.undo();
    expect(s.store.getState().objects.get(RUN)).toEqual(before);
  });

  it('AC-EZD-2114-3 without Edit model or the lock Delete leaves the run', () => {
    const s = editFor(false);
    s.edit.keyDown(key('Delete'));
    s.edit.deleteSelection();
    expect(s.onCommit).not.toHaveBeenCalled();
    expect(s.store.getState().objects.has(RUN)).toBe(true);
  });
});

// EZD-2114 (vault/build/assumptions/EZD-2114.md "Moving a whole run"): a Move or Select drag of the run alone keeps its
// tied ends on their objects. By hand: moving the run 0, 12 leaves (0, 0) and (96, 60) where they are and puts the
// corner at (0, 72); the free run moved 10, 0 moves every point: (210, 0), (270, 0), (270, 48).
describe('EZD-2114 moving a whole duct run', () => {
  it('AC-EZD-2114-2 the run moved alone keeps both tied ends on the air handler and register', () => {
    const r = clickOutcome(mechanicalOn(world(), F1), [RUN], { x: 0, y: 12 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const run = r.changed.find((o) => o.id === RUN) as Run;
    expect(run.data.geometry.points).toEqual([pt(0, 0), pt(0, 72), pt(96, 60)]);
    expect(run.data.attributes.startId).toBe(AH);
    expect(run.data.attributes.endId).toBe(REG);
  });

  it('a run with free ends moves every point; with its register it takes that end along', () => {
    const models = mechanicalOn(world(), F1);
    const free = clickOutcome(models, [FREE], { x: 10, y: 0 });
    expect(free.ok && (free.changed[0] as Run).data.geometry.points).toEqual([
      pt(210, 0),
      pt(270, 0),
      pt(270, 48),
    ]);
    const both = clickOutcome(models, [RUN, REG], { x: 10, y: 0 });
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    const run = both.changed.find((o) => o.id === RUN) as Run;
    expect(run.data.geometry.points).toEqual([pt(0, 0), pt(10, 60), pt(106, 60)]);
  });
});
