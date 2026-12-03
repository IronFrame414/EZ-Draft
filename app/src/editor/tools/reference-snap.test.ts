// EZD-902 (AC-EZD-902-1, -3, -4; S11 "Snap to reference", States "Read-only reference"; S03 "Overlay: Architect
// DXF"; vault/build/assumptions/EZD-902.md Settled "Snap, measure, dimension", "AC added"). The fixture architect DXF
// is converted as the job does (convertReferenceDxf), each model-space layer built as the worker builds it
// (layerGeometry) and added to a real plan controller at the manifest's origin; the real drawing controller snaps
// through the plan handle's `referenceSnap`.
// Hand-worked numbers come from the fixture's expected JSON (`measures`, declared in
// scripts/fixtures/generate-architect.mjs), not from a run: A-WALL LINE 102's ends (0, 180) and (240, 180) are 240"
// apart, which reads 20' 0".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SNAP_SETTINGS, type Point } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { layerGeometry } from '../../lib/reference/layer-geometry';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { decodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { createModelStore } from '../model/model-store';
import { createPlanController } from '../plan/controller';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import type { ReferenceLayerDraw } from '../plan/scene';
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { createToolOverlay, type OverlayElement } from './overlay';
import { baseObjects, WHO, withWalls } from './test-utils/fixtures';
import { placementOf, twoPointAlignment } from '../../lazy/reference/alignment';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');
const GRAY = { r: 0.5, g: 0.5, b: 0.5 };

const pt = (x: number, y: number): Point => ({ x, y });
const EXPECTED = JSON.parse(readFileSync(`${FIXTURE}.expected.json`, 'utf8')) as {
  measures: Array<{ from: [number, number]; to: [number, number]; inches: number; reads: string }>;
};
const MEASURE = EXPECTED.measures[0]!;
// The measure's ends, and points half an inch off them, as a hand on a mouse lands (inside the 10 px capture at the
// plan's 100% zoom; the first test checks that).
const LEFT = pt(...MEASURE.from);
const RIGHT = pt(...MEASURE.to);
const NEAR_LEFT = pt(LEFT.x + 0.4, LEFT.y - 0.3);
const NEAR_RIGHT = pt(RIGHT.x - 0.4, RIGHT.y + 0.3);

async function fixture(): Promise<{ origin: Point; layers: ReferenceLayerDraw[] }> {
  const c = await convertReferenceDxf(new Uint8Array(readFileSync(FIXTURE)));
  const origin = c.manifest.spaces[0]!.origin;
  const layers = c.manifest.layers.flatMap((l) => {
    const f = l.files.find((x) => x.space === 0);
    if (!f) return [];
    const g = layerGeometry(decodeLayerBuffer(c.files.get(f.file)!));
    return [{ name: l.name, color: GRAY, ...g }];
  });
  return { origin, layers };
}

function ev(
  kind: PlanPointerEvent['kind'],
  p: Point,
  toScreen: (p: Point) => Point,
): PlanPointerEvent {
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

async function setup() {
  // A floor and no walls: every snap is the reference's.
  const store = createModelStore({ objects: baseObjects() });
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
  const { origin, layers } = await fixture();
  plan.setReference(origin);
  for (const l of layers) plan.addReferenceLayer(l);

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
  const click = (p: Point) => {
    send('move', p);
    send('down', p);
    send('up', p);
  };
  return { plan, drawing, store, applyEdit, click, move: (p: Point) => send('move', p) };
}

describe('EZD-902 reference under the model', () => {
  it('the zoom keeps the half-inch test offsets inside the 10 px capture', async () => {
    const { plan } = await setup();
    const ppi = plan.handle.getPixelsPerInch();
    expect(Math.hypot(0.4, 0.3) * ppi).toBeLessThan(10);
  });

  it('AC-EZD-902-1 a dimension snaps to a reference line endpoint and stores the point as fixed coordinates', async () => {
    const { drawing, store, applyEdit, click } = await setup();
    drawing.selectTool('dimension');
    click(NEAR_LEFT);
    click(NEAR_RIGHT);
    // The third press places the dimension line 24" above.
    click(pt(120, 204));
    expect(applyEdit).toHaveBeenCalledTimes(1);
    const dims = [...store.getState().objects.values()].filter((o) => o.type === 'dimension');
    expect(dims).toHaveLength(1);
    const geometry = (dims[0]!.data as { geometry: unknown }).geometry;
    expect(geometry).toEqual({ kind: 'points', from: LEFT, to: RIGHT });
  });

  it("AC-EZD-902-3 Measure between two reference endpoints reads the expected JSON's hand-worked distance", async () => {
    const { drawing, applyEdit, click } = await setup();
    drawing.selectTool('measure');
    click(NEAR_LEFT);
    click(NEAR_RIGHT);
    const frame = drawing.getFrame();
    expect(frame?.from).toEqual(LEFT);
    expect(frame?.to).toEqual(RIGHT);
    expect(Math.hypot(RIGHT.x - LEFT.x, RIGHT.y - LEFT.y)).toBe(MEASURE.inches);
    expect(frame?.measure).toBe(MEASURE.reads);
    // Measuring changes nothing (EZD-231), and the reference is not in the model.
    expect(applyEdit).not.toHaveBeenCalled();
  });

  it('a hidden reference (Architect DXF eye off) is not snapped to; shown again, it is', async () => {
    const { plan, drawing, click } = await setup();
    plan.setReferenceShown(false);
    expect(plan.handle.referenceSnap?.()).toBeNull();
    drawing.selectTool('measure');
    click(NEAR_LEFT);
    click(NEAR_RIGHT);
    expect(drawing.getFrame()?.from).not.toEqual(LEFT);
    plan.setReferenceShown(true);
    click(NEAR_LEFT);
    click(NEAR_RIGHT);
    expect(drawing.getFrame()?.from).toEqual(LEFT);
  });

  it('AC-EZD-902-4 hiding the Architect DXF overlay removes its draw calls; showing it brings them back', async () => {
    const { plan } = await setup();
    const shown = plan.referenceStats().drawCalls;
    expect(shown).toBeGreaterThan(0);
    plan.setReferenceShown(false);
    expect(plan.referenceStats().drawCalls).toBe(0);
    plan.setReferenceShown(true);
    expect(plan.referenceStats().drawCalls).toBe(shown);
  });

  it('a paper-space layout (model hidden) and a removed reference give no snap', async () => {
    const { plan } = await setup();
    expect(plan.handle.referenceSnap?.()).not.toBeNull();
    plan.setModelHidden(true);
    expect(plan.handle.referenceSnap?.()).toBeNull();
    plan.setModelHidden(false);
    expect(plan.handle.referenceSnap?.()).not.toBeNull();
    plan.setReference(null);
    expect(plan.handle.referenceSnap?.()).toBeNull();
  });

  it('a click is on the reference only near its lines; the notice shows only while the reference is shown', async () => {
    const { plan } = await setup();
    // On LINE 100 (0,0)-(240,0), half an inch above it; 60" below the building nothing is drawn (the dimensions sit
    // at y = -24 and above).
    expect(plan.handle.referenceAt?.(pt(150, 0.5), 1)).toBe(true);
    expect(plan.handle.referenceAt?.(pt(150, -60), 1)).toBe(false);
    const seen = vi.fn();
    plan.subscribeReferenceNotice(seen);
    plan.setReferenceNotice(true);
    expect(plan.referenceNotice()).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    plan.setReferenceShown(false);
    expect(plan.referenceNotice()).toBe(false);
    expect(plan.handle.referenceAt?.(pt(150, 0.5), 1)).toBe(false);
    plan.setReferenceNotice(true);
    expect(plan.referenceNotice()).toBe(false);
  });

  it('hovering the middle of a reference line shows the nearest-point bar marker, with no wall', async () => {
    const { plan, drawing, move } = await setup();
    drawing.selectTool('measure');
    // Over A-WALL LINE 100, (0,0)-(240,0), 0.3" above it, away from its ends and middle (120, 0).
    move(pt(60, 0.3));
    const frame = drawing.getFrame()!;
    expect(frame.marker).toMatchObject({ kind: 'face', shape: 'bar', wallId: null, at: pt(60, 0) });
    const marker: OverlayElement & { attrs: Map<string, string> } = {
      attrs: new Map(),
      setAttribute(n, v) {
        this.attrs.set(n, v);
      },
      removeAttribute(n) {
        this.attrs.delete(n);
      },
    };
    const band: OverlayElement = { setAttribute: () => {}, removeAttribute: () => {} };
    createToolOverlay({ band, marker }, plan.handle.modelToScreen).draw(frame);
    const d = marker.attrs.get('d');
    expect(d).toMatch(/^M [-\d.]+ [-\d.]+ L [-\d.]+ [-\d.]+$/);
    expect(d).not.toContain('NaN');
  });
});

// EZD-903 (AC-EZD-903-1 "After alignment a reference corner sits on the model corner"; S11 Decisions 2;
// vault/build/assumptions/EZD-903.md Settled "What two-point align is", "Floor"). The fixture's A-WALL LINE 102 runs
// from (0, 180) to (240, 180) (the expected JSON's measure, 240"); a model wall runs from M1 (100, 50) to M2 (100, 290),
// also 240". Hand-worked: the direction (1, 0) turns to (0, 1), so the rotation is 90°, and the offset is
// M1 - R(90°)(0, 180) = (100, 50) - (-180, 0) = (280, 50); the residual is 0".
describe('EZD-903 alignment', () => {
  const M1 = pt(100, 50);
  const M2 = pt(100, 290);

  async function aligned() {
    const store = createModelStore({
      objects: withWalls(baseObjects(), 10, [M1, M2], false, 'center'),
    });
    const root = {
      start: vi.fn(async () => {}),
      resize: vi.fn(),
      setCamera: vi.fn(),
      invalidate: vi.fn(),
      stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
      captureFrame: vi.fn(),
      unmount: vi.fn(),
    };
    const plan = createPlanController(
      { store },
      { createRoot: () => root, keys: new EventTarget() },
    );
    plan.setCanvasRect({ left: 0, top: 0, width: 1600, height: 1000 });
    plan.setRegionRect({ left: 16, top: 92, width: 1568, height: 862 });
    plan.handle.setZoomPercent(100);
    const { origin, layers } = await fixture();
    plan.setReference(origin);
    for (const l of layers) plan.addReferenceLayer(l);
    return { plan };
  }

  const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) <= 1 / 64;

  it('AC-EZD-903-1 picked points align the reference corner onto the model corner', async () => {
    const { plan } = await aligned();
    // The picks a hand makes: near each reference corner, then near each wall end.
    const p1 = plan.pickAt('reference', NEAR_LEFT);
    const p2 = plan.pickAt('reference', NEAR_RIGHT);
    const m1 = plan.pickAt('model', pt(M1.x + 0.4, M1.y + 0.3));
    const m2 = plan.pickAt('model', pt(M2.x - 0.3, M2.y - 0.4));
    expect(p1).toEqual(LEFT);
    expect(p2).toEqual(RIGHT);
    expect(m1).toEqual(M1);
    expect(m2).toEqual(M2);
    const a = twoPointAlignment(p1, p2, m1, m2)!;
    expect(a.rotation_deg).toBe(90);
    expect(near({ x: a.offset_x, y: a.offset_y }, pt(280, 50))).toBe(true);
    expect(a.residual_in).toBeLessThanOrEqual(1 / 64);
    plan.setReferencePlacement(placementOf(a));
    // The reference's own corner endpoints now snap on the model corners.
    const snap = plan.handle.referenceSnap!()!;
    const kinds = { endpoints: true, midpoints: false, faces: false };
    expect(near(snap.candidates(pt(M1.x + 0.4, M1.y + 0.3), 2, kinds).endpoint!.point, M1)).toBe(
      true,
    );
    expect(near(snap.candidates(pt(M2.x - 0.3, M2.y - 0.4), 2, kinds).endpoint!.point, M2)).toBe(
      true,
    );
    // The drawn line follows: a click on the placed line hits it, the old place no longer does.
    expect(plan.handle.referenceAt?.(pt(100, 150), 1)).toBe(true);
    expect(plan.handle.referenceAt?.(pt(150, 180.5), 0.5)).toBe(false);
    // A second pick on the placed reference gives the file point again, so aligning again does not compound.
    expect(near(plan.pickAt('reference', pt(M1.x + 0.4, M1.y + 0.3)), LEFT)).toBe(true);
  });

  it('a reference on another floor draws, snaps and hits nothing; on its floor it does', async () => {
    const { plan } = await aligned();
    const drawn = plan.referenceStats().drawCalls;
    plan.setReferenceFloor('00000000-0000-4000-8000-0000000000ff');
    expect(plan.referenceOnFloor()).toBe(false);
    expect(plan.handle.referenceSnap?.()).toBeNull();
    expect(plan.referenceStats().drawCalls).toBe(0);
    plan.setReferenceFloor(baseObjects().keys().next().value!);
    expect(plan.referenceOnFloor()).toBe(true);
    expect(plan.handle.referenceSnap?.()).not.toBeNull();
    expect(plan.referenceStats().drawCalls).toBe(drawn);
  });
});
