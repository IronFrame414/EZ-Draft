// EZD-616 (AC-EZD-616-1 to -4; vault/build/assumptions/EZD-616.md): Florida Residential Ch. 3, R3-079 to R3-112.
// Expected numbers come only from each rule's catalog check text (vault/spec/code-rules.json; Settled rows): R3-082
// 5.7 and 5.0 sq ft, R3-083 24 in. and 20 in., R3-084 44 in., R3-087 the 5.7 sq ft of R310.2.1, R3-090 32 in. and 78
// in., R3-091 36 in. and the door's width, R3-092 1-1/2 in. and 7-3/4 in., R3-093 7-3/4 in., R3-095 36 in. (Settled
// row: 36 in. passes, 35 15/16 in. fails). Room A is (0,0)-(120,120) with walls 1-4 (wall 1 along y = 0, outward to
// y < 0; wall 2 along x = 120, its 4.5 in. thickness toward x > 120).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { en } from '../../server/messages/catalogs/en';
import { FBC_R_CODE } from './fbc-residential-ch3-rules';
import {
  FBC_R_CH3_3_META,
  FBC_R_CH3_3_NEED,
  FBC_R_CH3_3_NOT_CHECKED,
  FBC_R_CH3_3_RULES,
  fbcResidentialCh3cRuleSets,
} from './fbc-residential-ch3c-rules';
import { loftObject } from './guard-ramp-loft.test-helpers';
import { stairObject } from './stair.test-helpers';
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
// Settled row 1: EZD-616 owns R3-079 to R3-112.
const RANGE = catalog.filter((r) => /^R3-(079|08\d|09\d|10\d|11[0-2])$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(fbcResidentialCh3cRuleSets(CODE_EDITIONS));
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
const ROOM_A = uid(100);
// EZD-648: a loft in the middle of room A.
const LOFT_RING = rect(48, 48, 36, 36);
const ROOM_B = uid(101);
const ROOM_C = uid(102);
const W1 = uid(1);
const W2 = uid(2);

const withCode = <T extends ModelObject>(o: T, code: Values): T => ({ ...o, data: { ...o.data, code } }) as T;
const withStatus = <T extends ModelObject>(o: T, status: string): T => ({ ...o, data: { ...o.data, status } }) as T;

const walls = (ring: Point[] = A_RING, first = 1, status = 'existing') =>
  chain(first, ring, 'right').map((w) => withStatus(w as ModelObject, status));

function room(
  roomType: string | null,
  o: { ring?: Point[]; status?: string; code?: Values; id?: string } = {},
): ModelObject {
  const r = roomObj(o.id ?? ROOM_A, o.ring ?? A_RING, roomType ?? 'Room');
  const obj = {
    ...r,
    data: { ...r.data, status: o.status ?? 'new', attributes: { ...r.data.attributes, roomType } },
  } as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}

// EZD-672: a New hard-wired EV charger in room A.
const evCharger = (): ModelObject =>
  ({
    id: uid(470),
    type: 'device',
    data: { geometry: { point: { x: 60, y: 60 } }, status: 'new', level: F1, attributes: { kind: 'ev_charger', connection: 'hardwired' } },
  }) as unknown as ModelObject;

type OpeningOptions = {
  status?: string;
  code?: Values;
  width?: number;
  height?: number;
  sill?: number;
  shutter?: string;
};
function opening(id: string, kind: 'door' | 'window', host: string, center: Point, o: OpeningOptions = {}): ModelObject {
  const width = o.width ?? 36;
  const height = o.height ?? (kind === 'door' ? 80 : 48);
  const obj = {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: host, axis: null },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        kind,
        width,
        height,
        roughOpening: { width: width + 2, height: height + 2 },
        sillHeight: o.sill ?? (kind === 'door' ? 0 : 36),
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: o.shutter ? 'shutter' : 'not_rated',
        shutterType: o.shutter ?? null,
        roughOpeningMode: 'auto',
      },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
const WIN = uid(200);
const WIN2 = uid(202);
const DOOR = uid(201);
// A window and a door in room A's south wall (wall 1, outdoors).
const windowA = (o: OpeningOptions = {}, at = 60, id = WIN) => opening(id, 'window', W1, { x: at, y: -2 }, o);
const doorA = (o: OpeningOptions = {}, at = 60, id = DOOR) => opening(id, 'door', W1, { x: at, y: -2 }, o);
// A window facing open air, the escape opening values set to pass unless a case overrides them.
const GOOD_WINDOW: Values = {
  window_faces: 'open_yard',
  net_clear_opening: 5.7,
  net_clear_height: 24,
  net_clear_width: 20,
};
const bedroom = (o: Parameters<typeof room>[1] = {}) => [...walls(), room('bedroom', o)];

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-616-4: every catalog id in the range has a registered rule.

describe('EZD-616 AC-EZD-616-4 every catalog id in the range has a registered rule', () => {
  it('the range is R3-079 to R3-112: 18 Automatic, 9 Needs data, 7 Reminder', () => {
    expect(RANGE).toHaveLength(34);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([18, 9, 7]);
  });

  it('every id is registered in the app registry, for the 9th Edition, and for the 8th when it has an 8th section', () => {
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      const expected = RANGE.filter((r) => edition === FBC9 || r.section_now !== '');
      expect(expected.filter((r) => !ids.has(r.id)).map((r) => r.id), edition).toEqual([]);
    }
    // R3-079 has no 8th Edition section (Settled row "Edition sentinels").
    expect(app.ruleIds(FBC8)).not.toContain('R3-079');
  });

  it('each rule carries the catalog code, type, trigger, sections per edition and link', () => {
    const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
    const byId = new Map(FBC_R_CH3_3_RULES.map((r) => [r.id, r]));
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
    expect(Object.keys(FBC_R_CH3_3_META).sort()).toEqual(RANGE.map((r) => r.id).sort());
  });

  it('a result names its section in the project’s edition and starts not yet verified (R19)', () => {
    const r = of(run(bedroom()), 'R3-080');
    expect(r[0]).toMatchObject({ section: 'R310.1', unverified: true, status: 'fail' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-616-1 and AC-EZD-616-2: a failing and a passing fixture for every Automatic and Needs data rule that runs,
// and cannot-check naming the value.

describe('EZD-616 R3-080 emergency escape opening required', () => {
  it('a new bedroom with a window facing open air passes; one with no outdoor opening fails', () => {
    expect(of(run([...bedroom(), windowA({ code: GOOD_WINDOW })]), 'R3-080')).toEqual([]);
    expect(of(run(bedroom()), 'R3-080')).toEqual([expect.objectContaining({ status: 'fail', objectId: ROOM_A })]);
  });
  it('an outdoor door serves; a window onto an enclosed porch or sunroom, or a fixed window, does not', () => {
    expect(of(run([...bedroom(), doorA()]), 'R3-080')).toEqual([]);
    for (const code of [{ window_faces: 'enclosed_porch' }, { window_faces: 'sunroom' }, { window_faces: 'open_yard', window_type: 'fixed' }])
      expect(statuses(run([...bedroom(), windowA({ code })]), 'R3-080'), JSON.stringify(code)).toEqual(['fail']);
  });
  it('AC-EZD-616-2 Window faces not set is cannot-check naming it, on the window', () => {
    expect(of(run([...bedroom(), windowA()]), 'R3-080')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Window faces', objectId: WIN }),
    ]);
  });
  it('runs on the change-of-use trigger: an existing bedroom only when change of use is yes', () => {
    const existing = bedroom({ status: 'existing' });
    expect(of(run(existing), 'R3-080')).toEqual([]);
    expect(statuses(run(existing, { change_of_use: true }), 'R3-080')).toEqual(['fail']);
    expect(of(run([...walls(), room('living')], { change_of_use: true }), 'R3-080')).toEqual([]);
  });
  it('a wall set Exterior wall No makes its window no escape opening; Yes makes an inner wall’s window one', () => {
    const inner = bedroom().map((o) => (o.id === W1 ? withCode(o, { exterior_wall: false }) : o));
    expect(statuses(run([...inner, windowA({ code: GOOD_WINDOW })]), 'R3-080')).toEqual(['fail']);
    // Room B east of room A shares wall 2, so wall 2 is an inner wall by the plan.
    const b = room('living', { id: ROOM_B, ring: rect(120, 120, 124.5, 0) });
    const onW2 = (code: Values) => opening(WIN, 'window', W2, { x: 122, y: 60 }, { code });
    expect(statuses(run([...bedroom(), b, onW2(GOOD_WINDOW)]), 'R3-080')).toEqual(['fail']);
    const flagged = bedroom().map((o) => (o.id === W2 ? withCode(o, { exterior_wall: true }) : o));
    expect(of(run([...flagged, b, onW2(GOOD_WINDOW)]), 'R3-080')).toEqual([]);
  });
});

describe('EZD-616 R3-082 escape opening net clear area', () => {
  const model = (code: Values, more: ModelObject[] = []) => [...bedroom(), windowA({ code: { ...GOOD_WINDOW, ...code } }), ...more];
  it('5.7 sq ft passes; 5.6 at a window that is not a grade-floor opening fails', () => {
    expect(of(run(model({ net_clear_opening: 5.7 })), 'R3-082')).toEqual([]);
    expect(of(run(model({ net_clear_opening: 5.6, grade_floor_opening: false })), 'R3-082')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { netClearSqFt: 5.6, requiredSqFt: 5.7 } }),
    ]);
  });
  it('a grade-floor opening needs 5.0 sq ft: 5.0 passes, 4.9 fails', () => {
    expect(of(run(model({ net_clear_opening: 5.0, grade_floor_opening: true })), 'R3-082')).toEqual([]);
    expect(statuses(run(model({ net_clear_opening: 4.9, grade_floor_opening: true })), 'R3-082')).toEqual(['fail']);
  });
  it('one window that passes is enough; a second small window does not warn', () => {
    const small = windowA({ code: { ...GOOD_WINDOW, net_clear_opening: 3 } }, 20, WIN2);
    expect(of(run(model({ net_clear_opening: 5.7 }, [small])), 'R3-082')).toEqual([]);
  });
  it('AC-EZD-616-2 Net clear opening not set, and Grade-floor opening between 5.0 and 5.7, are cannot-check naming them', () => {
    expect(of(run([...bedroom(), windowA({ code: { window_faces: 'open_yard' } })]), 'R3-082')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Net clear opening', objectId: WIN }),
    ]);
    expect(of(run(model({ net_clear_opening: 5.3 })), 'R3-082')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Grade-floor opening', objectId: WIN }),
    ]);
  });
});

describe('EZD-616 R3-083 escape opening clear height and width', () => {
  const model = (code: Values) => [...bedroom(), windowA({ code: { ...GOOD_WINDOW, ...code } })];
  it('24 in. high and 20 in. wide passes; 23 7/8 in. high or 19 7/8 in. wide fails', () => {
    expect(of(run(model({})), 'R3-083')).toEqual([]);
    expect(of(run(model({ net_clear_height: 23.875 })), 'R3-083')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'height', measured: 23.875, required: 24 } }),
    ]);
    expect(of(run(model({ net_clear_width: 19.875 })), 'R3-083')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'width', measured: 19.875, required: 20 } }),
    ]);
  });
  it('AC-EZD-616-2 height and width not set are cannot-check naming them', () => {
    expect(of(run([...bedroom(), windowA({ code: { window_faces: 'open_yard' } })]), 'R3-083')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Net clear opening height', objectId: WIN }),
    ]);
    expect(of(run([...bedroom(), windowA({ code: { window_faces: 'open_yard', net_clear_height: 30 } })]), 'R3-083')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Net clear opening width', objectId: WIN }),
    ]);
  });
});

describe('EZD-616 R3-084 escape opening sill height', () => {
  it('a sill 44 in. above the floor passes; 44 1/4 in. fails', () => {
    expect(of(run([...bedroom(), windowA({ sill: 44, code: GOOD_WINDOW })]), 'R3-084')).toEqual([]);
    expect(of(run([...bedroom(), windowA({ sill: 44.25, code: GOOD_WINDOW })]), 'R3-084')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { measured: 44.25, required: 44 } }),
    ]);
  });
  it('an existing bedroom without a change of use is not checked', () => {
    expect(of(run([...bedroom({ status: 'existing' }), windowA({ sill: 60, status: 'existing' })]), 'R3-084')).toEqual([]);
  });
});

describe('EZD-616 R3-086 replacement window exemption', () => {
  const model = (code: Values, project: Values = {}) =>
    run([...bedroom({ status: 'existing' }), windowA({ code })], project);
  it('a replacement of the same operating style passes; a changed style fails; a new opening is not a replacement', () => {
    const same = { replacement_in_existing_opening: true, old_window_type: 'casement', window_type: 'casement' };
    expect(of(model(same), 'R3-086')).toEqual([]);
    expect(of(model({ ...same, window_type: 'single_hung' }), 'R3-086')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: WIN, values: { oldType: 'casement', newType: 'single_hung' } }),
    ]);
    expect(of(model({ replacement_in_existing_opening: false }), 'R3-086')).toEqual([]);
  });
  it('AC-EZD-616-2 Replacement in existing opening, Old window type and Window type not set are cannot-check naming them', () => {
    expect(of(model({}), 'R3-086')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Replacement in existing opening', objectId: WIN }),
    ]);
    expect(of(model({ replacement_in_existing_opening: true }), 'R3-086')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Old window type' }),
    ]);
    expect(of(model({ replacement_in_existing_opening: true, old_window_type: 'slider' }), 'R3-086')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Window type' }),
    ]);
  });
  it('under a change of use the exemption does not apply, so the rule is not asked', () => {
    expect(of(model({}, { change_of_use: true }), 'R3-086')).toEqual([]);
  });
});

describe('EZD-616 R3-087 door as the escape opening', () => {
  const model = (code?: Values) => [...bedroom(), doorA({ code })];
  it('a door 32 in. by 78 in. clear passes; 20 in. by 40 in. (5.56 sq ft) fails', () => {
    expect(of(run(model({ clear_width: 32, clear_height: 78 })), 'R3-087')).toEqual([]);
    expect(of(run(model({ clear_width: 20, clear_height: 40 })), 'R3-087')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { netClearSqFt: 5.56, requiredSqFt: 5.7 } }),
    ]);
  });
  it('AC-EZD-616-2 Clear width and Clear height not set are cannot-check naming them, on the door', () => {
    expect(of(run(model()), 'R3-087')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Clear width', objectId: DOOR }),
    ]);
    expect(of(run(model({ clear_width: 32 })), 'R3-087')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Clear height', objectId: DOOR }),
    ]);
  });
  it('a bedroom with a window that may serve is not asked about its door', () => {
    expect(of(run([...model(), windowA({ code: GOOD_WINDOW }, 20, WIN)]), 'R3-087')).toEqual([]);
  });
});

// Three rooms in a row on one floor: A (bedroom), B, C (living). Doors: A-B on wall 2, B-C on wall 12 (B's east wall),
// and an outdoor door in C's south wall (wall 21). The gaps between outlines are the 4.5 in. walls.
const B_RING = rect(120, 120, 124.5, 0);
const C_RING = rect(120, 120, 249, 0);
const EXIT = uid(300);
function row(bType: string, o: { doorAB?: boolean; doorBC?: boolean } = {}): ModelObject[] {
  return [
    ...walls(A_RING, 1),
    ...walls(B_RING, 11),
    ...walls(C_RING, 21),
    room('bedroom', { status: 'existing' }),
    room(bType, { id: ROOM_B, ring: B_RING, status: 'existing' }),
    room('living', { id: ROOM_C, ring: C_RING }),
    ...(o.doorAB === false ? [] : [opening(uid(301), 'door', W2, { x: 122, y: 60 }, { status: 'existing' })]),
    ...(o.doorBC === false ? [] : [opening(uid(302), 'door', uid(12), { x: 246.5, y: 60 }, { status: 'existing' })]),
    opening(EXIT, 'door', uid(21), { x: 309, y: -2 }, { status: 'existing' }),
  ];
}

describe('EZD-616 R3-089 egress path not through a garage', () => {
  it('a bedroom reaching the outdoor door through a hallway passes; through a garage fails', () => {
    expect(of(run(row('hallway')), 'R3-089')).toEqual([]);
    expect(of(run(row('garage')), 'R3-089')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, severity: 'warning' }),
    ]);
  });
  it('rooms whose outlines meet with no wall between them are open to each other', () => {
    const open = [
      ...walls(rect(240, 120), 1),
      room('bedroom', { status: 'existing' }),
      room('living', { id: ROOM_C, ring: rect(120, 120, 120, 0) }),
      opening(EXIT, 'door', W1, { x: 180, y: -2 }, { status: 'existing' }),
    ];
    expect(of(run(open), 'R3-089')).toEqual([]);
  });
  it('AC-EZD-616-2 a room with no door drawn is cannot-check, and the panel says "No door drawn in {room}"', () => {
    expect(of(run(row('hallway', { doorAB: false })), 'R3-089')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Door', objectId: ROOM_A }),
    ]);
    expect(en['office.check_detail.r3_089.cannot_check']).toBe('No door drawn in {object}');
  });
  it('with no work in the project the path is not checked', () => {
    const none = row('garage').map((o) => withStatus(o, 'existing'));
    expect(of(run(none), 'R3-089')).toEqual([]);
  });
});

describe('EZD-616 R3-090 egress door size', () => {
  const house = (code?: Values, more: ModelObject[] = []) => [...walls(), room('living'), doorA({ status: 'existing', code }), ...more];
  it('a door 32 in. clear wide and 78 in. clear high passes; 31 7/8 in. wide or 77 7/8 in. high fails', () => {
    expect(of(run(house({ clear_width: 32, clear_height: 78 })), 'R3-090')).toEqual([]);
    expect(of(run(house({ clear_width: 31.875, clear_height: 78 })), 'R3-090')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DOOR, values: { measure: 'width', measured: 31.875, required: 32 } }),
    ]);
    expect(of(run(house({ clear_width: 32, clear_height: 77.875 })), 'R3-090')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'height', measured: 77.875, required: 78 } }),
    ]);
  });
  it('one door that passes is enough; a door ticked Required egress door is the one checked', () => {
    const big = { clear_width: 34, clear_height: 80 };
    const small = opening(uid(205), 'door', W1, { x: 20, y: -2 }, { status: 'existing', code: { clear_width: 28, clear_height: 80 } });
    expect(of(run(house(big, [small])), 'R3-090')).toEqual([]);
    const tickedSmall = withCode(small, { clear_width: 28, clear_height: 80, required_egress_door: true });
    expect(statuses(run(house(big, [tickedSmall])), 'R3-090')).toEqual(['fail']);
  });
  it('AC-EZD-616-2 Clear width and Clear height not set are cannot-check naming them, on the door; no outdoor door names Required egress door', () => {
    expect(of(run(house()), 'R3-090')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Clear width', objectId: DOOR }),
    ]);
    expect(of(run(house({ clear_width: 32 })), 'R3-090')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Clear height', objectId: DOOR }),
    ]);
    expect(of(run([...walls(), room('living')]), 'R3-090')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Required egress door', objectId: ROOM_A }),
    ]);
  });
  it('a garage’s outdoor door is not the egress door', () => {
    expect(of(run([...walls(), room('garage'), doorA({ status: 'existing' })]), 'R3-090')).toEqual([
      expect.objectContaining({ need: 'Required egress door' }),
    ]);
  });
});

describe('EZD-616 R3-091 landings at exterior doors', () => {
  const model = (code?: Values) => [...walls(), room('living', { status: 'existing' }), doorA({ code })];
  it('a landing as wide as the 36 in. door and 36 in. deep passes; 35 in. wide or 35 in. deep fails', () => {
    expect(of(run(model({ landing_width: 36, landing_depth: 36 })), 'R3-091')).toEqual([]);
    expect(of(run(model({ landing_width: 35, landing_depth: 36 })), 'R3-091')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DOOR, values: { measure: 'width', measured: 35, required: 36 } }),
    ]);
    expect(of(run(model({ landing_width: 36, landing_depth: 35 })), 'R3-091')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'depth', measured: 35, required: 36 } }),
    ]);
  });
  it('AC-EZD-616-2 landing width and depth not set are cannot-check naming them', () => {
    expect(of(run(model()), 'R3-091')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Exterior landing width', objectId: DOOR }),
    ]);
    expect(of(run(model({ landing_width: 36 })), 'R3-091')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Exterior landing depth' }),
    ]);
  });
  it('an existing door is not asked', () => {
    expect(of(run([...walls(), room('living'), doorA({ status: 'existing' })]), 'R3-091')).toEqual([]);
  });
});

describe('EZD-616 R3-092 and R3-093 thresholds', () => {
  const other = (code?: Values) => opening(uid(205), 'door', W1, { x: 20, y: -2 }, { code });
  const model = (egress: Values, rest?: Values) => [
    ...walls(),
    room('living', { status: 'existing' }),
    doorA({ code: { required_egress_door: true, ...egress } }),
    other(rest),
  ];
  it('R3-092: the egress door at 1 1/2 in. inside and 7 3/4 in. outside passes; 1 3/4 in. or 8 in. fails', () => {
    expect(of(run(model({ threshold_height_interior: 1.5, threshold_height_exterior: 7.75 })), 'R3-092')).toEqual([]);
    expect(of(run(model({ threshold_height_interior: 1.75, threshold_height_exterior: 7.75 })), 'R3-092')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DOOR, values: { measure: 'interior', measured: 1.75, required: 1.5 } }),
    ]);
    expect(of(run(model({ threshold_height_interior: 1.5, threshold_height_exterior: 8 })), 'R3-092')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'exterior', measured: 8, required: 7.75 } }),
    ]);
  });
  it('R3-093: another outdoor door at 7 3/4 in. passes; 8 in. fails; it is never asked R3-092', () => {
    expect(of(run(model({}, { threshold_height_exterior: 7.75 })), 'R3-093')).toEqual([]);
    expect(of(run(model({}, { threshold_height_exterior: 8 })), 'R3-093')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: uid(205) }),
    ]);
    expect(of(run(model({}, {})), 'R3-092').map((r) => r.objectId)).toEqual([DOOR]);
    expect(of(run(model({}, {})), 'R3-093').map((r) => r.objectId)).toEqual([uid(205)]);
  });
  it('AC-EZD-616-2 thresholds not set are cannot-check naming them', () => {
    expect(of(run(model({})), 'R3-092')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Threshold height above interior floor' }),
    ]);
    expect(of(run(model({ threshold_height_interior: 1 })), 'R3-092')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Threshold height above exterior landing' }),
    ]);
    expect(of(run(model({})), 'R3-093')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Threshold height above exterior landing' }),
    ]);
  });
  it('with no door ticked, a new outdoor door of a house room is taken as the egress door (R3-092 only)', () => {
    const objects = [...walls(), room('living', { status: 'existing' }), doorA()];
    expect(statuses(run(objects), 'R3-092')).toEqual(['cannot_check']);
    expect(of(run(objects), 'R3-093')).toEqual([]);
  });
});

describe('EZD-616 R3-095 hallway width', () => {
  const hall = (width: number, type: string | null = 'hallway') => [...walls(rect(width, 120)), room(type, { ring: rect(width, 120) })];
  it('a hallway 36 in. wide passes; 35 15/16 in. fails (Settled row)', () => {
    expect(of(run(hall(36)), 'R3-095')).toEqual([]);
    expect(of(run(hall(35.9375)), 'R3-095')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { measured: 35.9375, required: 36 } }),
    ]);
  });
  it('AC-EZD-616-2 a narrow room in the work with no type is cannot-check naming Room type; a wide one is not asked', () => {
    expect(of(run(hall(30, null)), 'R3-095')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Room type', objectId: ROOM_A }),
    ]);
    expect(of(run(hall(40, null)), 'R3-095')).toEqual([]);
  });
  it('a hallway nobody touched is not checked', () => {
    const untouched = [...walls(rect(30, 120)), room('hallway', { ring: rect(30, 120), status: 'existing' })];
    expect(of(run(untouched), 'R3-095')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Settled rows "Rules on things the model cannot draw" and "Reminder triggers".

describe('EZD-616 rules on objects the model cannot draw report not checked', () => {
  // EZD-646 (Q-0789): R3-094 and R3-096 to R3-109 run on the stair; EZD-648 (Q-0789): R3-110 to R3-112 on lofts,
  // ramps and guards.
  // EZD-672 (Q-0791): R3-079 appears with a New EV charger in a Garage, so it leaves the list.
  it('lists exactly R3-085, and the Check list names it at each edition', () => {
    const ids = ['R3-085'];
    expect([...FBC_R_CH3_3_NOT_CHECKED].sort()).toEqual(ids);
    expect(notCheckedRuleIds(FBC9)).toEqual(expect.arrayContaining(ids));
    expect(notCheckedRuleIds(FBC8)).toEqual(expect.arrayContaining(ids));
    for (const edition of [FBC8, FBC9]) expect(notCheckedRuleIds(edition)).not.toContain('R3-079');
  });
  it('none of them gives a result, even in a model full of new work', () => {
    const objects = [...row('garage'), ...walls(rect(30, 120, 0, 200), 31, 'new'), room('hallway', { id: uid(110), ring: rect(30, 120, 0, 200) }), windowA({ shutter: 'accordion' })];
    const r = run(objects, { change_of_use: true });
    for (const id of FBC_R_CH3_3_NOT_CHECKED) expect(of(r, id), id).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-616-3: each Reminder appears when its trigger object exists and not otherwise; once per check.

describe('EZD-616 AC-EZD-616-3 Reminders', () => {
  const reminders = (r: CheckResult[], id: string) => of(r, id).filter((x) => x.status === 'reminder');
  const cases: { id: string; with: () => ModelObject[]; without: () => ModelObject[] }[] = [
    {
      // A New window or door opening outdoors from a bedroom; two give one checklist item.
      id: 'R3-081',
      with: () => [...bedroom({ status: 'existing' }), windowA(), windowA({}, 20, WIN2)],
      without: () => [...walls(), room('living', { status: 'existing' }), windowA()],
    },
    {
      // Storm shutters on a New bedroom window; the same window without shutters does not trigger it.
      id: 'R3-088',
      with: () => [...bedroom({ status: 'existing' }), windowA({ shutter: 'accordion' })],
      without: () => [...bedroom({ status: 'existing' }), windowA()],
    },
    // EZD-646 (Q-0789): a New stair brings R3-104 and R3-107; an Existing one does not.
    ...(['R3-104', 'R3-107'] as const).map((id) => ({
      id,
      with: () => [...walls(), room('living', { status: 'existing' }), stairObject(uid(450), F1, {}, { point: { x: 40, y: 20 } })],
      without: () => [
        ...walls(),
        room('living', { status: 'existing' }),
        stairObject(uid(450), F1, {}, { point: { x: 40, y: 20 }, status: 'existing' }),
      ],
    })),
    // EZD-672 (Q-0791): a New EV charger in a Garage brings R3-079 (9th Edition); one in a Living room does not.
    {
      id: 'R3-079',
      with: () => [...walls(), room('garage', { status: 'existing' }), evCharger()],
      without: () => [...walls(), room('living', { status: 'existing' }), evCharger()],
    },
    // EZD-648 (Q-0789): a New loft reached by a ladder brings R3-110; one reached by a stair does not.
    {
      id: 'R3-110',
      with: () => [...walls(), room('living', { status: 'existing' }), loftObject(uid(460), F1, LOFT_RING, ROOM_A, { access: 'ladder' })],
      without: () => [...walls(), room('living', { status: 'existing' }), loftObject(uid(460), F1, LOFT_RING, ROOM_A)],
    },
  ];

  it('covers every Reminder of the range that has a trigger in the model', () => {
    const notChecked = new Set(FBC_R_CH3_3_NOT_CHECKED);
    const reminderIds = RANGE.filter((r) => r.type === 'Reminder' && !notChecked.has(r.id)).map((r) => r.id);
    expect(cases.map((c) => c.id).sort()).toEqual(reminderIds.sort());
  });

  for (const c of cases) {
    it(`${c.id} appears once when its trigger exists and not otherwise`, () => {
      expect(reminders(run(c.with()), c.id)).toHaveLength(1);
      expect(reminders(run(c.without()), c.id)).toHaveLength(0);
    });
  }

  it('R3-088 also appears for shutters on a New egress door', () => {
    const objects = [...walls(), room('living', { status: 'existing' }), doorA({ shutter: 'roll_down' })];
    expect(reminders(run(objects), 'R3-088')).toHaveLength(1);
  });
});

describe('EZD-616 AC-EZD-616-2 the value a rule names is the field’s own label', () => {
  it('every name but Room type and Door is a Code field label of the inspector', () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.code_object.field.'))
        .map(([, v]) => v),
    );
    const unknown = Object.entries(FBC_R_CH3_3_NEED)
      .filter(([k, v]) => k !== 'roomType' && k !== 'door' && !labels.has(v))
      .map(([k]) => k);
    expect(unknown).toEqual([]);
  });
});
