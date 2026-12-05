// EZD-634 Code rules: NEC Art. 240-410 (1 of 4), AC-EZD-634-1..4. Expected values come from the catalog's check text
// (vault/spec/code-rules.json NE3-001 to NE3-056: the 240.4(D) small-conductor limits, the 240.6(A) standard ratings,
// 6 ft 7 in. handle height, Table 250.66 rows 100 A 8 AWG and 200 A 4 AWG, the 200 A 4 AWG water bond, the Table
// 250.122 rows, the 310.12 83 percent rows, 86 F) and the Settled rows of vault/build/assumptions/EZD-634.md and
// EZD-630.md, never from running the code. The panel sits on the bottom wall of a 120 x 120 room, facing the room.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F1, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../../engine';
import { NEC_100_230_4_RULES } from '../nec-100-230-4';
import {
  NEC_240_410_1_META,
  NEC_240_410_1_RULES,
  NOT_CHECKED_IDS,
  RULES,
  necRuleSets240410Part1,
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
).filter((r) => /^NE3-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 1 && Number(r.id.slice(4)) <= 56);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders. Everything sits 100 in. off the origin.

type Status = 'new' | 'existing' | 'demo';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

function room(id: string, boundary: Point[], roomType: string | null): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
    },
  } as ModelObject;
}
function wall(id: string, a: Point, b: Point, code?: Record<string, unknown>): ModelObject {
  const w = wallObj(id, a, b, 'right') as ModelObject;
  if (code) (w.data as { code?: Record<string, unknown> }).code = code;
  return w;
}

// A 120 x 120 room (x 0 to 120, y 0 to 120), walled all round, each wall's thickness outside the room.
const R1 = uid(100);
const W_BOTTOM = uid(1);
function walledRoom(roomType: string | null = 'living', bottomCode?: Record<string, unknown>): ModelObject[] {
  return [
    room(R1, rect(0, 0, 120, 120), roomType),
    wall(W_BOTTOM, at(0, 0), at(120, 0), bottomCode),
    wall(uid(2), at(120, 0), at(120, 120)),
    wall(uid(3), at(120, 120), at(0, 120)),
    wall(uid(4), at(0, 120), at(0, 0)),
  ];
}

type PanelOpts = {
  status?: Status;
  point?: Point;
  parent?: string | null;
  code?: Record<string, unknown>;
  mainBreaker?: number | null;
  serviceSize?: number | null;
  loadCalc?: Record<string, unknown>;
};
const P = uid(200);
const SUB = uid(201);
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
        name: id === P ? 'Panel A' : 'Panel B',
        parentPanel: o.parent ?? null,
        serviceSize: o.serviceSize === undefined ? 200 : o.serviceSize,
        mainBreaker: o.mainBreaker === undefined ? 200 : o.mainBreaker,
        spaces: 40,
        ...(o.loadCalc ? { loadCalc: o.loadCalc } : {}),
      },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}
const sub = (o: PanelOpts = {}) => panel({ parent: P, point: at(20, -0.5), serviceSize: null, mainBreaker: null, ...o }, SUB);
// At the origin, on no wall: not placed (EZD-630 Settled "Panel position").
const unplaced = (o: PanelOpts = {}) => panel({ point: { x: 0, y: 0 }, ...o });

type CircuitOpts = {
  status?: Status;
  panel?: string;
  breaker?: number;
  poles?: 1 | 2;
  wire?: string;
  material?: 'copper' | 'aluminum';
  code?: Record<string, unknown>;
};
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: o.panel ?? P,
    space: 1,
    poles: o.poles ?? 1,
    name: 'C',
    breaker: o.breaker ?? 20,
    protection: null,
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

type DevOpts = { status?: Status; circuit?: string; code?: Record<string, unknown> };
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}
function fixture(id: string, kind: string, center: Point, status: Status = 'new'): ModelObject {
  return {
    id,
    type: 'fixture',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width: 24, depth: 24 } },
  } as ModelObject;
}
function hvac(id: string, kind: string, center: Point): ModelObject {
  return {
    id,
    type: 'hvac',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'existing', level: F1, attributes: { kind, width: 24, depth: 24 } },
  } as ModelObject;
}
function point(id: string, kind: 'electric' | 'gas', serves: string | null, circuitId: string | null = null): ModelObject {
  const electric = kind === 'electric';
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at(30, 30) },
      status: 'existing',
      level: F1,
      attributes: {
        kind,
        volts: electric ? 240 : null,
        amps: electric ? 40 : null,
        servesObjectId: serves,
        ...(electric ? { circuit: circuitId, protection: null } : {}),
      },
    },
  } as ModelObject;
}
function actGrid(id: string, roomId: string): ModelObject {
  return {
    id,
    type: 'act_grid',
    data: { geometry: { roomId, start: at(0, 0) }, status: 'new', level: F1, attributes: {} },
  } as ModelObject;
}

const registry = createRuleRegistry(necRuleSets240410Part1(EDITIONS));
const run = (objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] =>
  runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], ruleId: string) => results.filter((r) => r.ruleId === ruleId);
const one = (results: CheckResult[], ruleId: string) => {
  const list = of(results, ruleId);
  expect(list, ruleId).toHaveLength(1);
  return list[0]!;
};
const none = (results: CheckResult[], ruleId: string) => expect(of(results, ruleId), ruleId).toEqual([]);
const failsWith = (results: CheckResult[], ruleId: string, values: Record<string, unknown>) => {
  const r = one(results, ruleId);
  expect(r.status, ruleId).toBe('fail');
  expect(r.values, ruleId).toMatchObject(values);
};
const cannot = (results: CheckResult[], ruleId: string, need: string) => {
  const r = one(results, ruleId);
  expect(r.status, ruleId).toBe('cannot_check');
  expect(r.need, ruleId).toBe(need);
};

const C = uid(30);
const C2 = uid(31);
const D = uid(40);
const D2 = uid(41);
const F = uid(50);
const U = uid(60);

// ---------------------------------------------------------------------------------------------------------------
// AC-4: every catalog id in the range is registered, with its catalog columns.

describe('EZD-634 the range NE3-001 to NE3-056 (AC-EZD-634-4)', () => {
  it('reads 56 ids from the catalog: 8 Automatic, 9 Needs data and 39 Reminders', () => {
    expect(CATALOG).toHaveLength(56);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([8, 9, 39]);
  });

  it('fails if any catalog id in the range has no registered rule, at either edition', () => {
    for (const edition of EDITIONS) {
      const ids = new Set(createRuleRegistry(necRuleSets240410Part1(EDITIONS)).ruleIds(edition));
      expect(CATALOG.map((r) => r.id).filter((id) => !ids.has(id)), edition).toEqual([]);
    }
  });

  it('registers no id outside the range, and RULES is the full list', () => {
    const range = new Set(CATALOG.map((r) => r.id));
    expect(NEC_240_410_1_RULES.map((r) => r.id).filter((id) => !range.has(id))).toEqual([]);
    expect(RULES).toBe(NEC_240_410_1_RULES);
  });

  it('copies each rule\'s type, code, trigger, sections by edition and link from the catalog', () => {
    for (const c of CATALOG) {
      const r = NEC_240_410_1_RULES.find((x) => x.id === c.id)!;
      expect(r.type, c.id).toBe(TYPE[c.type]);
      expect(r.code, c.id).toBe('NEC');
      expect(r.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r.url, c.id).toBe(c.url === '' ? null : c.url);
      expect(NEC_240_410_1_META[c.id], c.id).toBeDefined();
    }
  });

  it('every result starts not yet verified (R19)', () => {
    const r = run([...walledRoom(), panel(), circuit(C, { breaker: 22, wire: '12' })]);
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.unverified)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-EZD-634-1 and AC-EZD-634-2: Automatic and Needs data rules.

describe('NE3-002 small conductor breaker limits (Automatic; one pair per edition)', () => {
  for (const edition of EDITIONS) {
    it(`${edition}: 12 AWG copper on 25 A fails, on 20 A passes; 10 AWG aluminum on 30 A fails, on 25 A passes`, () => {
      failsWith(run([circuit(C, { wire: '12', breaker: 25 })], edition), 'NE3-002', {
        measure: 'wire_breaker',
        wire: '12',
        breaker: 25,
        max: 20,
      });
      none(run([circuit(C, { wire: '12', breaker: 20 })], edition), 'NE3-002');
      failsWith(run([circuit(C, { wire: '10', material: 'aluminum', breaker: 30 })], edition), 'NE3-002', { max: 25 });
      none(run([circuit(C, { wire: '10', material: 'aluminum', breaker: 25 })], edition), 'NE3-002');
    });
  }
  it('14 AWG aluminum: 10 A at the 9th Edition (15 A fails, 10 A passes); not in the 2020 list, so cannot-check', () => {
    failsWith(run([circuit(C, { wire: '14', material: 'aluminum', breaker: 15 })], FBC9), 'NE3-002', { max: 10 });
    none(run([circuit(C, { wire: '14', material: 'aluminum', breaker: 10 })], FBC9), 'NE3-002');
    cannot(run([circuit(C, { wire: '14', material: 'aluminum', breaker: 10 })], FBC8), 'NE3-002', 'Wire ampacity (Table 310.16)');
  });
  it('a wire size not set gives cannot-check "Wire"; an existing circuit is not asked', () => {
    cannot(run([circuit(C)]), 'NE3-002', 'Wire');
    none(run([circuit(C, { status: 'existing', wire: '14', breaker: 30 })]), 'NE3-002');
  });
  it('leads NE3-058 and NE3-099 in the wire against breaker group', () => {
    const r = NEC_240_410_1_RULES.find((x) => x.id === 'NE3-002')!;
    expect(r.replaces).toEqual([{ ruleId: 'NE3-058' }, { ruleId: 'NE3-099' }]);
  });
});

describe('NE3-003 standard breaker ratings (Automatic; one pair per edition)', () => {
  it('10 A fails at the 8th Edition and passes at the 9th', () => {
    failsWith(run([circuit(C, { breaker: 10, wire: '14' })], FBC8), 'NE3-003', { breaker: 10 });
    none(run([circuit(C, { breaker: 10, wire: '14' })], FBC9), 'NE3-003');
  });
  for (const edition of EDITIONS) {
    it(`${edition}: 22 A fails; 20 A and 175 A pass`, () => {
      failsWith(run([circuit(C, { breaker: 22 })], edition), 'NE3-003', { measure: 'standard_rating', breaker: 22 });
      none(run([circuit(C, { breaker: 20 })], edition), 'NE3-003');
      none(run([circuit(C, { breaker: 175 })], edition), 'NE3-003');
    });
  }
  it('a new panel\'s main breaker too: 210 A fails, 200 A passes', () => {
    failsWith(run([...walledRoom(), panel({ mainBreaker: 210 })]), 'NE3-003', { breaker: 210 });
    none(run([...walledRoom(), panel({ mainBreaker: 200 })]), 'NE3-003');
  });
});

describe('NE3-005 handle ties, multiwire and 240 V (Needs data)', () => {
  it('a multiwire 1-pole circuit without a handle tie fails; with one, or 2-pole, or not multiwire, passes', () => {
    failsWith(run([circuit(C, { code: { shared_neutral: true, handle_tie: false } })]), 'NE3-005', { measure: 'handle_tie' });
    none(run([circuit(C, { code: { shared_neutral: true, handle_tie: true } })]), 'NE3-005');
    none(run([circuit(C, { poles: 2 })]), 'NE3-005');
    none(run([circuit(C, { code: { shared_neutral: false } })]), 'NE3-005');
  });
  it('missing values give cannot-check naming them (AC-EZD-634-2)', () => {
    cannot(run([circuit(C)]), 'NE3-005', 'Shared neutral (multiwire)');
    cannot(run([circuit(C, { code: { shares_neutral_with: '3' } })]), 'NE3-005', '2-pole or handle-tied breaker');
  });
});

describe('NE3-007 breaker height (Needs data)', () => {
  it('a top handle at 80 in. fails; at 79 in. (6 ft 7 in.) passes', () => {
    failsWith(run([...walledRoom(), panel({ code: { top_handle_height: 80 } })]), 'NE3-007', { height: 80, max: 79 });
    none(run([...walledRoom(), panel({ code: { top_handle_height: 79 } })]), 'NE3-007');
  });
  it('missing values give cannot-check naming them (AC-EZD-634-2): the panel position first, then the height', () => {
    cannot(run([...walledRoom(), unplaced({ code: { top_handle_height: 60 } })]), 'NE3-007', 'Panel position');
    cannot(run([...walledRoom(), panel()]), 'NE3-007', 'Top breaker handle height');
  });
  it('a panel not in the work is not asked', () => {
    none(run([...walledRoom(), panel({ status: 'existing' })]), 'NE3-007');
  });
});

describe('NE3-010 and NE3-011 panel location (Automatic; Settled "NE3-010, 011, 012 panel location")', () => {
  const bath = () => [...walledRoom('bath'), fixture(uid(70), 'lavatory', at(30, 90), 'existing'), fixture(uid(71), 'toilet', at(90, 90), 'existing')];
  it('a panel in a Closet or storage room warns (NE3-010); in a Garage it passes', () => {
    failsWith(run([...walledRoom('closet'), panel()]), 'NE3-010', { measure: 'closet' });
    none(run([...walledRoom('garage'), panel()]), 'NE3-010');
  });
  for (const edition of EDITIONS) {
    it(`${edition}: a panel in a room typed Bath with a lavatory and toilet warns (NE3-011); in a Garage it passes`, () => {
      failsWith(run([...bath(), panel()], edition), 'NE3-011', { measure: 'bathroom' });
      none(run([...walledRoom('garage'), panel()], edition), 'NE3-011');
    });
  }
  it('a panel not placed gives cannot-check "Panel position"; one facing outdoors passes', () => {
    cannot(run([...walledRoom('closet'), unplaced()]), 'NE3-010', 'Panel position');
    cannot(run([...walledRoom('closet'), unplaced()]), 'NE3-011', 'Panel position');
    // Half an inch inside the bottom wall's outside face: it faces outdoors.
    const T = (wallObj(uid(9999), at(0, 0), at(10, 0)).data.attributes as { thickness: number }).thickness;
    none(run([...walledRoom('closet'), panel({ point: at(60, -T + 0.5) })]), 'NE3-010');
  });
});

// EZD-646 (Q-0789; vault/build/assumptions/EZD-646.md Settled "Other rules that name stairs"): the stair is drawn, so
// NE3-012 runs: a panel inside a stair's outline warns.
describe('NE3-012 no panel over steps (Automatic)', () => {
  // A stair going up +x along the bottom wall, its outline x 10 to 100 and y `y0` to `y0` + 36 (10 risers, 10 in.
  // treads, 36 in. wide).
  const stair = (y0: number, status: Status = 'new'): ModelObject =>
    ({
      id: uid(500),
      type: 'stair',
      data: {
        geometry: { point: at(10, y0 + 18), axis: { x: 1, y: 0 } },
        status,
        level: F1,
        attributes: {
          shape: 'straight',
          width: 36,
          riserCount: 10,
          riserHeight: 7.75,
          treadDepth: 10,
          solidRisers: true,
          handrails: 'one_side',
          headroom: 80,
          topLanding: 36,
          bottomLanding: 36,
          location: 'interior',
          nosingProjection: null,
          handrailHeight: null,
          handrailProfile: null,
          underStairEnclosed: null,
          existingHandrailSound: null,
        },
      },
    }) as ModelObject;
  it('runs: no longer in the not-checked list', () => {
    expect(NOT_CHECKED_IDS).not.toContain('NE3-012');
    expect(NEC_240_410_1_RULES.find((x) => x.id === 'NE3-012')!.appliesTo).toEqual(['panel']);
  });
  it('a New panel on the wall over the steps warns; with the stair clear of it, or no stair, it passes', () => {
    for (const e of EDITIONS) {
      failsWith(run([...walledRoom(), panel(), stair(0)], e), 'NE3-012', { measure: 'over_steps' });
      none(run([...walledRoom(), panel(), stair(42)], e), 'NE3-012');
      none(run([...walledRoom(), panel()], e), 'NE3-012');
    }
  });
});

describe('NE3-016 no neutral-ground bond downstream (Needs data)', () => {
  it('a subpanel with its neutral not isolated fails; isolated passes; service equipment passes', () => {
    failsWith(run([...walledRoom(), panel({ status: 'existing' }), sub({ code: { neutral_isolated: false } })]), 'NE3-016', {
      measure: 'neutral_isolated',
    });
    none(run([...walledRoom(), panel({ status: 'existing' }), sub({ code: { neutral_isolated: true } })]), 'NE3-016');
    none(run([...walledRoom(), panel({ code: { panel_role: 'service' } })]), 'NE3-016');
  });
  it('a main panel behind an outdoor emergency disconnect is a subpanel (its note)', () => {
    failsWith(run([...walledRoom(), panel({ code: { neutral_isolated: false } })], FBC9, { emergency_disconnect: 'outdoor_main_breaker' }), 'NE3-016', {});
    none(run([...walledRoom(), panel({ code: { neutral_isolated: false } })], FBC9, { emergency_disconnect: 'none' }), 'NE3-016');
  });
  it('missing values give cannot-check naming them (AC-EZD-634-2)', () => {
    cannot(run([...walledRoom(), panel()]), 'NE3-016', 'Panel role');
    cannot(run([...walledRoom(), panel({ status: 'existing' }), sub()]), 'NE3-016', 'Neutral isolated');
  });
});

describe('NE3-018 detached building feeder (Needs data; accessory buildings are not drawn)', () => {
  it('reports not checked: registered, never run', () => {
    expect(NOT_CHECKED_IDS).toContain('NE3-018');
    none(run([...walledRoom(), panel({ status: 'existing' }), sub({ code: { separate_building: true } })]), 'NE3-018');
  });
});

describe('NE3-024 electrode conductor size (Automatic, a Checklist item with the size; Settled EZD-634)', () => {
  it('a New 100 A service shows 8 AWG Cu; a 200 A service 4 AWG Cu', () => {
    failsWith(run([...walledRoom(), panel({ serviceSize: 100, mainBreaker: 100 })]), 'NE3-024', { measure: 'gec', n: '8', s: 100 });
    failsWith(run([...walledRoom(), panel({ serviceSize: 200 })]), 'NE3-024', { n: '4', s: 200 });
  });
  it('no result without service work (an existing main panel with no upgrade)', () => {
    none(run([...walledRoom(), panel({ status: 'existing' }), circuit(C)]), 'NE3-024');
  });
  it('a Like-for-like replacement drawn as Existing is not a New or upgraded service', () => {
    const loadCalc = { method: 'standard', floorAreaSqFt: null, smallApplianceCircuits: 2, laundryCircuits: 1, loads: [], overrides: {}, case: 'like_for_like' };
    none(run([...walledRoom(), panel({ status: 'existing', loadCalc })]), 'NE3-024');
  });
  it('the Service upgrade case counts as service work', () => {
    const loadCalc = { method: 'standard', floorAreaSqFt: null, smallApplianceCircuits: 2, laundryCircuits: 1, loads: [], overrides: {}, case: 'service_upgrade' };
    one(run([...walledRoom(), panel({ status: 'existing', loadCalc })]), 'NE3-024');
  });
  it('other sizes give cannot-check naming Table 250.66; no service size names it', () => {
    cannot(run([...walledRoom(), panel({ serviceSize: 150, mainBreaker: 150 })]), 'NE3-024', 'Table 250.66');
    cannot(run([...walledRoom(), panel({ serviceSize: null })]), 'NE3-024', 'Service size');
  });
});

describe('NE3-027 bond metal water piping (Needs data; Settled EZD-634)', () => {
  it('plastic passes; metal on a 200 A service shows 4 AWG Cu', () => {
    none(run([...walledRoom(), panel()], FBC9, { water_pipe_material: 'pex' }), 'NE3-027');
    none(run([...walledRoom(), panel()], FBC9, { water_pipe_material: 'cpvc' }), 'NE3-027');
    failsWith(run([...walledRoom(), panel()], FBC9, { water_pipe_material: 'copper' }), 'NE3-027', { measure: 'water_bond', n: '4', s: 200 });
    failsWith(run([...walledRoom(), panel()], FBC9, { water_pipe_material: 'galvanized' }), 'NE3-027', { n: '4' });
  });
  it('runs on service work (catalog "Service upgrade or panel change"), not on an existing main panel that only gains a circuit', () => {
    const calc = (c: string) => ({ method: 'standard', floorAreaSqFt: null, smallApplianceCircuits: 2, laundryCircuits: 1, loads: [], overrides: {}, case: c });
    const metal = { water_pipe_material: 'copper' };
    failsWith(run([...walledRoom(), panel({ status: 'existing', loadCalc: calc('service_upgrade') })], FBC9, metal), 'NE3-027', { n: '4', s: 200 });
    failsWith(run([...walledRoom(), panel({ status: 'existing', loadCalc: calc('like_for_like') })], FBC9, metal), 'NE3-027', { n: '4', s: 200 });
    cannot(run([...walledRoom(), panel({ status: 'existing', loadCalc: calc('service_upgrade') })]), 'NE3-027', 'Water pipe material');
    none(run([...walledRoom(), panel({ status: 'existing' }), circuit(C)], FBC9, metal), 'NE3-027');
    none(run([...walledRoom(), panel({ status: 'existing' }), circuit(C)]), 'NE3-027');
  });
  it('metal on another service size names Table 250.102(C)(1)', () => {
    cannot(run([...walledRoom(), panel({ serviceSize: 100 })], FBC9, { water_pipe_material: 'copper' }), 'NE3-027', 'Table 250.102(C)(1)');
  });
  it('the material missing gives cannot-check naming it (AC-EZD-634-2)', () => {
    cannot(run([...walledRoom(), panel()]), 'NE3-027', 'Water pipe material');
  });
});

describe('NE3-031 equipment ground size (Automatic, a Checklist item above 30 A; Settled EZD-634)', () => {
  it('30 A or less passes; 40 and 60 A show 10 AWG, 70 and 100 A 8 AWG, 110 and 200 A 6 AWG', () => {
    none(run([circuit(C, { breaker: 30 })]), 'NE3-031');
    none(run([circuit(C, { breaker: 15 })]), 'NE3-031');
    for (const [b, n] of [
      [40, '10'],
      [60, '10'],
      [70, '8'],
      [100, '8'],
      [110, '6'],
      [200, '6'],
    ] as const)
      failsWith(run([circuit(C, { breaker: b })]), 'NE3-031', { measure: 'egc', n, b });
  });
  it('above 200 A names Table 250.122', () => {
    cannot(run([circuit(C, { breaker: 225 })]), 'NE3-031', 'Table 250.122');
  });
});

describe('NE3-034 range and dryer 4-wire (Needs data; asked on the circuit, where the value lives)', () => {
  const range = (status: Status = 'new') => fixture(F, 'range', at(60, 60), status);
  it('a New range on a circuit marked existing 3-wire fails on the circuit; marked not 3-wire passes', () => {
    const r = run([range(), point(U, 'electric', F, C), circuit(C, { status: 'existing', breaker: 40, code: { existing_three_wire: true } })]);
    failsWith(r, 'NE3-034', { measure: 'four_wire' });
    expect(one(r, 'NE3-034').objectId).toBe(C);
    none(run([range(), point(U, 'electric', F, C), circuit(C, { breaker: 40, code: { existing_three_wire: false } })]), 'NE3-034');
  });
  it('an existing dryer on a New circuit is asked; an existing range on an existing circuit is not', () => {
    const r = run([fixture(F, 'dryer', at(60, 60), 'existing'), point(U, 'electric', F, C), circuit(C, { breaker: 30 })]);
    cannot(r, 'NE3-034', 'Existing 3-wire range or dryer circuit');
    expect(one(r, 'NE3-034').objectId).toBe(C);
    none(run([range('existing'), point(U, 'electric', F, C), circuit(C, { status: 'existing', breaker: 40 })]), 'NE3-034');
  });
  it('missing values give cannot-check naming them (AC-EZD-634-2): no electric point, no circuit on it, then the 3-wire value', () => {
    const noPoint = run([range()]);
    cannot(noPoint, 'NE3-034', 'Electric point');
    expect(one(noPoint, 'NE3-034').objectId).toBe(F);
    cannot(run([range(), point(U, 'electric', F, null)]), 'NE3-034', 'Circuit');
    cannot(run([range(), point(U, 'electric', F, C), circuit(C, { breaker: 40 })]), 'NE3-034', 'Existing 3-wire range or dryer circuit');
  });
  it('a circuit serving no range, cooktop or dryer is not asked', () => {
    none(run([fixture(F, 'dishwasher', at(60, 60)), point(U, 'electric', F, C), circuit(C)]), 'NE3-034');
  });
});

describe('NE3-041 metal studs (Needs data)', () => {
  // A receptacle on the bottom wall, half an inch behind the room face.
  const rec = () => dev(D, 'receptacle_duplex', at(30, -0.5));
  it('a wall holding a New device with metal framing fails; wood passes', () => {
    const r = run([...walledRoom('living', { framing_material: 'metal' }), rec()]);
    failsWith(r, 'NE3-041', { measure: 'metal_studs' });
    expect(one(r, 'NE3-041').objectId).toBe(W_BOTTOM);
    none(run([...walledRoom('living', { framing_material: 'wood' }), rec()]), 'NE3-041');
  });
  it('the framing missing gives cannot-check on that wall only (AC-EZD-634-2)', () => {
    const r = run([...walledRoom(), rec()]);
    cannot(r, 'NE3-041', 'Framing material');
    expect(one(r, 'NE3-041').objectId).toBe(W_BOTTOM);
  });
  it('walls with no New device are not asked', () => {
    none(run([...walledRoom(), dev(D, 'receptacle_duplex', at(30, -0.5), { status: 'existing' })]), 'NE3-041');
  });
});

describe('NE3-047 ceiling grid support (Needs data; the value is the drawing\'s ACT grid)', () => {
  it('a New recessed light in a room with an ACT grid fails; in a room without one it passes', () => {
    failsWith(run([...walledRoom(), actGrid(uid(80), R1), dev(D, 'recessed_light', at(60, 60))]), 'NE3-047', { measure: 'act_support' });
    none(run([...walledRoom(), dev(D, 'recessed_light', at(60, 60))]), 'NE3-047');
  });
  it('never gives cannot-check: whether a room has an ACT grid is read from the drawing', () => {
    const r = run([...walledRoom(), dev(D, 'recessed_light', at(60, 60))]);
    expect(of(r, 'NE3-047').filter((x) => x.status === 'cannot_check')).toEqual([]);
  });
});

describe('NE3-055 dwelling service conductors at 83% (Automatic; Settled EZD-634)', () => {
  const svc = (size: string, material = 'copper') => panel({ code: { service_conductors: size, service_conductor_material: material } });
  it('a 200 A main with 2/0 Cu passes and with 1 Cu warns; 4/0 Al passes and 3/0 Al warns', () => {
    none(run([...walledRoom(), svc('2/0')]), 'NE3-055');
    failsWith(run([...walledRoom(), svc('1')]), 'NE3-055', { measure: 'service_conductors', size: '1', required: '2/0' });
    none(run([...walledRoom(), svc('4/0', 'aluminum')]), 'NE3-055');
    failsWith(run([...walledRoom(), svc('3/0', 'aluminum')]), 'NE3-055', { required: '4/0' });
  });
  it('reads the main breaker first, as NE2-160: a 150 A main on a 200 A service with 1 Cu passes', () => {
    none(run([...walledRoom(), panel({ mainBreaker: 150, code: { service_conductors: '1', service_conductor_material: 'copper' } })]), 'NE3-055');
  });
  it('100 A: 4 Cu passes, 6 Cu warns', () => {
    const p = (size: string) => panel({ serviceSize: 100, mainBreaker: 100, code: { service_conductors: size, service_conductor_material: 'copper' } });
    none(run([...walledRoom(), p('4')]), 'NE3-055');
    failsWith(run([...walledRoom(), p('6')]), 'NE3-055', { required: '4' });
  });
  it('a size with no 310.12 row names the table; unset values are named', () => {
    cannot(run([...walledRoom(), panel({ serviceSize: 175, mainBreaker: 175, code: { service_conductors: '2/0', service_conductor_material: 'copper' } })]), 'NE3-055', 'Table 310.12');
    cannot(run([...walledRoom(), panel()]), 'NE3-055', 'Service conductors');
    cannot(run([...walledRoom(), panel({ code: { service_conductors: '2/0' } })]), 'NE3-055', 'Service conductor material');
  });
  it('a subpanel is not asked (its feeder is NE3-058\'s)', () => {
    const r = run([...walledRoom(), panel({ status: 'existing' }), sub({ status: 'new' })]);
    expect(of(r, 'NE3-055').filter((x) => x.objectId === SUB)).toEqual([]);
  });
  it('one result for one defect: with NE2-160 also failing, only NE2-160 is listed', () => {
    const both = createRuleRegistry([
      { code: 'NEC', edition: FBC9, rules: NEC_100_230_4_RULES },
      ...necRuleSets240410Part1([FBC9]),
    ]);
    const r = runCodeCheck({ model: { objects: [...walledRoom(), svc('1')] } as never, edition: FBC9, registry: both, verifiedRuleIds: new Set() });
    one(r, 'NE2-160');
    none(r, 'NE3-055');
  });
});

describe('NE3-056 ambient temperature correction (Needs data; a Checklist item once typed)', () => {
  it('an attic run at 120 F shows the correction; at 86 F, or not through the attic, it passes', () => {
    failsWith(run([circuit(C, { code: { runs_through_attic: true, design_ambient_temp: 120 } })]), 'NE3-056', { measure: 'ambient', t: 120 });
    none(run([circuit(C, { code: { runs_through_attic: true, design_ambient_temp: 86 } })]), 'NE3-056');
    none(run([circuit(C, { code: { runs_through_attic: false } })]), 'NE3-056');
  });
  it('missing values give cannot-check naming them (AC-EZD-634-2)', () => {
    cannot(run([circuit(C)]), 'NE3-056', 'Runs through attic');
    cannot(run([circuit(C, { code: { runs_through_attic: true } })]), 'NE3-056', 'Design ambient temperature');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// AC-3: each Reminder appears when its trigger object exists, and not otherwise.

const reminderOn = (results: CheckResult[], ruleId: string, objectId: string) => {
  const r = one(results, ruleId);
  expect(r.status, ruleId).toBe('reminder');
  expect(r.objectId, ruleId).toBe(objectId);
};

describe('Reminders (AC-EZD-634-3)', () => {
  const existingPanel = () => panel({ status: 'existing' });
  it('circuit Reminders NE3-001, 004, 029, 038: once, on the first New circuit', () => {
    for (const id of ['NE3-001', 'NE3-004', 'NE3-029', 'NE3-038']) {
      reminderOn(run([circuit(C), circuit(C2)]), id, C);
      none(run([circuit(C, { status: 'existing' })]), id);
    }
  });
  it('wiring Reminders NE3-030, 039, 040, 042, 048, 052: once, on the first New device or New circuit', () => {
    for (const id of ['NE3-030', 'NE3-039', 'NE3-040', 'NE3-042', 'NE3-048', 'NE3-052']) {
      reminderOn(run([dev(D, 'receptacle_duplex', at(10, 10)), circuit(C)]), id, D);
      reminderOn(run([circuit(C, { status: 'existing' }), circuit(C2)]), id, C2);
      none(run([dev(D, 'receptacle_duplex', at(10, 10), { status: 'existing' }), circuit(C, { status: 'existing' })]), id);
    }
  });
  it('box Reminders NE3-033, 037, 050, 051: once, on the first New device', () => {
    for (const id of ['NE3-033', 'NE3-037', 'NE3-050', 'NE3-051']) {
      reminderOn(run([dev(D, 'switch_single', at(10, 10)), dev(D2, 'receptacle_duplex', at(20, 10))]), id, D);
      none(run([circuit(C), dev(D, 'switch_single', at(10, 10), { status: 'existing' })]), id);
    }
  });
  it('panel Reminders NE3-009, 013, 014: each panel that is New or has a New circuit', () => {
    for (const id of ['NE3-009', 'NE3-013', 'NE3-014']) {
      reminderOn(run([...walledRoom(), panel()]), id, P);
      reminderOn(run([...walledRoom(), existingPanel(), circuit(C)]), id, P);
      none(run([...walledRoom(), existingPanel(), circuit(C, { status: 'existing' })]), id);
    }
  });
  it('subpanel Reminders NE3-006 and 035: each subpanel in the work, never the main panel', () => {
    for (const id of ['NE3-006', 'NE3-035']) {
      reminderOn(run([...walledRoom(), existingPanel(), sub()]), id, SUB);
      none(run([...walledRoom(), panel()]), id);
      none(run([...walledRoom(), existingPanel(), sub({ status: 'existing' })]), id);
    }
  });
  it('NE3-008: a panel in the work on a two-family or townhouse project only', () => {
    reminderOn(run([...walledRoom(), panel()], FBC9, { dwelling_type: 'two_family' }), 'NE3-008', P);
    reminderOn(run([...walledRoom(), panel()], FBC9, { dwelling_type: 'townhouse' }), 'NE3-008', P);
    none(run([...walledRoom(), panel()], FBC9, { dwelling_type: 'single_family' }), 'NE3-008');
    none(run([...walledRoom(), existingPanel()], FBC9, { dwelling_type: 'two_family' }), 'NE3-008');
  });
  it('service Reminders NE3-015, 017, 019 to 023, 025, 026: a New main panel or the Service upgrade case', () => {
    const loadCalc = { method: 'standard', floorAreaSqFt: null, smallApplianceCircuits: 2, laundryCircuits: 1, loads: [], overrides: {}, case: 'like_for_like' };
    for (const id of ['NE3-015', 'NE3-017', 'NE3-019', 'NE3-020', 'NE3-021', 'NE3-022', 'NE3-023', 'NE3-025', 'NE3-026']) {
      reminderOn(run([...walledRoom(), panel()]), id, P);
      reminderOn(run([...walledRoom(), panel({ status: 'existing', loadCalc })]), id, P);
      none(run([...walledRoom(), existingPanel(), circuit(C)]), id);
      none(run([...walledRoom(), existingPanel(), sub()]), id);
    }
  });
  it('NE3-028: a gas point when the project has electrical new work', () => {
    reminderOn(run([point(U, 'gas', null), circuit(C)]), 'NE3-028', U);
    none(run([point(U, 'gas', null), circuit(C, { status: 'existing' })]), 'NE3-028');
    none(run([circuit(C)]), 'NE3-028');
  });
  it('NE3-032: a New device on an existing circuit, or a New replacement receptacle', () => {
    reminderOn(run([circuit(C, { status: 'existing' }), dev(D, 'receptacle_duplex', at(10, 10), { circuit: C })]), 'NE3-032', D);
    reminderOn(run([dev(D, 'receptacle_duplex', at(10, 10), { code: { replacement: true } })]), 'NE3-032', D);
    none(run([circuit(C), dev(D, 'receptacle_duplex', at(10, 10), { circuit: C })]), 'NE3-032');
  });
  it('NE3-036: a New receptacle on a circuit in EMT or MC cable (a metal box)', () => {
    reminderOn(run([circuit(C, { code: { wiring_method: 'mc_cable' } }), dev(D, 'receptacle_duplex', at(10, 10), { circuit: C })]), 'NE3-036', D);
    reminderOn(run([circuit(C, { code: { wiring_method: 'emt' } }), dev(D, 'receptacle_duplex', at(10, 10), { circuit: C })]), 'NE3-036', D);
    none(run([circuit(C, { code: { wiring_method: 'nm_cable' } }), dev(D, 'receptacle_duplex', at(10, 10), { circuit: C })]), 'NE3-036');
  });
  it('NE3-044: a New device on a masonry wall', () => {
    reminderOn(run([...walledRoom('living', { masonry_wall: true }), dev(D, 'receptacle_duplex', at(30, -0.5))]), 'NE3-044', D);
    none(run([...walledRoom('living', { masonry_wall: false }), dev(D, 'receptacle_duplex', at(30, -0.5))]), 'NE3-044');
    none(run([...walledRoom('living', { masonry_wall: true }), dev(D, 'receptacle_duplex', at(60, 60))]), 'NE3-044');
  });
  it('NE3-045: a New circuit in a raceway with 4 AWG or larger wire', () => {
    reminderOn(run([circuit(C, { wire: '4', breaker: 70, code: { wiring_method: 'pvc_conduit' } })]), 'NE3-045', C);
    reminderOn(run([circuit(C, { wire: '2/0', breaker: 150, code: { wiring_method: 'emt' } })]), 'NE3-045', C);
    none(run([circuit(C, { wire: '6', breaker: 60, code: { wiring_method: 'emt' } })]), 'NE3-045');
    none(run([circuit(C, { wire: '4', breaker: 70, code: { wiring_method: 'nm_cable' } })]), 'NE3-045');
  });
  it('NE3-046 and 054: a New circuit in a raceway serving a device outdoors', () => {
    for (const id of ['NE3-046', 'NE3-054']) {
      // Outside the room (y below the bottom wall): outdoors, so wet.
      reminderOn(run([...walledRoom(), circuit(C, { code: { wiring_method: 'pvc_conduit' } }), dev(D, 'receptacle_duplex', at(30, -40), { circuit: C })]), id, C);
      none(run([...walledRoom(), circuit(C, { code: { wiring_method: 'pvc_conduit' } }), dev(D, 'receptacle_duplex', at(30, 30), { circuit: C })]), id);
      none(run([...walledRoom(), circuit(C, { code: { wiring_method: 'nm_cable' } }), dev(D, 'receptacle_duplex', at(30, -40), { circuit: C })]), id);
    }
  });
  it('NE3-049: a New multiwire circuit', () => {
    reminderOn(run([circuit(C, { code: { shared_neutral: true } })]), 'NE3-049', C);
    reminderOn(run([circuit(C, { code: { shares_neutral_with: 'Kitchen 2' } })]), 'NE3-049', C);
    none(run([circuit(C, { code: { shared_neutral: false } })]), 'NE3-049');
  });
  it('NE3-053: new wiring when the model holds a return or an air handler', () => {
    reminderOn(run([hvac(uid(90), 'return', at(60, 60)), circuit(C)]), 'NE3-053', C);
    reminderOn(run([hvac(uid(90), 'air_handler', at(60, 60)), dev(D, 'switch_single', at(10, 10))]), 'NE3-053', D);
    none(run([hvac(uid(90), 'supply', at(60, 60)), circuit(C)]), 'NE3-053');
    none(run([hvac(uid(90), 'return', at(60, 60)), circuit(C, { status: 'existing' })]), 'NE3-053');
  });
  it('NE3-043 (metal-corrugated roof decking is not drawn) reports not checked', () => {
    expect(NOT_CHECKED_IDS).toContain('NE3-043');
    none(run([...walledRoom(), panel(), circuit(C), dev(D, 'recessed_light', at(60, 60))]), 'NE3-043');
  });
  it('a Reminder never appears with no electrical work in the model', () => {
    const reminders = CATALOG.filter((c) => c.type === 'Reminder').map((c) => c.id);
    const r = run([...walledRoom(), existingPanel(), circuit(C, { status: 'existing' }), dev(D, 'switch_single', at(10, 10), { status: 'existing' })]);
    expect(r.filter((x) => reminders.includes(x.ruleId))).toEqual([]);
  });
  it('every Reminder of the range is covered above or listed as not checked', () => {
    const covered = new Set([
      'NE3-001', 'NE3-004', 'NE3-029', 'NE3-038', 'NE3-030', 'NE3-039', 'NE3-040', 'NE3-042', 'NE3-048', 'NE3-052',
      'NE3-033', 'NE3-037', 'NE3-050', 'NE3-051', 'NE3-009', 'NE3-013', 'NE3-014', 'NE3-006', 'NE3-035', 'NE3-008',
      'NE3-015', 'NE3-017', 'NE3-019', 'NE3-020', 'NE3-021', 'NE3-022', 'NE3-023', 'NE3-025', 'NE3-026', 'NE3-028',
      'NE3-032', 'NE3-036', 'NE3-044', 'NE3-045', 'NE3-046', 'NE3-054', 'NE3-049', 'NE3-053', 'NE3-043',
    ]);
    expect(CATALOG.filter((c) => c.type === 'Reminder').map((c) => c.id).filter((id) => !covered.has(id))).toEqual([]);
    expect(covered.size).toBe(39);
  });
});
