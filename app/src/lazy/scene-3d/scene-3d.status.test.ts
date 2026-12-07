// EZD-1008 (S07 Layout "Status bar adds Camera, Target, Option, Ridge, frame rate"; board S07ThreeD status bar "Target
// Family room center", "Ridge 14'-0" · plate 9'-0"", "60 fps"; vault/build/assumptions/EZD-1008.md Settled "Status
// bar"): the room under the orbit target, its ridge and plate for a sloped or vaulted ceiling, and the frame rate over
// the last second of movement. Expected values are worked by hand: a 120" x 96" room from the origin; a vaulted
// ceiling with its ridge at 168" (14' 0") over 108" (9' 0") walls, as on the board; frames drawn at 60 a second.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { createFpsMeter, targetRoom } from './status-3d';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const UPPER = '10000000-0000-4000-8000-000000000002';
const ROOM = '40000000-0000-4000-8000-000000000001';
const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 96 },
  { x: 0, y: 96 },
];

type Obj = { type: string; schemaVersion: number; data: Record<string, unknown> };
const v = (type: string, data: unknown): Obj => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function model(ceiling: 'flat' | 'single_slope' | 'vaulted' | 'tray', ridge: number | null, level = FLOOR) {
  const objects = new Map<string, Obj>();
  objects.set(FLOOR, v('floor', { name: 'Floor 1', order: 1 }));
  objects.set(UPPER, v('floor', { name: 'Floor 2', order: 2 }));
  RING.forEach((start, i) => {
    const made = createWallData({
      start,
      end: RING[(i + 1) % 4]!,
      level,
      thicknessSide: 'right',
    });
    if (!made.ok) throw new Error('wall');
    // 9' 0" walls (108"), the board's plate.
    const data = { ...made.data, attributes: { ...made.data.attributes, height: 108 } };
    objects.set(`20000000-0000-4000-8000-00000000000${i}`, v('wall', data));
  });
  const attributes = {
    ...newRoomAttributes('Family room'),
    ceilingType: ceiling,
    ceiling:
      ridge === null
        ? null
        : {
            heightsBy: 'pitch',
            wallHeights: [],
            pointHeights: [],
            pitch: 6,
            ridge: { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: ridge },
          },
  };
  objects.set(
    ROOM,
    v('room', {
      geometry: { boundary: RING },
      status: 'existing',
      level,
      attributes,
      closureOverride: null,
    }),
  );
  return objects as never;
}

describe('EZD-1008 3D status bar: Target and Ridge', () => {
  it('names the room holding the orbit target', () => {
    expect(targetRoom(model('flat', null), FLOOR, { x: 60, y: 48 })?.name).toBe('Family room');
  });

  it('outside every room there is no target room ("Outside rooms")', () => {
    expect(targetRoom(model('flat', null), FLOOR, { x: 200, y: 48 })).toBeNull();
  });

  it('reads only the open floor', () => {
    expect(targetRoom(model('flat', null, UPPER), FLOOR, { x: 60, y: 48 })).toBeNull();
    expect(targetRoom(model('flat', null, UPPER), UPPER, { x: 60, y: 48 })?.name).toBe('Family room');
  });

  it('a vaulted ceiling gives ridge 168" (14\' 0") and plate 108" (9\' 0"), as on the board', () => {
    expect(targetRoom(model('vaulted', 168), FLOOR, { x: 60, y: 48 })?.slope).toEqual({
      ridge: 168,
      plate: 108,
    });
  });

  it('a single slope gives its high edge as the ridge', () => {
    expect(targetRoom(model('single_slope', 128), FLOOR, { x: 60, y: 48 })?.slope).toEqual({
      ridge: 128,
      plate: 108,
    });
  });

  it('a flat or tray ceiling has no ridge (the item is hidden)', () => {
    expect(targetRoom(model('flat', null), FLOOR, { x: 60, y: 48 })?.slope).toBeNull();
    expect(targetRoom(model('tray', null), FLOOR, { x: 60, y: 48 })?.slope).toBeNull();
  });
});

describe('EZD-1008 3D status bar: frame rate over the last second of movement', () => {
  it('reads 60 fps while 60 frames a second are drawn during movement', () => {
    const m = createFpsMeter();
    let last: number | null = null;
    // A move with each frame, 1000/60 ms apart, for two seconds.
    for (let f = 0; f <= 120; f++) last = m.move((f * 1000) / 60, f);
    expect(last).toBe(60);
  });

  it('reads 30 fps when only 30 frames a second are drawn', () => {
    const m = createFpsMeter();
    let last: number | null = null;
    for (let f = 0; f <= 60; f++) last = m.move((f * 1000) / 30, f);
    expect(last).toBe(30);
  });

  it('gives no rate for a first move, nor before a quarter second of movement', () => {
    const m = createFpsMeter();
    expect(m.move(0, 0)).toBeNull();
    expect(m.move(200, 12)).toBeNull();
    expect(m.move(250, 15)).toBe(60);
  });

  it('reads only the last second: a slow start does not lower a later steady rate', () => {
    const m = createFpsMeter();
    // 10 frames a second for one second, then 60 a second for one second.
    let f = 0;
    for (let t = 0; t <= 1000; t += 100) m.move(t, f++);
    let last: number | null = null;
    for (let i = 1; i <= 60; i++) last = m.move(1000 + (i * 1000) / 60, f + i - 1);
    expect(last).toBe(60);
  });

  it('after a pause of more than a second, the next movement starts a new reading', () => {
    const m = createFpsMeter();
    m.move(0, 0);
    m.move(500, 30);
    expect(m.move(3000, 31)).toBeNull();
  });
});
