// EZD-1005 (AC-EZD-1005-1 "Setting Ceiling to 50% sets its material opacity to 0.5 and leaves beams opaque"; S07
// Layers; vault/build/assumptions/EZD-1005.md Settled rows "Opacity control", "Scan mesh row"). The room is the one of
// scene-3d.ceiling.test.ts: a 120" x 96" room of four default walls with a vaulted ceiling and a beam set. The values
// come from the settled rows: a click on the value steps 100 → 75 → 50 → 25%; Demo and the scan start off; the scan
// mesh is EZD-303's underlay at opacity 0.35; X-ray draws at 30% (EZD-1004 Settled "Lines and X-ray").
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import { BoxGeometry, Mesh, MeshBasicMaterial, type MeshLambertMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d, type Finish3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const A = '20000000-0000-4000-8000-00000000000a';
const B = '20000000-0000-4000-8000-00000000000b';
const C = '20000000-0000-4000-8000-00000000000c';
const D = '20000000-0000-4000-8000-00000000000d';
const E = '20000000-0000-4000-8000-00000000000e';
const ROOM = '40000000-0000-4000-8000-000000000001';
const BEAM = '50000000-0000-4000-8000-000000000001';
const CAT = '70000000-0000-4000-8000-000000000001';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function wallValue(start: Point, end: Point, status: 'existing' | 'demo' = 'existing') {
  const made = createWallData({ start, end, level: FLOOR, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall');
  return v('wall', { ...made.data, status });
}

const roomValue = () =>
  v('room', {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: 0, y: 96 },
        { x: 120, y: 96 },
        { x: 120, y: 0 },
      ],
    },
    status: 'existing',
    level: FLOOR,
    attributes: {
      ...newRoomAttributes('Family room'),
      ceilingType: 'vaulted',
      ceiling: {
        heightsBy: 'pitch',
        wallHeights: [],
        pointHeights: [],
        pitch: 4,
        ridge: { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: 112 },
      },
    },
    closureOverride: null,
  });

const beamValue = (finishItemId: string | null = null) =>
  v('beam', {
    geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
    status: 'new',
    level: FLOOR,
    attributes: {
      placement: 'level_in_vault',
      heightAff: 100,
      match: 'custom',
      matchRoomId: null,
      width: 6,
      height: 8,
      layout: { by: 'count', count: 2 },
      length: null,
      direction: 'across_ridge',
      endDetail: 'square',
      finishItemId,
    },
  });

function fixture(extra: [string, ObjectValue][] = []) {
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    [A, wallValue({ x: 0, y: 0 }, { x: 0, y: 96 })],
    [B, wallValue({ x: 0, y: 96 }, { x: 120, y: 96 })],
    [C, wallValue({ x: 120, y: 96 }, { x: 120, y: 0 })],
    [D, wallValue({ x: 120, y: 0 }, { x: 0, y: 0 })],
    [ROOM, roomValue()],
    [BEAM, beamValue()],
    ...extra,
  ]);
}

const mat = (o: unknown) => (o as Mesh).material as MeshLambertMaterial;
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-1005 3D layers', () => {
  it('AC-EZD-1005-1: setting Ceiling to 50% sets its material opacity to 0.5 and leaves beams opaque', () => {
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }) });
    expect(scene.stats().beams).toBe(1);
    expect(mat(scene.ceilingOf(ROOM)).opacity).toBe(1);
    // Click the value twice: 100 → 75 → 50%.
    scene.layers.cycleOpacity('ceiling');
    expect(scene.layers.list().find((l) => l.id === 'ceiling')!.opacity).toBe(0.75);
    scene.layers.cycleOpacity('ceiling');
    expect(scene.layers.list().find((l) => l.id === 'ceiling')!.opacity).toBe(0.5);
    const ceiling = mat(scene.ceilingOf(ROOM));
    expect(ceiling.opacity).toBe(0.5);
    expect(ceiling.transparent).toBe(true);
    const beam = mat(scene.meshOf(BEAM));
    expect(beam.opacity).toBe(1);
    expect(beam.transparent).toBe(false);
    expect(scene.layers.materialOpacities('ceiling')).toEqual([0.5]);
    expect(scene.layers.materialOpacities('beams')).toEqual([1]);
    // The walls are another row: untouched.
    expect(mat(scene.meshOf(A)).opacity).toBe(1);
    scene.dispose();
  });

  it('the row opacity outlasts a display mode change and the section plane, and multiplies X-ray', () => {
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }) });
    scene.layers.set('ceiling', { opacity: 0.5 });
    scene.display.set('xray');
    expect(mat(scene.ceilingOf(ROOM)).opacity).toBeCloseTo(0.3 * 0.5, 9);
    expect(mat(scene.meshOf(BEAM)).opacity).toBeCloseTo(0.3, 9);
    scene.display.set('shaded');
    expect(mat(scene.ceilingOf(ROOM)).opacity).toBe(0.5);
    expect(mat(scene.meshOf(BEAM)).opacity).toBe(1);
    expect(mat(scene.meshOf(BEAM)).transparent).toBe(false);
    scene.section.toggle();
    expect(mat(scene.ceilingOf(ROOM)).opacity).toBe(0.5);
    expect(mat(scene.meshOf(BEAM)).opacity).toBe(1);
    scene.dispose();
  });

  it('a beam finish that arrives later stays opaque while Ceiling is at 50%', async () => {
    const waiting: (() => void)[] = [];
    const finishes = () =>
      new Promise<Finish3d | null>((resolve) =>
        waiting.push(() => resolve({ image: { width: 64, height: 64 }, height: null })),
      );
    const scene = createScene3d({
      store: createModelStore({ objects: fixture([[BEAM, beamValue(CAT)]]) }),
      finishes,
    });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    scene.layers.set('ceiling', { opacity: 0.5 });
    for (const go of waiting.splice(0)) go();
    await settle();
    const beam = mat(scene.meshOf(BEAM));
    expect(beam.map).not.toBeNull();
    expect(beam.opacity).toBe(1);
    expect(mat(scene.ceilingOf(ROOM)).opacity).toBe(0.5);
    scene.dispose();
  });

  it('a 25% step comes back to 100%', () => {
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }) });
    for (let i = 0; i < 4; i++) scene.layers.cycleOpacity('ceiling');
    expect(scene.layers.list().find((l) => l.id === 'ceiling')!.opacity).toBe(1);
    expect(mat(scene.ceilingOf(ROOM)).opacity).toBe(1);
    expect(mat(scene.ceilingOf(ROOM)).transparent).toBe(false);
    scene.dispose();
  });

  // EZD-3042: the rows are the ten model layers in the spec's order, then Ceiling and Beams.
  it('the rows are the ten model layers then Ceiling and Beams, every one on at 100% but Demo; no Scan mesh row without a scan', () => {
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }) });
    expect(scene.layers.list()).toEqual([
      { id: 'walls', visible: true, opacity: 1 },
      { id: 'demo', visible: false, opacity: 1 },
      { id: 'doors_windows', visible: true, opacity: 1 },
      { id: 'base_cabinets', visible: true, opacity: 1 },
      { id: 'wall_cabinets', visible: true, opacity: 1 },
      { id: 'tall_cabinets', visible: true, opacity: 1 },
      { id: 'electrical', visible: true, opacity: 1 },
      { id: 'lighting', visible: true, opacity: 1 },
      { id: 'plumbing', visible: true, opacity: 1 },
      { id: 'dimensions', visible: true, opacity: 1 },
      { id: 'ceiling', visible: true, opacity: 1 },
      { id: 'beams', visible: true, opacity: 1 },
    ]);
    scene.dispose();
  });

  it('an eye hides its row only, and the hidden row leaves Fit', () => {
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }) });
    const listener = vi.fn();
    scene.layers.subscribe(listener);
    // The vault ridge (112") is the top of the model; the floor (under no row) is flat at 0.
    expect(scene.bounds().max.z).toBe(112);
    scene.layers.set('ceiling', { visible: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(scene.ceilingOf(ROOM)!.visible).toBe(false);
    expect(scene.meshOf(BEAM)!.visible).toBe(true);
    expect(scene.meshOf(A)!.visible).toBe(true);
    scene.layers.set('walls', { visible: false });
    scene.layers.set('beams', { visible: false });
    expect(scene.meshOf(A)!.visible).toBe(false);
    expect(scene.meshOf(BEAM)!.visible).toBe(false);
    expect(scene.meshOf(ROOM)!.visible).toBe(true);
    expect(scene.bounds().max.z).toBe(0);
    scene.layers.set('ceiling', { visible: true });
    expect(scene.ceilingOf(ROOM)!.visible).toBe(true);
    expect(scene.bounds().max.z).toBe(112);
    expect(listener).toHaveBeenCalledTimes(4);
    scene.dispose();
  });

  it('a demo wall is drawn under Demo: hidden until Demo is on, with its own opacity', () => {
    const scene = createScene3d({
      store: createModelStore({
        objects: fixture([[E, wallValue({ x: 0, y: 48 }, { x: 120, y: 48 }, 'demo')]]),
      }),
    });
    expect(scene.meshOf(E)!.visible).toBe(false);
    expect(scene.meshOf(A)!.visible).toBe(true);
    scene.layers.set('demo', { visible: true });
    expect(scene.meshOf(E)!.visible).toBe(true);
    scene.layers.set('walls', { opacity: 0.5 });
    expect(mat(scene.meshOf(A)).opacity).toBe(0.5);
    expect(mat(scene.meshOf(E)).opacity).toBe(1);
    scene.layers.set('demo', { opacity: 0.25 });
    expect(mat(scene.meshOf(E)).opacity).toBe(0.25);
    expect(mat(scene.meshOf(A)).opacity).toBe(0.5);
    scene.dispose();
  });

  it('Scan mesh: a row only with a scan, off at first, read once on the first turn on, at 0.35 times the row', async () => {
    const underlay = new Mesh(
      new BoxGeometry(1000, 1000, 1000),
      new MeshBasicMaterial({ transparent: true, opacity: 0.35 }),
    );
    const scan = vi.fn(() => Promise.resolve(underlay));
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }), scan });
    expect(scene.layers.list().at(-1)).toEqual({ id: 'scan', visible: false, opacity: 1 });
    expect(scan).not.toHaveBeenCalled();
    const before = scene.bounds().max.z;
    scene.layers.set('scan', { visible: true });
    expect(scene.layers.scanLoading()).toBe(true);
    await settle();
    expect(scene.layers.scanLoading()).toBe(false);
    expect(underlay.parent).toBe(scene.object);
    expect(underlay.visible).toBe(true);
    expect(scene.layers.materialOpacities('scan')).toEqual([0.35]);
    // Reference only: never part of Home or Fit, never picked.
    expect(scene.bounds().max.z).toBe(before);
    scene.layers.set('scan', { opacity: 0.5 });
    expect(scene.layers.materialOpacities('scan')[0]).toBeCloseTo(0.175, 9);
    scene.layers.set('scan', { visible: false });
    expect(underlay.visible).toBe(false);
    scene.layers.set('scan', { visible: true });
    expect(scan).toHaveBeenCalledTimes(1);
    scene.dispose();
    expect(underlay.parent).toBeNull();
  });

  it('a scan that cannot be read turns its row back off, and the next turn on reads again', async () => {
    const scan = vi.fn(() => Promise.reject(new Error('mesh download failed: 403')));
    const scene = createScene3d({ store: createModelStore({ objects: fixture() }), scan });
    scene.layers.set('scan', { visible: true });
    await settle();
    expect(scene.layers.list().at(-1)).toEqual({ id: 'scan', visible: false, opacity: 1 });
    // The panel is told, so it shows "The scan could not be read. Reload the page and try again."
    expect(scene.layers.scanFailed()).toBe(true);
    scene.layers.set('scan', { visible: true });
    expect(scan).toHaveBeenCalledTimes(2);
    expect(scene.layers.scanFailed()).toBe(false);
    await settle();
    expect(scene.layers.scanFailed()).toBe(true);
    scene.dispose();
  });
});
