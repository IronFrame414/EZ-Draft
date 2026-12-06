// EZD-617 (AC-EZD-617-1 to -4; vault/build/assumptions/EZD-617.md): Florida Residential Ch. 3, R3-113 to R3-150.
// Expected numbers come only from each rule's catalog check text (vault/spec/code-rules.json): R3-115 sill less than
// 24 in. above the floor and more than 72 in. above grade; R3-121 3 ft (36 in.) from the bath door; R3-122 8th
// ionization 20 ft (240 in.), photoelectric 6 ft (72 in.), 9th 10 ft (120 in.); R3-125 the sealed battery only for a
// Level 1 alteration; R3-139 50 percent of the market value; R3-140 to R3-144 BFE + 1 ft or the DFE, whichever is
// higher; R3-143 two flood openings and 1 sq in. per sq ft; R3-150 3,000 ft. Rooms: A (0,0)-(120,120) with walls 1-4
// (wall 1 along y = 0, outdoors; wall 2 along x = 120, its 4.5 in. toward x > 120), B (124.5,0)-(244.5,120) with walls
// 11-14 and C (249,0)-(369,120) with walls 21-24.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj, uid, F1, F2 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { en } from '../../server/messages/catalogs/en';
import { FBC_R_CODE } from './fbc-residential-ch3-rules';
import {
  FBC_R_CH3_4_META,
  FBC_R_CH3_4_NEED,
  FBC_R_CH3_4_NOT_CHECKED,
  FBC_R_CH3_4_RULES,
  fbcResidentialCh3dRuleSets,
} from './fbc-residential-ch3d-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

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
// assumptions EZD-616 Settled row 1: EZD-617 owns R3-113 to R3-150.
const RANGE = catalog.filter((r) => /^R3-(11[3-9]|1[2-4]\d|150)$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(fbcResidentialCh3dRuleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const statuses = (results: CheckResult[], id: string) => of(results, id).map((r) => r.status);

// ---------------------------------------------------------------------------------------------------------------
// Fixtures.

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const A_RING = rect(120, 120);
const B_RING = rect(120, 120, 124.5, 0);
const C_RING = rect(120, 120, 249, 0);
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const ROOM_C = uid(102);
const W1 = uid(1);

const withCode = <T extends ModelObject>(o: T, code: Values): T => ({ ...o, data: { ...o.data, code } }) as T;
const withStatus = <T extends ModelObject>(o: T, status: string): T => ({ ...o, data: { ...o.data, status } }) as T;

const walls = (ring: Point[] = A_RING, first = 1, status = 'existing') =>
  chain(first, ring, 'right').map((w) => withStatus(w as ModelObject, status));

function room(
  roomType: string | null,
  o: { ring?: Point[]; status?: string; code?: Values; id?: string; level?: string } = {},
): ModelObject {
  const r = roomObj(o.id ?? ROOM_A, o.ring ?? A_RING, roomType ?? 'Room', o.level ?? F1);
  const obj = {
    ...r,
    data: { ...r.data, status: o.status ?? 'existing', attributes: { ...r.data.attributes, roomType } },
  } as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}

function opening(
  id: string,
  kind: 'door' | 'window',
  host: string,
  center: Point,
  o: { status?: string; code?: Values; sill?: number } = {},
): ModelObject {
  const width = 36;
  const height = kind === 'door' ? 80 : 48;
  const obj = {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: host, axis: null },
      status: o.status ?? 'existing',
      level: F1,
      attributes: {
        kind,
        width,
        height,
        roughOpening: { width: width + 2, height: height + 2 },
        sillHeight: o.sill ?? (kind === 'door' ? 0 : 36),
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}

function device(
  id: string,
  kind: string,
  at: Point,
  o: { status?: string; code?: Values; level?: string } = {},
): ModelObject {
  const obj = {
    id,
    type: 'device',
    data: { geometry: { point: at }, status: o.status ?? 'existing', level: o.level ?? F1, attributes: { kind } },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
const alarm = (id: string, at: Point, o: Parameters<typeof device>[3] = {}) => device(id, 'smoke_detector', at, o);

function fixture(id: string, kind: string, center: Point, o: { status?: string; code?: Values; width?: number; depth?: number } = {}): ModelObject {
  const obj = {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width: o.width ?? 30, depth: o.depth ?? 26 },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
function hvac(id: string, kind: string, center: Point, status = 'new'): ModelObject {
  return {
    id,
    type: 'hvac',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width: 24, depth: 24 } },
  } as unknown as ModelObject;
}

// The smoke alarm upgrade trigger in most cases below: a New receptacle (an electrical device, Settled row 1).
const WORK = device(uid(400), 'receptacle_duplex', { x: 10, y: 10 }, { status: 'new' });
const ALARM_A = uid(500);
const ALARM_B = uid(501);
const DOOR_AB = uid(301);
const DOOR_BC = uid(302);
// Bedroom A, hall B, bath C in a row: a door A-B on wall 2 and a door B-C on wall 12 (B's east wall, x = 244.5).
const house = (bType = 'hallway', cType = 'bath') => [
  ...walls(A_RING, 1),
  ...walls(B_RING, 11),
  ...walls(C_RING, 21),
  room('bedroom'),
  room(bType, { id: ROOM_B, ring: B_RING }),
  room(cType, { id: ROOM_C, ring: C_RING }),
  opening(DOOR_AB, 'door', uid(2), { x: 122, y: 60 }),
  opening(DOOR_BC, 'door', uid(12), { x: 246.5, y: 60 }),
];

// Flood project values: zone AE, a substantial improvement (cost exactly 50 % of value), BFE 10 ft (required 11 ft).
const FLOOD: Values = { flood_zone: 'ae', renovation_cost: 50000, assessed_value: 100000, base_flood_elevation: 10 };

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-617-4: every catalog id in the range has a registered rule.

describe('EZD-617 AC-EZD-617-4 every catalog id in the range has a registered rule', () => {
  it('the range is R3-113 to R3-150: 9 Automatic, 15 Needs data, 14 Reminder', () => {
    expect(RANGE).toHaveLength(38);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([9, 15, 14]);
  });

  it('every id is registered in the app registry, for the 9th Edition, and for the 8th when it has an 8th section', () => {
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      const expected = RANGE.filter((r) => edition === FBC9 || r.section_now !== '');
      expect(expected.filter((r) => !ids.has(r.id)).map((r) => r.id), edition).toEqual([]);
    }
    // R3-123 and R3-150 have no 8th Edition section (assumptions EZD-616 Settled row "Edition sentinels").
    expect(app.ruleIds(FBC8)).not.toContain('R3-123');
    expect(app.ruleIds(FBC8)).not.toContain('R3-150');
  });

  it('each rule carries the catalog code, type, trigger, sections per edition and link', () => {
    const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
    const byId = new Map(FBC_R_CH3_4_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      expect(c.code).toBe(FBC_R_CODE);
      const sections: Record<string, string> = { fbc9_nec2023: c.section_next };
      if (c.section_now !== '') sections.fbc8_nec2020 = c.section_now;
      const rule = byId.get(c.id);
      expect(rule, c.id).toMatchObject({
        code: c.code,
        type: TYPE[c.type],
        trigger: c.trigger.replace(/-/g, '_'),
        url: c.url,
      });
      expect(rule?.sections, c.id).toEqual(sections);
    }
    expect(Object.keys(FBC_R_CH3_4_META).sort()).toEqual(RANGE.map((r) => r.id).sort());
  });

  it('a result names its section in the project’s edition and starts not yet verified (R19)', () => {
    const r = of(run([...house(), WORK]), 'R3-118');
    expect(r[0]).toMatchObject({ section: 'R314.3', unverified: true, status: 'fail' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-617-1 and AC-EZD-617-2: a failing and a passing fixture for every Automatic and Needs data rule that runs,
// and cannot-check naming the value.

describe('EZD-617 R3-115 window fall protection', () => {
  const win = (sill: number, code?: Values, status = 'new') => [
    ...walls(),
    room('bedroom'),
    opening(uid(200), 'window', W1, { x: 60, y: -2 }, { sill, status, ...(code ? { code } : {}) }),
  ];
  it('sill under 24 in. and 73 in. above grade fails; 72 in. above grade passes; a 24 in. sill passes unasked', () => {
    expect(of(run(win(23, { sill_height_above_grade: 73 })), 'R3-115')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(200), values: { sillHeight: 23, aboveGrade: 73, required: 72 } }),
    ]);
    expect(of(run(win(23, { sill_height_above_grade: 72 })), 'R3-115')).toEqual([]);
    expect(of(run(win(24)), 'R3-115')).toEqual([]);
  });
  it('AC-EZD-617-2 Sill height above exterior grade not set is cannot-check naming it', () => {
    expect(of(run(win(23)), 'R3-115')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Sill height above exterior grade', objectId: uid(200) }),
    ]);
  });
  it('a fixed window or an existing window is not checked', () => {
    expect(of(run(win(23, { window_type: 'fixed' })), 'R3-115')).toEqual([]);
    expect(of(run(win(23, undefined, 'existing')), 'R3-115')).toEqual([]);
  });
});

describe('EZD-617 R3-117 smoke alarm upgrade trigger (Settled row 1; EZD-616 Settled "Classifier" row)', () => {
  const interiorWall = () => [
    ...walls(A_RING, 1).map((w) => (w.id === uid(2) ? withStatus(w, 'new') : w)),
    ...walls(B_RING, 11),
    room('bedroom'),
    room('living', { id: ROOM_B, ring: B_RING }),
  ];
  it('a New interior wall gives one information note; a New lavatory only gives none', () => {
    expect(of(run(interiorWall()), 'R3-117')).toEqual([
      expect.objectContaining({ status: 'fail', severity: 'note', objectType: 'room' }),
    ]);
    const plumbing = [...walls(), room('bath'), fixture(uid(600), 'lavatory', { x: 60, y: 100 })];
    expect(of(run(plumbing), 'R3-117')).toEqual([]);
  });
  it('the trigger turns R3-118 on; plumbing-only work or a New exterior window does not', () => {
    expect(statuses(run(interiorWall()), 'R3-118')).toEqual(['fail']);
    const plumbing = [...walls(), room('bedroom'), fixture(uid(600), 'lavatory', { x: 60, y: 100 })];
    expect(of(run(plumbing), 'R3-118')).toEqual([]);
    const window = [...walls(), room('bedroom'), opening(uid(200), 'window', W1, { x: 60, y: -2 }, { status: 'new' })];
    expect(of(run(window), 'R3-117')).toEqual([]);
    expect(of(run(window), 'R3-118')).toEqual([]);
  });
  it('a New Bedroom, a New ceiling fan device or a Demo interior door triggers it', () => {
    expect(of(run([...walls(), room('bedroom', { status: 'new' })]), 'R3-117')).toHaveLength(1);
    expect(of(run([...house(), device(uid(401), 'ceiling_fan', { x: 60, y: 60 }, { status: 'new' })]), 'R3-117')).toHaveLength(1);
    const demoDoor = house().map((o) => (o.id === DOOR_AB ? withStatus(o, 'demo') : o));
    expect(of(run(demoDoor), 'R3-117')).toHaveLength(1);
  });
});

describe('EZD-617 R3-118 smoke alarm in each bedroom', () => {
  it('a bedroom with an alarm inside passes; one without fails', () => {
    expect(of(run([...house(), WORK, alarm(ALARM_A, { x: 60, y: 60 })]), 'R3-118')).toEqual([]);
    expect(of(run([...house(), WORK]), 'R3-118')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, severity: 'warning' }),
    ]);
  });
});

describe('EZD-617 R3-119 smoke alarm outside sleeping areas', () => {
  it('an alarm in the hall the bedroom door opens into passes; one only in the bedroom fails', () => {
    expect(of(run([...house(), WORK, alarm(ALARM_B, { x: 180, y: 60 })]), 'R3-119')).toEqual([]);
    expect(of(run([...house(), WORK, alarm(ALARM_A, { x: 60, y: 60 })]), 'R3-119')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A }),
    ]);
  });
  it('a bedroom with no door to another room is not checked', () => {
    const noDoor = house().filter((o) => o.id !== DOOR_AB);
    expect(of(run([...noDoor, WORK]), 'R3-119')).toEqual([]);
  });
});

describe('EZD-617 R3-120 smoke alarm on each story', () => {
  const twoFloors = (alarmUp: boolean) => [
    ...house(),
    WORK,
    alarm(ALARM_B, { x: 180, y: 60 }),
    room('living', { id: uid(110), level: F2 }),
    ...(alarmUp ? [alarm(uid(503), { x: 60, y: 60 }, { level: F2 })] : []),
  ];
  it('an alarm on every floor passes; a floor with none fails on its first room', () => {
    expect(of(run(twoFloors(true)), 'R3-120')).toEqual([]);
    expect(of(run(twoFloors(false)), 'R3-120')).toEqual([expect.objectContaining({ status: 'fail', objectId: uid(110) })]);
  });
});

describe('EZD-617 R3-121 smoke alarm distance from bathroom', () => {
  // The bath door B-C is 36 in. wide on wall 12 (x = 244.5), centered at (246.5, 60): its opening runs y 42 to 78.
  it('an alarm 36 in. from the bath door opening passes; 35 1/2 in. fails', () => {
    expect(of(run([...house(), alarm(ALARM_B, { x: 210.5, y: 60 }, { status: 'new' })]), 'R3-121')).toEqual([]);
    expect(of(run([...house(), alarm(ALARM_B, { x: 211, y: 60 }, { status: 'new' })]), 'R3-121')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ALARM_B, values: { measured: 35.5, required: 36 } }),
    ]);
  });
  it('a door that is not a bath door is not measured; an existing alarm is tested only when R3-117 fires', () => {
    expect(of(run([...house('hallway', 'living'), alarm(ALARM_B, { x: 211, y: 60 }, { status: 'new' })]), 'R3-121')).toEqual([]);
    expect(of(run([...house(), alarm(ALARM_B, { x: 211, y: 60 })]), 'R3-121')).toEqual([]);
    expect(statuses(run([...house(), WORK, alarm(ALARM_B, { x: 211, y: 60 })]), 'R3-121')).toEqual(['fail']);
  });
});

describe('EZD-617 R3-122 smoke alarm distance from cooking (per edition)', () => {
  // A 30 in. wide range centered at (300, 60): its outline runs x 285 to 315. An alarm at (285 - d, 60) is d in. away.
  const kitchen = (d: number, code?: Values) => [
    fixture(uid(600), 'range', { x: 300, y: 60 }),
    alarm(ALARM_A, { x: 285 - d, y: 60 }, { status: 'new', ...(code ? { code } : {}) }),
  ];
  it('9th Edition: 10 ft (120 in.) passes, 119 1/2 in. fails, whatever the sensing', () => {
    expect(of(run(kitchen(120)), 'R3-122')).toEqual([]);
    expect(of(run(kitchen(119.5, { alarm_sensing: 'photoelectric' })), 'R3-122')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ALARM_A, values: { measured: 119.5, required: 120 } }),
    ]);
  });
  it('8th Edition ionization: 20 ft (240 in.) passes, 239 in. fails', () => {
    expect(of(run(kitchen(240, { alarm_sensing: 'ionization' }), {}, FBC8), 'R3-122')).toEqual([]);
    expect(of(run(kitchen(239, { alarm_sensing: 'ionization' }), {}, FBC8), 'R3-122')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 239, required: 240 } }),
    ]);
  });
  it('8th Edition photoelectric or listed for cooking: 6 ft (72 in.) passes, 71 in. fails', () => {
    for (const s of ['photoelectric', 'cooking_listed']) {
      expect(of(run(kitchen(72, { alarm_sensing: s }), {}, FBC8), 'R3-122'), s).toEqual([]);
      expect(statuses(run(kitchen(71, { alarm_sensing: s }), {}, FBC8), 'R3-122'), s).toEqual(['fail']);
    }
  });
  it('AC-EZD-617-2 8th Edition, sensing not set: between 6 ft and 20 ft is cannot-check naming Alarm sensing', () => {
    expect(of(run(kitchen(100), {}, FBC8), 'R3-122')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Alarm sensing', objectId: ALARM_A }),
    ]);
    // The catalog note: 6 ft is the absolute minimum; 20 ft or more passes without the sensing.
    expect(of(run(kitchen(71), {}, FBC8), 'R3-122')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 71, required: 72 } }),
    ]);
    expect(of(run(kitchen(240), {}, FBC8), 'R3-122')).toEqual([]);
  });
});

describe('EZD-617 R3-123 smoke or heat detection in an attached garage (9th Edition only)', () => {
  const garage = (withAlarm: boolean) => [
    ...house('garage'),
    WORK,
    ...(withAlarm ? [alarm(ALARM_B, { x: 180, y: 60 })] : []),
  ];
  it('a garage with an alarm passes; one without fails; under the 8th Edition it is not run', () => {
    expect(of(run(garage(true)), 'R3-123')).toEqual([]);
    expect(of(run(garage(false)), 'R3-123')).toEqual([expect.objectContaining({ status: 'fail', objectId: ROOM_B })]);
    expect(of(run(garage(false), {}, FBC8), 'R3-123')).toEqual([]);
  });
});

describe('EZD-617 R3-124 smoke alarm interconnection', () => {
  const two = (a: Values, b: Values) => [
    alarm(ALARM_A, { x: 60, y: 60 }, { status: 'new', code: a }),
    alarm(ALARM_B, { x: 180, y: 60 }, { status: 'new', code: b }),
  ];
  it('wired or listed wireless passes; none fails', () => {
    expect(of(run(two({ alarm_interconnect: 'wired' }, { alarm_interconnect: 'wireless' })), 'R3-124')).toEqual([]);
    expect(of(run(two({ alarm_interconnect: 'wired' }, { alarm_interconnect: 'none' })), 'R3-124')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ALARM_B }),
    ]);
  });
  it('AC-EZD-617-2 Interconnected not set is cannot-check naming it; a lone alarm is not asked', () => {
    expect(of(run(two({ alarm_interconnect: 'wired' }, {})), 'R3-124')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Interconnected', objectId: ALARM_B }),
    ]);
    expect(of(run([alarm(ALARM_A, { x: 60, y: 60 }, { status: 'new' })]), 'R3-124')).toEqual([]);
  });
});

describe('EZD-617 R3-125 smoke alarm power source', () => {
  const one = (code?: Values) => [alarm(ALARM_A, { x: 60, y: 60 }, { status: 'new', ...(code ? { code } : {}) })];
  it('hard-wired with backup passes; a sealed 10-year battery passes at Level 1 and fails at Level 2', () => {
    expect(of(run(one({ alarm_power: 'hardwired_battery_backup' }), { alteration_level: 2 }), 'R3-125')).toEqual([]);
    expect(of(run(one({ alarm_power: 'sealed_10_year_battery' }), { alteration_level: 1 }), 'R3-125')).toEqual([]);
    expect(of(run(one({ alarm_power: 'sealed_10_year_battery' }), { alteration_level: 2 }), 'R3-125')).toEqual([
      expect.objectContaining({ status: 'fail', values: { power: 'sealed_10_year_battery', alterationLevel: 2 } }),
    ]);
  });
  it('without a stored level, the plan’s level is used (no reconfigured room: Level 1)', () => {
    expect(of(run(one({ alarm_power: 'sealed_10_year_battery' })), 'R3-125')).toEqual([]);
  });
  it('AC-EZD-617-2 Alarm power not set is cannot-check naming it', () => {
    expect(of(run(one()), 'R3-125')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Alarm power', objectId: ALARM_A }),
    ]);
  });
});

describe('EZD-617 R3-139 flood: substantial improvement test', () => {
  const r = (p: Values) => of(run([room('living')], p), 'R3-139');
  it('cost at 50 % of value fails; just under passes; zone X passes', () => {
    expect(r(FLOOD)).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { floodZone: 'ae', costUsd: 50000, valueUsd: 100000 } }),
    ]);
    expect(r({ ...FLOOD, renovation_cost: 49999 })).toEqual([]);
    expect(r({ flood_zone: 'x' })).toEqual([]);
  });
  it('AC-EZD-617-2 a value not set is cannot-check naming it', () => {
    expect(r({})).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Flood zone' })]);
    expect(r({ flood_zone: 'ae' })).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Renovation cost' })]);
    expect(r({ flood_zone: 'ae', renovation_cost: 1 })).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Assessed structure value' }),
    ]);
  });
});

describe('EZD-617 R3-140 flood: equipment elevation', () => {
  const heater = (code?: Values) => [room('laundry'), fixture(uid(600), 'water_heater', { x: 60, y: 60 }, code ? { code } : {})];
  it('at BFE + 1 ft passes; below fails; the DFE governs where higher', () => {
    expect(of(run(heater({ equipment_elevation: 11 }), FLOOD), 'R3-140')).toEqual([]);
    expect(of(run(heater({ equipment_elevation: 10.9 }), FLOOD), 'R3-140')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(600), values: { measured: 10.9, required: 11 } }),
    ]);
    expect(statuses(run(heater({ equipment_elevation: 11 }), { ...FLOOD, design_flood_elevation: 12 }), 'R3-140')).toEqual(['fail']);
  });
  it('AC-EZD-617-2 Equipment elevation and Base flood elevation not set are cannot-check naming them', () => {
    expect(of(run(heater(), FLOOD), 'R3-140')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Equipment elevation', objectId: uid(600) }),
    ]);
    const noBfe = Object.fromEntries(Object.entries(FLOOD).filter(([k]) => k !== 'base_flood_elevation'));
    expect(of(run(heater({ equipment_elevation: 11 }), noBfe), 'R3-140')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Base flood elevation', objectId: ROOM_A }),
    ]);
  });
  it('runs only for a substantial improvement', () => {
    expect(of(run(heater(), { ...FLOOD, renovation_cost: 1 }), 'R3-140')).toEqual([]);
  });
});

describe('EZD-617 R3-141 flood-damage-resistant materials', () => {
  const r = (code?: Values) => of(run([room('kitchen', { status: 'new', ...(code ? { code } : {}) })], FLOOD), 'R3-141');
  it('a room in the work with its floor at BFE + 1 ft passes; below fails', () => {
    expect(r({ floor_elevation: 11 })).toEqual([]);
    expect(r({ floor_elevation: 10.5 })).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { measured: 10.5, required: 11 } }),
    ]);
  });
  it('AC-EZD-617-2 Floor elevation not set is cannot-check naming it', () => {
    expect(r()).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Floor elevation' })]);
  });
});

describe('EZD-617 R3-142 flood: lowest floor elevation (A zones)', () => {
  const r = (p: Values) => of(run([room('living')], { ...FLOOD, ...p }), 'R3-142');
  it('lowest floor at BFE + 1 ft passes; below fails; a V zone is not this rule', () => {
    expect(r({ lowest_floor_elevation: 11 })).toEqual([]);
    expect(r({ lowest_floor_elevation: 10 })).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 10, required: 11 } }),
    ]);
    expect(r({ flood_zone: 've', lowest_floor_elevation: 10 })).toEqual([]);
  });
  it('AC-EZD-617-2 Lowest floor elevation not set is cannot-check naming it', () => {
    expect(r({})).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Lowest floor elevation' })]);
  });
});

describe('EZD-617 R3-143 flood: enclosed areas below elevation (change of use)', () => {
  // A 120 in. square garage is 100 sq ft: 100 sq in. of flood vent area.
  const P: Values = { ...FLOOD, change_of_use: true };
  const r = (type: string, code: Values, p: Values = P) => of(run([room(type, { code })], p), 'R3-143');
  it('a garage below the required elevation with two vents of 100 sq in. passes; 99 sq in. or one vent fails', () => {
    expect(r('garage', { floor_elevation: 9, flood_vent_count: 2, flood_vent_area: 100 })).toEqual([]);
    expect(r('garage', { floor_elevation: 9, flood_vent_count: 2, flood_vent_area: 99 })).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'vent_area', measured: 99, required: 100 } }),
    ]);
    expect(r('garage', { floor_elevation: 9, flood_vent_count: 1, flood_vent_area: 100 })).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'vents', measured: 1, required: 2 } }),
    ]);
  });
  it('a garage at the required elevation passes; a garage turned bedroom below it fails', () => {
    expect(r('garage', { floor_elevation: 11 })).toEqual([]);
    expect(of(run([room('bedroom', { status: 'new', code: { floor_elevation: 9 } })], P), 'R3-143')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'use', roomType: 'bedroom' } }),
    ]);
  });
  it('AC-EZD-617-2 Floor elevation, Flood vents and Flood vent net area not set are cannot-check naming them', () => {
    expect(r('garage', {})).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Floor elevation' })]);
    expect(r('garage', { floor_elevation: 9 })).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'Flood vents' })]);
    expect(r('garage', { floor_elevation: 9, flood_vent_count: 2 })).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Flood vent net area' }),
    ]);
  });
  it('runs only under a change of use', () => {
    expect(r('garage', {}, FLOOD)).toEqual([]);
  });
});

describe('EZD-617 R3-144 flood: coastal high hazard', () => {
  const r = (p: Values) => of(run([room('living')], { ...FLOOD, flood_zone: 've', ...p }), 'R3-144');
  it('lowest member at BFE + 1 ft passes; below fails; an A zone is not this rule', () => {
    expect(r({ lowest_member_elevation: 11 })).toEqual([]);
    expect(r({ lowest_member_elevation: 10.5 })).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 10.5, required: 11 } }),
    ]);
    expect(r({ flood_zone: 'ae', lowest_member_elevation: 10 })).toEqual([]);
  });
  it('AC-EZD-617-2 the lowest member elevation not set is cannot-check naming it', () => {
    expect(r({})).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Lowest horizontal structural member elevation' }),
    ]);
  });
});

describe('EZD-617 R3-150 corrosion-resistant fasteners near salt water (9th Edition only)', () => {
  const work = [...walls(A_RING, 1, 'new'), room('living')];
  it('3,000 ft from the coast fails; 3,001 ft passes; under the 8th Edition it is not run', () => {
    expect(of(run(work, { distance_to_saltwater: 3000 }), 'R3-150')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 3000, required: 3000 } }),
    ]);
    expect(of(run(work, { distance_to_saltwater: 3001 }), 'R3-150')).toEqual([]);
    expect(of(run(work, { distance_to_saltwater: 3000 }, FBC8), 'R3-150')).toEqual([]);
  });
  it('AC-EZD-617-2 Distance to saltwater coastline not set is cannot-check naming it', () => {
    expect(of(run(work), 'R3-150')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Distance to saltwater coastline' }),
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Rules on things the model cannot draw, and the new-dwelling rules (Settled row 2).

describe('EZD-617 rules on objects the model cannot draw, and new-dwelling rules, report not checked', () => {
  // EZD-648 (Q-0789): R3-113, R3-114 and R3-146 run on the guard and loft.
  // EZD-658 (Q-0789): R3-149 runs on a New standby generator.
  const IDS = ['R3-116', 'R3-127', 'R3-128', 'R3-129', 'R3-130', 'R3-135', 'R3-137', 'R3-138', 'R3-147', 'R3-148'];
  it('lists exactly these, and the Check list names them in both editions', () => {
    expect([...FBC_R_CH3_4_NOT_CHECKED].sort()).toEqual(IDS);
    expect(notCheckedRuleIds(FBC9)).toEqual(expect.arrayContaining(IDS));
    expect(notCheckedRuleIds(FBC8)).toEqual(expect.arrayContaining(IDS));
  });
  it('none of them gives a result, even in a model full of new work (R3-127 and R3-137: not run)', () => {
    const objects = [
      ...house(),
      ...walls(rect(30, 120, 0, 200), 31, 'new'),
      room('bedroom', { id: uid(110), ring: rect(30, 120, 0, 200), status: 'new' }),
      fixture(uid(600), 'toilet', { x: 300, y: 60 }),
      hvac(uid(700), 'air_handler', { x: 180, y: 60 }),
      opening(uid(200), 'window', W1, { x: 60, y: -2 }, { status: 'new', sill: 10 }),
    ];
    const r = run(objects, { ...FLOOD, change_of_use: true });
    for (const id of FBC_R_CH3_4_NOT_CHECKED) expect(of(r, id), id).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-617-3: each Reminder appears when its trigger object exists and not otherwise; once per check.

describe('EZD-617 AC-EZD-617-3 Reminders', () => {
  const reminders = (r: CheckResult[], id: string) => of(r, id).filter((x) => x.status === 'reminder');
  type Case = { id: string; with: () => ModelObject[]; without: () => ModelObject[]; project?: Values; withoutProject?: Values };
  const framed: Case['with'] = () => [...walls(A_RING, 1, 'new'), room('living')];
  const plain: Case['without'] = () => [...walls(), room('living')];
  const drain: Case['with'] = () => [...plain(), fixture(uid(600), 'toilet', { x: 60, y: 60 }), fixture(uid(601), 'lavatory', { x: 90, y: 60 })];
  const noDrain: Case['without'] = () => [...plain(), fixture(uid(600), 'toilet', { x: 60, y: 60 }, { status: 'existing' }), fixture(uid(601), 'range', { x: 90, y: 60 })];
  const cases: Case[] = [
    {
      // A New smoke alarm; two give one checklist item. An existing one does not.
      id: 'R3-126',
      with: () => [alarm(ALARM_A, { x: 60, y: 60 }, { status: 'new' }), alarm(ALARM_B, { x: 180, y: 60 }, { status: 'new' })],
      without: () => [alarm(ALARM_A, { x: 60, y: 60 })],
    },
    { id: 'R3-131', with: framed, without: plain },
    { id: 'R3-132', with: framed, without: plain },
    { id: 'R3-133', with: drain, without: noDrain },
    { id: 'R3-134', with: drain, without: noDrain },
    {
      // A New air handler (a new or relocated condensate line); a New supply register does not.
      id: 'R3-136',
      with: () => [...plain(), hvac(uid(700), 'air_handler', { x: 60, y: 60 })],
      without: () => [...plain(), hvac(uid(700), 'supply', { x: 60, y: 60 })],
    },
    {
      // EZD-658: a New standby generator; an Existing one does not.
      id: 'R3-149',
      with: () => [...plain(), hvac(uid(700), 'generator', { x: 200, y: 60 })],
      without: () => [...plain(), hvac(uid(700), 'generator', { x: 200, y: 60 }, 'existing')],
    },
    {
      // A substantial improvement in a flood hazard area; the same project under 50 % gives none.
      id: 'R3-145',
      with: () => [room('living')],
      without: () => [room('living')],
      project: FLOOD,
      withoutProject: { ...FLOOD, renovation_cost: 49999 },
    },
  ];

  it('covers every Reminder of the range that has a trigger in the model', () => {
    const notChecked = new Set(FBC_R_CH3_4_NOT_CHECKED);
    const reminderIds = RANGE.filter((r) => r.type === 'Reminder' && !notChecked.has(r.id)).map((r) => r.id);
    expect(cases.map((c) => c.id).sort()).toEqual(reminderIds.sort());
  });

  for (const c of cases) {
    it(`${c.id} appears once when its trigger exists and not otherwise`, () => {
      expect(reminders(run(c.with(), c.project ?? {}), c.id)).toHaveLength(1);
      expect(reminders(run(c.without(), c.withoutProject ?? {}), c.id)).toHaveLength(0);
    });
  }
});

describe('EZD-617 AC-EZD-617-2 the value a rule names is the field’s own label', () => {
  it('every name but Room type is a Code field label of the inspector or the project', () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.code_object.field.') || k.startsWith('office.code_project.field.'))
        .map(([, v]) => v),
    );
    const unknown = Object.entries(FBC_R_CH3_4_NEED)
      .filter(([k, v]) => k !== 'roomType' && !labels.has(v))
      .map(([k]) => k);
    expect(unknown).toEqual([]);
  });
});

describe('EZD-617 the rule set slot holds R3-113 to R3-150', () => {
  it('for the 9th Edition all 38; for the 8th all but R3-123 and R3-150', () => {
    const app = appRuleRegistry();
    const ids = RANGE.map((r) => r.id);
    const inSet = (edition: string) => app.ruleIds(edition).filter((id) => ids.includes(id));
    expect(inSet(FBC9)).toEqual(ids);
    expect(inSet(FBC8)).toEqual(ids.filter((id) => id !== 'R3-123' && id !== 'R3-150'));
  });
});
