// EZD-627 Code rules: Plumbing (1 of 3), AC-EZD-627-1..4. Expected values come from the catalog's check text
// (vault/spec/code-rules.json P-001 to P-052), Q-0704 (P-035, P-044, P-045) and vault/build/assumptions/EZD-627.md
// Settled rows (P-010 drain connection; P-050 72" passes, 71" fails), never from running the code. Distances are
// worked by hand from the fixture sizes below: a room whose walls' inner faces are its outline (Q-0559), fixtures
// whose depth runs to +y from `axis` (1, 0), so their back is toward +y and their front faces -y.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../engine';
import { chain, roomObj, uid, F1 } from '../../rooms/test-utils/fixtures';
import type { ModelObject, ObjectStatus, Point } from '../../schema';
import { PLUMBING_1_RULES, plumbingRuleSets1 } from './plumbing-1';

type CatalogRule = {
  id: string;
  code: string;
  section_now: string;
  section_next: string;
  type: 'Automatic' | 'Needs data' | 'Reminder';
  trigger: string;
  source: string;
  url: string;
};
const CATALOG = (
  JSON.parse(
    readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
  ) as CatalogRule[]
).filter((r) => /^P-0(?:[0-4]\d|5[0-2])$/.test(r.id));

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const EDITIONS = [FBC9, FBC8];

const ROOM = uid(900);
const A = uid(901);
const B = uid(902);
const C = uid(903);
const D = uid(904);

const box = (w: number, d: number, x0 = 0, y0 = 0): Point[] => [
  { x: x0, y: y0 },
  { x: x0 + w, y: y0 },
  { x: x0 + w, y: y0 + d },
  { x: x0, y: y0 + d },
];

type Kind =
  | 'toilet'
  | 'lavatory'
  | 'tub'
  | 'shower_prefab'
  | 'sink'
  | 'dishwasher'
  | 'disposal'
  | 'washer'
  | 'water_heater'
  | 'shower_head'
  | 'shower_handle';

function fixture(
  id: string,
  kind: Kind,
  center: Point,
  width: number,
  depth: number,
  opts: { status?: ObjectStatus; code?: Record<string, unknown> } = {},
): ModelObject {
  const wall = kind === 'shower_head' || kind === 'shower_handle';
  return {
    id,
    type: 'fixture',
    data: {
      geometry: wall ? { center, axis: { x: 1, y: 0 }, hostWallId: null } : { center, axis: { x: 1, y: 0 } },
      status: opts.status ?? 'new',
      level: F1,
      attributes: { kind, width, depth },
      ...(opts.code ? { code: opts.code } : {}),
    },
  } as ModelObject;
}

type ShowerOpts = {
  status?: ObjectStatus;
  curb?: { height: number; width: number } | null;
  bench?: { width: number; depth: number; height: number } | null;
  glass?: unknown[];
  panSlope?: number;
  code?: Record<string, unknown>;
};
function tileShower(id: string, footprint: Point[], opts: ShowerOpts = {}): ModelObject {
  return {
    id,
    type: 'tile_shower',
    data: {
      geometry: { footprint },
      status: opts.status ?? 'new',
      level: F1,
      attributes: {
        curb: opts.curb === undefined ? null : opts.curb,
        niches: [],
        bench: opts.bench ?? null,
        glass: opts.glass ?? [],
        panSlope: opts.panSlope ?? 0.25,
        drain: { type: 'center', at: { x: 10, y: 10 } },
      },
      ...(opts.code ? { code: opts.code } : {}),
    },
  } as ModelObject;
}

function drainPoint(id: string, at: Point, serves: string | null, status: ObjectStatus = 'new'): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at },
      status,
      level: F1,
      attributes: { kind: 'drain', volts: null, amps: null, servesObjectId: serves },
    },
  } as ModelObject;
}

function accessPanel(id: string, center: Point, width: number, depth: number): ModelObject {
  return {
    id,
    type: 'access',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'access_panel', width, depth },
    },
  } as ModelObject;
}

// A door off any wall (EZD-204b door symbol): axis (1, 0), hand left and swing left put the hinge at
// center.x - width / 2 and sweep the leaf a quarter turn toward +y, a radius of `width`.
function door(id: string, center: Point, width: number): ModelObject {
  return {
    id,
    type: 'opening',
    data: {
      geometry: { center, hostWallId: null, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'door',
        width,
        height: 80,
        roughOpening: { width: width + 2, height: 82.5 },
        sillHeight: 0,
        swing: 'left',
        hand: 'left',
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    },
  } as ModelObject;
}

function hvac(id: string, kind: 'air_handler' | 'supply'): ModelObject {
  return {
    id,
    type: 'hvac',
    data: {
      geometry: { center: { x: 10, y: 10 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind, width: 24, depth: 24 },
    },
  } as ModelObject;
}

const room = (w: number, d: number, code?: Record<string, unknown>): ModelObject[] => {
  const r = roomObj(ROOM, box(w, d), 'Bath 2') as ModelObject;
  if (code) (r.data as { code?: unknown }).code = code;
  return [...chain(1, box(w, d), 'right'), r];
};

function run(objects: ModelObject[], project: Record<string, unknown> = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({
    model: { objects },
    edition,
    registry: createRuleRegistry(plumbingRuleSets1(EDITIONS)),
    verifiedRuleIds: new Set(),
    project,
  });
}
const of = (results: CheckResult[], ruleId: string, objectId?: string) =>
  results.filter((r) => r.ruleId === ruleId && (objectId === undefined || r.objectId === objectId));

const fails = (objects: ModelObject[], ruleId: string, objectId: string, project?: Record<string, unknown>) =>
  expect(of(run(objects, project), ruleId, objectId)).toEqual([
    expect.objectContaining({ status: 'fail', severity: 'warning', objectId }),
  ]);
const passes = (objects: ModelObject[], ruleId: string, objectId: string, project?: Record<string, unknown>) =>
  expect(of(run(objects, project), ruleId, objectId)).toEqual([]);
const needs = (
  objects: ModelObject[],
  ruleId: string,
  objectId: string,
  need: string,
  project?: Record<string, unknown>,
) =>
  expect(of(run(objects, project), ruleId, objectId)).toEqual([
    expect.objectContaining({ status: 'cannot_check', need, objectId }),
  ]);

// A toilet 20" wide, 28" deep against the back wall of a 60" x 96" bath, its centerline `x` from the left wall.
const toiletAt = (x: number, code?: Record<string, unknown>) => fixture(A, 'toilet', { x, y: 82 }, 20, 28, { code });
// A lavatory 20" x 20" against the same back wall.
const lavAt = (id: string, x: number) => fixture(id, 'lavatory', { x, y: 86 }, 20, 20);

describe('EZD-627 AC-EZD-627-4: every catalog id P-001 to P-052 has a registered rule', () => {
  it('the catalog range holds 52 rules: 11 Automatic, 9 Needs data and 32 Reminder (phase-06 EZD-627 row)', () => {
    expect(CATALOG.map((r) => r.id)).toHaveLength(52);
    const count = (t: string) => CATALOG.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([11, 9, 32]);
  });

  it('each catalog id is registered for both editions with its type, trigger, code, sections and link', () => {
    const registry = createRuleRegistry(plumbingRuleSets1(EDITIONS));
    const byId = new Map(PLUMBING_1_RULES.map((r) => [r.id, r]));
    const TYPE = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' } as const;
    for (const edition of EDITIONS) expect(registry.ruleIds(edition)).toEqual(expect.arrayContaining(CATALOG.map((r) => r.id)));
    for (const c of CATALOG) {
      const r = byId.get(c.id);
      expect(r, c.id).toBeDefined();
      expect(r!.code, c.id).toBe(c.code);
      expect(r!.type, c.id).toBe(TYPE[c.type]);
      expect(r!.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(r!.sections, c.id).toEqual({ fbc8_nec2020: c.section_now, fbc9_nec2023: c.section_next });
      expect(r!.url, c.id).toBe(c.url);
      expect(r!.test === undefined, c.id).toBe(c.type === 'Reminder');
    }
    expect(PLUMBING_1_RULES).toHaveLength(52);
  });

  it('every rule in the range is sourced from the code text, so none needs a forced not-yet-verified tag', () => {
    expect(CATALOG.filter((r) => r.source !== 'Code text').map((r) => r.id)).toEqual([]);
  });

  it('results carry the project edition section and the not-yet-verified tag until verified (R19)', () => {
    const objects = [...room(60, 96), toiletAt(30)];
    const nine = of(run(objects, {}, FBC9), 'P-014');
    const eight = of(run(objects, {}, FBC8), 'P-014');
    expect(nine).toEqual([expect.objectContaining({ section: 'P2603.2.1, P2603.2.1.1', unverified: true })]);
    expect(eight).toEqual([expect.objectContaining({ section: 'P2603.2.1', unverified: true })]);
  });
});

describe('EZD-627 AC-EZD-627-1: Automatic rules, one failing and one passing fixture each', () => {
  it('P-010: a discharging fixture with no drain connection fails; a drain point serving it passes', () => {
    fails([...room(60, 96), toiletAt(30)], 'P-010', A);
    passes([...room(60, 96), toiletAt(30), drainPoint(B, { x: 30, y: 90 }, A)], 'P-010', A);
    // A drain point serving another fixture, or a Demo one, is no connection.
    fails([...room(60, 96), toiletAt(30), drainPoint(B, { x: 30, y: 90 }, C)], 'P-010', A);
    fails([...room(60, 96), toiletAt(30), drainPoint(B, { x: 30, y: 90 }, A, 'demo')], 'P-010', A);
    // A sink gets its drain location from EZD-729.
    passes([...room(60, 96), fixture(A, 'sink', { x: 30, y: 84 }, 30, 22)], 'P-010', A);
  });

  it('P-025: toilet centerline 15" from a side wall; 30" center to center', () => {
    fails([...room(60, 96), toiletAt(14.5)], 'P-025', A);
    passes([...room(60, 96), toiletAt(15)], 'P-025', A);
    // A lavatory 29" from the toilet's centerline is too close; 30" passes.
    fails([...room(60, 96), toiletAt(15), lavAt(B, 44)], 'P-025', A);
    passes([...room(60, 96), toiletAt(15), lavAt(B, 45)], 'P-025', A);
    const r = of(run([...room(60, 96), toiletAt(14.5)]), 'P-025', A)[0]!;
    expect(r.values).toMatchObject({ measure: 'side', measured: 14.5, required: 15 });
  });

  it('P-026: lavatory centerline 15" from a side wall; 30" center to center', () => {
    fails([...room(60, 96), lavAt(A, 14.5)], 'P-026', A);
    passes([...room(60, 96), lavAt(A, 15)], 'P-026', A);
    fails([...room(60, 96), lavAt(A, 15), lavAt(B, 44)], 'P-026', A);
    passes([...room(60, 96), lavAt(A, 15), lavAt(B, 45)], 'P-026', A);
  });

  it('P-027: 21" clear in front of a toilet or lavatory, door swing included', () => {
    // Toilet 28" deep against the back wall of a room 48" deep: 20" in front; 49" deep: 21".
    fails([...room(60, 48), fixture(A, 'toilet', { x: 30, y: 34 }, 20, 28)], 'P-027', A);
    passes([...room(60, 49), fixture(A, 'toilet', { x: 30, y: 35 }, 20, 28)], 'P-027', A);
    // In the 96" room the front is 68" clear; a 32" door hinged at (14, 20) sweeps to y = 20 + sqrt(32² - 6²) =
    // 51.43 at x = 20, the toilet's left edge, leaving 16.57".
    passes([...room(60, 96), toiletAt(30)], 'P-027', A);
    fails([...room(60, 96), toiletAt(30), door(B, { x: 30, y: 20 }, 32)], 'P-027', A);
  });

  it('P-028: a door swing that sweeps across a fixture fails; one that stops short passes', () => {
    // Hinged at (14, 50), radius 32: the toilet's front corner (20, 68) is 18.97" from the hinge, inside the swing.
    fails([...room(60, 96), toiletAt(30), door(B, { x: 30, y: 50 }, 32)], 'P-028', A);
    // Hinged at (14, 20): the swing reaches y = 52 at most, short of the toilet's front at y = 68.
    passes([...room(60, 96), toiletAt(30), door(B, { x: 30, y: 20 }, 32)], 'P-028', A);
  });

  it('P-035: 900 sq in with 30" least, or 1,300 sq in with 25" least (Q-0704)', () => {
    const prefab = (w: number, d: number) => fixture(A, 'shower_prefab', { x: 30, y: 60 }, w, d);
    passes([prefab(30, 30)], 'P-035', A);
    fails([prefab(29, 32)], 'P-035', A);
    passes([prefab(25, 52)], 'P-035', A);
    fails([prefab(25, 51)], 'P-035', A);
    // A 36" x 36" tile shower with a 12" x 30" bench: 1,296 - 360 = 936 sq in passes; a 15" x 30" bench leaves 846.
    passes([tileShower(A, box(36, 36), { bench: { width: 12, depth: 30, height: 18 } })], 'P-035', A);
    fails([tileShower(A, box(36, 36), { bench: { width: 15, depth: 30, height: 18 } })], 'P-035', A);
  });

  it('P-036: a hinged shower door opening inward fails; outward passes', () => {
    fails([tileShower(A, box(36, 48), { glass: [{ type: 'door', length: 24, side: 0, swing: 'in' }] })], 'P-036', A);
    passes([tileShower(A, box(36, 48), { glass: [{ type: 'door', length: 24, side: 0, swing: 'out' }] })], 'P-036', A);
  });

  it('P-038: the shower opening is at least 22" clear', () => {
    // Side 0 is 36"; 15" of fixed glass leaves 21", 14" leaves 22".
    fails([tileShower(A, box(36, 48), { glass: [{ type: 'fixed', length: 15, side: 0 }] })], 'P-038', A);
    passes([tileShower(A, box(36, 48), { glass: [{ type: 'fixed', length: 14, side: 0 }] })], 'P-038', A);
  });

  it('P-044: curb 2" to 9" above the top of the drain (Q-0704)', () => {
    const curb = (height: number) => [tileShower(A, box(36, 48), { curb: { height, width: 4 } })];
    fails(curb(1.5), 'P-044', A);
    passes(curb(2), 'P-044', A);
    passes(curb(9), 'P-044', A);
    fails(curb(9.5), 'P-044', A);
    // Curbless: no curb to check.
    passes([tileShower(A, box(36, 48))], 'P-044', A);
  });

  it('P-045: pan slope 1/4" to 1/2" per ft (Q-0704)', () => {
    const slope = (panSlope: number) => [tileShower(A, box(36, 48), { panSlope })];
    fails(slope(0.125), 'P-045', A);
    passes(slope(0.25), 'P-045', A);
    passes(slope(0.5), 'P-045', A);
    fails(slope(0.75), 'P-045', A);
  });

  it('P-050: a tub with a shower head has its wall finish 72" up: 72" passes, 71" fails (Settled row 3)', () => {
    const tub = (code: Record<string, unknown>) => fixture(A, 'tub', { x: 30, y: 81 }, 60, 30, { code });
    const head = fixture(B, 'shower_head', { x: 30, y: 95 }, 4, 2);
    passes([...room(60, 96), tub({ shower_finish_material: 'Porcelain tile', shower_finish_height: 72 }), head], 'P-050', A);
    fails([...room(60, 96), tub({ shower_finish_material: 'Porcelain tile', shower_finish_height: 71 }), head], 'P-050', A);
    // A tub with no shower head is not a shower wall.
    passes([...room(60, 96), tub({ shower_finish_material: 'Paint', shower_finish_height: 40 })], 'P-050', A);
  });
});

describe('EZD-627 AC-EZD-627-1 and AC-EZD-627-2: Needs data rules, failing and passing fixtures, and the value named when missing', () => {
  it('P-011: in a flood zone a room with New plumbing has its floor at or above the design flood elevation', () => {
    // The floor elevation is the room's (EZD-620), so the room carries the result.
    const objs = (floor?: number) => [...room(60, 96, floor === undefined ? undefined : { floor_elevation: floor }), toiletAt(30)];
    const zone = { flood_zone: 'ae', design_flood_elevation: 9 };
    fails(objs(8), 'P-011', ROOM, zone);
    // Elevations are in feet: reported by name, never as the inch measured/required the Check list formats.
    const failed = of(run(objs(8), zone), 'P-011', ROOM)[0]!;
    expect(failed.values).toEqual({ floor_elevation: 8, design_flood_elevation: 9 });
    expect(failed.values).not.toHaveProperty('measured');
    expect(failed.values).not.toHaveProperty('required');
    passes(objs(9), 'P-011', ROOM, zone);
    passes(objs(), 'P-011', ROOM, { flood_zone: 'x' });
    needs(objs(9), 'P-011', ROOM, 'Flood zone', {});
    needs(objs(9), 'P-011', ROOM, 'Design flood elevation', { flood_zone: 'ae' });
    needs(objs(), 'P-011', ROOM, 'Floor elevation', zone);
    expect(of(run(objs(), zone), 'P-011', A)).toEqual([]);
    // A room whose fixtures are all Existing holds no new plumbing work.
    const kept = { ...toiletAt(30), data: { ...toiletAt(30).data, status: 'existing' } } as ModelObject;
    passes([...room(60, 96), kept], 'P-011', ROOM, zone);
  });

  it('P-023: a tub with a slip-joint trap needs an access panel 12" in its smallest dimension', () => {
    const tub = (code?: Record<string, unknown>) => fixture(A, 'tub', { x: 30, y: 81 }, 60, 30, { code });
    fails([...room(60, 96), tub({ trap_connection: 'slip_joint' })], 'P-023', A);
    passes([...room(60, 96), tub({ trap_connection: 'slip_joint' }), accessPanel(B, { x: 6, y: 100 }, 14, 14)], 'P-023', A);
    fails([...room(60, 96), tub({ trap_connection: 'slip_joint' }), accessPanel(B, { x: 6, y: 100 }, 10, 14)], 'P-023', A);
    passes([...room(60, 96), tub({ trap_connection: 'solvent_welded' })], 'P-023', A);
    needs([...room(60, 96), tub()], 'P-023', A, 'Trap connection');
  });

  it('P-031: standpipe 18" to 42" above the trap weir', () => {
    const washer = (code?: Record<string, unknown>) => [fixture(A, 'washer', { x: 30, y: 80 }, 27, 30, { code })];
    passes(washer({ standpipe_height: 42, trap_weir_height: 6 }), 'P-031', A);
    fails(washer({ standpipe_height: 22, trap_weir_height: 6 }), 'P-031', A);
    fails(washer({ standpipe_height: 50, trap_weir_height: 6 }), 'P-031', A);
    needs(washer({ trap_weir_height: 6 }), 'P-031', A, 'Standpipe height');
    needs(washer({ standpipe_height: 42 }), 'P-031', A, 'Trap weir height');
  });

  it('P-032: with a laundry tray, standpipe 30" above its weir and the tray outlet within 30"', () => {
    const laundry = (code?: Record<string, unknown>) => [
      ...room(96, 96),
      fixture(A, 'washer', { x: 20, y: 80 }, 27, 30, { code }),
      fixture(B, 'sink', { x: 70, y: 84 }, 24, 22),
    ];
    passes(laundry({ standpipe_height: 40, trap_weir_height: 6, pan_outlet_distance: 30 }), 'P-032', A);
    fails(laundry({ standpipe_height: 34, trap_weir_height: 6, pan_outlet_distance: 30 }), 'P-032', A);
    fails(laundry({ standpipe_height: 40, trap_weir_height: 6, pan_outlet_distance: 31 }), 'P-032', A);
    needs(laundry({ standpipe_height: 40, trap_weir_height: 6 }), 'P-032', A, 'Pan outlet to standpipe distance');
    // No laundry tray in the room: the rule does not apply.
    passes([...room(96, 96), fixture(A, 'washer', { x: 20, y: 80 }, 27, 30)], 'P-032', A);
  });

  it('P-037: cement, fiber-cement or glass-mat backer at a shower, and at the walls of a tub with a shower head', () => {
    const shower = (code?: Record<string, unknown>) => [tileShower(A, box(36, 48), { code })];
    passes(shower({ backer_type: 'cement_board' }), 'P-037', A);
    fails(shower({ backer_type: 'moisture_resistant_gypsum' }), 'P-037', A);
    needs(shower(), 'P-037', A, 'Backer type');
    // The tub stands against the back wall (y = 96), the wall from (60, 96) to (0, 96): uid(3) in the chain.
    const tubBath = [
      ...room(60, 96),
      fixture(B, 'tub', { x: 30, y: 81 }, 60, 30),
      fixture(C, 'shower_head', { x: 30, y: 95 }, 4, 2),
    ];
    needs(tubBath, 'P-037', uid(3), 'Backer type');
    passes(tubBath, 'P-037', uid(1));
  });

  it('P-039: drain at least 1 1/2"; 2" above 5.7 gpm', () => {
    const shower = (code?: Record<string, unknown>) => [tileShower(A, box(36, 48), { code })];
    passes(shower({ shower_drain_size: 2, shower_total_gpm: 6 }), 'P-039', A);
    fails(shower({ shower_drain_size: 1.5, shower_total_gpm: 6 }), 'P-039', A);
    passes(shower({ shower_drain_size: 1.5, shower_total_gpm: 5.7 }), 'P-039', A);
    fails(shower({ shower_drain_size: 1.25, shower_total_gpm: 2.5 }), 'P-039', A);
    needs(shower({ shower_total_gpm: 2.5 }), 'P-039', A, 'Shower drain size');
    needs(shower({ shower_drain_size: 2 }), 'P-039', A, 'Total shower flow');
  });

  it('P-041: pressure-balanced, thermostatic or combination valve', () => {
    const handle = (code?: Record<string, unknown>) => [fixture(A, 'shower_handle', { x: 30, y: 95 }, 6, 3, { code })];
    passes(handle({ shower_valve: 'pressure_balance' }), 'P-041', A);
    passes(handle({ shower_valve: 'thermostatic' }), 'P-041', A);
    fails(handle({ shower_valve: 'two_handle_compression' }), 'P-041', A);
    needs(handle(), 'P-041', A, 'Shower valve');
    // The shower head's flow is the head's value: named there when not set.
    const head = (code?: Record<string, unknown>) => [fixture(B, 'shower_head', { x: 30, y: 95 }, 4, 2, { code })];
    needs(head(), 'P-041', B, 'Shower head flow');
    passes(head({ head_gpm: 2.5 }), 'P-041', B);
  });

  it('P-046: a listed liner or membrane', () => {
    const shower = (code?: Record<string, unknown>) => [tileShower(A, box(36, 48), { code })];
    passes(shower({ waterproofing: 'pvc_liner' }), 'P-046', A);
    passes(shower({ waterproofing: 'liquid_membrane' }), 'P-046', A);
    fails(shower({ waterproofing: 'none' }), 'P-046', A);
    needs(shower(), 'P-046', A, 'Waterproofing or liner');
  });

  it('P-052: at most 1.6 gallons per flush', () => {
    passes([toiletAt(30, { gallons_per_flush: 1.6 })], 'P-052', A);
    passes([toiletAt(30, { gallons_per_flush: 1.28 })], 'P-052', A);
    fails([toiletAt(30, { gallons_per_flush: 3.5 })], 'P-052', A);
    needs([toiletAt(30)], 'P-052', A, 'Gallons per flush');
  });

  it('P-050 names its values when missing', () => {
    const tub = (code: Record<string, unknown>) => fixture(A, 'tub', { x: 30, y: 81 }, 60, 30, { code });
    const head = fixture(B, 'shower_head', { x: 30, y: 95 }, 4, 2);
    needs([...room(60, 96), tub({ shower_finish_height: 72 }), head], 'P-050', A, 'Wall finish material');
    needs([...room(60, 96), tub({ shower_finish_material: 'Tile' }), head], 'P-050', A, 'Wall finish height');
  });
});

describe('EZD-627 AC-EZD-627-3: each Reminder appears when its trigger object exists and not otherwise', () => {
  const reminders = (objects: ModelObject[], ruleId: string) =>
    of(run(objects), ruleId).filter((r) => r.status === 'reminder');

  // Each reminder: a model with its trigger (it appears there, once per triggering object), and one without.
  const CASES: [string, ModelObject[], ModelObject[]][] = [
    ['P-002', [toiletAt(30)], [toiletAt(30, undefined)].map((o) => ({ ...o, data: { ...o.data, status: 'existing' } }) as ModelObject)],
    ['P-007', [tileShower(A, box(36, 48))], [toiletAt(30)]],
    ['P-018', [fixture(A, 'water_heater', { x: 20, y: 20 }, 22, 22)], [toiletAt(30)]],
    ['P-019', [fixture(A, 'water_heater', { x: 20, y: 20 }, 22, 22)], [toiletAt(30)]],
    ['P-021', [lavAt(A, 30)], [toiletAt(30)]],
    ['P-022', [fixture(A, 'dishwasher', { x: 30, y: 80 }, 24, 24)], [toiletAt(30)]],
    ['P-024', [toiletAt(30)], [fixture(A, 'water_heater', { x: 20, y: 20 }, 22, 22)]],
    ['P-029', [fixture(A, 'washer', { x: 30, y: 80 }, 27, 30)], [toiletAt(30)]],
    ['P-033', [hvac(A, 'air_handler')], [hvac(A, 'supply')]],
    [
      'P-034',
      [...room(96, 96), fixture(A, 'sink', { x: 30, y: 84 }, 30, 22), fixture(B, 'dishwasher', { x: 60, y: 84 }, 24, 24)],
      [...room(96, 96), fixture(A, 'sink', { x: 30, y: 84 }, 30, 22)],
    ],
    ['P-040', [fixture(A, 'shower_head', { x: 30, y: 95 }, 4, 2)], [fixture(A, 'shower_handle', { x: 30, y: 95 }, 6, 3)]],
    ['P-042', [fixture(A, 'shower_handle', { x: 30, y: 95 }, 6, 3)], [fixture(A, 'shower_head', { x: 30, y: 95 }, 4, 2)]],
    ['P-047', [tileShower(A, box(36, 48))], [fixture(A, 'shower_prefab', { x: 30, y: 60 }, 36, 36)]],
    ['P-048', [tileShower(A, box(36, 48))], [fixture(A, 'shower_prefab', { x: 30, y: 60 }, 36, 36)]],
    ['P-049', [tileShower(A, box(36, 48))], [fixture(A, 'shower_prefab', { x: 30, y: 60 }, 36, 36)]],
    ['P-051', [lavAt(A, 30)], [fixture(A, 'sink', { x: 30, y: 84 }, 30, 22)]],
  ];
  for (const [id, withTrigger, without] of CASES) {
    it(`${id} appears with its trigger and not without it`, () => {
      expect(reminders(withTrigger, id)).toEqual([expect.objectContaining({ status: 'reminder', objectId: A, type: 'reminder' })]);
      expect(reminders(without, id)).toEqual([]);
    });
  }

  // Plumbing work as a whole: once per project, on the first New object that triggers it.
  const ONCE: [string, ModelObject, ModelObject][] = [
    ['P-003', toiletAt(30), hvac(A, 'supply')],
    ['P-004', toiletAt(30), hvac(A, 'supply')],
    ['P-005', toiletAt(30), fixture(A, 'water_heater', { x: 20, y: 20 }, 22, 22)],
    ['P-006', toiletAt(30), fixture(A, 'dishwasher', { x: 30, y: 80 }, 24, 24)],
    ['P-008', toiletAt(30), drainPoint(A, { x: 30, y: 90 }, null)],
    ['P-012', toiletAt(30), hvac(A, 'supply')],
    ['P-013', toiletAt(30), hvac(A, 'supply')],
    ['P-014', toiletAt(30), hvac(A, 'supply')],
    ['P-015', toiletAt(30), drainPoint(A, { x: 30, y: 90 }, null)],
    ['P-016', toiletAt(30), fixture(A, 'water_heater', { x: 20, y: 20 }, 22, 22)],
    ['P-017', toiletAt(30), hvac(A, 'supply')],
    ['P-020', toiletAt(30), hvac(A, 'supply')],
  ];
  for (const [id, trigger, other] of ONCE) {
    it(`${id} appears once for the plumbing work, and not without it`, () => {
      const two = [trigger, { ...lavAt(B, 15) }];
      expect(reminders(two, id)).toEqual([expect.objectContaining({ objectId: A })]);
      expect(reminders([other], id)).toEqual([]);
      expect(reminders([], id)).toEqual([]);
    });
  }

  it('P-001 appears once when every drainage object is New, and not when an existing fixture stays', () => {
    expect(reminders([toiletAt(30), lavAt(B, 15)], 'P-001')).toEqual([expect.objectContaining({ objectId: A })]);
    const keep = { ...lavAt(B, 15), data: { ...lavAt(B, 15).data, status: 'existing' } } as ModelObject;
    expect(reminders([toiletAt(30), keep], 'P-001')).toEqual([]);
  });

  it('existing fixtures that are not new work trigger no reminder', () => {
    const existing = (o: ModelObject) => ({ ...o, data: { ...o.data, status: 'existing' } }) as ModelObject;
    const results = run([existing(toiletAt(30)), existing(tileShower(B, box(36, 48)))]);
    expect(results.filter((r) => r.status === 'reminder')).toEqual([]);
  });

  it('P-009, P-030 and P-043 wait for objects EZ Draft cannot draw yet (Q-0789: backflow assembly, hub drain, hand-held shower)', () => {
    const everything = [
      ...room(96, 96),
      toiletAt(30),
      lavAt(B, 70),
      tileShower(C, box(36, 48, 100, 0)),
      fixture(D, 'shower_head', { x: 110, y: 47 }, 4, 2),
      drainPoint(uid(905), { x: 30, y: 90 }, A),
    ];
    for (const id of ['P-009', 'P-030', 'P-043']) expect(reminders(everything, id)).toEqual([]);
  });
});
