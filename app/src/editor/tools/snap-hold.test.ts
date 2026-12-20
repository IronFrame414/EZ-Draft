// EZD-3025 (2.5D build spec "Snapping": holding a modifier key turns snapping off; AC-EZD-3025-4): while Alt is held
// the pointer's point is used unsnapped and unrounded; releasing restores snapping; the stored choices never change.
import {
  createWallData,
  createWallSnapIndex,
  snap,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { createSnapSettings, SNAP_HOLD_KEY, trackSnapHold } from '../status/view-settings';

const F = '00000000-0000-4000-8000-000000000002';
const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level: F });
if (!made.ok) throw new Error('wall fixture');
const wall: WallObject = { id: 'w1', type: 'wall', data: made.data };
const index = createWallSnapIndex([wall]);

const key = (type: 'keydown' | 'keyup', k: string, altKey: boolean) =>
  Object.assign(new Event(type), { key: k, altKey });

describe('EZD-3025 the snap-off hold key', () => {
  it('the key is Alt (Option on a Mac)', () => {
    expect(SNAP_HOLD_KEY).toBe('Alt');
  });

  it('while Alt is held a point 2" from a wall endpoint is returned unsnapped and unrounded', () => {
    const store = createSnapSettings();
    store.setIncrement(1);
    store.setToggle('faces', false);
    const stored = store.get();
    const target = new EventTarget();
    const stop = trackSnapHold(store, target);
    // 2" from the wall's start (0, 0), and not on the 1" grid.
    const cursor: Point = { x: -1.2, y: -1.6 };
    const at = (anchor: Point | null) =>
      snap(index, {
        cursor,
        pixelsPerInch: 4,
        anchor,
        referenceDirection: null,
        settings: store.effective(),
      });

    expect(at(null)).toEqual({ point: { x: 0, y: 0 }, kind: 'endpoint', wallId: wall.id });

    target.dispatchEvent(key('keydown', 'Alt', true));
    expect(store.held()).toBe(true);
    expect(at(null)).toEqual({ point: cursor, kind: null, wallId: null });
    // Drawing on from a point: no angle and no length rounding either.
    expect(at({ x: -40.3, y: -1.1 })).toEqual({ point: cursor, kind: null, wallId: null });
    expect(store.get()).toBe(stored);

    target.dispatchEvent(key('keyup', 'Alt', false));
    expect(store.held()).toBe(false);
    expect(at(null)).toEqual({ point: { x: 0, y: 0 }, kind: 'endpoint', wallId: wall.id });
    expect(store.get()).toBe(stored);
    expect(store.get()).toMatchObject({ incrementIn: 1, faces: false, endpoints: true });
    stop();
  });

  it('a pointer event carries the key state, leaving the window releases it, and stop releases it', () => {
    const store = createSnapSettings();
    const changes: boolean[] = [];
    store.subscribe(() => changes.push(store.held()));
    const target = new EventTarget();
    const stop = trackSnapHold(store, target);
    target.dispatchEvent(Object.assign(new Event('pointermove'), { altKey: true }));
    expect(store.held()).toBe(true);
    target.dispatchEvent(new Event('blur'));
    expect(store.held()).toBe(false);
    target.dispatchEvent(key('keydown', 'Alt', true));
    // Another key pressed with Alt down keeps it held.
    target.dispatchEvent(key('keydown', 'd', true));
    expect(store.held()).toBe(true);
    stop();
    expect(store.held()).toBe(false);
    target.dispatchEvent(key('keydown', 'Alt', true));
    expect(store.held()).toBe(false);
    expect(changes).toEqual([true, false, true, false]);
  });
});
