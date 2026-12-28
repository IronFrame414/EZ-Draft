// EZD-3058 (2.5D build spec "Input and editing > Placement behavior": "Base cabinets clicked in open floor start or
// join an island run"; "Model data > Island or peninsula run"; AC-EZD-3058-1 to -3). Expected values from the
// acceptance criteria and the ticket record: open floor is farther than the cabinet's depth from every wall's inside
// face; B24 (24" x 24") there starts an island run at rotation 0 with baseHeight 34 1/2", its box centred on the click;
// a second B24 5" past the run's east end joins it flush (48" long), 9" past starts a second run (the 8" placement
// snap); W3030 and T2484 in open floor change nothing.
import { describe, expect, it } from 'vitest';
import {
  createWallData,
  parseStoredObject,
  type ModelObject,
  type WallObject,
} from '@ezdraft/geometry';
import { cabinetFromCatalog } from '@ezdraft/geometry/cabinets';
import { cabinetPlanFootprint } from '@ezdraft/geometry/drawing';
import { cabinetToolClick, type CabinetChoice } from './cabinet-tool';

const F1 = '11111111-1111-4111-8111-111111111111';
const WALL = '22222222-2222-4222-8222-222222222222';
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

// The north wall of a room below it, at y = 240 from x 240 to 0, its stored line the inside face.
function northWall(): WallObject {
  const r = createWallData({
    start: { x: 240, y: 240 },
    end: { x: 0, y: 240 },
    level: F1,
    thicknessSide: 'right',
  });
  if (!r.ok) throw new Error(r.reason);
  return { id: WALL, type: 'wall', data: r.data } as WallObject;
}

function choice(
  model: string,
  subcategory: string,
  w: number,
  d: number,
  h: number,
  group: string,
  counter: boolean,
) {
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
const T2484 = choice('T2484', 'tall', 24, 24, 84, 'tall', false);

let seq = 0;
const newId = () => uid(++seq);

const click = (
  objects: readonly ModelObject[],
  c: CabinetChoice,
  x: number,
  y: number,
  islandBaseHeight?: number,
) =>
  cabinetToolClick({
    objects,
    at: { x, y },
    choice: c,
    level: F1,
    status: 'new',
    newId,
    ...(islandBaseHeight === undefined ? {} : { islandBaseHeight }),
  });

// The objects after a click's changes, each parsed as a stored object (so a bad shape fails here).
function apply(objects: readonly ModelObject[], r: ReturnType<typeof click>): ModelObject[] {
  if (r.kind !== 'island' && r.kind !== 'placed') throw new Error(r.kind);
  const next = new Map(objects.map((o) => [o.id, o]));
  for (const ch of r.changes) {
    const v = ch.value!;
    const p = parseStoredObject({
      id: ch.id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!p.ok) throw new Error(`parse ${v.type}`);
    next.set(ch.id, p.object);
  }
  return [...next.values()];
}

const runs = (objects: readonly ModelObject[]) => objects.filter((o) => o.type === 'cabinet_run');
const boxes = (objects: readonly ModelObject[]) => objects.filter((o) => o.type === 'cabinet_box');
type RunData = {
  geometry: {
    hostWallId: string | null;
    start: { x: number; y: number };
    axis: { x: number; y: number };
  };
  attributes: { kind?: string; baseHeight?: number; base: string[]; upper: string[] };
};
type BoxData = {
  geometry: {
    host: { kind: string; runId?: string };
    offset: number;
    position?: { x: number; y: number };
    rotation?: number;
  };
};

// The x span of a box's plan footprint.
function xSpan(objects: readonly ModelObject[], o: ModelObject): [number, number] {
  const f = cabinetPlanFootprint(o as never, objects)!;
  const xs = f.map((p) => p.x);
  return [Math.min(...xs), Math.max(...xs)];
}

describe('EZD-3058 island runs from the Cabinet tool', () => {
  it('AC-EZD-3058-1: B24 in open floor is one island run, baseHeight 34 1/2", one box centred on the click', () => {
    const wall = northWall();
    // 120" south of the north wall's inside face: farther than B24's 24" depth.
    const r = click([wall], B24, 100, 120);
    expect(r.kind).toBe('island');
    if (r.kind !== 'island') return;
    expect(r.joined).toBe(false);
    const objects = apply([wall], r);
    expect(runs(objects)).toHaveLength(1);
    expect(boxes(objects)).toHaveLength(1);
    const run = runs(objects)[0]!;
    const box = boxes(objects)[0]!;
    const rd = run.data as RunData;
    expect(rd.geometry.hostWallId).toBeNull();
    expect(rd.geometry.axis).toEqual({ x: 1, y: 0 });
    expect(rd.attributes).toMatchObject({
      kind: 'island',
      baseHeight: 34.5,
      base: [box.id],
      upper: [],
    });
    expect((box.data as BoxData).geometry).toEqual({
      host: { kind: 'run', runId: run.id },
      offset: 0,
      position: { x: 100, y: 120 },
      rotation: 0,
    });
    // The box's footprint centre is the click: 88 to 112 by 108 to 132.
    const f = cabinetPlanFootprint(box as never, objects)!;
    const cx = f.reduce((s, p) => s + p.x, 0) / 4;
    const cy = f.reduce((s, p) => s + p.y, 0) / 4;
    expect({ cx, cy }).toEqual({ cx: 100, cy: 120 });
  });

  it('AC-EZD-3058-1: the run stores the project island base height passed in', () => {
    const wall = northWall();
    const objects = apply([wall], click([wall], B24, 100, 120, 36));
    expect((runs(objects)[0]!.data as RunData).attributes.baseHeight).toBe(36);
  });

  it('AC-EZD-3058-2: a second B24 5" past the east end joins the run flush, 48" long', () => {
    const wall = northWall();
    const one = apply([wall], click([wall], B24, 100, 120)); // 88 to 112
    const r = click(one, B24, 117, 120);
    expect(r.kind === 'island' && r.joined).toBe(true);
    const two = apply(one, r);
    expect(runs(two)).toHaveLength(1);
    const run = runs(two)[0]!;
    const [first, second] = boxes(two);
    expect((run.data as RunData).attributes.base).toEqual([first!.id, second!.id]);
    expect((second!.data as BoxData).geometry).toMatchObject({
      host: { runId: run.id },
      offset: 24,
      rotation: 0,
    });
    expect(xSpan(two, first!)).toEqual([88, 112]);
    expect(xSpan(two, second!)).toEqual([112, 136]);
  });

  it('AC-EZD-3058-2: the same click 9" past the end starts a second run', () => {
    const wall = northWall();
    const one = apply([wall], click([wall], B24, 100, 120));
    const r = click(one, B24, 121, 120);
    expect(r.kind === 'island' && r.joined).toBe(false);
    const two = apply(one, r);
    expect(runs(two)).toHaveLength(2);
    expect(boxes(two)).toHaveLength(2);
  });

  it('a B24 within 8" of the west end joins there: the run starts 24" earlier, the first box keeps its place', () => {
    const wall = northWall();
    const one = apply([wall], click([wall], B24, 100, 120)); // 88 to 112
    const r = click(one, B24, 83, 120);
    expect(r.kind === 'island' && r.joined).toBe(true);
    const two = apply(one, r);
    expect(runs(two)).toHaveLength(1);
    const run = runs(two)[0]!;
    const [first, added] = boxes(two);
    expect((run.data as RunData).geometry.start).toEqual({ x: 64, y: 108 });
    expect((run.data as RunData).attributes.base).toEqual([added!.id, first!.id]);
    expect((added!.data as BoxData).geometry.offset).toBe(0);
    expect((first!.data as BoxData).geometry.offset).toBe(24);
    expect(xSpan(two, added!)).toEqual([64, 88]);
    expect(xSpan(two, first!)).toEqual([88, 112]);
  });

  it('a join at the west end shifts an upper-row member on the run too, so it keeps its place', () => {
    const wall = northWall();
    const one = apply([wall], click([wall], B24, 100, 120)); // run start (88, 108)
    const run = runs(one)[0]!;
    const rd = run.data as RunData;
    // A wall cabinet listed in the run's upper row at offset 0, placed by the run's start and its offset.
    const upperBox = boxes(one)[0]!;
    const upperId = uid(800);
    const upper = {
      ...upperBox,
      id: upperId,
      data: {
        ...(upperBox.data as object),
        geometry: { host: { kind: 'run', runId: run.id }, offset: 0 },
      },
    } as ModelObject;
    const withUpper = one.map((o) =>
      o.id === run.id
        ? ({
            ...o,
            data: { ...rd, attributes: { ...rd.attributes, upper: [upperId] } },
          } as ModelObject)
        : o,
    );
    withUpper.push(upper);
    const r = click(withUpper, B24, 83, 120);
    expect(r.kind === 'island' && r.joined).toBe(true);
    const two = apply(withUpper, r);
    const moved = two.find((o) => o.id === upperId)!;
    expect((moved.data as BoxData).geometry.offset).toBe(24);
    expect(xSpan(two, moved)).toEqual([88, 112]);
  });

  it('a cabinet joining a turned run takes its rotation', () => {
    const wall = northWall();
    const one = apply([wall], click([wall], B24, 100, 120));
    // Turn the run to run along +y (90 degrees), its box with it.
    const turned = one.map((o) => {
      if (o.type === 'cabinet_run') {
        const d = o.data as RunData;
        return {
          ...o,
          data: {
            ...d,
            geometry: { ...d.geometry, start: { x: 112, y: 108 }, axis: { x: 0, y: 1 } },
          },
        };
      }
      if (o.type === 'cabinet_box') {
        const d = o.data as BoxData;
        return { ...o, data: { ...d, geometry: { ...d.geometry, rotation: 90 } } };
      }
      return o;
    }) as ModelObject[];
    // The run's far end is at y = 132; click 5" past it.
    const r = click(turned, B24, 100, 137);
    expect(r.kind === 'island' && r.joined).toBe(true);
    const two = apply(turned, r);
    const added = boxes(two)[1]!;
    expect((added.data as BoxData).geometry).toMatchObject({
      offset: 24,
      rotation: 90,
      position: { x: 100, y: 144 },
    });
  });

  it('AC-EZD-3058-3: W3030 or T2484 in open floor changes nothing', () => {
    const wall = northWall();
    expect(click([wall], W3030, 100, 120)).toEqual({ kind: 'not_near' });
    expect(click([wall], T2484, 100, 120)).toEqual({ kind: 'not_near' });
    // Nor next to an island run's end.
    const one = apply([wall], click([wall], B24, 100, 120));
    expect(click(one, W3030, 117, 120)).toEqual({ kind: 'not_near' });
    expect(click(one, T2484, 117, 120)).toEqual({ kind: 'not_near' });
  });

  it('a base cabinet off every wall but within its depth of a face (past the wall end, behind it) places nothing', () => {
    const wall = northWall();
    // 10" past the wall's west end, 10" below its face: 14" from the face segment, under 24.
    expect(click([wall], B24, -10, 230)).toEqual({ kind: 'not_near' });
    // 10" behind the inside face.
    expect(click([wall], B24, 100, 250)).toEqual({ kind: 'not_near' });
  });
});
