// EZD-656 (Q-0789; AC-EZD-656-1 to -4; vault/build/assumptions/EZD-656.md Settled rows): the fuel gas rules on gas
// furnaces and heaters. Expected numbers come only from the catalog's check text (vault/spec/code-rules.json): G-087
// 20 Btu/h per cu ft; G-007 one heater, 6,000 Btu/h in a bathroom and 10,000 in a bedroom; G-049 6 ft (72 in.); G-013
// 50 cu ft per 1,000 Btu/h; G-067 6, 9 or 12 in. for inputs up to 10,000, 50,000 and 150,000 Btu/h; G-083 no return
// from a closet, bathroom, kitchen or garage.
//
// The house: room A (0,0)-(120,150) with walls 1 to 4 drawn around it, 96 in. high (wall 1 along y = 0 from x 0 to
// 120, its body y -4.5 to 0). Room A is 120 x 150 in. = 125 sq ft, times 8 ft = 1,000 cu ft. Room B (240,0)-(360,120)
// has no walls.
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { NOT_DRAWN, RULE_NEEDS, objectCodeFields } from '@ezdraft/geometry/code-check';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../server/messages/catalogs/en';
import { CODE_EDITIONS } from '../code-edition/editions';
import { GAS_HVAC_NEED as NEED } from './gas-hvac-rules';
import { notCheckedRuleIds } from './not-checked';
import { slot as fuelGas } from './rule-sets/fbc-fuel-gas';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(fuelGas.ruleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const W1 = uid(1);
const H1 = uid(300);
const H2 = uid(301);
const FURN = uid(302);
const RET = uid(303);
const PT = uid(304);
const WIN = uid(305);

const room = (id: string, ring: Point[], roomType: string): ModelObject => {
  const r = roomObj(id, ring, 'Room', F1);
  return { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType } } } as ModelObject;
};
const house = (aType = 'living'): ModelObject[] => [
  ...chain(1, rect(120, 150)).map(
    (w) => ({ ...w, data: { ...w.data, status: 'existing', attributes: { ...w.data.attributes, height: 96 } } }) as ModelObject,
  ),
  room(ROOM_A, rect(120, 150), aType),
];
const roomB = (type: string) => room(ROOM_B, rect(120, 120, 240, 0), type);
const IN_B: Point = { x: 300, y: 60 };

type HvacOpts = { at?: Point; width?: number; depth?: number; status?: string; code?: Values };
const hvac = (id: string, kind: string, attributes: Values = {}, o: HvacOpts = {}): ModelObject =>
  ({
    id,
    type: 'hvac',
    data: {
      geometry: { center: o.at ?? { x: 60, y: 75 }, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width: o.width ?? 22, depth: o.depth ?? 30, ...attributes },
      ...(o.code === undefined ? {} : { code: o.code }),
    },
  }) as unknown as ModelObject;
// A 24 x 8 wall-mounted unvented gas heater of the given input.
const heater = (id: string, inputBtuh: number | null, at: Point = { x: 60, y: 10 }) =>
  hvac(id, 'unvented_gas_heater', { fuel: 'natural_gas', inputBtuh }, { at, width: 24, depth: 8 });
const furnace = (attributes: Values = {}, o: HvacOpts = {}) => hvac(FURN, 'gas_furnace', attributes, o);
const gasPoint = (at: Point, servesObjectId: string | null) =>
  ({
    id: PT,
    type: 'utility_point',
    data: { geometry: { point: at }, status: 'new', level: F1, attributes: { kind: 'gas', volts: null, amps: null, servesObjectId } },
  }) as unknown as ModelObject;
const window = (center: Point, width: number, code?: Values) =>
  ({
    id: WIN,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: W1, axis: null },
      status: 'existing',
      level: F1,
      attributes: {
        kind: 'window', width, height: 48, roughOpening: { width: width + 2, height: 50 }, sillHeight: 36, swing: null,
        hand: null, impactRating: 'not_rated', shutterType: null, roughOpeningMode: 'auto',
      },
      ...(code === undefined ? {} : { code }),
    },
  }) as unknown as ModelObject;

const SWITCHED_ON = ['G-004', 'G-007', 'G-026', 'G-067', 'G-073', 'G-083', 'G-084', 'G-085', 'G-086', 'G-087', 'G-093'];

describe('EZD-656 AC-EZD-656-1 G-087: unvented heaters not over 20 Btu/h per cu ft of the room', () => {
  it('a 1,000 cu ft room with 25,000 Btu/h of unvented heaters warns; 20,000 Btu/h passes', () => {
    const at = (a: number, b: number) =>
      of(run([...house(), heater(H1, a), heater(H2, b, { x: 60, y: 140 })]), 'G-087');
    expect(at(12500, 12500)).toEqual([
      expect.objectContaining({
        status: 'fail',
        objectId: ROOM_A,
        values: { inputBtuh: 25000, maxBtuh: 20000, volumeCuFt: 1000 },
      }),
    ]);
    expect(at(10000, 10000)).toEqual([]);
    expect(of(run([...house(), heater(H1, 20000)]), 'G-087')).toEqual([]);
  });

  it('a heater with no input is named on that heater; a room with no ceiling height names it', () => {
    expect(of(run([...house(), heater(H1, 10000), heater(H2, null, { x: 60, y: 140 })]), 'G-087')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.input, objectId: H2 }),
    ]);
    expect(of(run([...house(), roomB('living'), heater(H1, 1000, IN_B)]), 'G-087')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: NEED.ceilingHeight, objectId: ROOM_B }),
    ]);
  });

  it('a room with no unvented heater gives none; a vented gas furnace does not count', () => {
    expect(of(run([...house(), furnace({ inputBtuh: 80000 })]), 'G-087')).toEqual([]);
  });
});

describe('EZD-656 AC-EZD-656-2 G-007: an unvented heater in a bathroom or bedroom', () => {
  const at = (type: string, btuh: number | null) => of(run([...house(type), heater(H1, btuh)]), 'G-007');

  it('in a Bath 8,000 Btu/h warns and 6,000 passes', () => {
    expect(at('bath', 8000)).toEqual([
      expect.objectContaining({ status: 'fail', objectId: H1, values: { room: 'bath', inputBtuh: 8000, maxBtuh: 6000 } }),
    ]);
    expect(at('bath', 6000)).toEqual([]);
  });

  it('in a Bedroom 12,000 Btu/h warns and 10,000 passes', () => {
    expect(at('bedroom', 12000)).toEqual([
      expect.objectContaining({ status: 'fail', objectId: H1, values: { room: 'bedroom', inputBtuh: 12000, maxBtuh: 10000 } }),
    ]);
    expect(at('bedroom', 10000)).toEqual([]);
  });

  it('a second unvented heater in the same Bath warns, though each is under 6,000 Btu/h', () => {
    const r = of(run([...house('bath'), heater(H1, 4000), heater(H2, 4000, { x: 60, y: 140 })]), 'G-007');
    expect(r.find((x) => x.objectId === H2)).toMatchObject({
      status: 'fail',
      values: { room: 'bath', heaters: 2, maxHeaters: 1 },
    });
  });

  it('a heater with no input in a Bath names it; in a Living room the rule does not run', () => {
    expect(at('bath', null)).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.input, objectId: H1 })]);
    expect(at('living', 40000)).toEqual([]);
  });
});

describe('EZD-656 AC-EZD-656-3 G-049 on a gas furnace (and the outlet rules G-044, G-054, G-055)', () => {
  // The furnace at (20, 75), 22 wide: x 9 to 31. A point at x 91 is 60 in. (5 ft) from it, at x 104 73 in.
  const at = (p: Point, rule = 'G-049') =>
    of(run([...house(), roomB('living'), furnace({}, { at: { x: 20, y: 75 } }), gasPoint(p, FURN)]), rule);

  it('a gas point serving it in its room at 5 ft passes; at 73 in. or in another room it warns', () => {
    expect(at({ x: 91, y: 75 })).toEqual([]);
    expect(at({ x: 104, y: 75 })).toEqual([
      expect.objectContaining({ status: 'fail', objectId: FURN, values: { distanceIn: 73, maxIn: 72 } }),
    ]);
    expect(at(IN_B)).toEqual([expect.objectContaining({ status: 'fail', objectId: FURN, values: { sameRoom: false } })]);
  });

  it('a New gas furnace no point serves cannot be checked and names the gas utility point', () => {
    expect(of(run([...house(), furnace()]), 'G-049')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Gas utility point', objectId: FURN }),
    ]);
    expect(of(run([...house(), hvac(FURN, 'oil_furnace')]), 'G-049')).toEqual([]);
  });

  it('G-054 and G-055 read the same point: 73 in. away warns G-054; in another room warns G-055', () => {
    expect(at({ x: 104, y: 75 }, 'G-054')[0]).toMatchObject({ status: 'fail', values: { distanceIn: 73, maxIn: 72 } });
    expect(at({ x: 91, y: 75 }, 'G-054')).toEqual([]);
    expect(at(IN_B, 'G-055')[0]).toMatchObject({ status: 'fail', values: { sameRoom: false } });
    expect(at({ x: 91, y: 75 }, 'G-055')).toEqual([]);
    expect(at(IN_B, 'G-044')[0]).toMatchObject({ status: 'fail', values: { sameRoom: false } });
  });
});

describe('EZD-656 AC-EZD-656-4 G-026 and G-086 Reminders', () => {
  const reminder = (objects: ModelObject[], id: string) => of(run(objects), id);

  it('G-026 appears for a New gas furnace or gas boiler, and not without one', () => {
    for (const o of [furnace(), hvac(FURN, 'boiler', { fuel: 'natural_gas' }), hvac(FURN, 'boiler', { fuel: 'lp' })])
      expect(reminder([...house(), o], 'G-026')).toEqual([expect.objectContaining({ status: 'reminder', objectId: FURN })]);
    expect(reminder([...house()], 'G-026')).toEqual([]);
    expect(reminder([...house(), hvac(FURN, 'boiler', { fuel: 'oil' })], 'G-026')).toEqual([]);
    expect(reminder([...house(), furnace({}, { status: 'existing' })], 'G-026')).toEqual([]);
  });

  it('G-086 appears as a Reminder for a New unvented gas heater and not without one', () => {
    expect(reminder([...house(), heater(H1, 45000)], 'G-086')).toEqual([
      expect.objectContaining({ status: 'reminder', objectId: H1 }),
    ]);
    expect(reminder([...house(), furnace()], 'G-086')).toEqual([]);
  });

  it('the switched-on ids are no longer in the Not checked line, in either edition', () => {
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      for (const id of SWITCHED_ON) expect(listed.has(id), `${edition} ${id}`).toBe(false);
    }
  });
});

describe('EZD-656 Settled "More gas rules": G-013, G-067 and G-083 on gas furnaces', () => {
  it('G-013: a gas furnace on room air counts: 25,000 Btu/h needs 1,250 cu ft and warns in 1,000; 20,000 passes', () => {
    const at = (attributes: Values) => of(run([...house(), furnace(attributes)]), 'G-013');
    expect(at({ inputBtuh: 25000 })).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM_A, values: { volumeCuFt: 1000, requiredCuFt: 1250 } }),
    ]);
    expect(at({ inputBtuh: 20000 })).toEqual([]);
    // Direct-vent or outdoor: not on room air.
    expect(at({ inputBtuh: 80000, directVent: true })).toEqual([]);
    expect(at({ inputBtuh: 80000, outdoor: true })).toEqual([]);
    expect(at({})).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.input, objectId: FURN })]);
  });

  it('G-083: with a New gas furnace, a return in a Bath, Kitchen, Garage or Closet warns; in a Living room it passes', () => {
    const ret = hvac(RET, 'return', {}, { at: IN_B, width: 14, depth: 6, status: 'existing' });
    for (const type of ['bath', 'kitchen', 'garage', 'closet'])
      expect(of(run([...house(), roomB(type), furnace(), ret]), 'G-083'), type).toEqual([
        expect.objectContaining({ status: 'fail', objectId: RET, values: { room: type } }),
      ]);
    expect(of(run([...house(), roomB('living'), furnace(), ret]), 'G-083')).toEqual([]);
    expect(of(run([...house(), roomB('bath'), ret]), 'G-083')).toEqual([]);
    expect(of(run([...house(), roomB('bath'), hvac(FURN, 'oil_furnace'), ret]), 'G-083')).toEqual([]);
  });

  describe('G-067: a direct-vent terminal to an openable window', () => {
    // A 30 in. window on wall 1 centered at x 60: x 45 to 75. The terminal on wall 1's outside face at x 84 is 9 in.
    // from its edge, at x 83 8 in.
    const at = (x: number, attributes: Values, code?: Values) =>
      of(
        run([
          ...house(),
          window({ x: 60, y: -2.25 }, 30, code),
          furnace({ directVent: true, ventTerminal: { point: { x, y: -4.5 }, hostWallId: W1 }, ...attributes }),
        ]),
        'G-067',
      );

    it('up to 50,000 Btu/h 9 in.: 9 passes, 8 warns', () => {
      expect(at(84, { inputBtuh: 40000 })).toEqual([]);
      expect(at(83, { inputBtuh: 40000 })).toEqual([
        expect.objectContaining({ status: 'fail', objectId: FURN, values: { distanceIn: 8, minIn: 9, inputBtuh: 40000 } }),
      ]);
    });

    it('up to 10,000 Btu/h 6 in.; up to 150,000 Btu/h 12 in.', () => {
      expect(at(81, { inputBtuh: 10000 })).toEqual([]);
      expect(at(80.5, { inputBtuh: 10000 })[0]).toMatchObject({ status: 'fail', values: { minIn: 6 } });
      expect(at(87, { inputBtuh: 150000 })).toEqual([]);
      expect(at(86, { inputBtuh: 150000 })[0]).toMatchObject({ status: 'fail', values: { distanceIn: 11, minIn: 12 } });
    });

    it('a fixed window is not openable', () => {
      expect(at(76, { inputBtuh: 40000 }, { window_type: 'fixed' })).toEqual([]);
    });

    it('not said whether direct-vent, no terminal or no input: cannot check, naming the value', () => {
      expect(at(84, { inputBtuh: 40000, directVent: null })).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.directVent, objectId: FURN }),
      ]);
      expect(at(84, { inputBtuh: 40000, ventTerminal: null })).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.ventTerminal, objectId: FURN }),
      ]);
      expect(at(84, {})).toEqual([expect.objectContaining({ status: 'cannot_check', need: NEED.input, objectId: FURN })]);
      expect(at(76, { inputBtuh: 40000, directVent: false })).toEqual([]);
    });
  });
});

describe('EZD-656 the values the rules name', () => {
  it('are the hvac inspector\'s own words', () => {
    const words = en as Record<string, unknown>;
    expect(NEED.input).toBe(words['office.inspector.fuel.input']);
    expect(NEED.ventTerminal).toBe(words['office.inspector.fuel.vent']);
    expect(NEED.directVent).toBe(words['office.code_object.field.direct_vent']);
    expect(NEED.ceilingHeight).toBe('Ceiling height');
  });

  it('G-007 and G-087 are no longer not drawn; Direct-vent is the furnace\'s own value, not a second Code section', () => {
    expect(RULE_NEEDS['G-007']).not.toBe(NOT_DRAWN);
    expect(RULE_NEEDS['G-087']).not.toBe(NOT_DRAWN);
    expect(RULE_NEEDS['G-067']).toContain('hvac_direct_vent');
    expect(objectCodeFields(furnace()).map((f) => f.key)).not.toContain('direct_vent');
  });
});
