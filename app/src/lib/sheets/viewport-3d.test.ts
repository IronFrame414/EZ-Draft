// EZD-3096: the 3D drawing's floor is the editor's open floor (editor/floors/floors.ts resolveOpenFloor, EZD-6001
// D-Open: the chosen floor when it is still a floor, case aside, in its stored spelling; else the lowest by order, then
// id; else none), worked out here without editor code so the PDF job can use it.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { floorObjects, openFloorOf } from './viewport-3d';
import type { Objects } from '../../editor/model/patches';

const F1 = 'AAAA0000-0000-4000-8000-000000000001';
const F2 = 'aaaa0000-0000-4000-8000-000000000002';
const F3 = 'aaaa0000-0000-4000-8000-000000000003';
const floor = (name: string, order: number) => ({
  type: 'floor',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { name, order } as Record<string, unknown>,
});
const objects: Objects = new Map([
  [F3, floor('Upper', 2)],
  [F2, floor('Second ground', 1)],
  [F1, floor('Ground', 1)],
  ['w1', { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: { level: F2.toUpperCase() } }],
  ['w2', { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: { level: F3 } }],
  ['n1', { type: 'note', schemaVersion: CURRENT_SCHEMA_VERSION, data: {} }],
]);

describe('EZD-3096 the floor a 3D drawing works from', () => {
  it('is the chosen floor in its stored spelling, else the lowest by order then id, else none', () => {
    expect(openFloorOf(objects, F3.toUpperCase())).toBe(F3);
    // Orders tie at 1: the lower id wins ('A' sorts before 'a').
    expect(openFloorOf(objects, null)).toBe(F1);
    expect(openFloorOf(objects, 'bbbb0000-0000-4000-8000-000000000009')).toBe(F1);
    expect(openFloorOf(new Map(), null)).toBeNull();
  });

  it('keeps the objects on that floor, case aside, and those that name no floor', () => {
    expect(floorObjects(objects, F2).map((o) => o.id).sort()).toEqual([F3, F2, F1, 'w1', 'n1'].sort());
    expect(floorObjects(new Map(), null)).toEqual([]);
  });
});
