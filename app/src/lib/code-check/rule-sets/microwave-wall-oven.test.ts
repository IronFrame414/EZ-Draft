// EZD-667 (AC-EZD-667-1 to -4; Q-0791; phase-58 EZD-667; vault/build/assumptions/EZD-667.md Settled rows): the
// microwave and wall oven code rules, run through the app's full registry as the Check panel runs them. Expected values
// come from the catalog's check text (vault/spec/code-rules.json): NE2-059 GFCI for microwave ovens and wall-mounted
// ovens in the 2023 NEC (9th Edition) and not the 2020 list (8th); NE4-018 20 A at most for 13.3 A or less, else 150
// percent of rated current with the next standard size up (18.75 A x 1.5 = 28.125 A, next standard size 30 A); NE2-086
// 50 percent of a 20 A circuit is 10 A; NE4-028 an individual branch circuit; R3-122 9th Edition 10 ft (120 in.);
// and the AC fixtures themselves, never from running the code. Model inches, y up; a fixture of width w and depth d
// centered at (cx, cy) with axis (1, 0) covers x cx ± w/2 and y cy ± d/2.
import {
  NOT_DRAWN,
  RULE_NEEDS,
  objectCodeFields,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { F1, uid } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const MW = uid(700);
const WO = uid(701);
const P = uid(200);
const C1 = uid(300);
const C2 = uid(301);

type FixtureOpts = { status?: string; mount?: string | null; connection?: string | null; code?: Values; width?: number; depth?: number };
function fixture(id: string, kind: string, center: Point, o: FixtureOpts = {}): ModelObject {
  const attributes: Values = { kind, width: o.width ?? 30, depth: o.depth ?? 15 };
  if (o.mount !== undefined) attributes.mount = o.mount;
  if (o.connection !== undefined) attributes.connection = o.connection;
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes,
      ...(o.code ? { code: o.code } : {}),
    },
  } as unknown as ModelObject;
}
const microwave = (mount: string | null, o: FixtureOpts = {}) => fixture(MW, 'microwave', { x: 15, y: 7.5 }, { mount, ...o });
// A 30 x 24 in. wall oven at (100, 12): its outline runs x 85 to 115, y 0 to 24.
const wallOven = (o: FixtureOpts = {}) => fixture(WO, 'wall_oven', { x: 100, y: 12 }, { width: 30, depth: 24, ...o });

function panel(): ModelObject {
  return {
    id: P,
    type: 'panel',
    data: {
      geometry: { point: { x: -50, y: -50 } },
      status: 'new',
      level: F1,
      attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
    },
  } as unknown as ModelObject;
}
type CircuitOpts = { breaker?: number; poles?: 1 | 2; protection?: 'gfci' | null; dedicated?: boolean; space?: number };
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  return {
    id,
    type: 'circuit',
    data: {
      status: 'new',
      level: F1,
      attributes: {
        panel: P,
        space: o.space ?? 1,
        poles: o.poles ?? 1,
        name: 'C',
        breaker: o.breaker ?? 20,
        protection: o.protection ?? null,
        dedicated: o.dedicated ?? false,
        load: 0,
      },
    },
  } as unknown as ModelObject;
}
type PointOpts = { serves: string; circuit?: string | null; volts?: 120 | 240; amps?: number | null; at?: Point };
function electricPoint(id: string, o: PointOpts): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: o.at ?? { x: -30, y: -30 } },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'electric',
        volts: o.volts ?? 120,
        amps: o.amps === undefined ? 10 : o.amps,
        servesObjectId: o.serves,
        circuit: o.circuit ?? null,
        protection: null,
      },
    },
  } as unknown as ModelObject;
}
function gasPoint(id: string, serves: string): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: { x: 100, y: -5 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'gas', volts: null, amps: null, servesObjectId: serves },
    },
  } as unknown as ModelObject;
}
function device(id: string, kind: string, point: Point, o: { circuit?: string; status?: string; code?: Values } = {}): ModelObject {
  const attributes: Values = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as unknown as ModelObject;
}
const rec = (id: string, point: Point, o: { circuit?: string; code?: Values } = {}) => device(id, 'receptacle_duplex', point, o);

describe('AC-EZD-667-1 NE2-059: GFCI for a New microwave and wall oven at the 9th Edition only', () => {
  const model = (protection: 'gfci' | null) => [
    panel(),
    circuit(C1, { protection }),
    circuit(C2, { breaker: 30, poles: 2, space: 3, protection }),
    microwave('over_range'),
    wallOven(),
    electricPoint(uid(800), { serves: MW, circuit: C1, volts: 120, amps: 12 }),
    electricPoint(uid(801), { serves: WO, circuit: C2, volts: 240, amps: 18.75 }),
  ];
  it('9th Edition: each warns with no GFCI on its circuit, and passes with it', () => {
    const warned = of(run(model(null)), 'NE2-059');
    expect(warned.map((r) => [r.objectId, r.status]).sort()).toEqual(
      [
        [MW, 'fail'],
        [WO, 'fail'],
      ].sort(),
    );
    expect(of(run(model('gfci')), 'NE2-059')).toEqual([]);
  });
  it('8th Edition: neither warns (the 2020 list is dishwashers and sump pumps)', () => {
    expect(of(run(model(null), FBC8), 'NE2-059')).toEqual([]);
  });
});

describe('AC-EZD-667-2 NE4-018: the breaker of a New wall oven with no marked maximum', () => {
  const oven = (amps: number, breaker: number) => [
    panel(),
    circuit(C1, { breaker, poles: 2 }),
    wallOven(),
    electricPoint(uid(801), { serves: WO, circuit: C1, volts: 240, amps }),
  ];
  it('18.75 A (4,500 W at 240 V): 35 A warns, 30 A passes', () => {
    for (const edition of [FBC9, FBC8]) {
      expect(of(run(oven(18.75, 35), edition), 'NE4-018'), edition).toEqual([
        expect.objectContaining({ objectId: WO, status: 'fail' }),
      ]);
      expect(of(run(oven(18.75, 30), edition), 'NE4-018'), edition).toEqual([]);
    }
  });
  it('13.3 A: 25 A warns, 20 A passes', () => {
    expect(of(run(oven(13.3, 25)), 'NE4-018')).toEqual([expect.objectContaining({ objectId: WO, status: 'fail' })]);
    expect(of(run(oven(13.3, 20)), 'NE4-018')).toEqual([]);
  });
  it('a marked maximum decides when typed', () => {
    const marked = (breaker: number) =>
      oven(18.75, breaker).map((o) => (o.id === WO ? wallOven({ code: { max_breaker: 25 } }) : o));
    expect(of(run(marked(30)), 'NE4-018')).toEqual([expect.objectContaining({ status: 'fail' })]);
    expect(of(run(marked(25)), 'NE4-018')).toEqual([]);
  });
});

describe('AC-EZD-667-3 NE2-086 and NE4-028: the Over the range microwave\'s circuit', () => {
  // A 20 A circuit feeding the microwave's point and a receptacle at (200, 0).
  const shared = (amps: number, mount = 'over_range') => [
    panel(),
    circuit(C1),
    microwave(mount),
    electricPoint(uid(800), { serves: MW, circuit: C1, amps }),
    rec(uid(400), { x: 200, y: 0 }, { circuit: C1 }),
  ];
  it('NE2-086: 12 A on a 20 A circuit that also feeds receptacles warns; 10 A (50 percent) passes', () => {
    expect(of(run(shared(12)), 'NE2-086')).toEqual([expect.objectContaining({ objectId: C1, status: 'fail' })]);
    expect(of(run(shared(10)), 'NE2-086')).toEqual([]);
  });
  it('NE2-086: a New microwave on an existing circuit, point and receptacle puts the circuit in the work', () => {
    const existing = (o: ModelObject) =>
      ({ ...o, data: { ...(o.data as object), status: 'existing' } }) as unknown as ModelObject;
    const model = shared(12).map((o) => (o.id === MW || o.id === P ? o : existing(o)));
    expect(of(run(model), 'NE2-086')).toEqual([expect.objectContaining({ objectId: C1, status: 'fail' })]);
  });
  it('NE2-086: a Countertop microwave is not fastened in place; Built-in and Drawer are', () => {
    expect(of(run(shared(12, 'countertop')), 'NE2-086')).toEqual([]);
    for (const mount of ['built_in', 'drawer'])
      expect(of(run(shared(12, mount)), 'NE2-086'), mount).toEqual([expect.objectContaining({ status: 'fail' })]);
  });

  // The cord-connected microwave plugs into a receptacle in the cabinet above it: a point inside its outline.
  const corded = (other: boolean) => [
    panel(),
    circuit(C1, { dedicated: !other }),
    microwave('over_range', { connection: 'cord' }),
    rec(uid(401), { x: 15, y: 2 }, { circuit: C1 }),
    ...(other ? [rec(uid(402), { x: 200, y: 0 }, { circuit: C1 })] : []),
  ];
  it('NE4-028: a cord-connected microwave whose receptacle shares its circuit warns; alone on a dedicated circuit passes', () => {
    expect(of(run(corded(true)), 'NE4-028')).toEqual([expect.objectContaining({ objectId: MW, status: 'fail' })]);
    expect(of(run(corded(false)), 'NE4-028')).toEqual([]);
  });
  it('NE4-028: a hard-wired microwave has no receptacle rule', () => {
    const hard = corded(true).map((o) => (o.id === MW ? microwave('over_range', { connection: 'hardwired' }) : o));
    expect(of(run(hard), 'NE4-028')).toEqual([]);
  });
});

describe('AC-EZD-667-4 Reminders, G-088 and R3-122 on the new kinds', () => {
  it('M-064 appears for a New Over the range microwave and not for a Countertop one', () => {
    expect(of(run([microwave('over_range')]), 'M-064')).toEqual([expect.objectContaining({ status: 'reminder' })]);
    expect(of(run([microwave('countertop')]), 'M-064')).toEqual([]);
  });
  it('NE4-027 appears for a New wall oven', () => {
    expect(of(run([wallOven()]), 'NE4-027')).toEqual([expect.objectContaining({ objectId: WO, status: 'reminder' })]);
    expect(of(run([wallOven({ status: 'existing' })]), 'NE4-027')).toEqual([]);
  });
  it('G-088 appears for a New wall oven a gas utility point serves, and not for an electric one', () => {
    expect(of(run([wallOven(), gasPoint(uid(810), WO)]), 'G-088')).toEqual([
      expect.objectContaining({ objectId: WO, status: 'cannot_check' }),
    ]);
    expect(of(run([wallOven({ code: { household_listed: true } }), gasPoint(uid(810), WO)]), 'G-088')).toEqual([]);
    expect(of(run([wallOven({ code: { household_listed: false } }), gasPoint(uid(810), WO)]), 'G-088')).toEqual([
      expect.objectContaining({ status: 'fail' }),
    ]);
    expect(of(run([wallOven()]), 'G-088')).toEqual([]);
  });
  it('R3-122 at the 9th Edition: an alarm 119 15/16 in. from a New wall oven warns, 120 in. passes', () => {
    // The oven's outline runs x 85 to 115 at y 12; an alarm at (85 - d, 12) is d in. away.
    const alarm = (d: number) => device(uid(500), 'smoke_detector', { x: 85 - d, y: 12 });
    expect(of(run([wallOven(), alarm(119 + 15 / 16)]), 'R3-122')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measured: 119.94, required: 120 } }),
    ]);
    expect(of(run([wallOven(), alarm(120)]), 'R3-122')).toEqual([]);
  });
  it('a microwave is not a cooking appliance for R3-122 (Settled "R3-122 cooking appliances")', () => {
    expect(of(run([microwave('over_range'), device(uid(500), 'smoke_detector', { x: 15, y: 60 })]), 'R3-122')).toEqual([]);
  });

  const IDS = [
    'NE2-059', 'NE4-018', 'NE2-086', 'NE4-028', 'M-064', 'NE4-027', 'G-088', 'R3-122',
    'NE4-037', 'NE2-091', 'NE3-034', 'NE3-112', 'NE3-156', 'NE4-039', 'M-101',
  ];
  it('none of these rules is in the Not checked line of a project with both kinds, nor not drawn in the needs map', () => {
    for (const edition of [FBC9, FBC8]) {
      const listed = new Set(notCheckedRuleIds(edition));
      expect(IDS.filter((id) => listed.has(id)), edition).toEqual([]);
    }
    expect(IDS.filter((id) => (RULE_NEEDS as Record<string, unknown>)[id] === NOT_DRAWN)).toEqual([]);
    const both = run([microwave('over_range'), wallOven(), gasPoint(uid(810), WO)]);
    for (const id of ['M-064', 'NE4-027', 'G-088']) expect(of(both, id), id).toHaveLength(1);
  });
});

describe('EZD-667 the rules the phase table widens to the new kinds', () => {
  it('NE4-037: a New wall oven not set Cord and plug, or a Hard-wired microwave, asks its disconnect method', () => {
    expect(of(run([wallOven()]), 'NE4-037')).toEqual([expect.objectContaining({ objectId: WO, status: 'cannot_check' })]);
    expect(of(run([wallOven({ connection: 'cord' })]), 'NE4-037')).toEqual([]);
    expect(of(run([microwave('over_range', { connection: 'hardwired' })]), 'NE4-037')).toEqual([
      expect.objectContaining({ objectId: MW, status: 'cannot_check' }),
    ]);
    expect(of(run([microwave('over_range', { connection: 'cord' })]), 'NE4-037')).toEqual([]);
    expect(of(run([wallOven({ code: { disconnect_method: 'local_switch' } })]), 'NE4-037')).toEqual([]);
  });
  it('M-101: a New wall oven is listed for household use', () => {
    expect(of(run([wallOven()]), 'M-101')).toEqual([expect.objectContaining({ objectId: WO, status: 'cannot_check' })]);
    expect(of(run([wallOven({ code: { household_listed: true } })]), 'M-101')).toEqual([]);
  });
  it('NE3-112 appears for a New microwave', () => {
    expect(of(run([microwave('countertop')]), 'NE3-112')).toEqual([expect.objectContaining({ status: 'reminder' })]);
  });
  it('NE2-091: a New cord microwave with no receptacle within 6 ft warns; one 72 in. away passes; a hard-wired one is not asked', () => {
    // The microwave's outline runs x 0 to 30, y 0 to 15.
    expect(of(run([microwave('countertop')]), 'NE2-091')).toEqual([expect.objectContaining({ objectId: MW, status: 'fail' })]);
    expect(of(run([microwave('countertop'), rec(uid(400), { x: 102, y: 0 })]), 'NE2-091')).toEqual([]);
    expect(of(run([microwave('built_in', { connection: 'hardwired' })]), 'NE2-091')).toEqual([]);
  });
  it('NE4-039: a New receptacle behind a cord microwave asks whether it is accessible', () => {
    expect(of(run([microwave('countertop'), rec(uid(400), { x: 15, y: 2 })]), 'NE4-039')).toEqual([
      expect.objectContaining({ objectId: uid(400), status: 'cannot_check' }),
    ]);
  });

  // A run off every wall from (0, 0) along +x, its front +y, with one wall cabinet W30 (x 0 to 30, 12 deep) hanging
  // 54 in. up over the microwave (x 0 to 30, y 0 to 15). A receptacle at (15, -1) is on the wall behind the box.
  const cabinetBox = (n: number, boxType: string, width: number, depth: number, height: number) =>
    ({
      id: uid(n),
      type: 'cabinet_box',
      data: {
        status: 'new',
        level: F1,
        attributes: {
          code: 'X', boxType, width, depth, height, faceLayout: 'door_1', hingeSide: 'left', finishedEnds: 'none',
          catalogItemId: null, finish: null,
        },
      },
    }) as unknown as ModelObject;
  const cabinets = (): ModelObject[] => [
    {
      id: uid(60),
      type: 'cabinet_run',
      data: {
        geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
        level: F1,
        attributes: { name: 'Run', base: [uid(61)], upper: [uid(62)] },
      },
    } as unknown as ModelObject,
    cabinetBox(61, 'base', 30, 24, 34.5),
    cabinetBox(62, 'wall', 30, 12, 30),
  ];
  it('NE3-156: a receptacle in the wall cabinet over an Over the range or Built-in microwave is in a dedicated space', () => {
    const notTr = rec(uid(403), { x: 15, y: -1 }, { code: { tamper_resistant: false } });
    for (const mount of ['over_range', 'built_in'])
      expect(of(run([...cabinets(), microwave(mount), notTr]), 'NE3-156'), mount).toEqual([]);
    // A Countertop microwave is easily moved; with no cabinet the receptacle is not in one.
    expect(of(run([...cabinets(), microwave('countertop'), notTr]), 'NE3-156')).toEqual([
      expect.objectContaining({ objectId: uid(403), status: 'fail' }),
    ]);
    expect(of(run([microwave('over_range'), notTr]), 'NE3-156')).toEqual([
      expect.objectContaining({ objectId: uid(403), status: 'fail' }),
    ]);
  });

  it('NE3-034: a New wall oven is a range, cooktop, oven or dryer outlet; with no electric point it is told so', () => {
    expect(of(run([wallOven()]), 'NE3-034')).toEqual([expect.objectContaining({ objectId: WO, status: 'cannot_check' })]);
  });
});

describe('EZD-667 the Code section of a microwave and wall oven (EZD-620 needs map)', () => {
  const keys = (o: ModelObject) => objectCodeFields(o).map((f) => f.key).sort();
  it('a wall oven shows household listing (M-101, G-088), nameplate and max breaker (NE4-018), disconnect method (NE4-037)', () => {
    expect(keys(wallOven())).toEqual(
      ['disconnect_method', 'household_listed', 'max_breaker', 'nameplate_amps', 'nameplate_volts', 'nameplate_watts'],
    );
  });
  it('a microwave shows only nameplate amperes (NE2-086) and disconnect method (NE4-037)', () => {
    expect(keys(microwave('over_range'))).toEqual(['disconnect_method', 'nameplate_amps']);
  });
});

