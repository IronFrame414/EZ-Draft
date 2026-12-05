// EZD-637 Code rules: NEC Art. 240-410 (4 of 4), AC-EZD-637-1..4. Expected values come from the catalog's check text
// (vault/spec/code-rules.json NE3-154 to NE3-198: 5-1/2 ft tamper-resistant exception, 3 ft tub zone, the 410.16(C)
// 12 in. and 6 in. closet clearances, the 24 in. / 6 ft / 12 in. storage space, 6 lb screw shell, 5 ft track height)
// and the Settled rows of vault/build/assumptions/EZD-637.md and EZD-630.md (NE3-161 bus rating, NE3-167 "a 20-space
// panel with 21 used warns and 20 passes", the reach-in closet fixture), never from running the code. Distances are
// worked by hand: rooms are rectangles drawn to the inside finished face (Q-0559); a fixture of width w and depth d
// centered at (cx, cy) with axis (1, 0) covers x cx ± w/2 and y cy ± d/2. Walls are 96 in. high (DEFAULT_WALL_HEIGHT_IN),
// so a walled room's ceiling is at 96 in.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, F2, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../../engine';
import { necRuleSets240410Part3 } from '../nec-240-410-3/rules';
import { necRuleSets422820Part1 } from '../nec-422-820-1/rules';
import {
  NEC_240_410_4_META,
  NEC_240_410_4_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  RULES,
  necRuleSets240410Part4,
  necRules240410Part4,
} from './index';

type CatalogRule = {
  id: string;
  code: string;
  section_now: string;
  section_next: string;
  type: 'Automatic' | 'Needs data' | 'Reminder';
  trigger: string;
  url: string;
};
// AC-4: the range's ids are read from the catalog, never generated in sequence (EZD-630 Settled row 1).
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE3-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 154 && Number(r.id.slice(4)) <= 198);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders.

type Status = 'new' | 'existing' | 'demo';
type Values = Record<string, unknown>;
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function room(id: string, boundary: Point[], roomType: string | null, code?: Values, level = F1): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
      ...(code ? { code } : {}),
    },
  } as ModelObject;
}
// The walls along a rectangle, each wall's thickness outside it (EZD-634's walled room).
function wallsAround(firstId: number, x0: number, y0: number, x1: number, y1: number): ModelObject[] {
  return [
    wallObj(uid(firstId), { x: x0, y: y0 }, { x: x1, y: y0 }),
    wallObj(uid(firstId + 1), { x: x1, y: y0 }, { x: x1, y: y1 }),
    wallObj(uid(firstId + 2), { x: x1, y: y1 }, { x: x0, y: y1 }),
    wallObj(uid(firstId + 3), { x: x0, y: y1 }, { x: x0, y: y0 }),
  ] as ModelObject[];
}
const THICKNESS = (wallObj(uid(9), { x: 0, y: 0 }, { x: 10, y: 0 }).data.attributes as { thickness: number }).thickness;

type DevOpts = { status?: Status; circuit?: string; height?: number; bladeSpan?: number; level?: string; code?: Values };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Values = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.height !== undefined) attributes.height = o.height;
  if (o.bladeSpan !== undefined) attributes.bladeSpan = o.bladeSpan;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: o.level ?? F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}
const light = (id: string, point: Point, code?: Values, o: DevOpts = {}) => dev(id, 'recessed_light', point, { ...o, code });

function fixture(id: string, kind: string, center: Point, width: number, depth: number): ModelObject {
  return {
    id,
    type: 'fixture',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind, width, depth } },
  } as ModelObject;
}

type PanelOpts = {
  status?: Status;
  point?: Point;
  parent?: string | null;
  mainBreaker?: number | null;
  spaces?: number | null;
  loadCalc?: Values;
  code?: Values;
};
const P = uid(200);
const SUB = uid(201);
function panel(o: PanelOpts = {}, id = P): ModelObject {
  return {
    id,
    type: 'panel',
    data: {
      geometry: { point: o.point ?? { x: 0, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        name: id === P ? 'Panel A' : 'Panel B',
        parentPanel: o.parent ?? null,
        serviceSize: 200,
        mainBreaker: o.mainBreaker === undefined ? 200 : o.mainBreaker,
        spaces: o.spaces === undefined ? 40 : o.spaces,
        ...(o.loadCalc ? { loadCalc: o.loadCalc } : {}),
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
const sub = (o: PanelOpts = {}) => panel({ parent: P, mainBreaker: null, ...o }, SUB);

type CircuitOpts = { status?: Status; panel?: string; name?: string; space?: number; poles?: 1 | 2; breaker?: number; dedicated?: boolean; code?: Values };
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  return {
    id,
    type: 'circuit',
    data: {
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        panel: o.panel ?? P,
        space: o.space ?? 1,
        poles: o.poles ?? 1,
        name: o.name ?? 'C',
        breaker: o.breaker ?? 20,
        protection: null,
        dedicated: o.dedicated ?? false,
        load: 0,
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}

function door(id: string, center: Point, hostWallId: string): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId, axis: { x: 1, y: 0 } },
      status: 'existing',
      level: F1,
      attributes: {
        kind: 'door',
        width: 24,
        height: 80,
        roughOpening: { width: 26, height: 82 },
        sillHeight: 0,
        swing: 'in',
        hand: 'left',
        impactRating: 'none',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    },
  } as unknown as ModelObject;
}

const floor = (id: string, order: number): ModelObject => ({ id, type: 'floor', data: { name: `Floor ${order}`, order } }) as ModelObject;
const actGrid = (id: string, roomId: string): ModelObject =>
  ({
    id,
    type: 'act_grid',
    data: {
      geometry: { roomId, start: { x: 0, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { module: '24x24', direction: 'with_long_wall', balanced: true },
    },
  }) as unknown as ModelObject;

const registry = createRuleRegistry(necRuleSets240410Part4(EDITIONS));
const run = (objects: ModelObject[], edition = FBC9, project: Values = {}, reg = registry): CheckResult[] =>
  runCodeCheck({ model: { objects } as never, edition, registry: reg, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], ruleId: string) => results.filter((r) => r.ruleId === ruleId);
const one = (results: CheckResult[], ruleId: string) => {
  const list = of(results, ruleId);
  expect(list, ruleId).toHaveLength(1);
  return list[0]!;
};
const none = (results: CheckResult[], ruleId: string) => expect(of(results, ruleId), ruleId).toEqual([]);

const R = uid(1);
const L = uid(10);
const L2 = uid(11);
const X = uid(20);
const C = uid(30);
const C2 = uid(31);
const T = uid(40);

// A 10 ft x 8 ft room.
const ROOM_BOX = rect(0, 0, 120, 96);
const bedroom = (code?: Values) => room(R, ROOM_BOX, 'bedroom', code);
const OUTDOORS: Point = { x: 200, y: 40 };
// A bath with a tub along the bottom wall: x 0 to 60, y 0 to 30.
const tubBath = () => [room(R, ROOM_BOX, 'bath'), fixture(T, 'tub', { x: 30, y: 15 }, 60, 30)];

// A 72 in. wide, 24 in. deep reach-in closet (x 0 to 72, y 0 to 24), walled, its door in the front wall (y = 24): the
// door's center is on the wall's center line, half the wall's thickness out from the room face.
const W_FRONT = uid(102);
const closet = () => [
  room(R, rect(0, 0, 72, 24), 'closet'),
  ...wallsAround(100, 0, 0, 72, 24),
  door(uid(110), { x: 36, y: 24 + THICKNESS / 2 }, W_FRONT),
];

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-637 AC-EZD-637-4: every catalog id NE3-154 to NE3-198 has a registered rule', () => {
  it('reads 45 ids from the catalog: 9 Automatic, 10 Needs data, 26 Reminder', () => {
    expect(CATALOG).toHaveLength(45);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([9, 10, 26]);
  });

  it('registers each id once per edition, with its type, trigger, code, sections and link from the catalog', () => {
    for (const edition of EDITIONS) {
      const expected = CATALOG.map((r) => r.id).filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id));
      expect(registry.ruleIds(edition), edition).toEqual(expected);
    }
    for (const c of CATALOG) {
      const r = NEC_240_410_4_RULES.find((x) => x.id === c.id);
      expect(r, c.id).toBeDefined();
      expect(r!.code).toBe('NEC');
      expect(r!.type, c.id).toBe(TYPE[c.type]);
      expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r!.url, c.id).toBe(c.url === '' ? null : c.url);
    }
    expect(Object.keys(NEC_240_410_4_META)).toEqual(CATALOG.map((r) => r.id));
    expect(RULES).toBe(NEC_240_410_4_RULES);
  });

  it('NE3-160 and NE3-197 (new in 2023) are registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY].sort()).toEqual(['NE3-160', 'NE3-197']);
    expect(necRules240410Part4(FBC8)).toHaveLength(43);
    expect(necRules240410Part4(FBC9)).toHaveLength(45);
    none(run([panel({ status: 'existing', loadCalc: { case: 'like_for_like', loads: [] } })], FBC8), 'NE3-160');
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules: NEC_240_410_4_RULES.filter((r) => r.id !== 'NE3-177') }]);
    expect(CATALOG.map((r) => r.id).filter((id) => !short.ruleIds(FBC9).includes(id))).toEqual(['NE3-177']);
  });
});

// AC-EZD-637-2: each Needs data rule's test below also runs it with its value missing and expects cannot-check naming
// the value (NE3-162, 164, 170, 172, 175, 180, 188, 189; NE3-181's value is the drawing's ACT grid, so it has no
// missing case, and NE3-193 is not checked).
describe('EZD-637 AC-EZD-637-1 and AC-EZD-637-2: Automatic and Needs data rules, a failing and a passing fixture each; a missing value is named', () => {
  it('NE3-156: a New receptacle typed not tamper-resistant warns; not set (yes by default) passes', () => {
    const rec = (o: DevOpts = {}) => dev(X, 'receptacle_duplex', { x: 0, y: 40 }, o);
    expect(one(run([bedroom(), rec({ code: { tamper_resistant: false } })]), 'NE3-156')).toMatchObject({
      status: 'fail',
      values: { measure: 'tamper_resistant' },
    });
    none(run([bedroom(), rec()]), 'NE3-156');
    none(run([bedroom(), rec({ code: { tamper_resistant: true } })]), 'NE3-156');
    // More than 5-1/2 ft (66 in.) above the floor is excepted; 66 in. is not more.
    none(run([bedroom(), rec({ height: 67, code: { tamper_resistant: false } })]), 'NE3-156');
    one(run([bedroom(), rec({ height: 66, code: { tamper_resistant: false } })]), 'NE3-156');
    // The dedicated space of an appliance not easily moved: a receptacle on a dedicated circuit.
    none(run([bedroom(), circuit(C, { dedicated: true }), rec({ circuit: C, code: { tamper_resistant: false } })]), 'NE3-156');
    // A non-grounding replacement.
    const ungrounded = circuit(C, { code: { equipment_ground: false } });
    none(run([bedroom(), ungrounded, rec({ circuit: C, code: { tamper_resistant: false, replacement: true } })]), 'NE3-156');
    // An Existing receptacle is not asked.
    none(run([bedroom(), rec({ status: 'existing', code: { tamper_resistant: false } })]), 'NE3-156');
  });

  it('NE3-156 is in EZD-630\'s tamper-resistant group: on a replaced receptacle typed not tamper-resistant only NE3-140 shows', () => {
    const both = createRuleRegistry([...necRuleSets240410Part3([FBC9]), ...necRuleSets240410Part4([FBC9])]);
    const rec = (code: Values) => dev(X, 'receptacle_duplex', { x: 0, y: 40 }, { code });
    const replaced = run([bedroom(), rec({ tamper_resistant: false, replacement: true })], FBC9, {}, both);
    one(replaced, 'NE3-140');
    none(replaced, 'NE3-156');
    one(run([bedroom(), rec({ tamper_resistant: false })], FBC9, {}, both), 'NE3-156');
  });

  it('NE3-161: a main panel whose Bus rating is under its main breaker warns; equal passes; not set names it', () => {
    expect(one(run([panel({ code: { bus_rating: 150 } })]), 'NE3-161')).toMatchObject({
      status: 'fail',
      values: { bus: 150, breaker: 200 },
    });
    none(run([panel({ code: { bus_rating: 200 } })]), 'NE3-161');
    expect(one(run([panel()]), 'NE3-161')).toMatchObject({ status: 'cannot_check', need: 'Bus rating' });
    expect(one(run([panel({ mainBreaker: null, code: { bus_rating: 200 } })]), 'NE3-161')).toMatchObject({
      status: 'cannot_check',
      need: 'Main breaker',
    });
  });

  it('NE3-161: a subpanel whose Bus rating is under its Fed from circuit breaker warns; equal passes', () => {
    const feeder = circuit(C, { name: 'Sub', space: 3, poles: 2, breaker: 100 });
    const main = panel({ status: 'existing' });
    expect(of(run([main, feeder, sub({ code: { bus_rating: 60, fed_from_circuit: 'Sub' } })]), 'NE3-161').find((r) => r.objectId === SUB)).toMatchObject({
      status: 'fail',
      values: { bus: 60, breaker: 100 },
    });
    // Named by its space on the parent panel.
    expect(of(run([main, feeder, sub({ code: { bus_rating: 60, fed_from_circuit: '3' } })]), 'NE3-161').find((r) => r.objectId === SUB)?.status).toBe('fail');
    expect(of(run([main, feeder, sub({ code: { bus_rating: 100, fed_from_circuit: 'Sub' } })]), 'NE3-161').filter((r) => r.objectId === SUB)).toEqual([]);
    expect(of(run([main, feeder, sub({ code: { bus_rating: 100 } })]), 'NE3-161').find((r) => r.objectId === SUB)).toMatchObject({
      status: 'cannot_check',
      need: 'Fed from circuit',
    });
  });

  it('NE3-162: a back-fed main or source breaker gives the hold-down item; not back-fed passes; not set names it', () => {
    expect(one(run([panel({ code: { back_fed: true } })]), 'NE3-162')).toMatchObject({ status: 'fail', values: { measure: 'hold_down' } });
    none(run([panel({ code: { back_fed: false } })]), 'NE3-162');
    expect(one(run([panel()]), 'NE3-162')).toMatchObject({ status: 'cannot_check', need: 'Back-fed main or source breaker' });
    // A panel not in the work is not asked.
    none(run([panel({ status: 'existing' })]), 'NE3-162');
  });

  it('NE3-164: a subpanel gives the separate-bars item until its neutral is isolated; service equipment passes', () => {
    const main = panel({ status: 'existing' });
    expect(of(run([main, sub()]), 'NE3-164')).toEqual([expect.objectContaining({ objectId: SUB, status: 'fail', values: { measure: 'separate_bars' } })]);
    none(run([main, sub({ code: { neutral_isolated: true } })]), 'NE3-164');
    none(run([panel({ code: { panel_role: 'service' } })]), 'NE3-164');
    none(run([panel()], FBC9, { emergency_disconnect: 'none' }), 'NE3-164');
    expect(one(run([panel()]), 'NE3-164')).toMatchObject({ status: 'cannot_check', need: 'Panel role' });
  });

  it('NE3-167: a 20-space panel with 21 spaces used warns and with 20 passes (a 2-pole circuit takes two)', () => {
    const circuits = (n1: number) => [
      ...Array.from({ length: n1 }, (_, i) => circuit(uid(500 + i), { space: i + 1 })),
      circuit(uid(600), { space: 30, poles: 2 }),
    ];
    expect(one(run([panel({ spaces: 20 }), ...circuits(19)]), 'NE3-167')).toMatchObject({
      status: 'fail',
      values: { used: 21, spaces: 20 },
    });
    none(run([panel({ spaces: 20 }), ...circuits(18)]), 'NE3-167');
    expect(one(run([panel({ spaces: null }), ...circuits(1)]), 'NE3-167')).toMatchObject({ status: 'cannot_check', need: 'Spaces' });
  });

  it('NE3-170: a New light outdoors (wet) rated damp warns, wet passes; in a damp room damp passes; not set names it', () => {
    expect(one(run([bedroom(), light(L, OUTDOORS, { luminaire_rating: 'damp' })]), 'NE3-170')).toMatchObject({
      status: 'fail',
      values: { location: 'wet', luminaire_rating: 'damp' },
    });
    none(run([bedroom(), light(L, OUTDOORS, { luminaire_rating: 'wet' })]), 'NE3-170');
    const damp = room(R, ROOM_BOX, 'living', { location_class: 'damp' });
    none(run([damp, light(L, { x: 60, y: 48 }, { luminaire_rating: 'damp' })]), 'NE3-170');
    one(run([damp, light(L, { x: 60, y: 48 }, { luminaire_rating: 'dry' })]), 'NE3-170');
    expect(one(run([bedroom(), light(L, OUTDOORS)]), 'NE3-170')).toMatchObject({ status: 'cannot_check', need: 'Luminaire rating' });
    // A light in a dry room is not asked.
    none(run([bedroom(), light(L, { x: 60, y: 48 })]), 'NE3-170');
  });

  for (const edition of EDITIONS) {
    it(`NE3-171 (${edition}): a pendant within 36 in. of a tub warns; 37 in. away, or enclosed, passes; not typed names it`, () => {
      // The tub's right edge is x = 60: a light at x = 96 is 36 in. from it.
      expect(one(run([...tubBath(), light(L, { x: 96, y: 15 }, { luminaire_type: 'pendant' })], edition), 'NE3-171')).toMatchObject({
        status: 'fail',
        values: { measure: 'tub_zone', luminaire_type: 'pendant' },
      });
      for (const t of ['track', 'cord_connected']) one(run([...tubBath(), light(L, { x: 96, y: 15 }, { luminaire_type: t })], edition), 'NE3-171');
      none(run([...tubBath(), light(L, { x: 97, y: 15 }, { luminaire_type: 'pendant' })], edition), 'NE3-171');
      none(run([...tubBath(), light(L, { x: 96, y: 15 }, { luminaire_type: 'enclosed' })], edition), 'NE3-171');
      expect(one(run([...tubBath(), light(L, { x: 96, y: 15 })], edition), 'NE3-171')).toMatchObject({
        status: 'cannot_check',
        need: 'Luminaire type',
      });
      // A room with no tub or shower: not asked.
      none(run([bedroom(), light(L, { x: 96, y: 15 }, { luminaire_type: 'pendant' })], edition), 'NE3-171');
    });

    it(`NE3-171 (${edition}): a fan whose blade circle reaches 36 in. of a tub warns; 37 in. passes; no Blade span names it`, () => {
      // The tub's top edge is y = 30; a 52 in. fan at y = 92 reaches y = 66, 36 in. from it.
      const fan = (y: number, bladeSpan?: number) => dev(L, 'ceiling_fan', { x: 30, y }, bladeSpan === undefined ? {} : { bladeSpan });
      expect(one(run([...tubBath(), fan(92, 52)], edition), 'NE3-171')).toMatchObject({ status: 'fail', values: { measure: 'tub_zone' } });
      none(run([...tubBath(), fan(93, 52)], edition), 'NE3-171');
      expect(one(run([...tubBath(), fan(92)], edition), 'NE3-171')).toMatchObject({ status: 'cannot_check', need: 'Blade span' });
    });
  }

  it('a fan in the tub zone is listed under NE3-171 and under EZD-638\'s NE4-030 (the pair is not a Settled group)', () => {
    const both = createRuleRegistry([...necRuleSets240410Part4([FBC9]), ...necRuleSets422820Part1([FBC9])]);
    const r = run([...tubBath(), dev(L, 'ceiling_fan', { x: 30, y: 92 }, { bladeSpan: 52 })], FBC9, {}, both);
    one(r, 'NE3-171');
    one(r, 'NE4-030');
  });

  it('NE3-172: a light inside a tub outline rated dry warns; damp passes; not set names the rating', () => {
    expect(one(run([...tubBath(), light(L, { x: 30, y: 15 }, { luminaire_rating: 'dry' })]), 'NE3-172')).toMatchObject({
      status: 'fail',
      values: { location: 'tub_or_shower' },
    });
    none(run([...tubBath(), light(L, { x: 30, y: 15 }, { luminaire_rating: 'damp' })]), 'NE3-172');
    expect(one(run([...tubBath(), light(L, { x: 30, y: 15 })]), 'NE3-172')).toMatchObject({ status: 'cannot_check', need: 'Luminaire rating' });
    // Outside the outline: not asked.
    none(run([...tubBath(), light(L, { x: 30, y: 40 })]), 'NE3-172');
  });

  it('a dry-rated light inside a tub in a damp room warns under NE3-170 and NE3-172 (not a Settled group)', () => {
    const r = run([room(R, ROOM_BOX, 'bath', { location_class: 'damp' }), fixture(T, 'tub', { x: 30, y: 15 }, 60, 30), light(L, { x: 30, y: 15 }, { luminaire_rating: 'dry' })]);
    one(r, 'NE3-170');
    one(r, 'NE3-172');
  });

  it('NE3-175: in a closet, an enclosed LED or an open-lamp CFL passes; a pendant warns; each missing value is named', () => {
    const at = (code: Values) => run([...closet(), light(L, { x: 36, y: 18 }, code)]);
    none(at({ luminaire_type: 'enclosed', lamp_type: 'led' }), 'NE3-175');
    none(at({ luminaire_type: 'open_lamp', lamp_type: 'cfl' }), 'NE3-175');
    expect(one(at({ luminaire_type: 'pendant', lamp_type: 'led' }), 'NE3-175')).toMatchObject({
      status: 'fail',
      values: { measure: 'closet_type', luminaire_type: 'pendant' },
    });
    // 410.16(A) permits fluorescent only surface or recessed: a pendant, track or cord-connected CFL warns.
    for (const t of ['pendant', 'track', 'cord_connected']) one(at({ luminaire_type: t, lamp_type: 'cfl' }), 'NE3-175');
    // A pendant fails before its lamp is asked.
    expect(one(at({ luminaire_type: 'pendant' }), 'NE3-175')).toMatchObject({ status: 'fail' });
    expect(one(at({ lamp_type: 'led' }), 'NE3-175')).toMatchObject({ status: 'cannot_check', need: 'Luminaire type' });
    expect(one(at({ luminaire_type: 'enclosed' }), 'NE3-175')).toMatchObject({ status: 'cannot_check', need: 'Lamp type' });
    // A light outside a closet is not asked.
    none(run([bedroom(), light(L, { x: 60, y: 48 }, { luminaire_type: 'pendant', lamp_type: 'led' })]), 'NE3-175');
  });

  it('NE3-176 (Settled): an open-lamp or pendant light in a closet warns; an enclosed one passes', () => {
    const at = (code: Values) => run([...closet(), light(L, { x: 36, y: 18 }, code)]);
    expect(one(at({ luminaire_type: 'open_lamp', lamp_type: 'cfl' }), 'NE3-176')).toMatchObject({
      status: 'fail',
      values: { measure: 'closet_type', luminaire_type: 'open_lamp' },
    });
    none(at({ luminaire_type: 'enclosed', lamp_type: 'led' }), 'NE3-176');
    expect(one(at({}), 'NE3-176')).toMatchObject({ status: 'cannot_check', need: 'Luminaire type' });
    const pendant = at({ luminaire_type: 'pendant', lamp_type: 'led' });
    one(pendant, 'NE3-175');
    one(pendant, 'NE3-176');
  });

  it('NE3-177 (Settled fixture): a surface LED at the middle of a 24 in. reach-in closet warns; recessed 18 in. off passes', () => {
    // 12 in. from the back wall: on the 12 in. band of the storage space, 0 in. from it; 12 in. required.
    expect(one(run([...closet(), light(L, { x: 36, y: 12 }, { mounting: 'surface', lamp_type: 'led' })]), 'NE3-177')).toMatchObject({
      status: 'fail',
      values: { measured: 0, required: 12 },
    });
    // 18 in. from the back wall: 6 in. from the band, as 6 in. requires for a recessed light.
    none(run([...closet(), light(L, { x: 36, y: 18 }, { mounting: 'recessed' })]), 'NE3-177');
    // 17 in.: 5 in.
    expect(one(run([...closet(), light(L, { x: 36, y: 17 }, { mounting: 'recessed' })]), 'NE3-177')).toMatchObject({
      values: { measured: 5, required: 6 },
    });
    // Surface fluorescent: 6 in.; surface LED 18 in. off: 6 in. against 12.
    none(run([...closet(), light(L, { x: 36, y: 18 }, { mounting: 'surface', lamp_type: 'cfl' })]), 'NE3-177');
    one(run([...closet(), light(L, { x: 36, y: 18 }, { mounting: 'surface', lamp_type: 'led' })]), 'NE3-177');
    expect(one(run([...closet(), light(L, { x: 36, y: 18 })]), 'NE3-177')).toMatchObject({ status: 'cannot_check', need: 'Mounting' });
    expect(one(run([...closet(), light(L, { x: 36, y: 18 }, { mounting: 'surface' })]), 'NE3-177')).toMatchObject({
      status: 'cannot_check',
      need: 'Lamp type',
    });
  });

  it('NE3-177: the door wall has no storage space, so a light near it is measured to the other walls', () => {
    // 4 in. from the door wall, 20 in. from the back wall: 8 in. from the 12 in. band.
    none(run([...closet(), light(L, { x: 36, y: 20 }, { mounting: 'surface', lamp_type: 'cfl' })]), 'NE3-177');
  });

  it('NE3-178: a closet light inside the storage space gives an information note; one outside it gives none', () => {
    expect(one(run([...closet(), light(L, { x: 36, y: 12 })]), 'NE3-178')).toMatchObject({
      status: 'fail',
      severity: 'note',
      values: { measure: 'storage_space' },
    });
    none(run([...closet(), light(L, { x: 36, y: 18 })]), 'NE3-178');
    // No ceiling height known (no walls): names it.
    expect(one(run([room(R, rect(0, 0, 72, 24), 'closet'), light(L, { x: 36, y: 12 })]), 'NE3-178')).toMatchObject({
      status: 'cannot_check',
      need: 'Ceiling height',
    });
  });

  it('NE3-180: a New light over 6 lb gives the screw-shell item; 6 lb passes; not set names the weight', () => {
    expect(one(run([bedroom(), light(L, { x: 60, y: 48 }, { luminaire_weight: 7 })]), 'NE3-180')).toMatchObject({
      status: 'fail',
      values: { weight: 7, limit: 6 },
    });
    none(run([bedroom(), light(L, { x: 60, y: 48 }, { luminaire_weight: 6 })]), 'NE3-180');
    expect(one(run([bedroom(), light(L, { x: 60, y: 48 })]), 'NE3-180')).toMatchObject({ status: 'cannot_check', need: 'Luminaire weight' });
  });

  it('NE3-181: a New light in a room with an ACT grid gives the fastening item; elsewhere it passes (no missing case)', () => {
    expect(one(run([bedroom(), actGrid(uid(70), R), light(L, { x: 60, y: 48 })]), 'NE3-181')).toMatchObject({
      status: 'fail',
      values: { measure: 'act_fastening' },
    });
    none(run([bedroom(), light(L, { x: 60, y: 48 })]), 'NE3-181');
  });

  it('NE3-188: a recessed light not IC-rated gives the 1/2 in. item; IC-rated passes; each missing value is named', () => {
    const at = (code?: Values) => run([bedroom(), light(L, { x: 60, y: 48 }, code)]);
    expect(one(at({ mounting: 'recessed', ic_rated: false }), 'NE3-188')).toMatchObject({ status: 'fail', values: { measure: 'non_ic_clearance' } });
    none(at({ mounting: 'recessed', ic_rated: true }), 'NE3-188');
    expect(one(at({ mounting: 'recessed' }), 'NE3-188')).toMatchObject({ status: 'cannot_check', need: 'IC-rated' });
    expect(one(at({ ic_rated: false }), 'NE3-188')).toMatchObject({ status: 'cannot_check', need: 'Mounting' });
    // A surface light is not asked.
    none(at({ mounting: 'surface', ic_rated: false }), 'NE3-188');
  });

  const ATTIC = { attic_present: true };
  it('NE3-189: a top-floor recessed light under an attic, not IC-rated, warns; IC-rated passes; each missing value is named', () => {
    const at = (code: Values, project: Values = ATTIC) => run([bedroom(), light(L, { x: 60, y: 48 }, code)], FBC9, project);
    expect(one(at({ mounting: 'recessed', ic_rated: false }), 'NE3-189')).toMatchObject({ status: 'fail', values: { measure: 'ic_rated' } });
    none(at({ mounting: 'recessed', ic_rated: true }), 'NE3-189');
    none(at({ mounting: 'recessed', ic_rated: false }, { attic_present: false }), 'NE3-189');
    expect(one(at({ mounting: 'recessed', ic_rated: false }, {}), 'NE3-189')).toMatchObject({
      status: 'cannot_check',
      need: 'Attic at least 30 in. high over 30 sq ft',
    });
    expect(one(at({ mounting: 'recessed' }), 'NE3-189')).toMatchObject({ status: 'cannot_check', need: 'IC-rated' });
  });

  it('NE3-190 (Settled): a non-IC recessed light in a top-floor room under an attic warns; IC-rated passes', () => {
    const at = (code: Values, objects: ModelObject[] = [bedroom()]) => run([...objects, light(L, { x: 60, y: 48 }, code)], FBC9, ATTIC);
    expect(one(at({ mounting: 'recessed', ic_rated: false }), 'NE3-190')).toMatchObject({ status: 'fail', values: { ic_rated: false } });
    none(at({ mounting: 'recessed', ic_rated: true }), 'NE3-190');
    expect(one(at({ mounting: 'recessed' }), 'NE3-190')).toMatchObject({ status: 'cannot_check', need: 'IC-rated' });
    // A floor above: not under the attic.
    none(at({ mounting: 'recessed', ic_rated: false }, [floor(F1, 1), floor(F2, 2), bedroom()]), 'NE3-190');
    // NE3-189 warns on the same light: the pair is not a Settled group, so both are listed.
    one(at({ mounting: 'recessed', ic_rated: false }), 'NE3-189');
  });

  it('NE3-194 (Settled): a track light outdoors, in the tub zone or below 60 in. warns; at 60 in. in a dry room it passes', () => {
    const track = (p: Point, o: DevOpts = {}) => light(L, p, { luminaire_type: 'track' }, o);
    expect(one(run([bedroom(), track(OUTDOORS)]), 'NE3-194')).toMatchObject({ status: 'fail', values: { measure: 'track_location', location: 'wet' } });
    expect(one(run([...tubBath(), track({ x: 96, y: 15 })]), 'NE3-194')).toMatchObject({ status: 'fail', values: { measure: 'tub_zone' } });
    expect(one(run([bedroom(), track({ x: 60, y: 48 }, { height: 59 })]), 'NE3-194')).toMatchObject({
      status: 'fail',
      values: { measured: 59, required: 60 },
    });
    none(run([bedroom(), track({ x: 60, y: 48 }, { height: 60 })]), 'NE3-194');
    // At the ceiling (96 in.) of a walled room.
    none(run([bedroom(), ...wallsAround(100, 0, 0, 120, 96), track({ x: 60, y: 48 })]), 'NE3-194');
    expect(one(run([bedroom(), track({ x: 60, y: 48 })]), 'NE3-194')).toMatchObject({ status: 'cannot_check', need: 'Ceiling height' });
    // A light not typed Track is not asked.
    none(run([bedroom(), light(L, OUTDOORS)]), 'NE3-194');
  });
});

describe('EZD-637 AC-EZD-637-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const rec = (o: DevOpts = {}, p: Point = { x: 0, y: 40 }) => dev(X, 'receptacle_duplex', p, o);
  const newPanel = () => panel();
  // An Existing panel with a New circuit on it is in the work but not New.
  const workedPanel = () => [panel({ status: 'existing' }), circuit(C)];
  const oldPanel = () => panel({ status: 'existing' });
  // A placed panel half an inch behind a wall face: the bedroom's bottom wall runs y = 0 with its thickness outside.
  const placed = (y: number) => [...wallsAround(100, 0, 0, 120, 96), panel({ point: { x: 60, y } })];

  const CASES: [string, ModelObject[], ModelObject[], string?][] = [
    ['NE3-154', [rec({}, OUTDOORS)], [rec()]],
    ['NE3-155', [rec()], [dev(X, 'switch_single', { x: 0, y: 40 })]],
    ...(['NE3-157', 'NE3-159', 'NE3-165', 'NE3-166'] as const).map((id) => [id, [newPanel()], [oldPanel()]] as [string, ModelObject[], ModelObject[]]),
    ['NE3-158', [oldPanel(), sub()], [newPanel()]],
    ['NE3-160', [panel({ status: 'existing', loadCalc: { case: 'like_for_like', loads: [] } })], [panel({ status: 'existing', loadCalc: { case: 'service_upgrade', loads: [] } })]],
    ['NE3-163', placed(-THICKNESS + 0.5), placed(-0.5)],
    ['NE3-168', [newPanel()], workedPanel()],
    ...(['NE3-169', 'NE3-174', 'NE3-179', 'NE3-182', 'NE3-183'] as const).map(
      (id) => [id, [light(L, { x: 60, y: 48 })], [rec()]] as [string, ModelObject[], ModelObject[]],
    ),
    ['NE3-184', [light(L, { x: 60, y: 48 }, { luminaire_type: 'pendant' })], [light(L, { x: 60, y: 48 }, { luminaire_type: 'enclosed' })]],
    ['NE3-186', [light(L, OUTDOORS)], [light(L, { x: 60, y: 48 })]],
    ...(['NE3-187', 'NE3-191', 'NE3-192'] as const).map(
      (id) => [id, [light(L, { x: 60, y: 48 })], [light(L, { x: 60, y: 48 }, { mounting: 'surface' })]] as [string, ModelObject[], ModelObject[]],
    ),
    ['NE3-195', [light(L, { x: 60, y: 48 }, { luminaire_type: 'track' })], [light(L, { x: 60, y: 48 }, { luminaire_type: 'pendant' })]],
    ['NE3-198', [newPanel()], workedPanel()],
  ];

  it.each(CASES)('%s', (id, on, off, edition = FBC9) => {
    const shown = of(run([bedroom(), ...on], edition), id);
    expect(shown, id).toHaveLength(1);
    expect(shown[0]!.status).toBe('reminder');
    none(run([bedroom(), ...off], edition), id);
  });

  it('covers every Reminder in the range that runs, and none of those listed as not checked', () => {
    const reminders = CATALOG.filter((r) => r.type === 'Reminder').map((r) => r.id);
    const covered = CASES.map((c) => c[0]);
    expect(reminders.filter((id) => !covered.includes(id))).toEqual(
      NOT_CHECKED_IDS.filter((id) => CATALOG.find((r) => r.id === id)?.type === 'Reminder'),
    );
  });

  it('a once-per-project reminder appears once, on the first New light; an Existing light does not trigger it', () => {
    const r = run([bedroom(), light(L, { x: 60, y: 48 }), light(L2, { x: 30, y: 48 })]);
    expect(of(r, 'NE3-169').map((x) => x.objectId)).toEqual([L]);
    none(run([bedroom(), light(L, { x: 60, y: 48 }, undefined, { status: 'existing' })]), 'NE3-169');
  });

  it('the not-checked rules never appear, even beside the objects they speak of', () => {
    const objects = [
      bedroom(),
      panel(),
      circuit(C2),
      light(L, { x: 60, y: 48 }, { luminaire_type: 'track' }),
      light(L2, OUTDOORS, { luminaire_type: 'pendant' }),
    ];
    for (const edition of EDITIONS) {
      const r = run(objects, edition, ATTIC_NO);
      for (const id of NOT_CHECKED_IDS) none(r, id);
    }
  });
});

const ATTIC_NO = { attic_present: false };
