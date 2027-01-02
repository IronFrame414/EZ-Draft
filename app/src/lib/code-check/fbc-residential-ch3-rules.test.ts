// EZD-611b (AC-EZD-611b-1 to -4; vault/build/assumptions/EZD-611b.md): Florida Residential Ch. 3, R3-001 to R3-045.
// Expected numbers come only from each rule's catalog check text (vault/spec/code-rules.json; Settled row 1): R3-037 8
// percent, R3-038 4 percent, R3-039 one-half open, one-tenth of the floor area and 25 sq ft, R3-040 3 sq ft half
// openable, R3-022 1/2 in. gypsum, R3-011 3 ft, R3-007 50 percent, R3-016 24 in., R3-026 200 and 450, R3-033 1,000 sq
// ft, R3-023 5/8 in. Type X. Fixture rooms are 10' x 10' (100 sq ft; 120" x 120").
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj, uid, wallObj, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { en } from '../../server/messages/catalogs/en';
import {
  FBC_R_CH3_META,
  FBC_R_CH3_NEED,
  FBC_R_CH3_NOT_CHECKED,
  FBC_R_CH3_RULES,
  FBC_R_CODE,
  fbcResidentialCh3RuleSets,
} from './fbc-residential-ch3-rules';
import { appRuleRegistry } from './registry';
import { stairObject } from './stair.test-helpers';

type CatalogRule = {
  id: string;
  code: string;
  type: string;
  trigger: string;
  section_now: string;
  section_next: string;
  url: string;
};
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^R3-0(0[1-9]|[1-3]\d|4[0-5])$/.test(r.id));

const registry = createRuleRegistry(fbcResidentialCh3RuleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;

function run(objects: ModelObject[], project: Values = {}, edition = 'fbc9_nec2023'): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const statuses = (results: CheckResult[], id: string) => of(results, id).map((r) => r.status);

// Fixtures. Room A is (0,0)-(120,120) with walls 1-4 (wall 1 along y = 0, wall 2 along x = 120); room B sits east of
// wall 2 (its outline 4 1/2" off, the wall's thickness), (124.5,0)-(244.5,120), with its own south wall 11.
const A_RING: Point[] = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 120 },
  { x: 0, y: 120 },
];
const B_RING: Point[] = [
  { x: 124.5, y: 0 },
  { x: 244.5, y: 0 },
  { x: 244.5, y: 120 },
  { x: 124.5, y: 120 },
];
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const W1 = uid(1);
const W2 = uid(2);
const W11 = uid(11);

const withCode = <T extends ModelObject>(o: T, code: Values): T => ({ ...o, data: { ...o.data, code } }) as T;
const withStatus = <T extends ModelObject>(o: T, status: string): T => ({ ...o, data: { ...o.data, status } }) as T;

function room(id: string, ring: Point[], roomType: string | null, status = 'new', code?: Values): ModelObject {
  const r = roomObj(id, ring, roomType ?? 'Room');
  const o = { ...r, data: { ...r.data, status, attributes: { ...r.data.attributes, roomType } } } as ModelObject;
  return code ? withCode(o, code) : o;
}

const wallsA = (status = 'existing') => chain(1, A_RING, 'right').map((w) => withStatus(w, status));
const wallB = (status = 'existing') => withStatus(wallObj(W11, B_RING[0]!, B_RING[1]!, 'right'), status);

function opening(
  id: string,
  kind: 'door' | 'window',
  host: string,
  center: Point,
  o: { status?: string; code?: Values; width?: number; height?: number; impact?: string } = {},
): ModelObject {
  const obj = {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: host, axis: null },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        kind,
        width: o.width ?? 36,
        height: o.height ?? 48,
        roughOpening: { width: (o.width ?? 36) + 2, height: (o.height ?? 48) + 2 },
        sillHeight: kind === 'door' ? 0 : 36,
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: o.impact ?? 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
// A window in room A's south wall (outward), and one in room B's south wall.
const windowA = (code?: Values, status = 'new') => opening(uid(200), 'window', W1, { x: 60, y: -2 }, { code, status });
const windowB = (code?: Values) => opening(uid(201), 'window', W11, { x: 184.5, y: -2 }, { code });
// A door in wall 2, between rooms A and B.
const doorAB = (o: { code?: Values; status?: string; width?: number; height?: number } = {}) =>
  opening(uid(202), 'door', W2, { x: 122, y: 60 }, o);

function point(id: string, type: string, kind: string, at: Point, status = 'new', code?: Values): ModelObject {
  const geometry = type === 'device' || type === 'utility_point' ? { point: at } : { center: at, axis: { x: 1, y: 0 } };
  const o = {
    id,
    type,
    data: { geometry, status, level: F1, attributes: { kind, width: 12, depth: 12 } },
  } as unknown as ModelObject;
  return code ? withCode(o, code) : o;
}
const ductRun = (id: string, pts: Point[], status = 'new') =>
  ({
    id,
    type: 'duct_run',
    data: { geometry: { points: pts }, status, level: F1, attributes: { kind: 'supply', diameter: 6 } },
  }) as unknown as ModelObject;
const soffit = (id: string, status = 'new') =>
  ({
    id,
    type: 'soffit',
    data: { geometry: { boundary: [{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 24, y: 24 }] }, status, level: F1, attributes: { dropHeight: 12 } },
  }) as unknown as ModelObject;
const actGrid = (id: string, roomId: string, status = 'new') =>
  ({
    id,
    type: 'act_grid',
    data: { geometry: { roomId, start: { x: 0, y: 0 } }, status, level: F1, attributes: {} },
  }) as unknown as ModelObject;

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-611b AC-EZD-611b-4 every catalog id in the range has a registered rule', () => {
  it('the range is R3-001 to R3-045: 8 Automatic, 16 Needs data, 21 Reminder (phase-06 EZD-611b row)', () => {
    expect(RANGE).toHaveLength(45);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([8, 16, 21]);
  });

  it('every id is registered for the 9th Edition; every id with an 8th Edition section for the 8th', () => {
    const app = appRuleRegistry();
    const nine = new Set(app.ruleIds('fbc9_nec2023'));
    const eight = new Set(app.ruleIds('fbc8_nec2020'));
    expect(RANGE.filter((r) => !nine.has(r.id)).map((r) => r.id)).toEqual([]);
    expect(RANGE.filter((r) => r.section_now !== '' && !eight.has(r.id)).map((r) => r.id)).toEqual([]);
    // R3-014 and R3-036 are new in the 9th Edition (no section_now): not registered for the 8th.
    expect(RANGE.filter((r) => r.section_now === '').map((r) => r.id)).toEqual(['R3-014', 'R3-036']);
    expect(eight.has('R3-014')).toBe(false);
    expect(eight.has('R3-036')).toBe(false);
  });

  it('each rule carries the catalog code, type, trigger, sections per edition and link', () => {
    const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
    const byId = new Map(FBC_R_CH3_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const r = byId.get(c.id);
      expect(r, c.id).toBeDefined();
      expect(c.code).toBe(FBC_R_CODE);
      expect(r).toMatchObject({
        code: c.code,
        type: TYPE[c.type],
        trigger: c.trigger.replace(/-/g, '_'),
        url: c.url,
        sections: c.section_now === '' ? { fbc9_nec2023: c.section_next } : { fbc9_nec2023: c.section_next, fbc8_nec2020: c.section_now },
      });
    }
    expect(Object.keys(FBC_R_CH3_META).sort()).toEqual(RANGE.map((r) => r.id).sort());
  });

  it('a result names its section in the project’s edition (R3-037: R303.1 in the 8th, R303.1.1 in the 9th)', () => {
    const objects = [...wallsA(), room(ROOM_A, A_RING, 'bedroom'), windowA({ glazed_area: 1, openable_area: 9 })];
    expect(of(run(objects, {}, 'fbc8_nec2020'), 'R3-037')[0]?.section).toBe('R303.1');
    expect(of(run(objects, {}, 'fbc9_nec2023'), 'R3-037')[0]?.section).toBe('R303.1.1');
  });

  it('every result starts not yet verified (R19)', () => {
    const r = of(run([...wallsA(), room(ROOM_A, A_RING, 'bedroom'), windowA({ glazed_area: 1 })]), 'R3-037');
    expect(r[0]?.unverified).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-611b-1 and AC-EZD-611b-2: a failing and a passing fixture for every Automatic and Needs data rule, and cannot-check
// naming the value.

describe('EZD-611b R3-017 no opening from a garage into a bedroom', () => {
  const model = (bType: string | null) => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'garage'),
    room(ROOM_B, B_RING, bType),
    doorAB({ code: { door_construction: 'solid_wood' } }),
  ];
  it('a door from the garage into a bedroom fails; into a living room passes', () => {
    expect(of(run(model('bedroom')), 'R3-017')).toEqual([
      expect.objectContaining({ status: 'fail', severity: 'warning', objectId: uid(202) }),
    ]);
    expect(of(run(model('living')), 'R3-017')).toEqual([]);
  });
  it('AC-EZD-611b-2 a door from the garage into a room with no type is cannot-check naming the room type, on that room', () => {
    for (const type of [null, 'other']) {
      expect(of(run(model(type)), 'R3-017')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_B }),
      ]);
    }
  });
});

describe('EZD-611b R3-018 garage-to-house door construction', () => {
  const model = (code?: Values) => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'garage'),
    room(ROOM_B, B_RING, 'living'),
    doorAB({ code }),
  ];
  it('AC-EZD-611b-2 a hollow-core door fails; solid wood passes; not set is cannot-check naming it', () => {
    expect(statuses(run(model({ door_construction: 'hollow_core' })), 'R3-018')).toEqual(['fail']);
    expect(of(run(model({ door_construction: 'solid_wood' })), 'R3-018')).toEqual([]);
    expect(of(run(model()), 'R3-018')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: FBC_R_CH3_NEED.doorConstruction }),
    ]);
    expect(FBC_R_CH3_NEED.doorConstruction).toBe('Door construction');
  });
});

describe('EZD-611b R3-019 no duct openings into a garage', () => {
  const model = (type: string | null, status = 'new') => [
    ...wallsA(),
    room(ROOM_A, A_RING, type, status),
    point(uid(300), 'hvac', 'supply', { x: 60, y: 60 }, status),
  ];
  it('a supply register in a garage fails; in a bedroom passes', () => {
    expect(of(run(model('garage')), 'R3-019')).toEqual([expect.objectContaining({ status: 'fail', objectId: uid(300) })]);
    expect(of(run(model('bedroom')), 'R3-019')).toEqual([]);
  });
  it('AC-EZD-611b-2 a register in a room of the work with no type is cannot-check naming the room type, on the room', () => {
    expect(of(run(model(null)), 'R3-019')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_A }),
    ]);
    // An untyped room nobody touched is not checked (assumptions EZD-611b "Which rooms ask for their type").
    expect(of(run(model(null, 'existing')), 'R3-019')).toEqual([]);
  });
});

describe('EZD-611b R3-022 garage/house separation: 1/2 in. gypsum on the garage side', () => {
  const NO_ATTIC = { attic_present: false };
  const ATTIC = 'Attic at least 30 in. high over 30 sq ft';
  // Wall 2 runs (120,0) to (120,120): its left face (layers[0]) faces the garage, room A.
  const model = (layers: { material: string; thickness: number }[]) => {
    const walls = wallsA().map((w) =>
      w.id === W2 ? ({ ...w, data: { ...w.data, attributes: { ...w.data.attributes, layers } } } as ModelObject) : w,
    );
    return [...walls, room(ROOM_A, A_RING, 'garage'), room(ROOM_B, B_RING, 'living')];
  };
  const STUD_FIRST = [
    { material: 'stud', thickness: 4 },
    { material: 'drywall', thickness: 0.5 },
  ];
  const DRYWALL_FIRST = [
    { material: 'drywall', thickness: 0.5 },
    { material: 'stud', thickness: 4 },
  ];
  it('stud on the garage side fails (0 against 1/2"); 1/2" drywall passes', () => {
    expect(of(run(model(STUD_FIRST), NO_ATTIC), 'R3-022')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: W2, values: { measured: 0, required: 0.5 } }),
    ]);
    expect(of(run(model(DRYWALL_FIRST), NO_ATTIC), 'R3-022')).toEqual([]);
  });
  it('3/8" drywall on the garage side fails', () => {
    const r = run(
      model([
        { material: 'drywall', thickness: 0.375 },
        { material: 'stud', thickness: 4.125 },
      ]),
      NO_ATTIC,
    );
    expect(of(r, 'R3-022')[0]?.values).toEqual({ measured: 0.375, required: 0.5 });
  });
  const garage = (code?: Values) => [...wallsA(), room(ROOM_A, A_RING, 'garage', 'new', code)];
  it('AC-EZD-611b-2 the garage ceiling under an attic: board not set is cannot-check on the garage; set passes; no attic gives no result', () => {
    expect(of(run(garage(), { attic_present: true }), 'R3-022')).toEqual([
      expect.objectContaining({ status: 'cannot_check', objectId: ROOM_A, need: 'Ceiling board' }),
    ]);
    expect(of(run(garage({ ceiling_board: 'half_inch_gypsum' }), { attic_present: true }), 'R3-022')).toEqual([]);
    expect(of(run(garage(), NO_ATTIC), 'R3-022')).toEqual([]);
  });
  it('AC-EZD-611b-2 whether there is an attic not set is cannot-check naming it, whatever the ceiling board', () => {
    for (const code of [undefined, { ceiling_board: 'half_inch_gypsum' }]) {
      expect(of(run(garage(code)), 'R3-022')).toEqual([
        expect.objectContaining({ status: 'cannot_check', objectId: ROOM_A, need: ATTIC }),
      ]);
    }
  });
  it('the attic value is a project value: asked once, on the anchor room (the first room in the work), and the wall still warns', () => {
    const objects = [...model(STUD_FIRST).filter((o) => o.type === 'wall'), room(ROOM_B, B_RING, 'living'), room(ROOM_A, A_RING, 'garage')];
    const r = of(run(objects), 'R3-022');
    expect(r.filter((x) => x.status === 'cannot_check')).toEqual([expect.objectContaining({ objectId: ROOM_B, need: ATTIC })]);
    expect(r.filter((x) => x.status === 'fail')).toEqual([expect.objectContaining({ objectId: W2 })]);
  });
});

describe('EZD-611b R3-037 natural light: glazing at least 8 percent of the floor area', () => {
  const model = (code?: Values, type: string | null = 'bedroom') => [...wallsA(), room(ROOM_A, A_RING, type), windowA(code)];
  it('100 sq ft needs 8 sq ft: 7.9 fails, 8 passes', () => {
    expect(of(run(model({ glazed_area: 7.9 })), 'R3-037')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { measuredSqFt: 7.9, requiredSqFt: 8 } }),
    ]);
    expect(of(run(model({ glazed_area: 8 })), 'R3-037')).toEqual([]);
  });
  it('AC-EZD-611b-2 glazed area not set is cannot-check naming it (Settled row 3: no default from the frame size)', () => {
    expect(of(run(model()), 'R3-037')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Glazed area' }),
    ]);
  });
  it('AC-EZD-611b-2 a room in the work with no type is cannot-check naming the room type (Q-0762); a bath is not habitable', () => {
    expect(of(run(model({ glazed_area: 1 }, null)), 'R3-037')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type' }),
    ]);
    expect(of(run(model({ glazed_area: 1 }, 'bath')), 'R3-037')).toEqual([]);
  });
  it('a habitable room with no window at all fails', () => {
    expect(statuses(run([...wallsA(), room(ROOM_A, A_RING, 'living')]), 'R3-037')).toEqual(['fail']);
  });
});

describe('EZD-611b R3-038 natural ventilation: openable area at least 4 percent of the floor area', () => {
  const model = (code?: Values, type = 'bedroom') => [...wallsA(), room(ROOM_A, A_RING, type), windowA(code)];
  it('100 sq ft needs 4 sq ft: 3.9 fails, 4 passes', () => {
    expect(of(run(model({ openable_area: 3.9 })), 'R3-038')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measuredSqFt: 3.9, requiredSqFt: 4 } }),
    ]);
    expect(of(run(model({ openable_area: 4 })), 'R3-038')).toEqual([]);
  });
  it('AC-EZD-611b-2 openable area not set is cannot-check naming it', () => {
    expect(of(run(model()), 'R3-038')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Openable area' }),
    ]);
  });
  it('exceptions: whole-house mechanical ventilation; a kitchen with a ducted hood', () => {
    const wholeHouse = point(uid(301), 'hvac', 'exhaust_fan', { x: 60, y: 60 }, 'new', { whole_house_ventilation: true });
    expect(of(run([...model({ openable_area: 0 }), wholeHouse]), 'R3-038')).toEqual([]);
    const hood = point(uid(302), 'fixture', 'hood', { x: 60, y: 100 }, 'new', { hood_type: 'ducted' });
    expect(of(run([...model({ openable_area: 0 }, 'kitchen'), hood]), 'R3-038')).toEqual([]);
    const recirc = withCode(hood, { hood_type: 'recirculating' });
    expect(statuses(run([...model({ openable_area: 0 }, 'kitchen'), recirc]), 'R3-038')).toEqual(['fail']);
  });
  it('AC-EZD-611b-2 a room short of openable area with an exhaust fan not marked either way names Whole-house ventilation fan, on the fan', () => {
    const fan = (code?: Values) => point(uid(301), 'hvac', 'exhaust_fan', { x: 60, y: 60 }, 'new', code);
    expect(of(run([...model({ openable_area: 0 }), fan()]), 'R3-038')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Whole-house ventilation fan', objectId: uid(301) }),
    ]);
    expect(of(run([...model({ openable_area: 0 }), fan({ whole_house_ventilation: false })]), 'R3-038')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A }),
    ]);
    // Enough openable area: the fan is not asked about.
    expect(of(run([...model({ openable_area: 4 }), fan()]), 'R3-038')).toEqual([]);
  });
});

describe('EZD-611b R3-039 borrowed light from an adjoining room', () => {
  // Room A (bedroom, 100 sq ft) has no window; it opens through wall 2 (120" long) to room B (living, 100 sq ft),
  // whose window gives light to both: 200 sq ft combined needs 16 sq ft glazing and 8 sq ft openable.
  const model = (door: { width: number; height: number }, bWindow: Values) => [
    ...wallsA(),
    wallB(),
    room(ROOM_A, A_RING, 'bedroom'),
    room(ROOM_B, B_RING, 'living'),
    doorAB(door),
    windowB(bWindow),
  ];
  const OPEN = { width: 60, height: 80 }; // half of 120"; 33.3 sq ft, over 25 sq ft and one-tenth of 100 sq ft
  it('a half-open common wall and 8 and 4 percent of the combined area pass', () => {
    const r = run(model(OPEN, { glazed_area: 16, openable_area: 8 }));
    expect(of(r, 'R3-039')).toEqual([]);
    // R3-037 and R3-038 leave room A to R3-039.
    expect(of(r, 'R3-037').filter((x) => x.objectId === ROOM_A)).toEqual([]);
  });
  it('less than half the common wall open fails', () => {
    expect(of(run(model({ width: 59, height: 80 }, { glazed_area: 16, openable_area: 8 })), 'R3-039')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A }),
    ]);
  });
  it('an opening under 25 sq ft fails (60" x 59" = 24.6 sq ft)', () => {
    expect(statuses(run(model({ width: 60, height: 59 }, { glazed_area: 16, openable_area: 8 })), 'R3-039')).toEqual(['fail']);
  });
  it('glazing under 8 percent of the combined area fails; not set is cannot-check', () => {
    expect(statuses(run(model(OPEN, { glazed_area: 15.9, openable_area: 8 })), 'R3-039')).toEqual(['fail']);
    expect(of(run(model(OPEN, { openable_area: 8 })), 'R3-039')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Glazed area' }),
    ]);
  });
});

describe('EZD-611b R3-040 bathroom light and ventilation', () => {
  const model = (code?: Values) => [...wallsA(), room(ROOM_A, A_RING, 'bath'), windowA(code)];
  it('3 sq ft of glazing, 1 1/2 openable, passes; 2.9 fails; 1.4 openable fails', () => {
    expect(of(run(model({ glazed_area: 3, openable_area: 1.5 })), 'R3-040')).toEqual([]);
    expect(of(run(model({ glazed_area: 2.9, openable_area: 1.5 })), 'R3-040')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measuredSqFt: 2.9, requiredSqFt: 3 } }),
    ]);
    expect(of(run(model({ glazed_area: 3, openable_area: 1.4 })), 'R3-040')[0]?.values).toEqual({
      measuredSqFt: 1.4,
      requiredSqFt: 1.5,
    });
  });
  it('an exhaust fan in the bath passes without a window; not set is cannot-check', () => {
    const fan = point(uid(303), 'hvac', 'exhaust_fan', { x: 60, y: 60 });
    expect(of(run([...model(), fan]), 'R3-040')).toEqual([]);
    expect(of(run(model()), 'R3-040')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Glazed area' }),
    ]);
  });
});

describe('EZD-611b R3-002 wind design pressure of a new exterior opening', () => {
  const SITE = { vult: 170, exposure_category: 'c', mean_roof_height: 15 };
  const FULL = { wall_zone: 'zone_4', required_design_pressure: 45, design_pressure_rating: 45, product_approval: 'FL12345' };
  const model = (code?: Values) => [...wallsA(), room(ROOM_A, A_RING, 'bedroom'), windowA(code)];
  it('a rating below the required pressure fails; equal passes', () => {
    expect(of(run(model({ ...FULL, design_pressure_rating: 40 }), SITE), 'R3-002')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(200), values: { ratingPsf: 40, requiredPsf: 45 } }),
    ]);
    expect(of(run(model(FULL), SITE), 'R3-002')).toEqual([]);
    // A rating known to be short warns whatever else is not set.
    expect(statuses(run(model({ design_pressure_rating: 40, required_design_pressure: 45 })), 'R3-002')).toEqual(['fail']);
  });
  it('AC-EZD-611b-2 each value of the opening, not set, is cannot-check naming it, on the opening', () => {
    const needs: [string, string][] = [
      ['wall_zone', 'Wall wind zone'],
      ['required_design_pressure', 'Required design pressure'],
      ['design_pressure_rating', 'Rated design pressure'],
      ['product_approval', 'Product approval or NOA number'],
    ];
    for (const [key, need] of needs) {
      const code: Values = { ...FULL };
      delete code[key];
      expect(of(run(model(code), SITE), 'R3-002'), key).toEqual([
        expect.objectContaining({ status: 'cannot_check', need, objectId: uid(200) }),
      ]);
    }
  });
  it('AC-EZD-611b-2 each site value, not set, is cannot-check naming it: once, on the anchor room, for two windows', () => {
    const needs: [string, string][] = [
      ['vult', 'Ultimate design wind speed (Vult)'],
      ['exposure_category', 'Exposure category'],
      ['mean_roof_height', 'Mean roof height'],
    ];
    const two = [...model(FULL), opening(uid(204), 'window', W1, { x: 100, y: -2 }, { code: FULL })];
    for (const [key, need] of needs) {
      const site: Values = { ...SITE };
      delete site[key];
      expect(of(run(two, site), 'R3-002'), key).toEqual([
        expect.objectContaining({ status: 'cannot_check', need, objectId: ROOM_A }),
      ]);
    }
  });
  it('an existing window is not checked; an interior door is not checked', () => {
    expect(of(run([...wallsA(), room(ROOM_A, A_RING, 'bedroom'), windowA(undefined, 'existing')]), 'R3-002')).toEqual([]);
    const inner = [...wallsA(), room(ROOM_A, A_RING, 'bedroom'), room(ROOM_B, B_RING, 'living'), doorAB()];
    expect(of(run(inner), 'R3-002')).toEqual([]);
  });
});

describe('EZD-611b R3-003 wind-borne debris protection', () => {
  const model = (impact: string) => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'bedroom'),
    opening(uid(200), 'window', W1, { x: 60, y: -2 }, { impact }),
  ];
  it('in the region an unrated window fails; impact rated or shuttered passes', () => {
    expect(statuses(run(model('not_rated'), { wind_borne_debris: true }), 'R3-003')).toEqual(['fail']);
    expect(of(run(model('impact_rated'), { wind_borne_debris: true }), 'R3-003')).toEqual([]);
    expect(of(run(model('shutter'), { wind_borne_debris: true }), 'R3-003')).toEqual([]);
  });
  it('AC-EZD-611b-2 the HVHZ is in the region; outside the region passes; not set is cannot-check naming it', () => {
    expect(statuses(run(model('not_rated'), { hvhz: true }), 'R3-003')).toEqual(['fail']);
    expect(of(run(model('not_rated'), { wind_borne_debris: false, hvhz: false }), 'R3-003')).toEqual([]);
    // The region is a project value: not set, it is asked for on the anchor room, not on the window.
    expect(of(run(model('not_rated')), 'R3-003')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Wind-borne debris region', objectId: ROOM_A }),
    ]);
    expect(of(run(model('not_rated'), { hvhz: false }), 'R3-003')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Wind-borne debris region', objectId: ROOM_A }),
    ]);
  });
  it('AC-EZD-611b-2 not in the region with no county set (HVHZ not known) is cannot-check naming the county', () => {
    expect(of(run(model('not_rated'), { wind_borne_debris: false }), 'R3-003')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'County', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-611b R3-007 flood hazard area: substantial improvement', () => {
  const model = () => [...wallsA(), room(ROOM_A, A_RING, 'bedroom')];
  it('work at 50 percent of the structure value in an AE zone fails; under 50 percent passes; zone X passes', () => {
    const r = of(run(model(), { flood_zone: 'ae', renovation_cost: 50_000, assessed_value: 100_000 }), 'R3-007');
    expect(r).toEqual([expect.objectContaining({ status: 'fail', severity: 'warning', objectId: ROOM_A })]);
    const under = { flood_zone: 'ae', renovation_cost: 49_999, assessed_value: 100_000 };
    expect(of(run(model(), { ...under, base_flood_elevation: 9 }), 'R3-007')).toEqual([]);
    // AC-EZD-611b-2: in a flood hazard area the base flood elevation, not set, is cannot-check naming it.
    expect(of(run(model(), under), 'R3-007')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Base flood elevation', objectId: ROOM_A }),
    ]);
    expect(of(run(model(), { flood_zone: 'x' }), 'R3-007')).toEqual([]);
  });
  it('AC-EZD-611b-2 not set is cannot-check naming the value; reported once for the project', () => {
    expect(of(run(model()), 'R3-007')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Flood zone' })]);
    expect(of(run(model(), { flood_zone: 've' }), 'R3-007')[0]).toMatchObject({ need: 'Renovation cost' });
    expect(of(run(model(), { flood_zone: 've', renovation_cost: 1 }), 'R3-007')[0]).toMatchObject({
      need: 'Assessed structure value',
    });
    const two = [...model(), room(ROOM_B, B_RING, 'living')];
    expect(of(run(two), 'R3-007')).toHaveLength(1);
  });
});

describe('EZD-611b R3-008 coastal construction control line', () => {
  const model = () => [...wallsA(), room(ROOM_A, A_RING, 'bedroom')];
  it('AC-EZD-611b-2 seaward fails, landward passes, not set is cannot-check naming it', () => {
    expect(statuses(run(model(), { seaward_of_cccl: true }), 'R3-008')).toEqual(['fail']);
    expect(of(run(model(), { seaward_of_cccl: false }), 'R3-008')).toEqual([]);
    expect(of(run(model()), 'R3-008')[0]).toMatchObject({
      status: 'cannot_check',
      need: 'Seaward of the coastal construction control line',
    });
  });
});

describe('EZD-611b R3-011 opening in an exterior wall near the lot line', () => {
  const model = (fsd?: number) => [
    ...wallsA().map((w) => (w.id === W1 && fsd !== undefined ? withCode(w, { fire_separation_distance: fsd }) : w)),
    room(ROOM_A, A_RING, 'bedroom'),
    windowA(),
  ];
  it('2.9 ft from the lot line fails, on the opening; 3 ft passes', () => {
    expect(of(run(model(2.9)), 'R3-011')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(200), values: { distanceFt: 2.9, requiredFt: 3 } }),
    ]);
    expect(of(run(model(3)), 'R3-011')).toEqual([]);
  });
  it('AC-EZD-611b-2 not set is cannot-check naming it, on the host wall (the field is the wall’s), once for two windows', () => {
    expect(of(run(model()), 'R3-011')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Fire separation distance', objectId: W1, objectType: 'wall' }),
    ]);
    const two = [...model(), opening(uid(204), 'window', W1, { x: 100, y: -2 })];
    expect(of(run(two), 'R3-011')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Fire separation distance', objectId: W1 }),
    ]);
  });
});

describe('EZD-611b R3-012 townhouse separation wall', () => {
  // Wall 1 borders only room A: the neighbor's side is not drawn.
  const model = (code?: Values, cut = false) => [
    ...wallsA().map((w) => (w.id === W1 && code ? withCode(w, code) : w)),
    room(ROOM_A, A_RING, 'living'),
    ...(cut ? [windowA()] : []),
  ];
  const T = { dwelling_type: 'townhouse' };
  it('a new opening cut in the separation wall fails; the wall left whole passes', () => {
    expect(of(run(model({ rated_separation: 'townhouse' }, true), T), 'R3-012').filter((r) => r.objectId === W1)).toEqual([
      expect.objectContaining({ status: 'fail', values: { openings: 1 } }),
    ]);
    expect(of(run(model({ rated_separation: 'townhouse', assembly_rating: 'two_hour' }), T), 'R3-012').filter((r) => r.objectId === W1)).toEqual([]);
  });
  it('AC-EZD-611b-2 an outer wall in the work of a townhouse, not marked, is cannot-check naming the value', () => {
    expect(of(run(model(), T), 'R3-012').find((r) => r.objectId === W1)).toMatchObject({
      status: 'cannot_check',
      need: 'Rated separation wall',
    });
  });
  it('AC-EZD-611b-2 a marked wall with no Assembly rating is cannot-check naming it; rated none fails', () => {
    const w1 = (r: CheckResult[]) => of(r, 'R3-012').filter((x) => x.objectId === W1);
    expect(w1(run(model({ rated_separation: 'townhouse' }), T))).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Assembly rating' }),
    ]);
    expect(w1(run(model({ rated_separation: 'townhouse', assembly_rating: 'none' }), T))).toEqual([
      expect.objectContaining({ status: 'fail' }),
    ]);
  });
  it('AC-EZD-611b-2 Dwelling type not set is cannot-check naming it, once, on the anchor room; a single-family house gives no result', () => {
    expect(of(run(model()), 'R3-012')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Dwelling type', objectId: ROOM_A, objectType: 'room' }),
    ]);
    expect(of(run(model(), { dwelling_type: 'single_family' }), 'R3-012')).toEqual([]);
    expect(of(run(model(), { dwelling_type: 'two_family' }), 'R3-012')).toEqual([]);
  });
});

describe('EZD-611b R3-013 two-family dwelling unit separation', () => {
  const model = (code?: Values) => [
    ...wallsA().map((w) => (w.id === W1 && code ? withCode(w, code) : w)),
    room(ROOM_A, A_RING, 'living'),
  ];
  const D = { dwelling_type: 'two_family' };
  const w1 = (r: CheckResult[]) => of(r, 'R3-013').filter((x) => x.objectId === W1);
  it('AC-EZD-611b-2 an unrated separation fails; one hour passes; rating or flag not set is cannot-check naming it', () => {
    expect(w1(run(model({ rated_separation: 'dwelling_unit', assembly_rating: 'none' }), D))).toEqual([
      expect.objectContaining({ status: 'fail' }),
    ]);
    expect(w1(run(model({ rated_separation: 'dwelling_unit', assembly_rating: 'one_hour' }), D))).toEqual([]);
    expect(w1(run(model({ rated_separation: 'dwelling_unit' }), D))[0]).toMatchObject({ need: 'Assembly rating' });
    expect(w1(run(model(), D))[0]).toMatchObject({ status: 'cannot_check', need: 'Rated separation wall' });
  });
  it('AC-EZD-611b-2 Dwelling type not set is cannot-check naming it, once, on the anchor room; a single-family house gives no result', () => {
    expect(of(run(model()), 'R3-013')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Dwelling type', objectId: ROOM_A, objectType: 'room' }),
    ]);
    expect(of(run(model(), { dwelling_type: 'single_family' }), 'R3-013')).toEqual([]);
    expect(of(run(model(), { dwelling_type: 'townhouse' }), 'R3-013')).toEqual([]);
  });
});

describe('EZD-611b R3-014 shared accessory room (9th Edition only)', () => {
  const model = (shared?: boolean, other: string | null = 'bedroom') => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'laundry', 'new', shared === undefined ? undefined : { shared_accessory_room: shared }),
    room(ROOM_B, B_RING, other),
    doorAB(),
  ];
  const D = { dwelling_type: 'two_family' };
  it('a door from the shared room into a bedroom fails; into a living room passes', () => {
    expect(statuses(run(model(true), D), 'R3-014')).toEqual(['fail']);
    expect(of(run(model(true, 'living'), D), 'R3-014')).toEqual([]);
  });
  it('AC-EZD-611b-2 not set is cannot-check naming it; the 8th Edition has no such rule', () => {
    expect(of(run(model(), D), 'R3-014')[0]).toMatchObject({ status: 'cannot_check', need: 'Shared accessory room' });
    expect(of(run(model(true), D, 'fbc8_nec2020'), 'R3-014')).toEqual([]);
  });
  it('AC-EZD-611b-2 Dwelling type not set is cannot-check naming it; a single-family house gives no result', () => {
    expect(of(run(model()), 'R3-014')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Dwelling type', objectId: ROOM_A }),
    ]);
    expect(of(run(model(), { dwelling_type: 'single_family' }), 'R3-014')).toEqual([]);
  });
  it('AC-EZD-611b-2 a door from the shared room into a room with no type is cannot-check naming the room type, on that room', () => {
    expect(of(run(model(true, null), D), 'R3-014')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_B }),
    ]);
  });
});

describe('EZD-611b R3-016 electrical boxes in a rated separation wall', () => {
  // Wall 2, (120,0) to (120,120), 4 1/2" thick to the east: a box at x 120.5 is on its west face, at x 124 on its
  // east face.
  const model = (eastY: number, code?: Values) => [
    ...wallsA().map((w) => (w.id === W2 && code ? withCode(w, code) : w)),
    room(ROOM_A, A_RING, 'living'),
    room(ROOM_B, B_RING, 'living'),
    point(uid(310), 'device', 'receptacle_duplex', { x: 120.5, y: 30 }),
    point(uid(311), 'device', 'receptacle_duplex', { x: 124, y: eastY }),
  ];
  const D = { dwelling_type: 'two_family' };
  const RATED = { rated_separation: 'dwelling_unit' };
  it('boxes on opposite sides 20" apart fail against 24"; 24" apart pass', () => {
    expect(of(run(model(50, RATED), D), 'R3-016')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: W2, values: { measured: 20, required: 24 } }),
    ]);
    expect(of(run(model(54, RATED), D), 'R3-016')).toEqual([]);
  });
  it('AC-EZD-611b-2 a wall with boxes in a two-family dwelling, not marked, is cannot-check naming the value', () => {
    expect(of(run(model(50), D), 'R3-016')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Rated separation wall' }),
    ]);
    expect(of(run(model(50, { rated_separation: 'none' }), D), 'R3-016')).toEqual([]);
  });
  it('AC-EZD-611b-2 Dwelling type not set is cannot-check naming it, once, on the anchor room; a single-family house gives no result', () => {
    expect(of(run(model(50)), 'R3-016')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Dwelling type', objectId: ROOM_A }),
    ]);
    expect(of(run(model(50), { dwelling_type: 'single_family' }), 'R3-016')).toEqual([]);
  });
});

// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: R3-016's check text ("boxes on opposite sides of the wall ... 24 in.") reads
// the wall box of a dedicated receptacle as a duplex's; a floor receptacle's box is in the floor, not the wall, and is
// left out by name. Never from running the code.
describe('EZD-2243 R3-016 with dedicated and floor receptacles', () => {
  const model = (kind: string) => [
    ...wallsA().map((w) => (w.id === W2 ? withCode(w, { rated_separation: 'dwelling_unit' }) : w)),
    room(ROOM_A, A_RING, 'living'),
    room(ROOM_B, B_RING, 'living'),
    point(uid(310), 'device', 'receptacle_duplex', { x: 120.5, y: 30 }),
    point(uid(311), 'device', kind, { x: 124, y: 50 }),
  ];
  const D = { dwelling_type: 'two_family' };
  it('a dedicated receptacle 20" from a box on the other side fails against 24"; a floor receptacle there is no wall box', () => {
    expect(of(run(model('receptacle_dedicated'), D), 'R3-016')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: W2, values: { measured: 20, required: 24 } }),
    ]);
    expect(of(run(model('receptacle_floor'), D), 'R3-016')).toEqual([]);
  });
});

describe('EZD-611b R3-023 garage ceiling under rooms above', () => {
  const model = (code?: Values) => [...wallsA(), room(ROOM_A, A_RING, 'garage', 'new', code)];
  it('1/2" gypsum under a room fails; 5/8" Type X passes; no room above passes', () => {
    expect(statuses(run(model({ room_above_garage: true, ceiling_board: 'half_inch_gypsum' })), 'R3-023')).toEqual(['fail']);
    expect(
      of(run(model({ room_above_garage: true, ceiling_board: 'five_eighths_type_x', ceiling_board_thickness: 0.625 })), 'R3-023'),
    ).toEqual([]);
    expect(of(run(model({ room_above_garage: false })), 'R3-023')).toEqual([]);
    expect(
      of(run(model({ room_above_garage: true, ceiling_board: 'five_eighths_type_x', ceiling_board_thickness: 0.5 })), 'R3-023')[0]
        ?.values,
    ).toEqual({ measured: 0.5, required: 0.625 });
  });
  it('AC-EZD-611b-2 not set is cannot-check naming it', () => {
    expect(of(run(model()), 'R3-023')[0]).toMatchObject({ status: 'cannot_check', need: 'Habitable room above the garage' });
    expect(of(run(model({ room_above_garage: true })), 'R3-023')[0]).toMatchObject({ need: 'Ceiling board' });
    expect(of(run(model({ room_above_garage: true, ceiling_board: 'five_eighths_type_x' })), 'R3-023')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Ceiling board thickness', objectId: ROOM_A }),
    ]);
  });
});

describe('EZD-611b R3-026 wall and ceiling finish flammability', () => {
  const model = (code: Values) => [
    ...wallsA().map((w) => (w.id === W1 ? withCode(w, { finish_material: 'Wood paneling', ...code }) : w)),
    room(ROOM_A, A_RING, 'living'),
  ];
  it('flame spread 201 fails; 200 and 450 pass; smoke-developed 451 fails', () => {
    expect(statuses(run(model({ flame_spread_index: 201, smoke_developed_index: 450 })), 'R3-026')).toEqual(['fail']);
    expect(of(run(model({ flame_spread_index: 200, smoke_developed_index: 450 })), 'R3-026')).toEqual([]);
    expect(statuses(run(model({ flame_spread_index: 200, smoke_developed_index: 451 })), 'R3-026')).toEqual(['fail']);
  });
  it('AC-EZD-611b-2 not set is cannot-check naming it; a wall with no other finish is not checked', () => {
    expect(of(run(model({})), 'R3-026')[0]).toMatchObject({ status: 'cannot_check', need: 'Flame spread index' });
    expect(of(run(model({ flame_spread_index: 25 })), 'R3-026')[0]).toMatchObject({ need: 'Smoke-developed index' });
    expect(of(run(model({ smoke_developed_index: 25 })), 'R3-026')[0]).toMatchObject({ need: 'Flame spread index', objectId: W1 });
    // An index known to be over warns with the other not set.
    expect(statuses(run(model({ flame_spread_index: 201 })), 'R3-026')).toEqual(['fail']);
    expect(of(run([...wallsA(), room(ROOM_A, A_RING, 'living')]), 'R3-026')).toEqual([]);
  });
});

describe('EZD-611b R3-033 draftstopping above a dropped ceiling', () => {
  const model = (code?: Values) => [...wallsA(), room(ROOM_A, A_RING, 'living', 'new', code), actGrid(uid(320), ROOM_A)];
  it('1,001 sq ft concealed fails; 1,000 passes; no floor above passes', () => {
    expect(statuses(run(model({ floor_above: true, concealed_space_area: 1001 })), 'R3-033')).toEqual(['fail']);
    expect(of(run(model({ floor_above: true, concealed_space_area: 1000 })), 'R3-033')).toEqual([]);
    expect(of(run(model({ floor_above: false })), 'R3-033')).toEqual([]);
  });
  it('AC-EZD-611b-2 not set is cannot-check naming it; a room with no dropped ceiling is not checked', () => {
    expect(of(run(model()), 'R3-033')[0]).toMatchObject({ status: 'cannot_check', need: 'Floor above' });
    expect(of(run(model({ floor_above: true })), 'R3-033')[0]).toMatchObject({
      need: 'Concealed space above dropped ceiling',
    });
    expect(of(run([...wallsA(), room(ROOM_A, A_RING, 'living')]), 'R3-033')).toEqual([]);
  });
});

describe('EZD-611b R3-035 insulation clearance at recessed lights', () => {
  const LIGHT = uid(330);
  const model = (roomCode?: Values, light?: Values) => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'living', 'new', roomCode),
    point(LIGHT, 'device', 'recessed_light', { x: 60, y: 60 }, 'new', light),
  ];
  it('a non-IC light in an insulated ceiling fails, on the light; IC-rated and airtight passes; uninsulated passes', () => {
    expect(of(run(model({ ceiling_insulated: true }, { ic_rated: false })), 'R3-035')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: LIGHT }),
    ]);
    expect(statuses(run(model({ ceiling_insulated: true }, { ic_rated: true, airtight: false })), 'R3-035')).toEqual(['fail']);
    expect(of(run(model({ ceiling_insulated: true }, { ic_rated: true, airtight: true })), 'R3-035')).toEqual([]);
    expect(of(run(model({ ceiling_insulated: false })), 'R3-035')).toEqual([]);
  });
  it('AC-EZD-611b-2 IC-rated and Airtight not set are cannot-check naming them, on the light', () => {
    expect(of(run(model({ ceiling_insulated: true })), 'R3-035')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'IC-rated', objectId: LIGHT }),
    ]);
    expect(of(run(model({ ceiling_insulated: true }, { ic_rated: true })), 'R3-035')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Airtight (2.0 cfm label)', objectId: LIGHT }),
    ]);
  });
  it('AC-EZD-611b-2 Ceiling is insulated not set is cannot-check naming it, on the room (the field is the room’s), once for two lights', () => {
    expect(of(run(model()), 'R3-035')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Ceiling is insulated', objectId: ROOM_A, objectType: 'room' }),
    ]);
    const two = [...model(undefined, { ic_rated: false }), point(uid(331), 'device', 'recessed_light', { x: 90, y: 60 })];
    expect(of(run(two), 'R3-035')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Ceiling is insulated', objectId: ROOM_A }),
    ]);
    // An IC-rated, airtight light passes whether or not the ceiling is insulated: nothing to ask.
    expect(of(run(model(undefined, { ic_rated: true, airtight: true })), 'R3-035')).toEqual([]);
  });
});

describe('EZD-611b rules on objects the model cannot draw, and Reminders with no trigger in the model, report not checked', () => {
  it('lists exactly the Settled rows 5 and 6 ids of this range', () => {
    expect([...FBC_R_CH3_NOT_CHECKED].sort()).toEqual(
      // EZD-646 (Q-0789): R3-025, R3-030 and R3-045 run on the stair. EZD-650: R3-004 runs on the garage door.
      // EZD-670 (Q-0791): R3-006 appears on a Porch or lanai or Sunroom room (case below).
      ['R3-005', 'R3-024', 'R3-027', 'R3-034', 'R3-036', 'R3-041', 'R3-042'],
    );
  });
  it('none of them gives a result, even in a model full of new work (garage, shutters, walls, lights, fans)', () => {
    const objects = [
      ...wallsA('new'),
      room(ROOM_A, A_RING, 'garage'),
      room(ROOM_B, B_RING, 'living'),
      opening(uid(200), 'window', W1, { x: 60, y: -2 }, { impact: 'shutter' }),
      doorAB(),
      point(uid(340), 'device', 'recessed_light', { x: 60, y: 60 }),
      point(uid(341), 'hvac', 'exhaust_fan', { x: 30, y: 30 }),
      soffit(uid(342)),
    ];
    const r = run(objects, { change_of_use: true, dwelling_type: 'two_family', wind_borne_debris: true });
    for (const id of FBC_R_CH3_NOT_CHECKED) expect(of(r, id), id).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-611b-3: each Reminder appears when its trigger object exists and not otherwise; once per check.

describe('EZD-611b AC-EZD-611b-3 Reminders', () => {
  const base = (type = 'living', status = 'existing') => [...wallsA(), room(ROOM_A, A_RING, type, status)];
  const reminders = (r: CheckResult[], id: string) => of(r, id).filter((x) => x.status === 'reminder');

  const cases: { id: string; with: () => ModelObject[]; without: () => ModelObject[]; project?: Values }[] = [
    {
      id: 'R3-001',
      with: () => [...base(), windowA()],
      without: () => [...base(), windowA(undefined, 'existing')],
    },
    {
      id: 'R3-009',
      with: () => base('living', 'new'),
      without: () => base('living', 'new'),
      project: { change_of_use: true },
    },
    { id: 'R3-010', with: () => [...wallsA('new'), room(ROOM_A, A_RING, 'living')], without: () => base() },
    {
      id: 'R3-015',
      with: () => [...wallsA('new').map((w) => (w.id === W1 ? withCode(w, { rated_separation: 'townhouse' }) : w)), room(ROOM_A, A_RING, 'living')],
      without: () => [...wallsA().map((w) => (w.id === W1 ? withCode(w, { rated_separation: 'townhouse' }) : w)), room(ROOM_A, A_RING, 'living', 'existing')],
    },
    {
      id: 'R3-020',
      with: () => [...base('garage'), ductRun(uid(350), [{ x: 10, y: 10 }, { x: 100, y: 10 }])],
      without: () => [...base('bedroom'), ductRun(uid(350), [{ x: 10, y: 10 }, { x: 100, y: 10 }])],
    },
    {
      id: 'R3-021',
      with: () => [...base('garage'), point(uid(351), 'device', 'receptacle_duplex', { x: 60, y: 60 })],
      without: () => [...base('bedroom'), point(uid(351), 'device', 'receptacle_duplex', { x: 60, y: 60 })],
    },
    { id: 'R3-028', with: () => [...wallsA('new'), room(ROOM_A, A_RING, 'living')], without: () => base() },
    // EZD-670 (Q-0791): a Porch or lanai room with New walls along its edges brings R3-006; with its walls as they are,
    // not.
    { id: 'R3-006', with: () => [...wallsA('new'), room(ROOM_A, A_RING, 'porch_lanai')], without: () => base('porch_lanai') },
    // EZD-646 (Q-0789): a New stair brings R3-030; an Existing one does not.
    {
      id: 'R3-030',
      with: () => [...base(), stairObject(uid(357), F1, {}, { point: { x: 60, y: 20 } })],
      without: () => [...base(), stairObject(uid(357), F1, {}, { point: { x: 60, y: 20 }, status: 'existing' })],
    },
    { id: 'R3-029', with: () => [...base(), soffit(uid(352))], without: () => [...base(), soffit(uid(352), 'existing')] },
    {
      id: 'R3-031',
      with: () => [...base(), point(uid(353), 'fixture', 'toilet', { x: 60, y: 60 })],
      without: () => [...base(), point(uid(353), 'fixture', 'toilet', { x: 60, y: 60 }, 'existing')],
    },
    {
      id: 'R3-032',
      with: () => [...base(), point(uid(354), 'device', 'receptacle_duplex', { x: 60, y: 60 })],
      without: () => [...base(), point(uid(354), 'device', 'receptacle_duplex', { x: 60, y: 60 }, 'existing')],
    },
    {
      id: 'R3-043',
      with: () => [...base(), point(uid(355), 'fixture', 'dryer', { x: 60, y: 60 })],
      without: () => [...base(), point(uid(355), 'fixture', 'dryer', { x: 60, y: 60 }, 'existing')],
    },
    {
      id: 'R3-044',
      with: () => [...base(), point(uid(356), 'hvac', 'exhaust_fan', { x: 60, y: 60 })],
      without: () => [...base(), point(uid(356), 'fixture', 'dryer', { x: 60, y: 60 })],
    },
  ];

  it('covers every Reminder of the range that has a trigger in the model', () => {
    const reminderIds = RANGE.filter((r) => r.type === 'Reminder').map((r) => r.id);
    const notChecked = new Set(FBC_R_CH3_NOT_CHECKED);
    expect(cases.map((c) => c.id).sort()).toEqual(reminderIds.filter((id) => !notChecked.has(id)).sort());
  });

  for (const c of cases) {
    it(`${c.id} appears once when its trigger exists and not otherwise`, () => {
      expect(reminders(run(c.with(), c.project ?? {}), c.id)).toHaveLength(1);
      const otherwise = c.id === 'R3-009' ? run(c.without(), { change_of_use: false }) : run(c.without(), c.project ?? {});
      expect(of(otherwise, c.id)).toEqual([]);
    });
  }

  it('R3-001 also appears for a room a demolished bearing wall bordered', () => {
    const walls = wallsA().map((w) =>
      w.id === W2 ? ({ ...w, data: { ...w.data, status: 'demo', attributes: { ...w.data.attributes, bearing: true } } } as ModelObject) : w,
    );
    expect(reminders(run([...walls, room(ROOM_A, A_RING, 'living')]), 'R3-001')).toEqual([
      expect.objectContaining({ objectId: ROOM_A }),
    ]);
  });

  it('four new walls give one fireblocking checklist item, not four', () => {
    expect(reminders(run([...wallsA('new'), room(ROOM_A, A_RING, 'living')]), 'R3-028')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Review fixes: a missing value is named on the object that lacks it (Settled row 3 "Glazed area not set in {window}");
// glazed outer doors give light; the kitchen hood exception needs Hood type set to Ducted.

describe('EZD-611b AC-EZD-611b-2 light and ventilation name the window or hood whose value is not set', () => {
  const W = uid(200);
  it('R3-037 and R3-038: on the window, not the room', () => {
    const r = run([...wallsA(), room(ROOM_A, A_RING, 'bedroom'), windowA()]);
    expect(of(r, 'R3-037')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazed area', objectId: W, objectType: 'opening' })]);
    expect(of(r, 'R3-038')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Openable area', objectId: W })]);
  });
  it('R3-039: on the adjoining room’s window', () => {
    const objects = [
      ...wallsA(),
      wallB(),
      room(ROOM_A, A_RING, 'bedroom'),
      room(ROOM_B, B_RING, 'living'),
      doorAB({ width: 60, height: 80 }),
      windowB({ openable_area: 8 }),
    ];
    expect(of(run(objects), 'R3-039')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Glazed area', objectId: uid(201) }),
    ]);
  });
  it('R3-040: on the bath window', () => {
    const r = run([...wallsA(), room(ROOM_A, A_RING, 'bath'), windowA()]);
    expect(of(r, 'R3-040')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Glazed area', objectId: W })]);
  });
  it('R3-038: a kitchen short of openable area with a hood whose Hood type is not set names Hood type on the hood', () => {
    const hood = point(uid(302), 'fixture', 'hood', { x: 60, y: 100 });
    const r = run([...wallsA(), room(ROOM_A, A_RING, 'kitchen'), windowA({ glazed_area: 8, openable_area: 0 }), hood]);
    expect(of(r, 'R3-038')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Hood type', objectId: uid(302), objectType: 'fixture' }),
    ]);
  });
});

describe('EZD-611b R3-037 to R3-039: a glazed outer door gives light', () => {
  it('a room lit and ventilated only by a glazed outer door, with an inner door too, gives no R3-037, R3-038 or R3-039 result', () => {
    // 8 and 4 percent of 100 sq ft from the door in wall 1; the door in wall 2 leads to room B.
    const glazedDoor = opening(uid(203), 'door', W1, { x: 60, y: -2 }, { code: { glazed_area: 8, openable_area: 4 } });
    const r = run([
      ...wallsA(),
      room(ROOM_A, A_RING, 'bedroom'),
      room(ROOM_B, B_RING, 'living', 'existing'),
      glazedDoor,
      doorAB(),
    ]);
    for (const id of ['R3-037', 'R3-038', 'R3-039']) expect(of(r, id).filter((x) => x.objectId === ROOM_A), id).toEqual([]);
  });
});

describe('EZD-611b R3-038 the kitchen hood exception', () => {
  const kitchen = (hoodType?: string) => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'kitchen'),
    windowA({ glazed_area: 8, openable_area: 0 }),
    point(uid(302), 'fixture', 'hood', { x: 60, y: 100 }, 'new', hoodType ? { hood_type: hoodType } : undefined),
  ];
  it('a ducted hood passes; a recirculating hood leaves the shortfall a warning', () => {
    expect(of(run(kitchen('ducted')), 'R3-038')).toEqual([]);
    expect(of(run(kitchen('recirculating')), 'R3-038')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { measuredSqFt: 0, requiredSqFt: 4 } }),
    ]);
  });
});

// Review round 2: walls are not split where a partition tees in (09k), so one wall may run along several rooms. An
// opening belongs to the rooms along its host wall at its own position, and faces outdoors when those rooms lie on one
// side only.
describe('EZD-611b one outer wall along two rooms', () => {
  const W30 = uid(30);
  // One south wall under rooms A and B, (0,0)-(244.5,0), its thickness outside (y < 0); a partition between the rooms.
  const model = () => [
    withStatus(wallObj(W30, { x: 0, y: 0 }, { x: 244.5, y: 0 }, 'right'), 'existing'),
    withStatus(wallObj(uid(31), { x: 120, y: 0 }, { x: 120, y: 120 }, 'right'), 'existing'),
    room(ROOM_A, A_RING, 'bedroom'),
    room(ROOM_B, B_RING, 'living'),
    opening(uid(200), 'window', W30, { x: 60, y: -2 }, { code: { glazed_area: 8, openable_area: 4 } }),
    opening(uid(201), 'window', W30, { x: 184.5, y: -2 }, { code: { glazed_area: 1, openable_area: 4 } }),
  ];
  it('each window counts for its own room only: room A has its 8 percent, room B fails with 1 sq ft of 8', () => {
    const r = run(model());
    expect(of(r, 'R3-037')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_B, values: { measuredSqFt: 1, requiredSqFt: 8 } }),
    ]);
    expect(of(r, 'R3-039')).toEqual([]);
  });
  it('both windows face outdoors: R3-002 and R3-003 check each one; R3-011 asks the wall’s distance once', () => {
    const r = run(model(), { wind_borne_debris: true, vult: 170, exposure_category: 'c', mean_roof_height: 15 });
    for (const id of ['R3-002', 'R3-003'])
      expect(of(r, id).map((x) => x.objectId).sort(), id).toEqual([uid(200), uid(201)].sort());
    expect(of(r, 'R3-011').map((x) => x.objectId)).toEqual([W30]);
  });
});

describe('EZD-611b R3-017 a garage wall along a bedroom and a hallway', () => {
  // Garage (0,0)-(120,240) west of one wall at x = 120; bedroom (124.5,0)-(244.5,120) and hallway (124.5,120)-(244.5,240)
  // east of it.
  const G_RING: Point[] = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 240 },
    { x: 0, y: 240 },
  ];
  const H_RING: Point[] = [
    { x: 124.5, y: 120 },
    { x: 244.5, y: 120 },
    { x: 244.5, y: 240 },
    { x: 124.5, y: 240 },
  ];
  const W40 = uid(40);
  const model = (doorY: number) => [
    withStatus(wallObj(W40, { x: 120, y: 0 }, { x: 120, y: 240 }, 'right'), 'existing'),
    room(ROOM_A, G_RING, 'garage'),
    room(ROOM_B, B_RING, 'bedroom'),
    room(uid(102), H_RING, 'hallway'),
    opening(uid(202), 'door', W40, { x: 122, y: doorY }, { code: { door_construction: 'solid_wood' } }),
  ];
  it('the door into the hallway gives no R3-017 result; the same door into the bedroom fails', () => {
    expect(of(run(model(180)), 'R3-017')).toEqual([]);
    expect(of(run(model(60)), 'R3-017')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(202) }),
    ]);
  });
  it('the door into the hallway is a garage-to-house door (R3-018 checks it) and not an outer door (no R3-002)', () => {
    const r = run(model(180));
    expect(of(r, 'R3-018')).toEqual([]);
    expect(of(run([...model(180).slice(0, 4), opening(uid(202), 'door', W40, { x: 122, y: 180 })]), 'R3-018')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Door construction' }),
    ]);
    expect(of(r, 'R3-002')).toEqual([]);
  });
});

describe('EZD-611b R3-003 a new outer door', () => {
  const model = (code?: Values) => [
    ...wallsA(),
    room(ROOM_A, A_RING, 'bedroom'),
    opening(uid(203), 'door', W1, { x: 60, y: -2 }, { code }),
  ];
  it('AC-EZD-611b-2 a door whose glazed area is not set is cannot-check naming it, once the region is yes, HVHZ or not set', () => {
    for (const project of [{ wind_borne_debris: true }, { hvhz: true }]) {
      expect(of(run(model(), project), 'R3-003')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: 'Glazed area', objectId: uid(203) }),
      ]);
    }
    expect(of(run(model()), 'R3-003')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Wind-borne debris region', objectId: ROOM_A }),
    ]);
    expect(of(run(model(), { wind_borne_debris: false, hvhz: false }), 'R3-003')).toEqual([]);
  });
  it('a door with no glazing passes; an unrated glazed door fails in the region', () => {
    expect(of(run(model({ glazed_area: 0 }), { wind_borne_debris: true }), 'R3-003')).toEqual([]);
    expect(statuses(run(model({ glazed_area: 6 }), { wind_borne_debris: true }), 'R3-003')).toEqual(['fail']);
  });
});

describe('EZD-611b AC-EZD-611b-2 the value a rule names is the field’s own label', () => {
  it('every name but Room type is a Code field label of the inspector or Project settings', () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.code_object.field.') || k.startsWith('office.code_project.field.'))
        .map(([, v]) => v),
    );
    const unknown = Object.entries(FBC_R_CH3_NEED)
      .filter(([k, v]) => k !== 'roomType' && !labels.has(v))
      .map(([k]) => k);
    expect(unknown).toEqual([]);
  });
  it('a project value not set, with no room drawn to hang it on, is reported on the object itself', () => {
    const r = of(run([...wallsA(), windowA()]), 'R3-003');
    expect(r).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Wind-borne debris region', objectId: uid(200) })]);
  });
  it('project-level results are never hung on a demolished room', () => {
    const r = run([...wallsA(), room(ROOM_B, B_RING, 'living', 'demo'), room(ROOM_A, A_RING, 'bedroom')]);
    expect(of(r, 'R3-007')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Flood zone', objectId: ROOM_A })]);
  });
});
