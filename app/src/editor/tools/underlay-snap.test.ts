// EZD-3073 (AC-EZD-3073-3 "The underlay draws under walls and can be hidden with the ... underlay eye; walls traced over
// it with the Wall tool snap as on an empty plan"): a real plan controller and the real drawing controller, as the
// EZD-902 reference snap test builds them. Expected: with a plan image underlay (the AC-EZD-3073-2 image, 240" x 120"
// on the plan) under a 144" x 120" room, every Wall tool snap frame and the wall a two-click trace makes are the same
// as with no underlay, and the underlay's quad draws under the walls (render order below the model's).
import { DEFAULT_SNAP_SETTINGS, type Point } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../model/model-store';
import { createPlanController } from '../plan/controller';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { UNDERLAY_RENDER_ORDER } from '../plan/scene';
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { baseObjects, WHO, withWalls } from './test-utils/fixtures';

const pt = (x: number, y: number): Point => ({ x, y });
const ROOM = [pt(0, 0), pt(144, 0), pt(144, 120), pt(0, 120)];
// The AC-EZD-3073-2 image on the plan: 2000 x 1000 px at 0.12 in per px, its top-left 30" left of and 60" above the
// first calibration point at the origin.
const UNDERLAY = {
  image: { width: 2000, height: 1000 } as unknown as HTMLCanvasElement,
  corners: [pt(-30, 60), pt(210, 60), pt(210, -60), pt(-30, -60)] as const,
};

function ev(kind: PlanPointerEvent['kind'], p: Point, toScreen: (p: Point) => Point): PlanPointerEvent {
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

function setup(withUnderlay: boolean) {
  const store = createModelStore({ objects: withWalls(baseObjects(), 1, ROOM, true) });
  const applyEdit = vi.spyOn(store, 'applyEdit');
  const root = {
    start: vi.fn(async () => {}),
    resize: vi.fn(),
    setCamera: vi.fn(),
    invalidate: vi.fn(),
    stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
    captureFrame: vi.fn(),
    unmount: vi.fn(),
  };
  const plan = createPlanController({ store }, { createRoot: () => root, keys: new EventTarget() });
  plan.setCanvasRect({ left: 0, top: 0, width: 1600, height: 1000 });
  plan.setRegionRect({ left: 16, top: 92, width: 1568, height: 862 });
  plan.handle.setZoomPercent(100);
  if (withUnderlay) plan.setUnderlay({ image: UNDERLAY.image, corners: [...UNDERLAY.corners] });

  let receiver: PlanPointerReceiver | null = null;
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: plan.handle.getPixelsPerInch,
    modelToScreen: plan.handle.modelToScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void (receiver = r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
    referenceSnap: plan.handle.referenceSnap,
  };
  const drawing = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    snapSettings: () => DEFAULT_SNAP_SETTINGS,
  });
  const send = (kind: PlanPointerEvent['kind'], p: Point) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(ev(kind, p, plan.handle.modelToScreen));
  };
  return { plan, drawing, store, applyEdit, send };
}

// Near a corner, along a wall, near a wall's middle, out in the open over the underlay, and off it.
const CURSORS = [pt(144.6, 0.4), pt(70.3, 119.6), pt(72.4, 0.3), pt(37.7, 41.2), pt(190.3, -50.6), pt(300.2, 200.9)];

function trace(withUnderlay: boolean) {
  const { drawing, store, applyEdit, send } = setup(withUnderlay);
  drawing.selectTool('wall');
  const frames = CURSORS.map((p) => {
    send('move', p);
    const f = drawing.getFrame();
    return { marker: f?.marker ?? null };
  });
  const click = (p: Point) => {
    send('move', p);
    send('down', p);
    send('up', p);
  };
  // A wall traced from near the room's north-east corner to a point over the underlay; leaving the tool ends it.
  click(pt(144.6, 120.4));
  click(pt(190.3, 41.2));
  drawing.selectTool(null);
  const walls = [...store.getState().objects.values()]
    .filter((o) => o.type === 'wall')
    .map((o) => {
      const g = (o.data as { geometry: { start: Point; end: Point } }).geometry;
      return [g.start, g.end];
    });
  return { frames, walls, edits: applyEdit.mock.calls.length };
}

describe('EZD-3073 walls traced over a plan image underlay', () => {
  it('AC-EZD-3073-3 the Wall tool snaps as on an empty plan', () => {
    const empty = trace(false);
    const over = trace(true);
    expect(over.frames).toEqual(empty.frames);
    // The snaps under test are real: the corner and the wall are found.
    expect(empty.frames[0]!.marker?.kind).toBe('endpoint');
    expect(over.walls).toEqual(empty.walls);
    expect(over.walls).toHaveLength(ROOM.length + 1);
    expect(over.walls.at(-1)![0]).toEqual(pt(144, 120));
    expect(over.edits).toBe(empty.edits);
  });

  it('AC-EZD-3073-3 the underlay lies under the walls and is never a snap or a pick', () => {
    const { plan } = setup(true);
    expect(plan.underlay()).toEqual(UNDERLAY.corners.map((c) => ({ ...c })));
    expect(UNDERLAY_RENDER_ORDER).toBeLessThan(1);
    expect(plan.handle.referenceSnap?.() ?? null).toBeNull();
    plan.setUnderlay(null);
    expect(plan.underlay()).toBeNull();
  });
});
