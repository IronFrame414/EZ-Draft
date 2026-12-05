// EZD-646 (AC-EZD-646-1 to -5; Q-0789; vault/build/assumptions/EZD-646.md): the stair code rules switched on. Expected
// numbers come from each rule's catalog check text (vault/spec/code-rules.json) and the acceptance criteria; a value at
// the limit passes. Runs the app's full rule registry, asserting only on this ticket's rule ids.
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1, F2 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../server/messages/catalogs/en';
import { CODE_EDITIONS } from '../code-edition/editions';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';
import { STAIR_NEED, STAIR_NUMBERS } from './stair-rules';
import { stairObject, type StairAttributes } from './stair.test-helpers';

const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const statuses = (results: CheckResult[], id: string) => of(results, id).map((r) => r.status);

// Room A, 240 in. square at the origin, its walls Existing (wall 1 along y = 0, outward to -y).
const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const A_RING = rect(240, 240);
const ROOM_A = uid(100);
const W1 = uid(1);
const walls = (status = 'existing', level = F1, first = 1, ring = A_RING) =>
  chain(first, ring, 'right', level).map((w) => ({ ...w, data: { ...w.data, status } }) as ModelObject);
function room(roomType: string | null, o: { id?: string; status?: string; level?: string; ring?: Point[] } = {}) {
  const r = roomObj(o.id ?? ROOM_A, o.ring ?? A_RING, 'Room', o.level ?? F1);
  return {
    ...r,
    data: { ...r.data, status: o.status ?? 'existing', attributes: { ...r.data.attributes, roomType } },
  } as ModelObject;
}
const house = (roomType = 'living') => [...walls(), room(roomType)];

const STAIR = uid(500);
const stair = (over: Partial<StairAttributes> = {}, opts: Parameters<typeof stairObject>[3] = {}) =>
  stairObject(STAIR, F1, over, { point: { x: 120, y: 60 }, ...opts });

function opening(
  id: string,
  kind: 'door' | 'window',
  host: string,
  center: Point,
  o: { status?: string; sill?: number; code?: Values; level?: string } = {},
): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: host, axis: null },
      status: o.status ?? 'new',
      level: o.level ?? F1,
      attributes: {
        kind,
        width: 36,
        height: kind === 'door' ? 80 : 48,
        roughOpening: { width: 38, height: 50 },
        sillHeight: o.sill ?? (kind === 'door' ? 0 : 36),
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as unknown as ModelObject;
}
const WIN = uid(200);
// A New window in wall 1, its line y = -2 from x = 102 to 138, of annealed glass (no safety glazing).
const windowA = (sill: number, code: Values = { glazing_type: 'annealed' }) =>
  opening(WIN, 'window', W1, { x: 120, y: -2 }, { sill, code });

function device(id: string, kind: string, point: Point): ModelObject {
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: 'new', level: F1, attributes: { kind } },
  } as unknown as ModelObject;
}

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-646 AC-EZD-646-1 riser and tread', () => {
  it('R3-099: a straight stair with 8 in. risers warns and one with 7 3/4 in. risers passes', () => {
    expect(of(run([stair({ riserHeight: 8 })]), 'R3-099')).toEqual([
      expect.objectContaining({
        objectId: STAIR,
        status: 'fail',
        severity: 'warning',
        values: { measure: 'riser', measured: 8, required: 7.75 },
      }),
    ]);
    expect(of(run([stair({ riserHeight: 7.75 })]), 'R3-099')).toEqual([]);
  });

  it('R3-100: 9 3/4 in. treads warn and 10 in. treads pass', () => {
    expect(of(run([stair({ treadDepth: 9.75 })]), 'R3-100')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'tread', measured: 9.75, required: 10 } }),
    ]);
    expect(of(run([stair({ treadDepth: 10 })]), 'R3-100')).toEqual([]);
  });

  it('a spiral stair with 9 1/2 in. risers passes R3-109 and is not held to R3-099', () => {
    const spiral = (riserHeight: number) => run([stair({ shape: 'spiral', riserHeight })]);
    expect(of(spiral(9.5), 'R3-109')).toEqual([]);
    expect(of(spiral(9.5), 'R3-099')).toEqual([]);
    // Over 9 1/2 in. is R3-109's warning, still not R3-099's.
    expect(statuses(spiral(9.75), 'R3-109')).toEqual(['fail']);
    expect(of(spiral(9.75), 'R3-099')).toEqual([]);
  });

  it('R3-109: a spiral stair under 26 in. wide, with treads under 6 3/4 in. or headroom under 6 ft 6 in. warns', () => {
    const spiral = (over: Partial<StairAttributes>) => of(run([stair({ shape: 'spiral', ...over })]), 'R3-109');
    expect(spiral({ width: 25.5 })[0]?.values).toEqual({ measure: 'width', measured: 25.5, required: 26 });
    expect(spiral({ width: 26, treadDepth: 6.75, headroom: 78 })).toEqual([]);
    expect(spiral({ treadDepth: 6.5 })[0]?.values).toEqual({ measure: 'tread', measured: 6.5, required: 6.75 });
    expect(spiral({ headroom: 77 })[0]?.values).toEqual({ measure: 'headroom', measured: 77, required: 78 });
    // A spiral stair is not held to R3-096's 36 in. or R3-100's 10 in.
    expect(of(run([stair({ shape: 'spiral', width: 26, treadDepth: 7 })]), 'R3-096')).toEqual([]);
    expect(of(run([stair({ shape: 'spiral', width: 26, treadDepth: 7 })]), 'R3-100')).toEqual([]);
  });

  it('R3-101: a winder stair with treads under 10 in. at the walkline warns; a straight one is not R3-101\'s', () => {
    expect(statuses(run([stair({ shape: 'winder', treadDepth: 9.5 })]), 'R3-101')).toEqual(['fail']);
    expect(of(run([stair({ shape: 'winder', treadDepth: 10 })]), 'R3-101')).toEqual([]);
    expect(of(run([stair({ treadDepth: 9.5 })]), 'R3-101')).toEqual([]);
  });
});

describe('EZD-646 AC-EZD-646-2 flight rise and headroom', () => {
  it('R3-098: 20 risers at 7 3/4 in. (155 in. rise) warns and 19 risers (147 1/4 in.) passes against 151 in.', () => {
    expect(of(run([stair({ riserCount: 20 })]), 'R3-098')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'rise', measured: 155, required: 151 } }),
    ]);
    expect(of(run([stair({ riserCount: 19 })]), 'R3-098')).toEqual([]);
  });

  it('R3-097: headroom 79 in. warns and 80 in. passes; 78 in. passes on a spiral stair', () => {
    expect(of(run([stair({ headroom: 79 })]), 'R3-097')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'headroom', measured: 79, required: 80 } }),
    ]);
    expect(of(run([stair({ headroom: 80 })]), 'R3-097')).toEqual([]);
    expect(of(run([stair({ shape: 'spiral', headroom: 78 })]), 'R3-097')).toEqual([]);
  });
});

describe('EZD-646 AC-EZD-646-3 width and handrail', () => {
  it('R3-096: a straight stair 35 1/2 in. wide warns; a 36 in. stair with handrails on both sides passes', () => {
    expect(of(run([stair({ width: 35.5 })]), 'R3-096')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'width', measured: 35.5, required: 36 } }),
    ]);
    expect(of(run([stair({ width: 36, handrails: 'both_sides' })]), 'R3-096')).toEqual([]);
  });

  it('R3-105: a New 4-riser flight with no handrail warns and a New 3-riser flight does not', () => {
    expect(of(run([stair({ riserCount: 4, handrails: 'none' })]), 'R3-105')).toEqual([
      expect.objectContaining({ status: 'fail', severity: 'warning', values: { measure: 'handrail', risers: 4 } }),
    ]);
    expect(of(run([stair({ riserCount: 3, handrails: 'none' })]), 'R3-105')).toEqual([]);
    expect(of(run([stair({ riserCount: 4, handrails: 'one_side' })]), 'R3-105')).toEqual([]);
  });

  it('R3-096 to R3-109 run on New stairs only: an Existing stair is not held to them', () => {
    const r = run([stair({ riserHeight: 8, width: 30, riserCount: 20, headroom: 70 }, { status: 'existing' })]);
    for (let n = 96; n <= 109; n++) expect(of(r, `R3-${String(n).padStart(3, '0')}`), String(n)).toEqual([]);
  });
});

describe('EZD-646 R3-102, R3-103, R3-106, R3-108 (Needs data and landings)', () => {
  it('R3-102: nosing not set is asked for; 1/2 in. warns, 3/4 in. passes; treads of 11 in. need none', () => {
    expect(of(run([stair()]), 'R3-102')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: STAIR_NEED.nosingProjection, objectId: STAIR }),
    ]);
    expect(statuses(run([stair({ nosingProjection: 0.5 })]), 'R3-102')).toEqual(['fail']);
    expect(of(run([stair({ nosingProjection: 0.75 })]), 'R3-102')).toEqual([]);
    expect(statuses(run([stair({ nosingProjection: 1.5 })]), 'R3-102')).toEqual(['fail']);
    expect(of(run([stair({ treadDepth: 11 })]), 'R3-102')).toEqual([]);
    expect(of(run([stair({ solidRisers: false })]), 'R3-102')).toEqual([]);
  });

  it('R3-103: a bottom landing under 36 in. warns; an exterior stair also needs its top landing', () => {
    expect(statuses(run([stair({ bottomLanding: 30 })]), 'R3-103')).toEqual(['fail']);
    expect(of(run([stair({ topLanding: 0 })]), 'R3-103')).toEqual([]);
    expect(of(run([stair({ topLanding: 30, location: 'exterior' })]), 'R3-103')[0]?.values).toEqual({
      measure: 'top_landing',
      measured: 30,
      required: 36,
    });
  });

  it('R3-106 and R3-108 ask a stair with a handrail for its height and profile, and check them', () => {
    const rail = (over: Partial<StairAttributes>) => run([stair({ handrails: 'one_side', ...over })]);
    expect(of(rail({}), 'R3-106')[0]).toMatchObject({ status: 'cannot_check', need: STAIR_NEED.handrailHeight });
    expect(of(rail({}), 'R3-108')[0]).toMatchObject({ status: 'cannot_check', need: STAIR_NEED.handrailProfile });
    expect(statuses(rail({ handrailHeight: 33 }), 'R3-106')).toEqual(['fail']);
    expect(of(rail({ handrailHeight: 34 }), 'R3-106')).toEqual([]);
    expect(of(rail({ handrailHeight: 38 }), 'R3-106')).toEqual([]);
    expect(statuses(rail({ handrailHeight: 38.5 }), 'R3-106')).toEqual(['fail']);
    expect(statuses(rail({ handrailProfile: 'other' }), 'R3-108')).toEqual(['fail']);
    expect(of(rail({ handrailProfile: 'type_1' }), 'R3-108')).toEqual([]);
    // No handrail: nothing to ask (R3-105 is the warning).
    expect(of(run([stair()]), 'R3-106')).toEqual([]);
    expect(of(run([stair()]), 'R3-108')).toEqual([]);
  });

  it('the values a rule names are the stair inspector\'s own field words', () => {
    const labels = new Set(Object.entries(en).filter(([k]) => k.startsWith('office.inspector.stair.')).map(([, v]) => v));
    expect(Object.values(STAIR_NEED).filter((v) => !labels.has(v))).toEqual([]);
  });

  it('the numbers are the catalog check text\'s', () => {
    expect(STAIR_NUMBERS).toMatchObject({ width: 36, headroom: 80, spiralHeadroom: 78, flightRise: 151, riser: 7.75 });
    expect(STAIR_NUMBERS).toMatchObject({ tread: 10, landing: 36, handrailRisers: 4, spiralRiser: 9.5 });
  });
});

describe('EZD-646 R3-025 under-stair space', () => {
  it('not set is asked for; enclosed warns; not enclosed passes', () => {
    expect(of(run([stair()]), 'R3-025')[0]).toMatchObject({ status: 'cannot_check', need: STAIR_NEED.underStairEnclosed });
    expect(statuses(run([stair({ underStairEnclosed: true })]), 'R3-025')).toEqual(['fail']);
    expect(of(run([stair({ underStairEnclosed: false })]), 'R3-025')).toEqual([]);
  });
});

describe('EZD-646 AC-EZD-646-4 glazing beside a stair (R3-071)', () => {
  // A New stair going up +x, 8 risers of 7 3/4 in. on 10 in. treads, its bottom nosing middle at x = 115; the window's
  // middle (x = 120) is 5 in. up the first tread, at 7 3/4 in. A sill of 37 3/4 in. is 30 in. above that tread.
  const beside = (y: number) => stair({ riserCount: 8 }, { point: { x: 115, y: y + 18 }, axis: { x: 1, y: 0 } });

  it('no safety glazing 24 in. from the stair side, bottom edge 30 in. above the treads, warns; 36 in. away does not', () => {
    // The stair side is 24 in. from the window line (y = -2): its outline is y = 22 to 58.
    expect(of(run([...house(), beside(22), windowA(37.75)]), 'R3-071')).toEqual([
      expect.objectContaining({ objectId: WIN, status: 'fail', values: { glazingType: 'annealed' } }),
    ]);
    expect(of(run([...house(), beside(34), windowA(37.75)]), 'R3-071')).toEqual([]);
  });

  it('safety glazing passes; a bottom edge 36 in. above the tread is not in the location; no stair, no location', () => {
    expect(of(run([...house(), beside(22), windowA(37.75, { glazing_type: 'tempered' })]), 'R3-071')).toEqual([]);
    expect(of(run([...house(), beside(22), windowA(43.75)]), 'R3-071')).toEqual([]);
    expect(of(run([...house(), windowA(20)]), 'R3-071')).toEqual([]);
  });

  it('R3-072: glass under 36 in. within 60 in. in front of the bottom nosing warns; 72 in. away does not', () => {
    // A stair going up +y, its bottom nosing 52 in. (then 72 in.) in front of the window line.
    const front = (y: number) => stair({}, { point: { x: 120, y } });
    expect(statuses(run([...house(), front(50), windowA(30)]), 'R3-072')).toEqual(['fail']);
    expect(of(run([...house(), front(70), windowA(30)]), 'R3-072')).toEqual([]);
    expect(of(run([...house(), front(50), windowA(36)]), 'R3-072')).toEqual([]);
  });

  it('EB-011: a replacement window beside a stair uses the same location test', () => {
    const replaced = (code: Values) => windowA(37.75, { replacement_in_existing_opening: true, ...code });
    expect(of(run([...house(), beside(22), replaced({ glazing_type: 'annealed' })]), 'EB-011')).toEqual([
      expect.objectContaining({ status: 'fail', values: { glazingType: 'annealed', location: 'R3-071' } }),
    ]);
    expect(of(run([...house(), beside(34), replaced({ glazing_type: 'annealed' })]), 'EB-011')).toEqual([]);
  });
});

describe('EZD-646 R3-045 interior stair lighting', () => {
  const light = () => device(uid(600), 'recessed_light', { x: 60, y: 60 });
  const sw = () => device(uid(601), 'switch_single', { x: 2, y: 120 });
  it('a New interior stair with no light warns; a light in its room with 14 risers still needs a switch there', () => {
    expect(of(run([...house(), stair()]), 'R3-045')[0]).toMatchObject({ status: 'fail', values: { measure: 'light' } });
    expect(of(run([...house(), stair(), light()]), 'R3-045')[0]).toMatchObject({
      status: 'fail',
      values: { measure: 'switch', risers: 14 },
    });
    expect(of(run([...house(), stair(), light(), sw()]), 'R3-045')).toEqual([]);
    // Five risers: no switch is required.
    expect(of(run([...house(), stair({ riserCount: 5 }), light()]), 'R3-045')).toEqual([]);
    // An exterior stair is R3-046's.
    expect(of(run([...house(), stair({ location: 'exterior' })]), 'R3-045')).toEqual([]);
  });
  it('the result line names the top switch', () => {
    expect(en['office.check_detail.r3_045.fail']).toBe(
      '{object} needs a light, and with 6 or more risers a switch at the bottom and at the top floor',
    );
    expect(en['office.check_detail.ne2_124.fail']).toBe('{object} needs a wall switch at the bottom and at the top floor');
  });
});

describe('EZD-646 EB-041 handrails on existing stairs', () => {
  const existing = (over: Partial<StairAttributes> = {}) => stair(over, { status: 'existing' });
  // A New window in room A's wall makes it the work area: all of the building, Level 3.
  const level3 = () => [...house(), windowA(40, { glazing_type: 'tempered' })];
  it('on a Level 3 alteration, an Existing stair of 3 or more risers with no handrail warns', () => {
    expect(of(run([...level3(), existing({ riserCount: 3 })]), 'EB-041')).toEqual([
      expect.objectContaining({ objectId: STAIR, status: 'fail', severity: 'warning', values: { measure: 'handrail' } }),
    ]);
    expect(of(run([...level3(), existing({ riserCount: 2 })]), 'EB-041')).toEqual([]);
  });
  it('a handrail drawn is asked whether it is sound; not sound warns, sound passes', () => {
    expect(of(run([...level3(), existing({ handrails: 'one_side' })]), 'EB-041')[0]).toMatchObject({
      status: 'cannot_check',
      need: STAIR_NEED.existingHandrailSound,
    });
    expect(statuses(run([...level3(), existing({ handrails: 'one_side', existingHandrailSound: false })]), 'EB-041')).toEqual([
      'fail',
    ]);
    expect(of(run([...level3(), existing({ handrails: 'one_side', existingHandrailSound: true })]), 'EB-041')).toEqual([]);
  });
  it('a Level 1 alteration, and a New stair, are not EB-041\'s', () => {
    expect(of(run([...house(), existing()]), 'EB-041')).toEqual([]);
    expect(of(run([...level3(), stair()]), 'EB-041')).toEqual([]);
  });
});

describe('EZD-646 R3-094 vertical egress on a change of use', () => {
  // Room A has an outdoor door on floor 1; a bedroom on floor 2 has none.
  const upper = () => [...walls('existing', F2, 20), room('bedroom', { id: uid(101), level: F2 })];
  const base = () => [...house(), opening(uid(210), 'door', W1, { x: 60, y: -2 }, { status: 'existing' }), ...upper()];
  it('a habitable level with no egress door and no stair warns; a stair drawn serves it; no change of use, no check', () => {
    expect(of(run(base(), { change_of_use: true }), 'R3-094')).toEqual([
      expect.objectContaining({ objectId: uid(101), status: 'fail', values: { measure: 'stairway' } }),
    ]);
    expect(of(run([...base(), stair()], { change_of_use: true }), 'R3-094')).toEqual([]);
    expect(of(run(base(), { change_of_use: false }), 'R3-094')).toEqual([]);
  });
});

describe('EZD-646 AC-EZD-646-5 not checked line and Reminders', () => {
  const IDS = ['R3-045', 'R3-071', 'R3-072', 'R3-030', 'R3-046', 'R3-094', 'EB-041'];
  for (let n = 96; n <= 109; n++) IDS.push(`R3-${String(n).padStart(3, '0')}`);

  it('none of R3-045, 071, 072, 030, 046, 094, 096 to 109 or EB-041 is named in the Not checked by EZ Draft line', () => {
    for (const edition of CODE_EDITIONS) {
      const line = new Set(notCheckedRuleIds(edition));
      expect(IDS.filter((id) => line.has(id)), edition).toEqual([]);
      // Nor the other ids this ticket switches on.
      expect(['R3-025', 'NE2-124', 'NE3-012'].filter((id) => line.has(id)), edition).toEqual([]);
    }
  });

  it('a project with a stair gets results from them, not the not-checked line', () => {
    const r = run([...house(), stair({ riserHeight: 8 })]);
    expect(statuses(r, 'R3-099')).toEqual(['fail']);
  });

  it('Reminders R3-030, 104 and 107 appear once with a New stair and not otherwise', () => {
    const withNew = run([...house(), stair()]);
    const withExisting = run([...house(), stair({}, { status: 'existing' })]);
    const none = run(house());
    for (const id of ['R3-030', 'R3-104', 'R3-107']) {
      expect(of(withNew, id), id).toEqual([expect.objectContaining({ status: 'reminder', objectId: STAIR })]);
      expect(of(withExisting, id), id).toEqual([]);
      expect(of(none, id), id).toEqual([]);
    }
  });

  it('R3-009 also appears with a New stair, once, with no change of use', () => {
    expect(of(run([...house(), stair()]), 'R3-009')).toEqual([
      expect.objectContaining({ status: 'reminder', objectId: STAIR }),
    ]);
    expect(of(run([...house(), stair({}, { status: 'existing' })]), 'R3-009')).toEqual([]);
    expect(of(run([...house(), stair()], { change_of_use: true }), 'R3-009')).toEqual([
      expect.objectContaining({ objectId: ROOM_A }),
    ]);
  });
});
