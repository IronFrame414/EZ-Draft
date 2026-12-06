// EZD-1002 (AC-EZD-1002-1, -3; S07 Controls "View cube face or corner", "Home", "Fit to screen", "Double-click
// object"; vault/build/assumptions/EZD-1002.md Settled rows): the scene's camera is the navigation's. The model is a
// 120" x 96" room of default walls (96" high, thickness inside the room) drawn clockwise from the origin, so the
// visible model's box is x 0..120, y 0..96, z 0..96.
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';

function wall(start: Point, end: Point): ObjectValue {
  const made = createWallData({
    start,
    end,
    level: FLOOR,
    thicknessSide: 'right',
    status: 'existing',
  });
  if (!made.ok) throw new Error('wall');
  return { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data as never };
}

function room() {
  return createModelStore({
    objects: new Map<string, ObjectValue>([
      [
        FLOOR,
        {
          type: 'floor',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { name: 'Floor 1', order: 1 },
        },
      ],
      ['20000000-0000-4000-8000-00000000000a', wall({ x: 0, y: 0 }, { x: 0, y: 96 })],
      ['20000000-0000-4000-8000-00000000000b', wall({ x: 0, y: 96 }, { x: 120, y: 96 })],
      ['20000000-0000-4000-8000-00000000000c', wall({ x: 120, y: 96 }, { x: 120, y: 0 })],
      ['20000000-0000-4000-8000-00000000000d', wall({ x: 120, y: 0 }, { x: 0, y: 0 })],
    ]),
  });
}

describe('EZD-1002 the 3D scene camera', () => {
  it('bounds is the visible model box, and the first camera is Home at its centre', () => {
    const scene = createScene3d({ store: room() });
    const b = scene.bounds();
    expect([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]).toEqual([0, 0, 0, 120, 96, 96]);
    expect(scene.camera).toBeInstanceOf(PerspectiveCamera);
    expect(scene.navigation.state().target).toEqual([60, 48, 48]);
    scene.dispose();
  });

  it('a TOP snap draws with an orthographic camera and asks for a frame; TOP again brings the perspective back', () => {
    const scene = createScene3d({ store: room() });
    scene.setSize({ width: 800, height: 600 });
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    scene.navigation.cube('top');
    expect(scene.camera).toBeInstanceOf(OrthographicCamera);
    expect(invalidate).toHaveBeenCalled();
    scene.navigation.cube('top');
    expect(scene.camera).toBeInstanceOf(PerspectiveCamera);
    scene.dispose();
  });

  it('pick finds the model point under a viewport point; nothing under an empty spot', () => {
    const scene = createScene3d({ store: room() });
    scene.setSize({ width: 800, height: 600 });
    scene.navigation.cube('top');
    // Straight down at the middle of the room there is no floor (no room object): the first hit is nothing.
    expect(scene.pick({ x: 0, y: 0 })).toBeNull();
    // Down onto the top of the west wall (x 0..4.5 at the room's middle): its top is at 96".
    const cam = scene.camera;
    const p = new Vector3(2, 48, 96).project(cam);
    const hit = scene.pick({ x: p.x, y: p.y });
    expect(hit).not.toBeNull();
    expect(hit!.z).toBeCloseTo(96, 6);
    scene.dispose();
  });
});
