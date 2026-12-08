// EZD-630 Code rules: NEC Art. 100-230 (1 of 4), AC-EZD-630-1..4. Expected values come from the catalog's check text
// and notes (vault/spec/code-rules.json NE2-001 to NE2-047: 36 in. deep, 30 in. wide, 6 ft 6 in. high working space, the
// 200 A existing-panel exception, the 60 C ampacities 14 AWG 15 A to 6 AWG 55 A, 6 ft GFCI reach, 12 in. countertops)
// and the fixtures the Settled rows of vault/build/assumptions/EZD-630.md give (a base cabinet 35 in. in front of the
// face warns and 36 in. passes; a 29 in. alcove warns; a 7 ft 6 in. ceiling passes and 6 ft 5 in. warns; 8 AWG on 50 A
// warns and 6 AWG passes; spaces 5 and 7 pass, 5 and 9 warn, another panel warns), never from running the code.
// Distances are worked by hand. Model inches, y up. Rooms are drawn to the inside finished face (Q-0559); a fixture of
// width w and depth d centered at (cx, cy) with axis (1, 0) covers x cx ± w/2 and y cy ± d/2.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';
import { necRuleSets240410Part3 } from '../nec-240-410-3';
import {
  NEC_100_230_1_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets100230Part1,
  necRules100230Part1,
  panelFrame,
} from './index';

type CatalogRule = {
  id: string;
  code: string;
  section_now: string;
  section_next: string;
  type: 'Automatic' | 'Needs data' | 'Reminder';
  trigger: string;
  url: string;
  edition_difference: string;
};
// AC-4: the range's ids are read from the catalog, never generated in sequence (Settled "Which rule ids each ticket
// owns": EZD-630 owns NE2-001 to NE2-047).
const CATALOG = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE2-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 1 && Number(r.id.slice(4)) <= 47);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders. Everything sits 100 in. off the origin, so a panel left at the origin (not placed) is on no wall.

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

function room(id: string, boundary: Point[], roomType: string | null, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
      ...(code ? { code } : {}),
    },
  } as ModelObject;
}

function wall(id: string, a: Point, b: Point, side: 'left' | 'right' = 'right', height = 96): ModelObject {
  const w = wallObj(id, a, b, side);
  (w.data.attributes as { height: number }).height = height;
  return w as ModelObject;
}
const T_WALL = (wallObj(uid(9999), at(0, 0), at(10, 0)).data.attributes as { thickness: number }).thickness;

// A 120 x 120 room x 0 to 120, y 0 to 120, walled all round, each wall's thickness outside the room.
const W_BOTTOM = uid(1);
function walledRoom(roomType: string | null = 'living', height = 96, code?: Record<string, unknown>): ModelObject[] {
  return [
    room(uid(100), rect(0, 0, 120, 120), roomType, code),
    wall(W_BOTTOM, at(0, 0), at(120, 0), 'right', height),
    wall(uid(2), at(120, 0), at(120, 120), 'right', height),
    wall(uid(3), at(120, 120), at(0, 120), 'right', height),
    wall(uid(4), at(0, 120), at(0, 0), 'right', height),
  ];
}

type PanelOpts = {
  status?: Status;
  point?: Point;
  code?: Record<string, unknown>;
  mainBreaker?: number | null;
  serviceSize?: number | null;
};
const P = uid(200);
const P2 = uid(201);
function panel(o: PanelOpts = {}, id = P): ModelObject {
  return {
    id,
    type: 'panel',
    data: {
      // On the bottom wall, half an inch behind its room face (y = 0): it faces the room.
      geometry: { point: o.point ?? at(60, -0.5) },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        name: 'Panel A',
        parentPanel: null,
        serviceSize: o.serviceSize ?? 200,
        mainBreaker: o.mainBreaker === undefined ? 200 : o.mainBreaker,
        spaces: 40,
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
// The same panel half an inch inside the wall's outside face: it faces outdoors.
const OUTSIDE = () => at(60, -T_WALL + 0.5);

type DevOpts = { status?: Status; circuit?: string; protection?: 'gfci' | 'afci' | 'dual'; zone?: string; code?: Record<string, unknown> };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.protection) attributes.protection = o.protection;
  if (o.zone) attributes.zone = o.zone;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

type CircuitOpts = {
  status?: Status;
  panel?: string;
  space?: number;
  poles?: 1 | 2;
  name?: string;
  breaker?: number;
  wire?: string;
  material?: 'copper' | 'aluminum';
  protection?: 'gfci' | 'afci' | 'dual' | null;
  code?: Record<string, unknown>;
};
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: o.panel ?? P,
    space: o.space ?? 1,
    poles: o.poles ?? 1,
    name: o.name ?? 'C',
    breaker: o.breaker ?? 20,
    protection: o.protection ?? null,
    dedicated: false,
    load: 0,
  };
  if (o.wire) attributes.wire = o.wire;
  if (o.material) attributes.material = o.material;
  return {
    id,
    type: 'circuit',
    data: { status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

function fixture(id: string, kind: string, center: Point, width: number, depth: number, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind, width, depth },
      ...(code ? { code } : {}),
    },
  } as ModelObject;
}
function hvac(id: string, kind: string, center: Point, width: number, depth: number, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'hvac',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind, width, depth }, ...(code ? { code } : {}) },
  } as ModelObject;
}
function electricPoint(id: string, serves: string, o: { circuit?: string; protection?: 'gfci' | null } = {}): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at(300, 10) },
      status: 'new',
      level: F1,
      attributes: { kind: 'electric', volts: 240, amps: 20, servesObjectId: serves, circuit: o.circuit ?? null, protection: o.protection ?? null },
    },
  } as ModelObject;
}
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
function top(id: string, outline: Point[]): ModelObject {
  return { id, type: 'countertop_piece', data: { geometry: { outline }, status: 'new', level: F1, attributes: {} } } as ModelObject;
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
  } as unknown as ModelObject;
}
function zone(id: string, roomId: string, boundary: Point[]): ModelObject {
  return { id, type: 'switch_zone', data: { geometry: { roomId, boundary }, status: 'new', level: F1, attributes: { dimmer: false } } } as ModelObject;
}

// Runs one rule alone (so no other rule's result replaces it), as the engine runs it.
const RULE = (id: string, edition = FBC9): CodeRule => {
  const r = necRules100230Part1(edition).find((x) => x.id === id);
  if (r === undefined) throw new Error(id);
  return r;
};
function results(id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] {
  const r = RULE(id, edition);
  const registry = createRuleRegistry([{ code: r.code, edition, rules: [r] }]);
  return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
}
const one = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) => {
  const list = results(id, objects, edition, project);
  expect(list, id).toHaveLength(1);
  return list[0]!;
};
const none = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(results(id, objects, edition, project), id).toEqual([]);
const failsOn = (id: string, objectId: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(one(id, objects, edition, project)).toMatchObject({ objectId, status: 'fail' });
const cannot = (id: string, need: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  expect(one(id, objects, edition, project)).toMatchObject({ status: 'cannot_check', need });

// Every rule of the slot, both editions, with EZD-636's NE3 rules, as the app registers them.
const fullRun = (objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
  runCodeCheck({
    model: { objects } as never,
    edition,
    registry: createRuleRegistry([...necRuleSets100230Part1([edition]), ...necRuleSets240410Part3([edition])]),
    verifiedRuleIds: new Set(),
    project,
  });

const R1 = uid(300);
const C1 = uid(400);
const C2 = uid(401);

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-630 AC-EZD-630-4: every catalog id NE2-001 to NE2-047 has a registered rule', () => {
  it('reads 47 ids from the catalog: 18 Automatic, 10 Needs data, 19 Reminder', () => {
    expect(CATALOG).toHaveLength(47);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([18, 10, 19]);
  });

  it('registers each id once per edition, with its code, type, trigger, sections and link from the catalog', () => {
    const reg = createRuleRegistry(necRuleSets100230Part1(EDITIONS));
    for (const edition of EDITIONS) {
      const ids = [...reg.ruleIds(edition)].sort();
      const expected = CATALOG.map((r) => r.id).filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id));
      expect(ids, edition).toEqual([...expected].sort());
    }
    for (const c of CATALOG) {
      const r = NEC_100_230_1_RULES.find((x) => x.id === c.id);
      expect(r, c.id).toBeDefined();
      expect(r!.code, c.id).toBe(c.code);
      expect(r!.type, c.id).toBe(TYPE[c.type]);
      expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r!.url, c.id).toBe(c.url === '' ? null : c.url);
    }
  });

  it('NE2-005 and NE2-024 (new in the 9th Edition, 2023 NEC) are registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY].sort()).toEqual(['NE2-005', 'NE2-024']);
    for (const id of NINTH_EDITION_ONLY) expect(CATALOG.find((c) => c.id === id)?.edition_difference).toMatch(/New in (2023|9th)/);
    const eighth = necRules100230Part1(FBC8).map((r) => r.id);
    expect(eighth).not.toContain('NE2-005');
    expect(eighth).not.toContain('NE2-024');
  });

  it('one rule set per edition and code volume: NEC, FBC-R and FBC-B', () => {
    const sets = necRuleSets100230Part1([FBC9]);
    expect(sets.map((s) => s.code).sort()).toEqual(['FBC-B', 'FBC-R', 'NEC']);
    for (const s of sets) for (const r of s.rules) expect(r.code).toBe(s.code);
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules: NEC_100_230_1_RULES.filter((r) => r.code === 'NEC' && r.id !== 'NE2-036') }]);
    expect(CATALOG.filter((c) => c.code === 'NEC').map((c) => c.id).filter((id) => !short.ruleIds(FBC9).includes(id))).toEqual(['NE2-036']);
  });
});

describe('EZD-630 panel placement (Settled "Panel position")', () => {
  it('a panel on a wall is placed and faces the side its point is offset to; one at the origin is not placed', () => {
    const model = { objects: [...walledRoom(), panel()] } as never;
    const f = panelFrame(model, panel() as never);
    expect(f).not.toBeNull();
    expect(f!.face).toEqual(at(60, 0));
    expect([f!.front.x + 0, f!.front.y]).toEqual([0, 1]);
    expect(f!.room?.id).toBe(uid(100));
    const out = panelFrame({ objects: [...walledRoom(), panel({ point: OUTSIDE() })] } as never, panel({ point: OUTSIDE() }) as never);
    expect(out!.room).toBeNull();
    expect([out!.front.x + 0, out!.front.y]).toEqual([0, -1]);
    expect(panelFrame({ objects: [...walledRoom(), panel({ point: { x: 0, y: 0 } })] } as never, panel({ point: { x: 0, y: 0 } }) as never)).toBeNull();
  });

  it('NE2-019 to 022, 025, 027 and 028 cannot check a New panel that is not placed', () => {
    const objects = [...walledRoom(), panel({ point: { x: 0, y: 0 } })];
    for (const id of ['NE2-019', 'NE2-020', 'NE2-021', 'NE2-022', 'NE2-025', 'NE2-027', 'NE2-028']) cannot(id, 'Panel position', objects);
  });
});

describe('EZD-630 AC-EZD-630-1 and AC-EZD-630-2: Automatic and Needs data rules, a failing and a passing fixture each', () => {
  it('NE2-003: a New outdoor condenser not listed HVAC needs GFCI from its electric point; listed passes; values missing are named', () => {
    const cond = (code?: Record<string, unknown>) => hvac(uid(500), 'condenser', at(300, 0), 30, 30, code);
    cannot('NE2-003', 'Listed HVAC equipment', [...walledRoom(), cond()]);
    none('NE2-003', [...walledRoom(), cond({ listed_hvac: true })]);
    cannot('NE2-003', 'Electric point', [...walledRoom(), cond({ listed_hvac: false })]);
    failsOn('NE2-003', uid(500), [...walledRoom(), cond({ listed_hvac: false }), electricPoint(uid(501), uid(500))]);
    none('NE2-003', [...walledRoom(), cond({ listed_hvac: false }), electricPoint(uid(501), uid(500), { protection: 'gfci' })]);
    // GFCI at the breaker: the point's circuit is GFCI.
    none('NE2-003', [
      ...walledRoom(),
      cond({ listed_hvac: false }),
      circuit(C1, { protection: 'gfci' }),
      electricPoint(uid(501), uid(500), { circuit: C1 }),
    ]);
    // A condenser indoors (its center in a room) is not an outdoor outlet.
    none('NE2-003', [...walledRoom(), hvac(uid(500), 'condenser', at(60, 60), 30, 30, { listed_hvac: false })]);
  });

  // EZD-670 (Q-0791): NE2-005 runs on Sunroom rooms (../../porch-sunroom-foyer.test.ts); on any other room it does not.
  it('NE2-005 runs only on a Sunroom room', () => {
    expect(NOT_CHECKED_IDS).not.toContain('NE2-005');
    none('NE2-005', [room(R1, rect(0, 0, 120, 120), 'living')]);
  });

  it('NE2-006: a room typed Other holding a lavatory and a toilet is a bathroom (a note); a room with only a toilet is not', () => {
    const r = one('NE2-006', [
      room(R1, rect(0, 0, 120, 120), 'other'),
      fixture(uid(10), 'lavatory', at(20, 100), 20, 18),
      fixture(uid(11), 'toilet', at(80, 100), 18, 28),
    ]);
    expect(r).toMatchObject({ objectId: R1, status: 'fail', severity: 'note', values: { class: 'bathroom' } });
    none('NE2-006', [room(R1, rect(0, 0, 120, 120), 'other'), fixture(uid(11), 'toilet', at(80, 100), 18, 28)]);
    // Typed Bath already says it.
    none('NE2-006', [
      room(R1, rect(0, 0, 120, 120), 'bath'),
      fixture(uid(10), 'lavatory', at(20, 100), 20, 18),
      fixture(uid(11), 'toilet', at(80, 100), 18, 28),
    ]);
  });

  it('NE2-007: a room holding a sink and a range is a kitchen (a note) unless typed Kitchen; a sink alone is not', () => {
    const fx = [fixture(uid(10), 'sink', at(20, 100), 30, 22), fixture(uid(11), 'range', at(80, 100), 30, 26)];
    expect(one('NE2-007', [room(R1, rect(0, 0, 120, 120), 'other'), ...fx])).toMatchObject({ status: 'fail', severity: 'note', values: { class: 'kitchen' } });
    none('NE2-007', [room(R1, rect(0, 0, 120, 120), 'kitchen'), ...fx]);
    none('NE2-007', [room(R1, rect(0, 0, 120, 120), 'other'), fx[0]!]);
  });

  it('NE2-008 (change of use only): a room with no type cannot be told habitable; a Bedroom passes; no change of use, no result', () => {
    cannot('NE2-008', 'Room type', [room(R1, rect(0, 0, 120, 120), 'other')], FBC9, { change_of_use: true });
    cannot('NE2-008', 'Room type', [room(R1, rect(0, 0, 120, 120), null)], FBC9, { change_of_use: true });
    none('NE2-008', [room(R1, rect(0, 0, 120, 120), 'bedroom')], FBC9, { change_of_use: true });
    none('NE2-008', [room(R1, rect(0, 0, 120, 120), 'other')], FBC9, { change_of_use: false });
  });

  it('NE2-010: a washer makes a room a laundry area (a note) unless typed Laundry', () => {
    const w = fixture(uid(10), 'washer', at(60, 100), 27, 28);
    expect(one('NE2-010', [room(R1, rect(0, 0, 120, 120), 'garage'), w])).toMatchObject({ status: 'fail', severity: 'note', values: { class: 'laundry area' } });
    none('NE2-010', [room(R1, rect(0, 0, 120, 120), 'laundry'), w]);
    none('NE2-010', [room(R1, rect(0, 0, 120, 120), 'garage')]);
  });

  it('NE2-011: a New receptacle at a kitchen countertop 25 in. deep names Surface; none warns; countertop passes', () => {
    const kitchen = [room(R1, rect(0, 0, 120, 120), 'kitchen'), top(uid(20), rect(0, 95, 120, 120))];
    const rec = (code?: Record<string, unknown>) => dev(uid(30), 'receptacle_duplex', at(60, 120), { code });
    cannot('NE2-011', 'Surface', [...kitchen, rec()]);
    failsOn('NE2-011', uid(30), [...kitchen, rec({ surface_type: 'none' })]);
    none('NE2-011', [...kitchen, rec({ surface_type: 'countertop' })]);
    none('NE2-011', [...kitchen, rec({ surface_type: 'work_surface' })]);
    // A receptacle 40 in. from any countertop is not asked.
    none('NE2-011', [...kitchen, dev(uid(30), 'receptacle_duplex', at(60, 55))]);
  });

  // A kitchen with a dishwasher x 36 to 60, y 96 to 120 against the top wall, a receptacle behind it on a GFCI breaker.
  const behind = (code?: Record<string, unknown>) => [
    room(R1, rect(0, 0, 120, 120), 'kitchen'),
    fixture(uid(10), 'dishwasher', at(48, 108), 24, 24),
    circuit(C1, { protection: 'gfci' }),
    dev(uid(30), 'receptacle_duplex', at(48, 121), { circuit: C1, code }),
  ];
  for (const id of ['NE2-012', 'NE2-042']) {
    it(`${id}: a GFCI receptacle hidden behind a dishwasher warns; the GFCI at the breaker passes; not set names it`, () => {
      cannot(id, 'GFCI device location', behind());
      failsOn(id, uid(30), behind({ gfci_location: 'receptacle' }));
      none(id, behind({ gfci_location: 'breaker' }));
      none(id, behind({ gfci_location: 'dead_front' }));
      // A receptacle in the open (40 in. from the dishwasher) is not asked.
      none(id, [...behind().slice(0, 3), dev(uid(30), 'receptacle_duplex', at(110, 60), { circuit: C1 })]);
    });
  }

  it('NE2-014: a New panel rated 10 kA where 22 kA is available warns; 22 kA passes; either value missing is named', () => {
    cannot('NE2-014', 'Available fault current', [...walledRoom(), panel()]);
    cannot('NE2-014', 'Short-circuit rating', [...walledRoom(), panel({ code: { available_fault_current: 22 } })]);
    expect(one('NE2-014', [...walledRoom(), panel({ code: { available_fault_current: 22, short_circuit_rating: 10 } })])).toMatchObject({
      status: 'fail',
      values: { rating: 10, fault: 22 },
    });
    none('NE2-014', [...walledRoom(), panel({ code: { available_fault_current: 22, short_circuit_rating: 22 } })]);
  });

  it('NE2-016: 8 AWG copper on a 50 A breaker warns (40 A at 60 C); 6 AWG passes (55 A); no wire or aluminum cannot check', () => {
    expect(one('NE2-016', [circuit(C1, { wire: '8', breaker: 50 })])).toMatchObject({
      status: 'fail',
      values: { wire: '8', breaker: 50, ampacity: 40 },
    });
    none('NE2-016', [circuit(C1, { wire: '6', breaker: 50 })]);
    none('NE2-016', [circuit(C1, { wire: '14', breaker: 15 })]);
    failsOn('NE2-016', C1, [circuit(C1, { wire: '14', breaker: 20 })]);
    cannot('NE2-016', 'Wire', [circuit(C1, { breaker: 20 })]);
    cannot('NE2-016', 'Wire ampacity (Table 310.16)', [circuit(C1, { wire: '10', breaker: 30, material: 'aluminum' })]);
    cannot('NE2-016', 'Wire ampacity (Table 310.16)', [circuit(C1, { wire: '4', breaker: 70 })]);
    // An Existing circuit with no wire set is not asked.
    none('NE2-016', [circuit(C1, { breaker: 20, status: 'existing' })]);
  });

  it('NE2-019: a placed New panel gives the door-path Checklist item', () => {
    expect(one('NE2-019', [...walledRoom(), panel()])).toMatchObject({ objectId: P, status: 'fail', values: { measure: 'door_path' } });
    none('NE2-019', [...walledRoom(), panel({ status: 'existing' })]);
  });

  it('NE2-020: a base cabinet 35 in. in front of the face warns; 36 in. passes', () => {
    // The working space is x 45 to 75 (centered, Panel width not set reads as 30 in.), y 0 to 36.
    failsOn('NE2-020', P, [...walledRoom(), panel(), ...baseRun(45, 35)]);
    none('NE2-020', [...walledRoom(), panel(), ...baseRun(45, 36)]);
    // A water heater 20 x 20 at the face warns too; one beside the window passes.
    failsOn('NE2-020', P, [...walledRoom(), panel(), fixture(uid(10), 'water_heater', at(60, 12), 20, 20)]);
    none('NE2-020', [...walledRoom(), panel(), fixture(uid(10), 'water_heater', at(90, 12), 20, 20)]);
  });

  it('NE2-020 to 021: the window slides along the face when the panel is narrower than 30 in.', () => {
    // A 14 in. panel spans x 53 to 67: windows from x 37-67 to x 53-83. A water heater x 70 to 90 leaves x 37-67 clear.
    none('NE2-020', [...walledRoom(), panel({ code: { panel_width: 14 } }), fixture(uid(10), 'water_heater', at(80, 12), 20, 20)]);
    // One x 64 to 84 stands in every window.
    failsOn('NE2-020', P, [...walledRoom(), panel({ code: { panel_width: 14 } }), fixture(uid(10), 'water_heater', at(74, 12), 20, 20)]);
  });

  // Two side walls running into the room from the panel's wall, their faces `gap` in. apart around x = 60.
  const alcove = (gap: number) => [
    wall(uid(5), at(60 - gap / 2, 0), at(60 - gap / 2, 40), 'left'),
    wall(uid(6), at(60 + gap / 2, 0), at(60 + gap / 2, 40), 'right'),
  ];
  it('NE2-021: a 29 in. alcove warns; a 30 in. one passes', () => {
    failsOn('NE2-021', P, [...walledRoom(), panel(), ...alcove(29)]);
    none('NE2-021', [...walledRoom(), panel(), ...alcove(30)]);
    // A cabinet is not a width problem (it is NE2-020's and NE2-025's).
    none('NE2-021', [...walledRoom(), panel(), ...baseRun(45, 35)]);
  });

  it('NE2-022: a 7 ft 6 in. ceiling passes; 6 ft 5 in. warns; an Existing 200 A panel under it passes (the exception)', () => {
    none('NE2-022', [...walledRoom('living', 90), panel()]);
    expect(one('NE2-022', [...walledRoom('living', 77), panel()])).toMatchObject({ status: 'fail', values: { height: 77 } });
    none('NE2-022', [...walledRoom('living', 77), panel({ status: 'existing', mainBreaker: 200 })]);
    failsOn('NE2-022', P, [...walledRoom('living', 77), panel({ status: 'existing', mainBreaker: null, serviceSize: 225 })]);
    // A soffit dropping 24 in. from a 96 in. ceiling (72 in.) over the space warns; one clear of it passes.
    const soffit = (y0: number) =>
      ({
        id: uid(70),
        type: 'soffit',
        data: { geometry: { boundary: rect(30, y0, 90, y0 + 12) }, status: 'new', level: F1, attributes: { dropHeight: 24 } },
      }) as unknown as ModelObject;
    failsOn('NE2-022', P, [...walledRoom('living', 96), panel(), soffit(10)]);
    none('NE2-022', [...walledRoom('living', 96), panel(), soffit(60)]);
  });

  it('NE2-023: a New air handler above a ceiling warns; one in a closet passes; not set names Equipment location', () => {
    const ah = (code?: Record<string, unknown>) => hvac(uid(80), 'air_handler', at(60, 60), 24, 24, code);
    failsOn('NE2-023', uid(80), [ah({ equipment_location: 'above_ceiling' })]);
    failsOn('NE2-023', uid(80), [ah({ equipment_location: 'crawl_space' })]);
    none('NE2-023', [ah({ equipment_location: 'closet' })]);
    cannot('NE2-023', 'Equipment location', [ah()]);
  });

  it('NE2-025: a base cabinet or a washer in the working space warns; a water heater is not storage', () => {
    failsOn('NE2-025', P, [...walledRoom(), panel(), ...baseRun(45, 35)]);
    failsOn('NE2-025', P, [...walledRoom(), panel(), fixture(uid(10), 'washer', at(60, 14), 27, 28)]);
    none('NE2-025', [...walledRoom(), panel(), ...baseRun(45, 36)]);
    none('NE2-025', [...walledRoom(), panel(), fixture(uid(10), 'water_heater', at(60, 12), 20, 20)]);
  });

  it('NE2-027: a panel room with a switched light passes; with no light, or a light on no switch, it warns', () => {
    const lit = [zone(uid(90), uid(100), rect(30, 30, 90, 90)), dev(uid(91), 'recessed_light', at(60, 60)), dev(uid(92), 'switch_single', at(119, 60), { zone: uid(90) })];
    none('NE2-027', [...walledRoom(), panel(), ...lit]);
    failsOn('NE2-027', P, [...walledRoom(), panel()]);
    failsOn('NE2-027', P, [...walledRoom(), panel(), dev(uid(91), 'recessed_light', at(60, 60))]);
    // An outdoor panel is not an indoor one.
    none('NE2-027', [...walledRoom(), panel({ point: OUTSIDE() })]);
  });

  it('NE2-028: a supply register over the panel footprint warns; one clear of it passes; width and depth are named', () => {
    const sized = { panel_width: 14, panel_depth: 4 };
    // The footprint is x 53 to 67, y 0 to 4.
    failsOn('NE2-028', P, [...walledRoom(), panel({ code: sized }), hvac(uid(81), 'supply', at(60, 2), 10, 6)]);
    failsOn('NE2-028', P, [...walledRoom(), panel({ code: sized }), fixture(uid(10), 'water_heater', at(60, 12), 20, 20)]);
    none('NE2-028', [...walledRoom(), panel({ code: sized }), hvac(uid(81), 'supply', at(60, 30), 10, 6)]);
    cannot('NE2-028', 'Panel width', [...walledRoom(), panel()]);
    cannot('NE2-028', 'Panel depth', [...walledRoom(), panel({ code: { panel_width: 14 } })]);
  });

  it('NE2-032: an outdoor New panel needs a 3R enclosure: NEMA 1 warns, 3R passes; values missing are named', () => {
    cannot('NE2-032', 'Enclosure type', [...walledRoom(), panel({ point: OUTSIDE() })]);
    expect(one('NE2-032', [...walledRoom(), panel({ point: OUTSIDE(), code: { enclosure_type: 'nema_1' } })])).toMatchObject({
      status: 'fail',
      values: { location: 'wet', enclosure: 'nema_1' },
    });
    none('NE2-032', [...walledRoom(), panel({ point: OUTSIDE(), code: { enclosure_type: 'nema_3r' } })]);
    // Indoors, its room's Location not set reads as dry.
    none('NE2-032', [...walledRoom(), panel()]);
    failsOn('NE2-032', P, [...walledRoom('garage', 96, { location_class: 'damp' }), panel({ code: { enclosure_type: 'nema_1' } })]);
    cannot('NE2-032', 'Location', [...walledRoom(), panel({ point: { x: 0, y: 0 } })]);
  });

  // EZD-670 (Q-0791): a Porch or lanai room with no Location typed is damp; typed dry still wins.
  it('NE2-032: a New NEMA 1 panel facing a Porch or lanai room warns as damp', () => {
    expect(one('NE2-032', [...walledRoom('porch_lanai'), panel({ code: { enclosure_type: 'nema_1' } })])).toMatchObject({
      status: 'fail',
      values: { location: 'damp', enclosure: 'nema_1' },
    });
    none('NE2-032', [...walledRoom('porch_lanai', 96, { location_class: 'dry' }), panel({ code: { enclosure_type: 'nema_1' } })]);
  });

  it('NE2-036: partners in spaces 5 and 7 pass; 5 and 9 warn; a partner on another panel warns; no partner names it', () => {
    const pair = (space2: number, panel2 = P) => [
      circuit(C1, { space: 5, name: 'Kitchen A', code: { shared_neutral: true, shares_neutral_with: 'Kitchen B' } }),
      circuit(C2, { space: space2, name: 'Kitchen B', panel: panel2 }),
    ];
    none('NE2-036', pair(7));
    expect(one('NE2-036', pair(9))).toMatchObject({ objectId: C1, status: 'fail', values: { reason: 'leg' } });
    expect(one('NE2-036', pair(7, P2))).toMatchObject({ objectId: C1, status: 'fail', values: { reason: 'panel' } });
    // Spaces 5 and 6 sit side by side on one leg.
    failsOn('NE2-036', C1, pair(6));
    // The partner by space number on the same panel.
    none('NE2-036', [circuit(C1, { space: 5, code: { shares_neutral_with: '7' } }), circuit(C2, { space: 7 })]);
    cannot('NE2-036', 'Shares a neutral with', [circuit(C1, { space: 5, code: { shared_neutral: true } })]);
    cannot('NE2-036', 'Shares a neutral with', [circuit(C1, { space: 5, code: { shares_neutral_with: 'Nowhere' } })]);
    none('NE2-036', [circuit(C1, { space: 5, code: { shared_neutral: false } })]);
  });

  it('NE2-037: a New multiwire circuit with no handle tie warns; tied or 2-pole passes; values missing are named', () => {
    cannot('NE2-037', 'Shared neutral (multiwire)', [circuit(C1)]);
    none('NE2-037', [circuit(C1, { code: { shared_neutral: false } })]);
    cannot('NE2-037', '2-pole or handle-tied breaker', [circuit(C1, { code: { shared_neutral: true } })]);
    failsOn('NE2-037', C1, [circuit(C1, { code: { shared_neutral: true, handle_tie: false } })]);
    none('NE2-037', [circuit(C1, { code: { shared_neutral: true, handle_tie: true } })]);
    none('NE2-037', [circuit(C1, { poles: 2, code: { shared_neutral: true } })]);
  });

  it('NE2-041: a New receptacle fed by two circuits on an untied breaker warns; tied passes; values missing are named', () => {
    const rec = (code?: Record<string, unknown>) => dev(uid(30), 'receptacle_duplex', at(60, 0), { circuit: C1, code });
    cannot('NE2-041', 'Fed by two circuits', [circuit(C1), rec()]);
    none('NE2-041', [circuit(C1), rec({ two_circuits: false })]);
    cannot('NE2-041', '2-pole or handle-tied breaker', [circuit(C1), rec({ two_circuits: true })]);
    failsOn('NE2-041', uid(30), [circuit(C1, { code: { handle_tie: false } }), rec({ two_circuits: true })]);
    none('NE2-041', [circuit(C1, { code: { handle_tie: true } }), rec({ two_circuits: true })]);
    none('NE2-041', [circuit(C1, { poles: 2 }), rec({ two_circuits: true })]);
  });

  // A bedroom x 0 to 100, y 0 to 100 and, across a wall with a 30 in. window (x 35 to 65), a room holding a lavatory
  // whose near edge is y = 120; the receptacle at (50, 98) is 22 in. from it in a straight line.
  const acrossWindow = (protection?: 'gfci') => [
    room(uid(100), rect(0, 0, 100, 100), 'bedroom'),
    room(uid(101), rect(0, 100 + T_WALL, 100, 200), 'other'),
    wall(uid(7), at(0, 100), at(100, 100), 'left'),
    opening(uid(8), 'window', uid(7), at(50, 100 + T_WALL / 2), 30),
    fixture(uid(10), 'lavatory', at(50, 130), 20, 20),
    dev(uid(30), 'receptacle_duplex', at(50, 98), protection ? { protection } : {}),
  ];
  it('NE2-043 (9th Edition): a window does not break the cord path, so the receptacle 22 in. from the lavatory needs GFCI', () => {
    failsOn('NE2-043', uid(30), acrossWindow(), FBC9);
    none('NE2-043', acrossWindow('gfci'), FBC9);
  });
  it('NE2-043 (8th Edition): a window breaks the path, and with no door the lavatory is out of reach; a doorway keeps it in', () => {
    none('NE2-043', acrossWindow(), FBC8);
    // The same wall with a 30 in. door (x 35 to 65) instead of the window.
    const door = [...acrossWindow().filter((o) => o.id !== uid(8)), opening(uid(9), 'door', uid(7), at(50, 100 + T_WALL / 2), 30)];
    failsOn('NE2-043', uid(30), door, FBC8);
    // A receptacle 80 in. from the lavatory through the doorway is past 6 ft.
    none('NE2-043', [...door.filter((o) => o.id !== uid(30)), dev(uid(30), 'receptacle_duplex', at(50, 40))], FBC8);
  });

  it('NE2-044: a 240 V dryer receptacle in a Laundry without GFCI warns; with GFCI it passes', () => {
    const laundry = (protection?: 'gfci') => [
      room(R1, rect(0, 0, 120, 120), 'laundry'),
      dev(uid(30), 'receptacle_240v', at(60, 119), protection ? { protection } : {}),
    ];
    expect(one('NE2-044', laundry())).toMatchObject({ objectId: uid(30), status: 'fail', values: { measure: 'gfci' } });
    none('NE2-044', laundry('gfci'));
    // A 240 V receptacle in a Bedroom is not in a listed location.
    none('NE2-044', [room(R1, rect(0, 0, 120, 120), 'bedroom'), dev(uid(30), 'receptacle_240v', at(60, 119))]);
  });

  it('NE2-045: a receptacle in a room typed Other holding a lavatory and a toilet needs GFCI', () => {
    const bath = (protection?: 'gfci') => [
      room(R1, rect(0, 0, 120, 120), 'other'),
      fixture(uid(10), 'lavatory', at(20, 100), 20, 18),
      fixture(uid(11), 'toilet', at(80, 100), 18, 28),
      dev(uid(30), 'receptacle_duplex', at(119, 40), protection ? { protection } : {}),
    ];
    failsOn('NE2-045', uid(30), bath());
    none('NE2-045', bath('gfci'));
  });

  it('NE2-046: a Garage receptacle needs GFCI; a GFCI breaker protects it', () => {
    const garage = [room(R1, rect(0, 0, 240, 240), 'garage')];
    failsOn('NE2-046', uid(30), [...garage, dev(uid(30), 'receptacle_duplex', at(100, 239))]);
    none('NE2-046', [...garage, circuit(C1, { protection: 'gfci' }), dev(uid(30), 'receptacle_duplex', at(100, 239), { circuit: C1 })]);
  });

  it('NE2-047: an outdoor receptacle (in no room) needs GFCI', () => {
    failsOn('NE2-047', uid(30), [room(R1, rect(0, 0, 120, 120), 'living'), dev(uid(30), 'receptacle_duplex', at(60, -12))]);
    none('NE2-047', [room(R1, rect(0, 0, 120, 120), 'living'), dev(uid(30), 'receptacle_duplex', at(60, -12), { protection: 'gfci' })]);
    // Indoors on its own wall is not outdoors.
    none('NE2-047', [room(R1, rect(0, 0, 120, 120), 'living'), dev(uid(30), 'receptacle_duplex', at(60, -1))]);
  });
});

describe('EZD-630 one result for one defect (Settled grouping row)', () => {
  it('a bathroom receptacle 14 in. from a lavatory is listed once, under NE2-043, naming NE2-045', () => {
    // The lavatory covers x 10 to 30, y 91 to 109; the receptacle at (40, 119) is about 14 in. from its corner.
    const objects = [
      room(R1, rect(0, 0, 120, 120), 'other'),
      fixture(uid(10), 'lavatory', at(20, 100), 20, 18),
      fixture(uid(11), 'toilet', at(80, 100), 18, 28),
      dev(uid(30), 'receptacle_duplex', at(40, 119)),
    ];
    const gfci = fullRun(objects).filter((r) => r.objectId === uid(30) && r.status === 'fail');
    expect(gfci.map((r) => r.ruleId)).toEqual(['NE2-043']);
    expect(gfci[0]!.values).toMatchObject({ measure: 'gfci', also: 'NE2-045 210.8(A)(1)' });
  });

  it("a replaced receptacle failing NE2-046 drops EZD-636's NE3-138 on it", () => {
    const objects = [room(R1, rect(0, 0, 240, 240), 'garage'), dev(uid(30), 'receptacle_duplex', at(100, 239), { code: { replacement: true } })];
    const ids = fullRun(objects).filter((r) => r.objectId === uid(30) && r.status === 'fail').map((r) => r.ruleId);
    expect(ids).toContain('NE2-046');
    expect(ids).not.toContain('NE3-138');
  });

  it('a panel in a 29 in. alcove with a cabinet in front is listed once, under NE2-020, naming NE2-021 and NE2-025', () => {
    const objects = [...walledRoom(), panel(), ...baseRun(45, 30), wall(uid(5), at(45.5, 0), at(45.5, 40), 'left'), wall(uid(6), at(74.5, 0), at(74.5, 40), 'right')];
    const fails = fullRun(objects).filter((r) => r.objectId === P && r.status === 'fail' && /^NE2-02[0-5]$/.test(r.ruleId));
    expect(fails.map((r) => r.ruleId)).toEqual(['NE2-020']);
    expect(fails[0]!.values).toMatchObject({ measure: 'working_space', also: 'NE2-021 110.26(A)(2), NE2-025 110.26(B)' });
  });

  it('a low ceiling alone is listed under NE2-022', () => {
    const fails = fullRun([...walledRoom('living', 77), panel()]).filter((r) => r.objectId === P && r.status === 'fail');
    expect(fails.map((r) => r.ruleId)).toContain('NE2-022');
    expect(fails.map((r) => r.ruleId)).not.toContain('NE2-020');
  });
});

describe('EZD-630 AC-EZD-630-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const reminders = (objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
    fullRun(objects, edition, project).filter((r) => r.status === 'reminder');
  const ids = (objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
    reminders(objects, edition, project).map((r) => r.ruleId);
  const onlyOnce = (objects: ModelObject[], id: string, edition = FBC9, project: Record<string, unknown> = {}) =>
    expect(ids(objects, edition, project).filter((x) => x === id), id).toHaveLength(1);
  const absent = (objects: ModelObject[], id: string, edition = FBC9, project: Record<string, unknown> = {}) =>
    expect(ids(objects, edition, project), id).not.toContain(id);

  const existingOnly = [...walledRoom(), panel({ status: 'existing' }), circuit(C1, { status: 'existing' }), dev(uid(30), 'receptacle_duplex', at(60, 119), { status: 'existing' })];

  it('NE2-001, 002, 017: once, with any New device, circuit or panel; none on existing work alone', () => {
    for (const id of ['NE2-001', 'NE2-002', 'NE2-017']) {
      onlyOnce([...walledRoom(), dev(uid(30), 'receptacle_duplex', at(60, 119)), circuit(C1)], id);
      onlyOnce([circuit(C1)], id);
      absent(existingOnly, id);
    }
  });

  it('NE2-009: with a New device on a two-family or townhouse project; not on a single-family one', () => {
    const work = [dev(uid(30), 'receptacle_duplex', at(60, 119))];
    onlyOnce(work, 'NE2-009', FBC9, { dwelling_type: 'townhouse' });
    onlyOnce(work, 'NE2-009', FBC9, { dwelling_type: 'two_family' });
    absent(work, 'NE2-009', FBC9, { dwelling_type: 'single_family' });
    absent(existingOnly, 'NE2-009', FBC9, { dwelling_type: 'townhouse' });
  });

  it('NE2-013: a New appliance, HVAC unit, device or panel; NE2-015: a New device or panel', () => {
    onlyOnce([fixture(uid(10), 'dishwasher', at(60, 60), 24, 24)], 'NE2-013');
    onlyOnce([hvac(uid(80), 'air_handler', at(60, 60), 24, 24)], 'NE2-013');
    absent([fixture(uid(10), 'toilet', at(60, 60), 18, 28)], 'NE2-013');
    onlyOnce([dev(uid(30), 'switch_single', at(60, 119))], 'NE2-015');
    onlyOnce([...walledRoom(), panel()], 'NE2-015');
    absent([circuit(C1), fixture(uid(10), 'dishwasher', at(60, 60), 24, 24)], 'NE2-015');
  });

  it('NE2-018, 024 (9th only), 026, 030: a New panel, or a panel with a New circuit; not an existing panel alone', () => {
    for (const id of ['NE2-018', 'NE2-024', 'NE2-026', 'NE2-030']) {
      onlyOnce([...walledRoom(), panel()], id);
      onlyOnce([...walledRoom(), panel({ status: 'existing' }), circuit(C1)], id);
      absent(existingOnly, id);
    }
    absent([...walledRoom(), panel()], 'NE2-024', FBC8);
  });

  it('NE2-029: a panel in the work on an outside face; not one facing a room', () => {
    onlyOnce([...walledRoom(), panel({ point: OUTSIDE() })], 'NE2-029');
    absent([...walledRoom(), panel()], 'NE2-029');
  });

  it('NE2-031: a panel in the work facing a Garage or (EZD-651) a Carport; not one in a Living room', () => {
    onlyOnce([...walledRoom('garage'), panel()], 'NE2-031');
    onlyOnce([...walledRoom('carport'), panel()], 'NE2-031');
    absent([...walledRoom('living'), panel()], 'NE2-031');
  });

  it('NE2-033, 034: a New circuit; NE2-035: a New receptacle or light', () => {
    for (const id of ['NE2-033', 'NE2-034']) {
      onlyOnce([circuit(C1), circuit(C2, { space: 3 })], id);
      absent([circuit(C1, { status: 'existing' })], id);
    }
    onlyOnce([dev(uid(30), 'receptacle_duplex', at(60, 119))], 'NE2-035');
    onlyOnce([dev(uid(31), 'recessed_light', at(60, 60))], 'NE2-035');
    absent([dev(uid(32), 'switch_single', at(60, 119))], 'NE2-035');
  });

  it('NE2-038, 039: a circuit with a shared neutral; not otherwise', () => {
    for (const id of ['NE2-038', 'NE2-039']) {
      onlyOnce([circuit(C1, { code: { shared_neutral: true, handle_tie: true } })], id);
      onlyOnce([circuit(C1, { status: 'existing', code: { shares_neutral_with: 'B' } })], id);
      absent([circuit(C1, { code: { shared_neutral: false } })], id);
    }
  });

  it('NE2-004 and NE2-040 (not checked) never appear', () => {
    const lots = [...walledRoom(), panel(), circuit(C1), dev(uid(30), 'receptacle_duplex', at(60, 119))];
    for (const id of ['NE2-004', 'NE2-040']) {
      expect(NOT_CHECKED_IDS).toContain(id);
      absent(lots, id, FBC9, { dwelling_type: 'single_family' });
    }
  });
});
