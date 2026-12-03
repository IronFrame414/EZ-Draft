// EZD-636 Code rules: NEC Art. 240-410 (3 of 4), AC-EZD-636-1..4. Expected values come from the catalog's check text
// (vault/spec/code-rules.json NE3-108 to NE3-153: 6 ft 7 in. switch height, 80% motor load, 3 ft tub zone, the 66 in.
// tamper-resistant exception of 406.12, the 1965-1973 aluminum hint), the 6 ft GFCI reach of NE2-052/054 and the
// Settled rows of vault/build/assumptions/EZD-636.md and EZD-630.md, never from running the code. Distances are worked
// by hand: rooms are rectangles drawn to the inside finished face (Q-0559); a fixture of width w and depth d centered
// at (cx, cy) with axis (1, 0) covers x cx ± w/2 and y cy ± d/2.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { uid, F1 } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../../engine';
import {
  NEC_240_410_3_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets240410Part3,
  necRules240410Part3,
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
).filter((r) => /^NE3-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 108 && Number(r.id.slice(4)) <= 153);

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC8, FBC9];
const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Builders.

type Status = 'new' | 'existing' | 'demo';
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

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

type DevOpts = {
  status?: Status;
  circuit?: string;
  protection?: 'gfci' | 'afci' | 'dual';
  height?: number;
  zone?: string;
  code?: Record<string, unknown>;
};
function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.protection) attributes.protection = o.protection;
  if (o.height !== undefined) attributes.height = o.height;
  if (o.zone) attributes.zone = o.zone;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

type CircuitOpts = {
  status?: Status;
  breaker?: number;
  dedicated?: boolean;
  protection?: 'gfci' | 'afci' | 'dual' | null;
  material?: 'copper' | 'aluminum';
  code?: Record<string, unknown>;
};
function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: uid(999),
    space: 1,
    poles: 1,
    name: 'C',
    breaker: o.breaker ?? 20,
    protection: o.protection ?? null,
    dedicated: o.dedicated ?? false,
    load: 0,
  };
  if (o.material) attributes.material = o.material;
  return {
    id,
    type: 'circuit',
    data: { status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

function zone(id: string, roomId: string, boundary: Point[]): ModelObject {
  return {
    id,
    type: 'switch_zone',
    data: { geometry: { roomId, boundary }, status: 'new', level: F1, attributes: { dimmer: false } },
  } as ModelObject;
}

function fixture(
  id: string,
  kind: string,
  center: Point,
  width: number,
  depth: number,
  o: { status?: Status; code?: Record<string, unknown> } = {},
): ModelObject {
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width, depth },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}

function top(id: string, outline: Point[]): ModelObject {
  return { id, type: 'countertop_piece', data: { geometry: { outline }, status: 'new', level: F1, attributes: {} } } as ModelObject;
}

const registry = createRuleRegistry(necRuleSets240410Part3(EDITIONS));
const run = (objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] =>
  runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], ruleId: string) => results.filter((r) => r.ruleId === ruleId);
const one = (results: CheckResult[], ruleId: string) => {
  const list = of(results, ruleId);
  expect(list, ruleId).toHaveLength(1);
  return list[0]!;
};
const none = (results: CheckResult[], ruleId: string) => expect(of(results, ruleId), ruleId).toEqual([]);

const R = uid(1);
const R2 = uid(2);
const S = uid(10);
const S2 = uid(11);
const L = uid(12);
const Z = uid(13);
const X = uid(20);
const X2 = uid(21);
const C = uid(30);
const C2 = uid(31);
const T = uid(40);
const T2 = uid(41);
const K = uid(50);

// A 10 ft x 8 ft room.
const ROOM_BOX = rect(0, 0, 120, 96);
const bedroom = (code?: Record<string, unknown>) => room(R, ROOM_BOX, 'bedroom', code);
// A bathroom by NE2-006: a lavatory and a toilet.
const bath = () => [
  room(R, ROOM_BOX, 'bath'),
  fixture(uid(60), 'lavatory', { x: 100, y: 80 }, 20, 18, { status: 'existing' }),
  fixture(uid(61), 'toilet', { x: 20, y: 80 }, 18, 28, { status: 'existing' }),
];
// A switch whose zone in room R holds a light (or fan) at the room's middle.
const legged = (roomType: string, legKind = 'recessed_light', sw: DevOpts & { kind?: string } = {}) => [
  room(R, ROOM_BOX, roomType),
  zone(Z, R, rect(30, 30, 90, 66)),
  dev(L, legKind, { x: 60, y: 48 }),
  dev(S, sw.kind ?? 'switch_single', { x: 0, y: 40 }, { ...sw, zone: Z }),
];

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-636 AC-EZD-636-4: every catalog id NE3-108 to NE3-153 has a registered rule', () => {
  it('reads 46 ids from the catalog: 12 Automatic, 8 Needs data, 26 Reminder', () => {
    expect(CATALOG).toHaveLength(46);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([12, 8, 26]);
  });

  it('registers each id once per edition, with its type, trigger, code, sections and link from the catalog', () => {
    const reg = createRuleRegistry(necRuleSets240410Part3(EDITIONS));
    for (const edition of EDITIONS) {
      const ids = reg.ruleIds(edition);
      const expected = CATALOG.map((r) => r.id).filter((id) => edition === FBC9 || !NINTH_EDITION_ONLY.has(id));
      expect(ids, edition).toEqual(expected);
    }
    for (const c of CATALOG) {
      const r = NEC_240_410_3_RULES.find((x) => x.id === c.id);
      expect(r, c.id).toBeDefined();
      expect(r!.code).toBe('NEC');
      expect(r!.type, c.id).toBe(TYPE[c.type]);
      expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(r!.url, c.id).toBe(c.url === '' ? null : c.url);
    }
  });

  it('NE3-128 and NE3-147 (new in 2023) are registered for the 9th Edition only', () => {
    expect([...NINTH_EDITION_ONLY].sort()).toEqual(['NE3-128', 'NE3-147']);
    const eighth = necRules240410Part3(FBC8).map((r) => r.id);
    expect(eighth).not.toContain('NE3-128');
    expect(eighth).not.toContain('NE3-147');
    expect(necRules240410Part3(FBC9).map((r) => r.id)).toContain('NE3-147');
  });

  it('a missing id would fail: the registry is compared with the catalog list, not with itself', () => {
    const short = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules: NEC_240_410_3_RULES.filter((r) => r.id !== 'NE3-130') }]);
    expect(CATALOG.map((r) => r.id).filter((id) => !short.ruleIds(FBC9).includes(id))).toEqual(['NE3-130']);
  });
});

describe('EZD-636 AC-EZD-636-1: Automatic and Needs data rules, a failing and a passing fixture each', () => {
  it('NE3-116: a New switch with a leg to a light in a Bath gives the neutral note; in a Garage, or with no leg, none', () => {
    const r = one(run(legged('bath')), 'NE3-116');
    expect(r).toMatchObject({ objectId: S, status: 'fail', values: { note: 'neutral_required' } });
    for (const t of ['hallway', 'kitchen', 'living', 'bedroom']) one(run(legged(t)), 'NE3-116');
    none(run(legged('garage')), 'NE3-116');
    none(run([room(R, ROOM_BOX, 'bath'), dev(S, 'switch_single', { x: 0, y: 40 })]), 'NE3-116');
    // A zone with no light in it: the leg reaches nothing.
    none(run([room(R, ROOM_BOX, 'bath'), zone(Z, R, rect(30, 30, 90, 66)), dev(S, 'switch_single', { x: 0, y: 40 }, { zone: Z })]), 'NE3-116');
  });

  it('NE3-118: an outdoor switch is wet and warns; one typed dry passes; one in a tub room with no Location names it', () => {
    const outdoor = run([room(R, ROOM_BOX, 'living'), dev(S, 'switch_single', { x: 200, y: 40 })]);
    expect(one(outdoor, 'NE3-118')).toMatchObject({ status: 'fail', values: { location: 'wet' } });
    const tubRoom = [room(R, ROOM_BOX, 'bath'), fixture(T, 'tub', { x: 30, y: 15 }, 60, 30)];
    none(run([...tubRoom, dev(S, 'switch_single', { x: 120, y: 60 }, { code: { location_class: 'dry' } })]), 'NE3-118');
    expect(one(run([...tubRoom, dev(S, 'switch_single', { x: 120, y: 60 })]), 'NE3-118')).toMatchObject({
      status: 'cannot_check',
      need: 'Location',
    });
    // A switch in a dry living room with nothing typed is not asked about.
    none(run([room(R, ROOM_BOX, 'living'), dev(S, 'switch_single', { x: 0, y: 40 })]), 'NE3-118');
  });

  it('NE3-119: a switch inside a tub outline warns; one outside it passes', () => {
    const tub = fixture(T, 'tub', { x: 30, y: 15 }, 60, 30);
    expect(one(run([room(R, ROOM_BOX, 'bath'), tub, dev(S, 'switch_single', { x: 30, y: 15 })]), 'NE3-119').status).toBe('fail');
    // An Existing switch inside a New tub's outline warns too.
    expect(one(run([room(R, ROOM_BOX, 'bath'), tub, dev(S, 'switch_single', { x: 30, y: 15 }, { status: 'existing' })]), 'NE3-119').severity).toBe('warning');
    none(run([room(R, ROOM_BOX, 'bath'), tub, dev(S, 'switch_single', { x: 30, y: 60 })]), 'NE3-119');
  });

  it('NE3-121: a switch at 79 in. passes and at 79 1/16 in. warns', () => {
    none(run([bedroom(), dev(S, 'switch_single', { x: 0, y: 40 }, { height: 79 })]), 'NE3-121');
    expect(one(run([bedroom(), dev(S, 'switch_single', { x: 0, y: 40 }, { height: 79.0625 })]), 'NE3-121')).toMatchObject({
      status: 'fail',
      values: { measured: 79.0625, max: 79 },
    });
  });

  it('NE3-127: a fan is a motor load at most 80% of the rating; a light load up to the rating; values not set are named', () => {
    const rated = (kind: string, load: number) =>
      run(legged('bedroom', kind, { code: { switched_load_amps: load, switch_rating: 15 } }));
    none(rated('ceiling_fan', 12), 'NE3-127');
    expect(one(rated('ceiling_fan', 12.5), 'NE3-127').status).toBe('fail');
    none(rated('recessed_light', 15), 'NE3-127');
    expect(one(rated('recessed_light', 16), 'NE3-127').status).toBe('fail');
    expect(one(run(legged('bedroom')), 'NE3-127')).toMatchObject({ status: 'cannot_check', need: 'Switched load' });
    expect(one(run(legged('bedroom', 'recessed_light', { code: { switched_load_amps: 5 } })), 'NE3-127')).toMatchObject({
      need: 'Switch rating',
    });
  });

  it('NE3-129: a dimmer on a fan must be listed for fans; its type not set is named', () => {
    const dim = (t?: string) =>
      run(legged('bedroom', 'ceiling_fan', { kind: 'switch_dimmer', ...(t ? { code: { dimmer_type: t } } : {}) }));
    expect(one(dim('led'), 'NE3-129').status).toBe('fail');
    none(dim('fan'), 'NE3-129');
    expect(one(dim(), 'NE3-129')).toMatchObject({ status: 'cannot_check', need: 'Dimmer type' });
  });

  it('NE3-132: a single receptacle on a dedicated 20 A circuit must be a 20 A device', () => {
    const rec = (code: Record<string, unknown>) =>
      run([bedroom(), circuit(C, { breaker: 20, dedicated: true }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, code })]);
    expect(one(rec({ receptacle_config: 'single', receptacle_amps: 'a15' }), 'NE3-132')).toMatchObject({
      status: 'fail',
      values: { receptacle: 15, breaker: 20 },
    });
    none(rec({ receptacle_config: 'single', receptacle_amps: 'a20' }), 'NE3-132');
    expect(one(rec({}), 'NE3-132')).toMatchObject({ status: 'cannot_check', need: 'Single or duplex' });
    expect(one(rec({ receptacle_config: 'single' }), 'NE3-132')).toMatchObject({ need: 'Receptacle rating' });
    // A duplex on a 20 A multi-outlet circuit: rating not set passes; a typed 30 A fails.
    const multi = (code: Record<string, unknown>) =>
      run([bedroom(), circuit(C, { breaker: 20 }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, code })]);
    none(multi({}), 'NE3-132');
    expect(one(multi({ receptacle_amps: 'a30' }), 'NE3-132').status).toBe('fail');
  });

  it('NE3-133: on existing wiring, aluminum warns, copper passes; unset material in a 1965-1973 house is named', () => {
    const rec = (material: 'copper' | 'aluminum' | undefined) =>
      [bedroom(), circuit(C, { status: 'existing', ...(material ? { material } : {}) }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C })];
    expect(one(run(rec('aluminum')), 'NE3-133').status).toBe('fail');
    none(run(rec('copper')), 'NE3-133');
    expect(one(run(rec(undefined), FBC9, { year_built: 1970 }), 'NE3-133')).toMatchObject({ need: 'Wire material' });
    none(run(rec(undefined), FBC9, { year_built: 1985 }), 'NE3-133');
    expect(one(run(rec(undefined)), 'NE3-133')).toMatchObject({ status: 'cannot_check', need: 'Year built' });
  });

  it('NE3-137: a replacement on a circuit with no ground passes only GFCI protected; Equipment ground not set is named', () => {
    const rec = (ground: boolean | undefined, protection?: 'gfci') => [
      bedroom(),
      circuit(C, { status: 'existing', protection: 'afci', ...(ground === undefined ? {} : { code: { equipment_ground: ground } }) }),
      dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, code: { replacement: true }, ...(protection ? { protection } : {}) }),
    ];
    expect(one(run(rec(false)), 'NE3-137').status).toBe('fail');
    none(run(rec(false, 'gfci')), 'NE3-137');
    none(run(rec(true)), 'NE3-137');
    expect(one(run(rec(undefined)), 'NE3-137')).toMatchObject({ status: 'cannot_check', need: 'Equipment ground' });
  });

  it('NE3-138: a replacement in a bathroom needs GFCI; a kitchen receptacle 8 ft from the sink needs it at the 9th only', () => {
    const inBath = (protection?: 'gfci') => [
      ...bath(),
      dev(X, 'receptacle_duplex', { x: 60, y: 48 }, { code: { replacement: true }, ...(protection ? { protection } : {}) }),
    ];
    expect(one(run(inBath()), 'NE3-138').status).toBe('fail');
    none(run(inBath('gfci')), 'NE3-138');
    // Kitchen 20 ft x 10 ft; sink x 15..45, y 89..111; receptacle at (200, 60) is 155 in. from it, no countertop.
    const kitchen = [
      room(K, rect(0, 0, 240, 120), 'kitchen'),
      fixture(uid(62), 'sink', { x: 30, y: 100 }, 30, 22, { status: 'existing' }),
      dev(X, 'receptacle_duplex', { x: 200, y: 60 }, { code: { replacement: true } }),
    ];
    expect(one(run(kitchen, FBC9), 'NE3-138').status).toBe('fail');
    none(run(kitchen, FBC8), 'NE3-138');
    // Within 6 ft of the sink: 72 in. from its edge (x 45 + 72 = 117) is GFCI at the 8th too; 73 in. is not.
    const nearSink = (x: number) => [kitchen[0]!, kitchen[1]!, dev(X, 'receptacle_duplex', { x, y: 100 }, { code: { replacement: true } })];
    expect(one(run(nearSink(117), FBC8), 'NE3-138').status).toBe('fail');
    none(run(nearSink(118), FBC8), 'NE3-138');
  });

  it('NE3-139: a replacement in a bedroom on a 15 A circuit needs AFCI; 10 A circuits at the 9th only; Other names the room type', () => {
    const rec = (breaker: number, protection: 'afci' | null = null, roomType = 'bedroom') => [
      room(R, ROOM_BOX, roomType),
      circuit(C, { status: 'existing', breaker, protection }),
      dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, code: { replacement: true } }),
    ];
    expect(one(run(rec(15)), 'NE3-139').status).toBe('fail');
    none(run(rec(15, 'afci')), 'NE3-139');
    expect(one(run(rec(10), FBC9), 'NE3-139').status).toBe('fail');
    none(run(rec(10), FBC8), 'NE3-139');
    none(run(rec(15, null, 'garage')), 'NE3-139');
    expect(one(run(rec(15, null, 'other')), 'NE3-139')).toMatchObject({ status: 'cannot_check', need: 'Room type' });
  });

  it('NE3-140: a replacement marked not tamper-resistant warns; not set reads as yes; over 66 in. and a non-grounding replacement pass', () => {
    const rec = (code: Record<string, unknown>, o: DevOpts = {}, c: CircuitOpts = {}) =>
      run([bedroom(), circuit(C, { status: 'existing', protection: 'afci', ...c }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, ...o, code: { replacement: true, ...code } })]);
    expect(one(rec({ tamper_resistant: false }), 'NE3-140')).toMatchObject({ status: 'fail', values: { measure: 'tamper_resistant' } });
    none(rec({}), 'NE3-140');
    none(rec({ tamper_resistant: false }, { height: 67 }), 'NE3-140');
    expect(one(rec({ tamper_resistant: false }, { height: 66 }), 'NE3-140').status).toBe('fail');
    none(rec({ tamper_resistant: false }, {}, { code: { equipment_ground: false } }), 'NE3-140');
    // The CO/ALR exception on aluminum is new in 2023.
    const al = (edition: string) =>
      run([bedroom(), circuit(C, { status: 'existing', protection: 'afci', material: 'aluminum' }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, code: { replacement: true, tamper_resistant: false } })], edition);
    none(al(FBC9), 'NE3-140');
    expect(one(al(FBC8), 'NE3-140').status).toBe('fail');
  });

  it('NE3-141: a replacement outdoors marked not weather-resistant warns, and lists once (not NE3-151 too)', () => {
    const outdoor = (code: Record<string, unknown>) =>
      run([bedroom(), dev(X, 'receptacle_duplex', { x: 200, y: 40 }, { protection: 'gfci', code: { replacement: true, ...code } })]);
    expect(one(outdoor({ weather_resistant: false }), 'NE3-141').status).toBe('fail');
    none(outdoor({}), 'NE3-141');
    const damp = run([
      bedroom({ location_class: 'damp' }),
      dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { protection: 'dual', code: { replacement: true, weather_resistant: false } }),
    ]);
    one(damp, 'NE3-141');
    none(damp, 'NE3-151');
  });

  it('NE3-144: a receptacle inside a countertop asks for the listed pop-up assembly; on the counter\'s edge it is not asked', () => {
    const counter = top(T2, rect(0, 0, 96, 25));
    const rec = (p: Point, code?: Record<string, unknown>) =>
      run([room(K, rect(0, 0, 240, 120), 'kitchen'), counter, dev(X, 'receptacle_duplex', p, { protection: 'gfci', ...(code ? { code } : {}) })]);
    expect(one(rec({ x: 48, y: 12 }), 'NE3-144')).toMatchObject({ status: 'cannot_check', need: 'Listed countertop pop-up assembly' });
    expect(one(rec({ x: 48, y: 12 }, { listed_popup: false }), 'NE3-144').status).toBe('fail');
    none(rec({ x: 48, y: 12 }, { listed_popup: true }), 'NE3-144');
    none(rec({ x: 48, y: 0 }), 'NE3-144');
    // An island top 76 1/2 x 37 1/2 (board S04b): a receptacle under its seating overhang is still inside the outline,
    // so it is asked about (Settled row 4); Surface typed None opts it out.
    const island = top(T2, rect(100, 50, 176.5, 87.5));
    const at = (p: Point, code?: Record<string, unknown>) =>
      run([room(K, rect(0, 0, 240, 120), 'kitchen'), island, dev(X, 'receptacle_duplex', p, { protection: 'gfci', ...(code ? { code } : {}) })]);
    expect(one(at({ x: 138, y: 76 }), 'NE3-144')).toMatchObject({ status: 'cannot_check', need: 'Listed countertop pop-up assembly' });
    expect(one(at({ x: 138, y: 76 }), 'NE3-146').status).toBe('fail');
    none(at({ x: 138, y: 76 }, { surface_type: 'none' }), 'NE3-144');
    none(at({ x: 138, y: 76 }, { surface_type: 'none' }), 'NE3-146');
  });

  it('NE3-145: a receptacle typed on a work surface asks for the listed work-surface assembly', () => {
    const rec = (code: Record<string, unknown>) => run([bedroom(), dev(X, 'receptacle_duplex', { x: 60, y: 40 }, { code: { surface_type: 'work_surface', ...code } })]);
    expect(one(rec({}), 'NE3-145')).toMatchObject({ status: 'cannot_check', need: 'Listed work-surface assembly' });
    expect(one(rec({ listed_work_surface: false }), 'NE3-145').status).toBe('fail');
    none(rec({ listed_work_surface: true }), 'NE3-145');
  });

  it('NE3-146: a receptacle inside a countertop passes only with the listed pop-up assembly yes', () => {
    const rec = (code?: Record<string, unknown>) =>
      run([room(K, rect(0, 0, 240, 120), 'kitchen'), top(T2, rect(0, 0, 96, 25)), dev(X, 'receptacle_duplex', { x: 48, y: 12 }, { protection: 'gfci', ...(code ? { code } : {}) })]);
    expect(one(rec(), 'NE3-146').status).toBe('fail');
    expect(one(rec({ listed_popup: false }), 'NE3-146').status).toBe('fail');
    none(rec({ listed_popup: true }), 'NE3-146');
  });

  it('NE3-151: a New receptacle in a damp room marked not weather-resistant warns; not set reads as yes', () => {
    const rec = (code?: Record<string, unknown>) =>
      run([bedroom({ location_class: 'damp' }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { protection: 'dual', ...(code ? { code } : {}) })]);
    expect(one(rec({ weather_resistant: false }), 'NE3-151').status).toBe('fail');
    none(rec(), 'NE3-151');
  });

  it('NE3-152: a New outdoor receptacle without an in-use cover, or not weather-resistant, warns', () => {
    const rec = (code?: Record<string, unknown>) =>
      run([bedroom(), dev(X, 'receptacle_duplex', { x: 200, y: 40 }, { protection: 'gfci', ...(code ? { code } : {}) })]);
    expect(one(rec({ in_use_cover: false }), 'NE3-152')).toMatchObject({ values: { measure: 'in_use_cover' } });
    expect(one(rec({ weather_resistant: false }), 'NE3-152')).toMatchObject({ values: { measure: 'weather_resistant' } });
    none(rec(), 'NE3-152');
  });

  it('NE3-153: a receptacle 36 in. from the tub is in the zone; 37 in. is not; a small bath\'s far wall passes', () => {
    // Tub x 0..60, y 0..30 in a 10 ft x 8 ft bath.
    const tub = fixture(T, 'tub', { x: 30, y: 15 }, 60, 30);
    const rec = (p: Point) => run([room(R, ROOM_BOX, 'bath'), tub, dev(X, 'receptacle_duplex', p, { protection: 'gfci' })]);
    expect(one(rec({ x: 96, y: 15 }), 'NE3-153')).toMatchObject({ status: 'fail', values: { distance: 36, zone: 36 } });
    none(rec({ x: 97, y: 15 }), 'NE3-153');
    // A 5 ft x 5 ft 6 in. bath with the tub across its back: every wall point is within 36 in. of the tub, the far wall
    // (y 66) exactly 36 in.
    const small = (p: Point) => run([room(R, rect(0, 0, 60, 66), 'bath'), tub, dev(X, 'receptacle_duplex', p, { protection: 'gfci' })]);
    none(small({ x: 30, y: 66 }), 'NE3-153');
    expect(one(small({ x: 0, y: 50 }), 'NE3-153').status).toBe('fail');
    // A receptacle in the next room, behind the tub's wall, is not in the bath's zone.
    const next = run([room(R, ROOM_BOX, 'bath'), room(R2, rect(0, -96, 120, -5), 'bedroom'), tub, dev(X, 'receptacle_duplex', { x: 30, y: -6 })]);
    none(next, 'NE3-153');
    // An Existing receptacle 30 in. from a New tub, in the altered bath: a warning.
    const existing = run([room(R, ROOM_BOX, 'bath'), tub, dev(X, 'receptacle_duplex', { x: 90, y: 15 }, { status: 'existing' })]);
    expect(one(existing, 'NE3-153')).toMatchObject({ status: 'fail', severity: 'warning', values: { distance: 30 } });
  });

  it('NE3-148 (built-in seating is not drawn) reports not checked: registered, never run', () => {
    expect(NOT_CHECKED_IDS).toContain('NE3-148');
    none(run([bedroom(), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { code: { listed_bench_assembly: false } })]), 'NE3-148');
  });
});

describe('EZD-636 AC-EZD-636-2: a Needs data rule with its value missing returns cannot-check and names the value', () => {
  // One fixture per Needs data rule that runs (NE3-148 is not checked: built-in seating is not drawn).
  const CASES: ReadonlyArray<[id: string, objects: ModelObject[], project: Record<string, unknown>, need: string]> = [
    ['NE3-118', [room(R, ROOM_BOX, 'bath'), fixture(T, 'tub', { x: 30, y: 15 }, 60, 30), dev(S, 'switch_single', { x: 120, y: 60 })], {}, 'Location'],
    ['NE3-127', legged('bedroom'), {}, 'Switched load'],
    ['NE3-129', legged('bedroom', 'ceiling_fan', { kind: 'switch_dimmer' }), {}, 'Dimmer type'],
    ['NE3-133', [bedroom(), circuit(C, { status: 'existing' }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C })], {}, 'Year built'],
    ['NE3-137', [bedroom(), circuit(C, { status: 'existing', protection: 'afci' }), dev(X, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C, code: { replacement: true } })], {}, 'Equipment ground'],
    ['NE3-144', [room(K, rect(0, 0, 240, 120), 'kitchen'), top(T2, rect(0, 0, 96, 25)), dev(X, 'receptacle_duplex', { x: 48, y: 12 }, { protection: 'gfci' })], {}, 'Listed countertop pop-up assembly'],
    ['NE3-145', [bedroom(), dev(X, 'receptacle_duplex', { x: 60, y: 40 }, { code: { surface_type: 'work_surface' } })], {}, 'Listed work-surface assembly'],
  ];

  it.each(CASES)('%s', (id, objects, project, need) => {
    expect(one(run(objects, FBC9, project), id)).toMatchObject({ status: 'cannot_check', need });
  });

  it('covers every Needs data rule in the range except those not checked', () => {
    const needsData = CATALOG.filter((r) => r.type === 'Needs data').map((r) => r.id);
    expect(needsData.filter((id) => !CASES.some((c) => c[0] === id))).toEqual(
      NOT_CHECKED_IDS.filter((id) => needsData.includes(id)),
    );
  });
});

describe('EZD-636 AC-EZD-636-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const sw = (kind = 'switch_single', o: DevOpts = {}) => dev(S, kind, { x: 0, y: 40 }, o);
  const rec = (o: DevOpts = {}) => dev(X, 'receptacle_duplex', { x: 60, y: 0 }, o);
  const CASES: ReadonlyArray<[id: string, on: ModelObject[], off: ModelObject[], edition?: string]> = [
    ['NE3-108', [circuit(C, { code: { wiring_method: 'emt' } })], [circuit(C, { code: { wiring_method: 'nm_cable' } })]],
    ['NE3-110', [circuit(C, { code: { wiring_method: 'pvc_conduit' } })], [circuit(C, { code: { wiring_method: 'emt' } })]],
    ['NE3-111', [fixture(T, 'disposal', { x: 30, y: 10 }, 12, 12, { code: { cord_connected: true } })], [fixture(T, 'disposal', { x: 30, y: 10 }, 12, 12, { code: { cord_connected: false } })]],
    ['NE3-112', [fixture(T, 'refrigerator', { x: 30, y: 15 }, 36, 30)], [fixture(T, 'refrigerator', { x: 30, y: 15 }, 36, 30, { status: 'existing' })]],
    ['NE3-113', [fixture(T, 'dishwasher', { x: 30, y: 12 }, 24, 24, { code: { cord_connected: true } })], [fixture(T, 'dishwasher', { x: 30, y: 12 }, 24, 24)]],
    ['NE3-114', [sw('switch_3way')], [sw('switch_single')]],
    ...(['NE3-115', 'NE3-117', 'NE3-120', 'NE3-123', 'NE3-124', 'NE3-125', 'NE3-128'] as const).map(
      (id) => [id, [sw()], [rec()]] as [string, ModelObject[], ModelObject[]],
    ),
    ['NE3-126', [circuit(C, { code: { wiring_method: 'mc_cable' } }), sw('switch_single', { circuit: C })], [circuit(C, { code: { wiring_method: 'nm_cable' } }), sw('switch_single', { circuit: C })]],
    ['NE3-131', [sw('switch_dimmer')], [sw('switch_single')]],
    ...(['NE3-135', 'NE3-143', 'NE3-150'] as const).map((id) => [id, [rec()], [sw()]] as [string, ModelObject[], ModelObject[]]),
    ['NE3-136', [rec({ code: { replacement: true } })], [rec()]],
    ['NE3-147', [fixture(T, 'dishwasher', { x: 30, y: 12 }, 24, 24)], [fixture(T, 'dishwasher', { x: 30, y: 12 }, 24, 24, { status: 'existing' })]],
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

  it('a once-per-project reminder appears once, on the first New switch', () => {
    const r = run([bedroom(), sw(), dev(S2, 'switch_single', { x: 0, y: 60 })]);
    expect(of(r, 'NE3-115').map((x) => x.objectId)).toEqual([S]);
  });

  it('NE3-147 is not registered for the 8th Edition, so it never appears there', () => {
    none(run([bedroom(), fixture(T, 'dishwasher', { x: 30, y: 12 }, 24, 24)], FBC8), 'NE3-147');
  });

  it('the not-checked reminders never appear, even beside the objects they speak of', () => {
    const objects = [
      bedroom(),
      circuit(C, { code: { wiring_method: 'ent' } }),
      circuit(C2),
      sw('switch_single', { circuit: C2 }),
      rec({ circuit: C2, code: { replacement: true } }),
      dev(X2, 'receptacle_duplex', { x: 62, y: 0 }),
    ];
    const r = run(objects);
    for (const id of NOT_CHECKED_IDS) none(r, id);
  });
});
