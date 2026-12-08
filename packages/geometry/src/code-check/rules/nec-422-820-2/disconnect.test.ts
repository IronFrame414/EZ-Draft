// EZD-669 Disconnect code rules switched on (Q-0791), AC-EZD-669-1..3 for the geometry rules. Expected values come from
// the catalog (vault/spec/code-rules.json NE4-067 check and note: within sight is visible and not more than 50 ft, a
// working space 30 in. wide by 36 in. deep; NE2-022: clear to 6 ft 6 in.; NE4-037 and NE4-048 needs "Disconnect
// method") and the Settled rows of vault/build/assumptions/EZD-669.md (600 in. passes and 600 1/16 in. warns; a base
// cabinet 35 in. in front warns and 36 in. passes; a soffit at 77 in. warns), never from running the code. Distances
// are worked by hand. Model inches, y up. A unit of width w and depth d centered at (cx, cy) with axis (1, 0) covers
// x cx ± w/2 and y cy ± d/2.
import { describe, expect, it } from 'vitest';
import { F1, F2, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import { necRules422820Part1 } from '../nec-422-820-1';
import { NOT_CHECKED_IDS, necRules422820Part2 } from './index';

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

function unit(
  type: 'hvac' | 'fixture',
  id: string,
  kind: string,
  center: Point,
  size: number,
  o: { status?: Status; level?: string; code?: Record<string, unknown> } = {},
): ModelObject {
  return {
    id,
    type,
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: o.level ?? F1,
      attributes: { kind, width: size, depth: size },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
const CO = uid(801);
const AH = uid(800);
const WH = uid(802);
// A 30 x 30 condenser outdoors: x -15 to 15, y -15 to 15.
const condenser = (o: { status?: Status; level?: string } = {}) => unit('hvac', CO, 'condenser', at(0, 0), 30, o);

const DS = uid(900);
function disconnect(
  point: Point,
  serves: string | null,
  o: { status?: Status; level?: string; id?: string } = {},
): ModelObject {
  return {
    id: o.id ?? DS,
    type: 'device',
    data: {
      geometry: { point },
      status: o.status ?? 'new',
      level: o.level ?? F1,
      attributes: { kind: 'disconnect', servesObjectId: serves, lockable: true },
    },
  } as ModelObject;
}

function wall(id: string, a: Point, b: Point, side: 'left' | 'right' = 'right', height = 96): ModelObject {
  const w = wallObj(id, a, b, side);
  (w.data.attributes as { height: number }).height = height;
  return w as ModelObject;
}
function opening(id: string, kind: 'door' | 'window', wallId: string, center: Point, width: number): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: wallId, axis: null },
      status: 'existing',
      level: F1,
      attributes: { kind, width, height: kind === 'door' ? 80 : 36, swing: null, hand: null },
    },
  } as ModelObject;
}
function room(id: string, boundary: Point[]): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType: 'living', floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
    },
  } as ModelObject;
}
// A 120 x 120 room x 0 to 120, y 0 to 120, walled all round with 96 in. walls, each wall's thickness outside the room.
const W_BOTTOM = uid(1);
const walledRoom = (): ModelObject[] => [
  room(uid(100), rect(0, 0, 120, 120)),
  wall(W_BOTTOM, at(0, 0), at(120, 0)),
  wall(uid(2), at(120, 0), at(120, 120)),
  wall(uid(3), at(120, 120), at(0, 120)),
  wall(uid(4), at(0, 120), at(0, 0)),
];
// A disconnect on the bottom wall, half an inch behind its room face (y = 0), facing the room: its working space is
// x 45 to 75, y 0 to 36. The air handler it serves, 20 x 20, stands at x 90 to 110, y 90 to 110, clear of that space.
const wallDisconnect = (serves = AH) => disconnect(at(60, -0.5), serves);
const roomAh = () => unit('hvac', AH, 'air_handler', at(100, 100), 20);

// A base cabinet run off every wall: its 30 x 24 box lies to the left of its axis (+y), x sx to sx + 30, y sy to sy + 24.
function baseRun(sx: number, sy: number): ModelObject[] {
  return [
    {
      id: uid(60),
      type: 'cabinet_run',
      data: { geometry: { hostWallId: null, start: at(sx, sy), axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Run', base: [uid(61)], upper: [] } },
    } as unknown as ModelObject,
    {
      id: uid(61),
      type: 'cabinet_box',
      data: {
        status: 'new',
        level: F1,
        attributes: {
          code: 'B30', boxType: 'base', width: 30, depth: 24, height: 34.5, faceLayout: 'door_1',
          hingeSide: 'left', finishedEnds: 'none', catalogItemId: null, finish: null,
        },
      },
    } as unknown as ModelObject,
  ];
}
// A soffit over x 30 to 90, y 10 to 22 (inside the working space), dropping `drop` from the 96 in. ceiling.
const soffit = (drop: number): ModelObject =>
  ({
    id: uid(70),
    type: 'soffit',
    data: { geometry: { boundary: rect(30, 10, 90, 22) }, status: 'new', level: F1, attributes: { dropHeight: drop } },
  }) as unknown as ModelObject;

const rulesOf = (edition: string): CodeRule[] => [...necRules422820Part1(edition), ...necRules422820Part2(edition)];
function results(id: string, objects: ModelObject[], edition = FBC9): CheckResult[] {
  const rule = rulesOf(edition).find((r) => r.id === id);
  if (rule === undefined) throw new Error(id);
  return runCodeCheck({
    model: { objects } as never,
    edition,
    registry: createRuleRegistry([{ code: rule.code, edition, rules: [rule] }]),
    verifiedRuleIds: new Set(),
  });
}
const one = (id: string, objects: ModelObject[], edition = FBC9) => {
  const list = results(id, objects, edition);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const none = (id: string, objects: ModelObject[], edition = FBC9) => expect(results(id, objects, edition), id).toEqual([]);
const warns = (id: string, objectId: string, measure: string, objects: ModelObject[]) =>
  expect(one(id, objects)).toMatchObject({ objectId, status: 'fail', values: { measure } });

describe('EZD-669 AC-EZD-669-1: NE4-067 within sight', () => {
  it('NE4-067 is switched on: an Automatic rule on air handlers and condensers, not in the not-checked list', () => {
    expect(NOT_CHECKED_IDS).not.toContain('NE4-067');
    for (const edition of [FBC8, FBC9]) {
      const r = necRules422820Part2(edition).find((x) => x.id === 'NE4-067');
      expect(r).toMatchObject({ type: 'automatic', appliesTo: ['hvac'] });
      expect(r?.sections).toEqual({ [FBC8]: '440.14', [FBC9]: '440.14' });
    }
  });

  it('a disconnect 600 in. from the condenser on a clear line passes; 600 1/16 in. warns', () => {
    // The condenser's nearest point to (615, 0) is (15, 0): 600 in.
    none('NE4-067', [condenser(), disconnect(at(615, 0), CO)]);
    warns('NE4-067', CO, 'in_sight', [condenser(), disconnect(at(615.0625, 0), CO)]);
    // Diagonally to its corner (15, 15): 360 and 480 across give 600 in.
    none('NE4-067', [condenser(), disconnect(at(375, 495), CO)]);
  });

  it('a wall between them warns; a door or a window in that wall is a clear line', () => {
    const W = uid(10);
    const between = () => wall(W, at(100, -100), at(100, 100));
    warns('NE4-067', CO, 'in_sight', [condenser(), between(), disconnect(at(300, 0), CO)]);
    none('NE4-067', [condenser(), between(), opening(uid(11), 'door', W, at(100, 0), 36), disconnect(at(300, 0), CO)]);
    none('NE4-067', [condenser(), between(), opening(uid(11), 'window', W, at(100, 0), 36), disconnect(at(300, 0), CO)]);
    // A door elsewhere in the wall leaves the line blocked.
    warns('NE4-067', CO, 'in_sight', [condenser(), between(), opening(uid(11), 'door', W, at(100, 80), 36), disconnect(at(300, 0), CO)]);
  });

  it('a New condenser with no disconnect serving it warns; one serving another object, or demolished, is none', () => {
    warns('NE4-067', CO, 'no_disconnect', [condenser()]);
    warns('NE4-067', CO, 'no_disconnect', [condenser(), disconnect(at(60, 0), uid(5))]);
    warns('NE4-067', CO, 'no_disconnect', [condenser(), disconnect(at(60, 0), null)]);
    warns('NE4-067', CO, 'no_disconnect', [condenser(), disconnect(at(60, 0), CO, { status: 'demo' })]);
    // The served id is compared without case.
    none('NE4-067', [condenser(), disconnect(at(60, 0), CO.toUpperCase())]);
  });

  it('a disconnect on another floor is out of sight; an Existing condenser is not checked', () => {
    warns('NE4-067', CO, 'in_sight', [condenser(), disconnect(at(60, 0), CO, { level: F2 })]);
    none('NE4-067', [condenser({ status: 'existing' })]);
  });

  it('of two disconnects serving it, one within sight passes', () => {
    none('NE4-067', [condenser(), disconnect(at(1000, 0), CO, { id: uid(901) }), disconnect(at(60, 0), CO)]);
  });

  it('a disconnect on a wall sees out of its own face: a unit in its room passes, one behind the wall warns', () => {
    none('NE4-067', [...walledRoom(), roomAh(), wallDisconnect()]);
    // An air handler outside the room, below the bottom wall (x 50 to 70, y -70 to -50): behind the face.
    const behind = unit('hvac', AH, 'air_handler', at(60, -60), 20);
    warns('NE4-067', AH, 'in_sight', [...walledRoom(), behind, wallDisconnect()]);
  });
});

describe('EZD-669 AC-EZD-669-2: NE4-067 working space', () => {
  it('a base cabinet box 35 in. in front of the disconnect warns; 36 in. passes', () => {
    warns('NE4-067', AH, 'working_space', [...walledRoom(), roomAh(), wallDisconnect(), ...baseRun(45, 35)]);
    none('NE4-067', [...walledRoom(), roomAh(), wallDisconnect(), ...baseRun(45, 36)]);
  });

  it('a soffit 77 in. above the floor inside the 30 by 36 in. zone warns; at 78 in. it passes', () => {
    warns('NE4-067', AH, 'working_space', [...walledRoom(), roomAh(), wallDisconnect(), soffit(19)]);
    none('NE4-067', [...walledRoom(), roomAh(), wallDisconnect(), soffit(18)]);
  });

  it('a second disconnect within sight with a clear space passes', () => {
    const second = disconnect(at(120.5, 60), AH, { id: uid(901) });
    none('NE4-067', [...walledRoom(), roomAh(), wallDisconnect(), ...baseRun(45, 35), second]);
  });
});

describe('EZD-669 AC-EZD-669-3: NE4-037, NE4-048, NE4-064 and NE4-065 read the disconnect', () => {
  // A 20 x 20 water heater outdoors: x -10 to 10, y -10 to 10.
  const heater = () => unit('fixture', WH, 'water_heater', at(0, 0), 20);
  const ah = () => unit('hvac', AH, 'air_handler', at(0, 0), 20);

  it('NE4-037: a New hard-wired water heater with a disconnect serving it within sight passes with no method typed', () => {
    none('NE4-037', [heater(), disconnect(at(100, 0), WH)]);
    expect(one('NE4-037', [heater()])).toMatchObject({ objectId: WH, status: 'cannot_check', need: 'Disconnect method' });
    // Out of sight (610 in. from its outline), it runs as built.
    expect(one('NE4-037', [heater(), disconnect(at(620, 0), WH)])).toMatchObject({ status: 'cannot_check', need: 'Disconnect method' });
  });

  it('NE4-048: a New air handler passes the same way', () => {
    none('NE4-048', [ah(), disconnect(at(100, 0), AH)]);
    expect(one('NE4-048', [ah()])).toMatchObject({ objectId: AH, status: 'cannot_check', need: 'Disconnect method' });
  });

  it('NE4-064 (9th ed.) and NE4-065 also appear with a New disconnect serving an Existing condenser', () => {
    for (const id of ['NE4-064', 'NE4-065']) {
      none(id, [condenser({ status: 'existing' })]);
      expect(one(id, [condenser({ status: 'existing' }), disconnect(at(60, 0), CO)])).toMatchObject({ objectId: DS });
      none(id, [condenser({ status: 'existing' }), disconnect(at(60, 0), CO, { status: 'existing' })]);
      none(id, [heater(), disconnect(at(60, 0), WH)]);
    }
    expect(results('NE4-065', [condenser({ status: 'existing' }), disconnect(at(60, 0), CO)], FBC8)).toHaveLength(1);
  });
});
