// EZD-2229 (AC-EZD-2229-2; accessibility audit 2027-01-02 P4; 11 Non-functional requirements "iPad touch targets at
// least 44 px"): on touch a tap within 22 screen pixels of a device on the wall face picks it at any zoom, the nearest
// one when several are that close; a mouse picks within PICK_IN (6 elevation inches) as before.
// Expected values: 22 px is half the spec's 44 px touch target (AC-EZD-2229-2); 6 in is EZD-3051's PICK_IN. At
// 2 px per inch 22 px is 11 in; at 10 px per inch it is 2.2 in, under 6 in, so 6 in holds.
import type { FaceDevice } from '@ezdraft/geometry/elevations';
import { describe, expect, it } from 'vitest';
import {
  createDeviceDrag,
  PICK_IN,
  pickFaceDevice,
  pickToleranceIn,
  TOUCH_PICK_PX,
} from './elevation-drag';

const device = (objectId: string, x: number, y: number): FaceDevice => ({
  objectId,
  objectType: 'device',
  layer: 'electrical',
  center: { x, y },
  items: [],
});

describe('EZD-2229 AC-2: touch picks within 22 screen pixels at any zoom', () => {
  it('AC-EZD-2229-2: a mouse or pen keeps 6 in; a touch takes the larger of 6 in and 22 px at the zoom', () => {
    expect(PICK_IN).toBe(6);
    expect(TOUCH_PICK_PX).toBe(22);
    expect(pickToleranceIn('mouse', 2)).toBe(6);
    expect(pickToleranceIn('pen', 2)).toBe(6);
    expect(pickToleranceIn('touch', 2)).toBe(11);
    expect(pickToleranceIn('touch', 10)).toBe(6);
    expect(pickToleranceIn('touch', 4)).toBe(6);
    // No screen size known: 6 in, as a mouse.
    expect(pickToleranceIn('touch', null)).toBe(6);
  });

  it('AC-EZD-2229-2: within the touch tolerance the nearest device is picked; outside it none', () => {
    const near = device('near', 108, 16);
    const far = device('far', 90, 16);
    // A press at x 100: near is 8 in off, far 10 in off; both beyond a mouse's 6 in.
    expect(pickFaceDevice([far, near], { x: 100, y: 16 })).toBeNull();
    expect(pickFaceDevice([far, near], { x: 100, y: 16 }, pickToleranceIn('touch', 2))).toBe(near);
    expect(pickFaceDevice([far, near], { x: 100, y: 28 }, pickToleranceIn('touch', 2))).toBeNull();
  });

  it('AC-EZD-2229-2: the drag press selects with the tolerance it is given, and 6 in when given none', () => {
    const picked: string[][] = [];
    let cleared = 0;
    const drag = createDeviceDrag({
      store: {
        getState: () => ({ objects: new Map() }) as never,
        applyEdit: () => undefined as never,
      },
      selection: { select: (ids) => picked.push([...ids]), clear: () => (cleared += 1) },
    });
    const face = { frame: { origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 } }, insideLength: 160, height: 96 } as never;
    const devices = [device('a', 110, 40)];
    const screen = { x: 0, y: 0 };
    expect(drag.press(face, devices, { x: 100, y: 40 }, screen, false)).toBeNull();
    expect(cleared).toBe(1);
    expect(drag.press(face, devices, { x: 100, y: 40 }, screen, false, pickToleranceIn('touch', 2))).toBe('a');
    expect(picked.at(-1)).toEqual(['a']);
  });
});
