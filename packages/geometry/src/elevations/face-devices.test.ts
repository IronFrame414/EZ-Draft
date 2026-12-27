// EZD-3046 · AC-EZD-3046-1 to -3: the devices of a wall face's elevation, at true height. Expected values come from
// the acceptance criteria, the 2.5D build spec ("Generated views > Elevations": devices at true height; "Elevation
// orientation": x = offset, or inside length - offset when the wall's direction points to the viewer's left) and the
// sample kitchen (fixtures/sample-kitchen.ts: the west wall runs south to north with the room on its right face, so the
// viewer faces west with north on their right, not mirrored; its switch at 48" and receptacle at 16" are both 79 3/4"
// from its south inside end; the room's lights are ceiling hosted).
import { describe, expect, it } from 'vitest';
import { elevationSymbol } from '../drawing/symbols';
import type { DrawingItem } from '../drawing/types';
import { sampleKitchenModel, SAMPLE_KITCHEN_INSIDE_DEPTH } from '../fixtures/sample-kitchen';
import {
  parseStoredObject,
  type DeviceHost,
  type DeviceKind,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type StoredObject,
} from '../schema';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import { faceDevices } from './face-devices';
import { elevationFaces, type ElevationFace } from './faces';
import { elevationFrameOf } from './orientation';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (x: number, y: number): Point => ({ x, y });
const kitchenStored = () => sampleKitchenModel();
const VERSION = kitchenStored().find((o) => o.type === 'device')!.schema_version;

function parsed(stored: readonly StoredObject[]): ModelObject[] {
  return stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}

function device(
  n: number,
  kind: DeviceKind,
  level: string,
  where: DeviceHost | { point: Point; host: DeviceHost },
  status: ObjectStatus = 'new',
): StoredObject {
  const geometry = 'point' in where ? { point: where.point, host: where.host } : { host: where };
  return {
    id: id(n),
    type: 'device',
    schema_version: VERSION,
    data: { geometry, status, level, attributes: { kind } },
  } as StoredObject;
}

function wallFixture(
  n: number,
  kind: 'shower_head' | 'shower_handle',
  center: Point,
  hostWallId: string,
  height?: number,
): StoredObject {
  return {
    id: id(n),
    type: 'fixture',
    schema_version: VERSION,
    data: {
      geometry: { center, axis: { x: 1, y: 0 }, hostWallId },
      status: 'new',
      level: LEVEL_1,
      attributes: { kind, width: 4, depth: 4, ...(height === undefined ? {} : { height }) },
    },
  } as StoredObject;
}

// The bounding box of a symbol's lines and circles.
function box(items: readonly DrawingItem[]) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const it of items) {
    if (it.kind === 'line') {
      xs.push(it.from.x, it.to.x);
      ys.push(it.from.y, it.to.y);
    }
    if (it.kind === 'arc') {
      xs.push(it.center.x - it.radius, it.center.x + it.radius);
      ys.push(it.center.y - it.radius, it.center.y + it.radius);
    }
  }
  return {
    cx: (Math.min(...xs) + Math.max(...xs)) / 2,
    cy: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

const levelOf = (objects: readonly ModelObject[]) => objects.find((o) => o.type === 'floor')!.id;
const westWallId = (objects: readonly ModelObject[]) =>
  objects.find(
    (o) =>
      o.type === 'wall' &&
      o.data.geometry.start.x === 0 &&
      o.data.geometry.start.y === 0 &&
      o.data.geometry.end.x === 0 &&
      o.data.geometry.end.y === D,
  )!.id;

describe('EZD-3046 devices on a wall face elevation', () => {
  it('AC-EZD-3046-1: a receptacle at offset 30, height 16 is centred at (30, 16) unmirrored and (L - 30, 16) mirrored', () => {
    // One free wall 120" long west to east: no corners, so each face's inside length is 120. Its left face (room to
    // the north) is mirrored: the viewer faces south, the wall runs to their left.
    const wall = wallObj(id(1), P(0, 0), P(120, 0));
    const host = (side: 'left' | 'right'): DeviceHost => ({
      kind: 'wall',
      wallId: wall.id,
      side,
      offset: 30,
      height: 16,
    });
    const objects = [
      wall,
      ...parsed([
        device(10, 'receptacle_duplex', LEVEL_1, host('right')),
        device(11, 'receptacle_duplex', LEVEL_1, host('left')),
      ]),
    ];
    const face = (side: 'left' | 'right') => ({
      wallId: wall.id,
      side,
      frame: elevationFrameOf(wall, side, [wall]),
    });

    const right = faceDevices(objects, face('right'));
    expect(right.map((d) => [d.objectId, d.center])).toEqual([[id(10), { x: 30, y: 16 }]]);
    expect(box(right[0]!.items)).toEqual({ cx: 30, cy: 16 });

    const left = faceDevices(objects, face('left'));
    expect(left.map((d) => [d.objectId, d.center])).toEqual([[id(11), { x: 90, y: 16 }]]);
    expect(box(left[0]!.items)).toEqual({ cx: 90, cy: 16 });
    // The duplex's elevation symbol, nothing else.
    expect(left[0]!.items).toEqual(
      elevationSymbol('receptacle', { x: 90, y: 16 }, { layer: 'new', objectId: id(11) }),
    );
  });

  it('AC-EZD-3046-2: the west wall switch at 48 and receptacle at 16 at one offset draw at the same x, no leader, no shift', () => {
    const objects = parsed(kitchenStored());
    const west = westWallId(objects);
    const faces = elevationFaces(objects, levelOf(objects));
    const face = faces.find((f) => f.wallId === west && f.side === 'right')!;
    expect(face.mirrored).toBe(false);
    const devices = faceDevices(objects, face);
    const kindOf = (oid: string) => {
      const o = objects.find((x) => x.id === oid)!;
      return o.type === 'device' ? o.data.attributes.kind : null;
    };
    expect(devices.map((d) => [kindOf(d.objectId), d.center])).toEqual([
      ['switch_single', { x: 79.75, y: 48 }],
      ['receptacle_duplex', { x: 79.75, y: 16 }],
      ['receptacle_duplex', { x: 37.75, y: 16 }],
    ]);
    // Each draws exactly its own symbol at its own point: no leader line, no shifted copy.
    const sw = devices[0]!;
    const rec = devices[1]!;
    expect(sw.items).toEqual(
      elevationSymbol('switch', { x: 79.75, y: 48 }, { layer: 'new', objectId: sw.objectId }),
    );
    expect(rec.items).toEqual(
      elevationSymbol('receptacle', { x: 79.75, y: 16 }, { layer: 'new', objectId: rec.objectId }),
    );
    expect(box(sw.items)).toEqual({ cx: 79.75, cy: 48 });
    expect(box(rec.items)).toEqual({ cx: 79.75, cy: 16 });
    expect(sw.layer).toBe('electrical');
    expect(rec.layer).toBe('electrical');
  });

  it('AC-EZD-3046-3: a sconce at 66 and an ice maker box at 12 draw their own symbols; ceiling and floor devices are on no face', () => {
    const stored = kitchenStored();
    const base = parsed(stored);
    const level = levelOf(base);
    const west = westWallId(base);
    const extra = [
      device(901, 'wall_sconce', level, {
        kind: 'wall',
        wallId: west,
        side: 'right',
        offset: 120,
        height: 66,
      }),
      device(902, 'ice_maker_box', level, {
        kind: 'wall',
        wallId: west,
        side: 'right',
        offset: 140,
        height: 12,
      }),
      device(903, 'receptacle_floor', level, { point: P(70, 80), host: { kind: 'floor' } }),
    ];
    const objects = parsed([...stored, ...extra]);
    const faces = elevationFaces(objects, level);
    const westFace = faces.find((f) => f.wallId === west && f.side === 'right')!;
    const on = faceDevices(objects, westFace);
    const sconce = on.find((d) => d.objectId === id(901))!;
    const ice = on.find((d) => d.objectId === id(902))!;
    expect(sconce.center).toEqual({ x: 120, y: 66 });
    expect(sconce.items).toEqual(
      elevationSymbol('wall_sconce', { x: 120, y: 66 }, { layer: 'new', objectId: id(901) }),
    );
    expect(sconce.layer).toBe('lighting');
    expect(ice.center).toEqual({ x: 140, y: 12 });
    expect(ice.items).toEqual(
      elevationSymbol('ice_maker_box', { x: 140, y: 12 }, { layer: 'new', objectId: id(902) }),
    );
    expect(ice.layer).toBe('plumbing');

    const ceilingIds = objects
      .filter((o) => o.type === 'device' && o.data.geometry.host?.kind === 'ceiling')
      .map((o) => o.id);
    expect(ceilingIds.length).toBeGreaterThan(0);
    const shown = faces.flatMap((f) => faceDevices(objects, f).map((d) => d.objectId));
    for (const cid of [...ceilingIds, id(903)]) expect(shown).not.toContain(cid);
  });

  it('a demo device draws in the demo style under the Demo layer; the other face and other walls show nothing of it', () => {
    const wall = wallObj(id(1), P(0, 0), P(120, 0));
    const other = wallObj(id(2), P(0, 50), P(120, 50));
    const objects = [
      wall,
      other,
      ...parsed([
        device(
          10,
          'switch_single',
          LEVEL_1,
          { kind: 'wall', wallId: wall.id, side: 'right', offset: 60, height: 48 },
          'demo',
        ),
      ]),
    ];
    const face = (
      w: typeof wall,
      side: 'left' | 'right',
    ): Pick<ElevationFace, 'wallId' | 'side' | 'frame'> => ({
      wallId: w.id,
      side,
      frame: elevationFrameOf(w, side, [wall, other]),
    });
    const [d] = faceDevices(objects, face(wall, 'right'));
    expect(d!.layer).toBe('demo');
    expect(d!.items.length).toBeGreaterThan(0);
    expect(d!.items.every((it) => it.layer === 'demo')).toBe(true);
    expect(faceDevices(objects, face(wall, 'left'))).toEqual([]);
    expect(faceDevices(objects, face(other, 'right'))).toEqual([]);
  });

  it('a shower head and handle on the wall draw at their own heights on the face they hang on', () => {
    // A free wall west to east; the fixtures hang on its north side (its left face, mirrored: x = 120 - offset).
    const wall = wallObj(id(1), P(0, 0), P(120, 0));
    const objects = [
      wall,
      ...parsed([
        wallFixture(20, 'shower_head', P(40, 2), wall.id),
        wallFixture(21, 'shower_handle', P(40, 2), wall.id, 50),
      ]),
    ];
    const face = (side: 'left' | 'right') => ({
      wallId: wall.id,
      side,
      frame: elevationFrameOf(wall, side, [wall]),
    });
    const on = faceDevices(objects, face('left'));
    // The head at its starting 80" (WALL_FIXTURE_HEIGHTS_IN), the handle at its stored 50".
    expect(on.map((d) => [d.objectId, d.center, d.layer])).toEqual([
      [id(20), { x: 80, y: 80 }, 'plumbing'],
      [id(21), { x: 80, y: 50 }, 'plumbing'],
    ]);
    expect(on[0]!.items.find((it) => it.kind === 'text')).toMatchObject({ text: 'SH' });
    expect(on[1]!.items.find((it) => it.kind === 'text')).toMatchObject({ text: 'V' });
    expect(faceDevices(objects, face('right'))).toEqual([]);
  });
});
