// EZD-3013 (AC-EZD-3013-1 read through the editor's pick index): a receptacle hosted at offset 30 on a wall drawn
// (0,0) to (120,0), on the wall's inside face (thicknessSide 'right', so the left face is the stored line), stores no
// point and picks at (30, 0); once the wall's end moves to (0,120) it picks at (0, 30), the device unchanged.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Objects } from '../model/patches';
import { createPickIndex } from '../selection/pick-index';
import { F1, uid } from '../tools/test-utils/fixtures';

const WALL = uid(0x3013_11);
const DEVICE = uid(0x3013_12);
const TOL = 3;

const v = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});
const wall = (end: { x: number; y: number }) =>
  v('wall', {
    geometry: { start: { x: 0, y: 0 }, end },
    status: 'new',
    level: F1,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [{ material: 'stud', thickness: 4.5 }],
    },
  });
const device = v('device', {
  geometry: { host: { kind: 'wall', wallId: WALL, side: 'left', offset: 30, height: 16 } },
  status: 'new',
  level: F1,
  attributes: { kind: 'receptacle_duplex' },
});

describe('EZD-3013 a wall-hosted device in the pick index', () => {
  it('picks at its worked-out point, and follows its wall when the wall moves', async () => {
    const objects = new Map<string, ObjectValue>([
      [F1, v('floor', { name: 'Floor 1', order: 1 })],
      [WALL, wall({ x: 120, y: 0 })],
      [DEVICE, device],
    ]);
    const index = createPickIndex();
    index.sync(objects as Objects, F1, []);
    await vi.waitFor(() => expect(index.pick({ x: 30, y: 0 }, TOL)).toContain(DEVICE));
    expect(index.pick({ x: 0, y: 30 }, TOL)).not.toContain(DEVICE);

    objects.set(WALL, wall({ x: 0, y: 120 }));
    index.sync(objects as Objects, F1, [WALL]);
    expect(index.pick({ x: 0, y: 30 }, TOL)).toContain(DEVICE);
    expect(index.pick({ x: 30, y: 0 }, TOL)).not.toContain(DEVICE);
  });
});
