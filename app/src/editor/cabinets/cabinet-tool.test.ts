// EZD-3057 (AC-EZD-3057-1, -2, -3): one click of the Plan's Cabinet tool. Expected values from the acceptance
// criteria: B24 (24" wide, 24" deep) clicked 10" off the inside face of an empty 120" north wall at 60" lands at offset
// 48 (60 minus half of 24), group base; EZD-3020's nearest free side and refusal; W3030 (30" wide, 12" deep, wall
// group) over a base cabinet is placed (upper zone); a click farther from every face than the depth adds nothing.
import { describe, expect, it } from 'vitest';
import {
  createWallData,
  modelLayerOf,
  parseStoredObject,
  CURRENT_SCHEMA_VERSION,
  type ModelObject,
  type StoredObject,
  type WallObject,
} from '@ezdraft/geometry';
import { cabinetFromCatalog } from '@ezdraft/geometry/cabinets';
import { cabinetToolClick, cabinetToolWallAt, type CabinetChoice } from './cabinet-tool';

const F1 = '11111111-1111-4111-8111-111111111111';
const WALL = '22222222-2222-4222-8222-222222222222';
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

// The north wall of a room below it: drawn east to west at y = 96 with its thickness to the right (north), so its
// stored line is the inside face and the room is to the south (geometry walls/frame.ts wallInsideSide).
function northWall(): WallObject {
  const r = createWallData({ start: { x: 120, y: 96 }, end: { x: 0, y: 96 }, level: F1, thicknessSide: 'right' });
  if (!r.ok) throw new Error(r.reason);
  return { id: WALL, type: 'wall', data: r.data } as WallObject;
}

function choice(model: string, subcategory: string, w: number, d: number, h: number, group: string, counter: boolean) {
  const attributes = cabinetFromCatalog({
    id: uid(900),
    model,
    subcategory,
    width: w,
    depth: d,
    height: h,
    installSpecs: { group, counter },
  });
  if (attributes === null) throw new Error(model);
  return { id: uid(900), code: model, name: model, attributes } satisfies CabinetChoice;
}
const B24 = choice('B24', 'base', 24, 24, 34.5, 'base', true);
const W3030 = choice('W3030', 'wall', 30, 12, 30, 'wall', false);

// A point `along` inches from the wall's start (x = 120) and `off` inches into the room from its inside face.
const at = (along: number, off: number) => ({ x: 120 - along, y: 96 - off });

let seq = 0;
const newId = () => uid(++seq);

function click(objects: readonly ModelObject[], c: CabinetChoice, along: number, off: number) {
  return cabinetToolClick({ objects, at: at(along, off), choice: c, level: F1, status: 'new', newId });
}

// The objects after a placed click, as model objects.
function withPlaced(objects: readonly ModelObject[], r: ReturnType<typeof click>): ModelObject[] {
  if (r.kind !== 'placed') throw new Error(r.kind);
  const added = r.changes.map((ch) => {
    const v = ch.value!;
    const p = parseStoredObject({ id: ch.id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!p.ok) throw new Error('parse');
    return p.object;
  });
  return [...objects, ...added];
}

describe('EZD-3057 Cabinet tool click', () => {
  it('AC-EZD-3057-1: B24 10" off the face at 60" is one box hosted on the wall at offset 48, group base', () => {
    const wall = northWall();
    const r = click([wall], B24, 60, 10);
    expect(r.kind).toBe('placed');
    if (r.kind !== 'placed') return;
    expect(r.changes).toHaveLength(1);
    const v = r.changes[0]!.value!;
    expect(v.type).toBe('cabinet_box');
    expect(v.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const data = v.data as {
      geometry: { host: unknown; offset: number };
      level: string;
      status: string;
      attributes: { code: string; group: string; width: number; depth: number };
    };
    expect(data.geometry).toEqual({ host: { kind: 'wall', wallId: WALL, side: 'left' }, offset: 48 });
    expect(data.attributes).toMatchObject({ code: 'B24', group: 'base', width: 24, depth: 24 });
    expect(data.level).toBe(F1);
    expect(data.status).toBe('new');
    // It parses as a stored cabinet box and shows under the Base cabinets layer.
    const objects = withPlaced([wall], r);
    const box = objects[1]!;
    const stored = (o: ModelObject): StoredObject => ({
      id: o.id,
      type: o.type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data: o.data,
    });
    expect(modelLayerOf(stored(box), objects.map(stored))).toBe('base_cabinets');
  });

  it('AC-EZD-3057-2: a click over a base cabinet lands on the nearest free side', () => {
    const wall = northWall();
    const one = withPlaced([wall], click([wall], B24, 60, 10)); // 48 to 72
    // Clicked at 66: the candidate 54 to 78 overlaps; the free side past 72 (18" away) is nearer than 24 (30" away).
    const r = click(one, B24, 66, 10);
    expect(r.kind === 'placed' && r.offset).toBe(72);
  });

  it('AC-EZD-3057-2: where no side fits it places nothing and gives EZD-3020 refusal message', () => {
    let objects: ModelObject[] = [northWall()];
    for (const along of [12, 36, 60, 84, 108]) objects = withPlaced(objects, click(objects, B24, along, 10));
    const offsets = objects
      .filter((o) => o.type === 'cabinet_box')
      .map((o) => (o.data as { geometry: { offset: number } }).geometry.offset);
    expect(offsets).toEqual([0, 24, 48, 72, 96]);
    expect(click(objects, B24, 60, 10)).toEqual({
      kind: 'refused',
      reason: 'no_room',
      message: 'office.cabinets.placement.no_room',
    });
  });

  it('AC-EZD-3057-2: W3030 over a base cabinet is placed, in the upper zone, under the Wall cabinets layer', () => {
    const wall = northWall();
    const one = withPlaced([wall], click([wall], B24, 60, 10));
    const r = click(one, W3030, 60, 10);
    expect(r.kind).toBe('placed');
    if (r.kind !== 'placed') return;
    expect(r.offset).toBe(45);
    const data = r.changes[0]!.value!.data as { attributes: { group: string } };
    expect(data.attributes.group).toBe('wall');
    const objects = withPlaced(one, r);
    const stored = objects.map((o) => ({ id: o.id, type: o.type, schema_version: CURRENT_SCHEMA_VERSION, data: o.data }));
    expect(modelLayerOf(stored[2]!, stored)).toBe('wall_cabinets');
  });

  it('AC-EZD-3057-3: a click farther from every face than the depth changes nothing', () => {
    const wall = northWall();
    // EZD-3058: a base cabinet farther off than its depth is in open floor and starts an island run instead.
    expect(click([wall], B24, 60, 25).kind).toBe('island');
    // W3030 is 12" deep: 13" off is too far for it, though near enough for a B24.
    expect(click([wall], W3030, 60, 13)).toEqual({ kind: 'not_near' });
    expect(click([wall], B24, 60, 13).kind).toBe('placed');
    // Behind the wall (outside the room, past its 4 1/2" thickness) and past its ends are not near it.
    expect(click([wall], B24, 60, -10)).toEqual({ kind: 'not_near' });
    expect(click([wall], B24, 130, 10)).toEqual({ kind: 'not_near' });
  });

  it('a click on the wall itself, between its faces, is near it', () => {
    const wall = northWall();
    expect(wall.data.attributes.thickness).toBe(4.5);
    const r = click([wall], B24, 60, -2);
    expect(r.kind === 'placed' && r.offset).toBe(48);
  });

  it('measures from the inside face, the depth itself included', () => {
    const wall = northWall();
    expect(cabinetToolWallAt([wall], at(60, 24), 24)).toMatchObject({ wallId: WALL, side: 'left', offset: 60 });
    expect(cabinetToolWallAt([wall], at(60, 24.5), 24)).toBeNull();
  });

  it('picks the nearest wall when two are near', () => {
    const north = northWall();
    // The west wall of the same room, drawn north to south at x = 0, thickness to its right (west).
    const r = createWallData({ start: { x: 0, y: 96 }, end: { x: 0, y: 0 }, level: F1, thicknessSide: 'right' });
    if (!r.ok) throw new Error(r.reason);
    const west = { id: uid(77), type: 'wall', data: r.data } as WallObject;
    // 20" off the north face and 5" off the west face: the west wall wins.
    expect(cabinetToolWallAt([north, west], { x: 5, y: 76 }, 24)?.wallId).toBe(uid(77));
  });
});
