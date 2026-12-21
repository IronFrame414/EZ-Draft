// EZD-410 (AC-EZD-410-1 "A wall move that strands a cabinet flags it red"; S04 Validation "Hosted cabinet left off a
// wall after a wall move: red 'Not on a wall' flag"). The run is board S04's back wall run (3 + 15 + 24 + 36 + 18 + 21
// = 117" base, 15 + 30 = 45" uppers) from (0,0) along +x on a 117 1/2" wall, 4 1/2" thick to its right, so its left
// face is the wall's line (y = 0) and its right face is y = -4 1/2. Expected states are worked by hand from those
// numbers and the moves typed below.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import { createWallData } from '../walls/wall';
import { moveWall } from '../walls/move';
import {
  cabinetGroup,
  cabinetHost,
  cabinetRunBaseHeight,
  cabinetRunHostProblem,
  cabinetRunKind,
  cabinetRunOverhang,
  cabinetsOnWall,
  isCabinetRunOffWall,
  type CabinetOnWall,
} from './hosting';
import { cabinetRowMembers, objectLookup, type CabinetRun } from './run';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const OTHER_LEVEL = '44234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function wall(
  start = { x: 0, y: 0 },
  end = { x: 117.5, y: 0 },
  side: 'left' | 'right' | 'center' = 'right',
  id = WALL,
): ModelObject {
  const made = createWallData({ start, end, level: LEVEL, thicknessSide: side });
  if (!made.ok) throw new Error('wall');
  return {
    id,
    type: 'wall',
    data: { ...made.data, attributes: { ...made.data.attributes, thickness: 4.5 } },
  };
}

const box = (code: string, width: number, upper = false): ModelObject => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    status: 'new',
    level: LEVEL,
    attributes: {
      code,
      boxType: upper ? 'wall' : 'base',
      width,
      depth: upper ? 12 : 24,
      height: upper ? 30 : 34.5,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
    },
  },
});

function boardRun(
  geometry: Partial<CabinetRun['data']['geometry']> = {},
  withMembers = true,
): ModelObject[] {
  const base = withMembers
    ? [
        box('F3', 3),
        box('B15', 15),
        box('DW24', 24),
        box('SB36', 36),
        box('B18', 18),
        box('B21', 21),
      ]
    : [];
  const upper = withMembers ? [box('W1530', 15, true), box('W3030', 30, true)] : [];
  const run: CabinetRun = {
    id: nextId(),
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 }, ...geometry },
      level: LEVEL,
      attributes: {
        name: 'Back wall run',
        base: base.map((o) => o.id),
        upper: upper.map((o) => o.id),
      },
    },
  };
  return [run, ...base, ...upper];
}

const runOf = (objects: readonly ModelObject[]) =>
  objects.find((o): o is CabinetRun => o.type === 'cabinet_run')!;

// The model after moving the host wall by `delta` (walls/move.ts; hosted items stay where they stand).
function afterMove(objects: ModelObject[], delta: { x: number; y: number }): ModelObject[] {
  const r = moveWall(objects, WALL, delta);
  if (!r.ok) throw new Error(r.reason);
  const changed = new Map<string, ModelObject>(r.changed.map((w) => [w.id, w]));
  return objects.map((o) => changed.get(o.id) ?? o);
}

describe('EZD-410 cabinet run on its wall', () => {
  it('the board run stands on its wall before any move', () => {
    const model = [wall(), ...boardRun()];
    expect(cabinetRunHostProblem(runOf(model), model)).toBeNull();
    expect(isCabinetRunOffWall(runOf(model), model)).toBe(false);
  });

  it('AC-EZD-410-1 moving the wall 6" off the run strands it: Not on a wall', () => {
    const model = afterMove([wall(), ...boardRun()], { x: 0, y: 6 });
    expect(cabinetRunHostProblem(runOf(model), model)).toBe('off_wall');
    expect(isCabinetRunOffWall(runOf(model), model)).toBe(true);
  });

  it('moving the wall back to where it was clears the flag', () => {
    const moved = afterMove([wall(), ...boardRun()], { x: 0, y: 6 });
    const back = afterMove(moved, { x: 0, y: -6 });
    expect(isCabinetRunOffWall(runOf(back), back)).toBe(false);
  });

  it('a move by less than the wall thickness still strands it (1" off the face)', () => {
    const model = afterMove([wall(), ...boardRun()], { x: 0, y: -1 });
    expect(cabinetRunHostProblem(runOf(model), model)).toBe('off_wall');
  });

  it('a slide along its own line that still shares length with the run keeps it on the wall', () => {
    // Wall 24 .. 141 1/2 against the run 0 .. 117: they share 93".
    const model = afterMove([wall(), ...boardRun()], { x: 24, y: 0 });
    expect(cabinetRunHostProblem(runOf(model), model)).toBeNull();
  });

  it('a slide along its line clear of the run strands it', () => {
    // Wall 200 .. 317 1/2 against the run 0 .. 117: nothing shared.
    const model = afterMove([wall(), ...boardRun()], { x: 200, y: 0 });
    expect(cabinetRunHostProblem(runOf(model), model)).toBe('off_wall');
  });

  it('a run longer than its wall is a fit mismatch, not off the wall', () => {
    const model = [wall({ x: 0, y: 0 }, { x: 60, y: 0 }), ...boardRun()];
    expect(cabinetRunHostProblem(runOf(model), model)).toBeNull();
  });

  it('a run on the wall right face (y = -4 1/2) stands on it', () => {
    const model = [wall(), ...boardRun({ start: { x: 0, y: -4.5 } })];
    expect(cabinetRunHostProblem(runOf(model), model)).toBeNull();
  });

  it('a wall drawn the other way with its thickness to the left still hosts the run', () => {
    const model = [wall({ x: 117.5, y: 0 }, { x: 0, y: 0 }, 'left'), ...boardRun()];
    expect(cabinetRunHostProblem(runOf(model), model)).toBeNull();
  });

  it('a run across the wall rather than along it is off the wall', () => {
    const model = [wall(), ...boardRun({ axis: { x: 0, y: 1 } })];
    expect(cabinetRunHostProblem(runOf(model), model)).toBe('off_wall');
  });

  it('an empty run is on the wall when its start is on it', () => {
    const on = [wall(), ...boardRun({ start: { x: 40, y: 0 } }, false)];
    expect(cabinetRunHostProblem(runOf(on), on)).toBeNull();
    const off = [wall(), ...boardRun({ start: { x: 130, y: 0 } }, false)];
    expect(cabinetRunHostProblem(runOf(off), off)).toBe('off_wall');
  });

  it('a deleted host wall and a host on another floor are flagged', () => {
    const gone = boardRun();
    expect(cabinetRunHostProblem(runOf(gone), gone)).toBe('host_not_found');
    const w = wall();
    const elsewhere = [
      { ...w, data: { ...w.data, level: OTHER_LEVEL } } as ModelObject,
      ...boardRun(),
    ];
    expect(cabinetRunHostProblem(runOf(elsewhere), elsewhere)).toBe('host_not_found');
  });

  it('a freestanding run with no host (an island) is not flagged', () => {
    const none = [wall(), ...boardRun({ hostWallId: null })];
    expect(cabinetRunHostProblem(runOf(none), none)).toBeNull();
    expect(isCabinetRunOffWall(runOf(none), none)).toBe(false);
  });
});

// EZD-3006 (2.5D build spec "Model data > Cabinet"; AC-EZD-3006-2 to -4). The sample kitchen's north wall runs west
// to east with the room on its right face; its floor cabinets are B18, RNG30, B18, DW24, SB36, B18 (18, 30, 18, 24,
// 36, 18 wide) from its start, its wall cabinets W1830, W1830, W2430, W1830 at the prototype's 0, 48, 66 and 126.
// The east wall runs south to north with the room on its left face; REF36 stands 24 3/4" and T2484 127 3/4" from its
// north end on a 169 1/2" wall, so their near edges are 169.5 - 24.75 - 36 = 108.75 and 169.5 - 127.75 - 24 = 17.75
// from its start.
describe('EZD-3006 cabinets hosted on a wall at an offset', () => {
  const kitchen = (): ModelObject[] =>
    sampleKitchenModel().map((o) => {
      const r = parseStoredObject(o);
      if (!r.ok) throw new Error(`${o.id} ${o.type}`);
      return r.object;
    });
  const wallAt = (objects: ModelObject[], side: 'north' | 'east') => {
    const w = objects.find(
      (o) =>
        o.type === 'wall' &&
        (side === 'north'
          ? o.data.geometry.start.y === 169.5 && o.data.geometry.end.y === 169.5
          : o.data.geometry.start.x === 145.5 && o.data.geometry.end.x === 145.5),
    );
    if (w === undefined) throw new Error(side);
    return w.id;
  };
  const code = (c: CabinetOnWall) =>
    c.cabinet.type === 'cabinet_box' ? c.cabinet.data.attributes.code : c.cabinet.type;
  const rows = (on: CabinetOnWall[], floor: boolean) =>
    on
      .filter((c) => (c.group === 'wall') !== floor)
      .map((c) => ({ code: code(c), offset: c.offset, group: c.group }));

  it('AC-EZD-3006-2: the north wall has six floor cabinets at 0, 18, 48, 66, 90, 126 and four wall cabinets', () => {
    const objects = kitchen();
    const on = cabinetsOnWall(objects, wallAt(objects, 'north'), 'right');
    expect(on).toHaveLength(10);
    const offsets = on.map((c) => c.offset);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(rows(on, true)).toEqual([
      { code: 'B18', offset: 0, group: 'base' },
      { code: 'RNG30', offset: 18, group: 'appliance' },
      { code: 'B18', offset: 48, group: 'base' },
      { code: 'DW24', offset: 66, group: 'appliance' },
      { code: 'SB36', offset: 90, group: 'base' },
      { code: 'B18', offset: 126, group: 'base' },
    ]);
    expect(rows(on, false)).toEqual([
      { code: 'W1830', offset: 0, group: 'wall' },
      { code: 'W1830', offset: 48, group: 'wall' },
      { code: 'W2430', offset: 66, group: 'wall' },
      { code: 'W1830', offset: 126, group: 'wall' },
    ]);
    // The other face of the north wall carries nothing.
    expect(cabinetsOnWall(objects, wallAt(objects, 'north'), 'left')).toEqual([]);
  });

  it('the east wall carries T2484 at 17.75 and REF36 with W3615 over it at 108.75, on its left face', () => {
    const objects = kitchen();
    const on = cabinetsOnWall(objects, wallAt(objects, 'east'), 'left');
    expect(on.map((c) => ({ code: code(c), offset: c.offset, group: c.group }))).toEqual([
      { code: 'T2484', offset: 17.75, group: 'tall' },
      { code: 'REF36', offset: 108.75, group: 'appliance' },
      { code: 'W3615', offset: 108.75, group: 'wall' },
    ]);
    for (const c of on) {
      expect(cabinetHost(c.cabinet)).toEqual({
        kind: 'wall',
        wallId: wallAt(objects, 'east'),
        side: 'left',
      });
    }
  });

  it('AC-EZD-3006-4: counter-bearing cabinets on the north wall total 114" (144 - 30); RNG30 has counter false', () => {
    const objects = kitchen();
    const on = cabinetsOnWall(objects, wallAt(objects, 'north'), 'right');
    const boxes = on.flatMap((c) => (c.cabinet.type === 'cabinet_box' ? [c.cabinet] : []));
    const counter = boxes.filter((b) => b.data.attributes.counter === true);
    expect(counter.reduce((sum, b) => sum + b.data.attributes.width, 0)).toBe(114);
    expect(counter.map((b) => b.data.attributes.code)).toEqual([
      'B18',
      'B18',
      'DW24',
      'SB36',
      'B18',
    ]);
    const rng = boxes.find((b) => b.data.attributes.code === 'RNG30');
    expect(rng?.data.attributes.counter).toBe(false);
    for (const b of boxes.filter((x) => x.data.attributes.group === 'wall'))
      expect(b.data.attributes.counter).toBe(false);
    const east = cabinetsOnWall(objects, wallAt(objects, 'east'), 'left');
    for (const c of east)
      expect(c.cabinet.type === 'cabinet_box' && c.cabinet.data.attributes.counter).toBe(false);
  });

  it('AC-EZD-3006-3: a cabinet with no geometry has no host, is on no wall and still stands in its run', () => {
    const model = [wall(), ...boardRun()];
    const run = runOf(model);
    const members = cabinetRowMembers(run, 'base', objectLookup(model));
    expect(
      members.map((m) => (m.type === 'cabinet_box' ? m.data.attributes.code : m.type)),
    ).toEqual(['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21']);
    for (const m of members) expect(cabinetHost(m)).toBeNull();
    expect(cabinetsOnWall(model, WALL, 'left')).toEqual([]);
    expect(cabinetsOnWall(model, WALL, 'right')).toEqual([]);
  });

  it('an absent group reads base in the base row and wall in the upper row', () => {
    const model = [wall(), ...boardRun()];
    const run = runOf(model);
    const lookup = objectLookup(model);
    for (const m of cabinetRowMembers(run, 'base', lookup))
      expect(cabinetGroup(m, 'base')).toBe('base');
    for (const m of cabinetRowMembers(run, 'upper', lookup))
      expect(cabinetGroup(m, 'upper')).toBe('wall');
    const tall = { ...box('T2484', 24), data: { ...box('T2484', 24).data } } as ModelObject;
    if (tall.type !== 'cabinet_box') throw new Error('box');
    tall.data.attributes = { ...tall.data.attributes, group: 'tall' };
    expect(cabinetGroup(tall, 'base')).toBe('tall');
    expect(cabinetGroup(tall, 'upper')).toBe('tall');
  });
});

// EZD-3007 (2.5D build spec "Model data > Island or peninsula run"; AC-EZD-3007-2, AC-EZD-3007-3): a run's kind, base
// height and overhang with their defaults (island_base_height seeded 34 1/2", EZD-3003), and the sample kitchen's
// island hosted on its run.
describe('EZD-3007 island and peninsula run readers', () => {
  const island = (attributes: Partial<CabinetRun['data']['attributes']> = {}): CabinetRun => {
    const run = runOf(boardRun({ hostWallId: null }));
    return { ...run, data: { ...run.data, attributes: { ...run.data.attributes, ...attributes } } };
  };

  it('AC-EZD-3007-2: a run with no kind and no host wall reads as an island, 34 1/2" high, no overhang', () => {
    const run = island();
    expect(run.data.attributes.kind).toBeUndefined();
    expect(cabinetRunKind(run)).toBe('island');
    expect(cabinetRunBaseHeight(run)).toBe(34.5);
    expect(cabinetRunOverhang(run)).toEqual({ front: 0, back: 0, left: 0, right: 0 });
  });

  it("AC-EZD-3007-2: with the project's island_base_height at 36 it reads 36", () => {
    expect(cabinetRunBaseHeight(island(), 36)).toBe(36);
    // The run's own base height wins over the project's.
    expect(cabinetRunBaseHeight(island({ baseHeight: 30 }), 36)).toBe(30);
  });

  it('a run with no kind on a wall reads as a wall run; an own kind and overhang are read as stored', () => {
    expect(cabinetRunKind(runOf(boardRun()))).toBe('wall');
    const p = island({ kind: 'peninsula', overhang: { front: 12, back: 0, left: 0, right: 0 } });
    expect(cabinetRunKind(p)).toBe('peninsula');
    expect(cabinetRunOverhang(p)).toEqual({ front: 12, back: 0, left: 0, right: 0 });
  });

  it("AC-EZD-3007-3: the sample kitchen's island has B24, DB24 and B24 hosted on one island run", () => {
    const objects = sampleKitchenModel().map((o) => {
      const r = parseStoredObject(o);
      if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
      return r.object;
    });
    const islands = objects.filter(
      (o): o is CabinetRun => o.type === 'cabinet_run' && cabinetRunKind(o) === 'island',
    );
    expect(islands).toHaveLength(1);
    const run = islands[0]!;
    expect(run.data.attributes.kind).toBe('island');
    expect(run.data.geometry.hostWallId).toBeNull();
    const lookup = objectLookup(objects);
    const members = run.data.attributes.base.map((id) => lookup(id)!);
    expect(
      members.map((m) => (m.type === 'cabinet_box' ? m.data.attributes.code : m.type)),
    ).toEqual(['B24', 'DB24', 'B24']);
    // Prototype centres (49 3/4", 73 3/4", 97 3/4") east and 75 3/4" south of the north wall: y = 169 1/2 - 75 3/4.
    const geometry = members.map((m) => (m.type === 'cabinet_box' ? m.data.geometry : undefined));
    expect(geometry).toEqual([
      {
        host: { kind: 'run', runId: run.id },
        offset: 0,
        position: { x: 49.75, y: 93.75 },
        rotation: 0,
      },
      {
        host: { kind: 'run', runId: run.id },
        offset: 24,
        position: { x: 73.75, y: 93.75 },
        rotation: 0,
      },
      {
        host: { kind: 'run', runId: run.id },
        offset: 48,
        position: { x: 97.75, y: 93.75 },
        rotation: 0,
      },
    ]);
    for (const m of members)
      expect(cabinetHost(m as never)).toEqual({ kind: 'run', runId: run.id });
    // No box hosted on the island run stands on any wall.
    const runHosted = objects.filter(
      (o) =>
        'geometry' in o.data &&
        (o.data.geometry as { host?: { kind: string } } | undefined)?.host?.kind === 'run',
    );
    expect(runHosted.map((o) => o.id)).toEqual(run.data.attributes.base);
  });
});
