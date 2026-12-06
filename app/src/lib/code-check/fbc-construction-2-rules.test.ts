// EZD-622 (AC-EZD-622-1 to -4; vault/build/assumptions/EZD-622.md): Florida Residential construction chapters, RC-055
// to RC-108. Expected numbers come only from each rule's catalog check text (vault/spec/code-rules.json): RC-056 1/2 in.
// board at 16 in., 5/8 in. at 24 in., no 3/8 in. board under texture or insulation; RC-057 5/8 in. Type X at 24 in.;
// RC-065 framing at 16 in., a 3/8 in. backer under paneling thinner than 1/4 in.; RC-071 about 22-1/2 in. between
// trusses; RC-075 1/150 of the attic area; RC-080 22 in. by 30 in. The fixture room A is 10' x 10' (120" x 120") with
// walls 1 to 4 (wall 1 along y = 0, its inner face on y = 0; wall 4 along x = 0).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { en } from '../../server/messages/catalogs/en';
import {
  FBC_R_CONSTRUCTION_2_META,
  FBC_R_CONSTRUCTION_2_NEED,
  FBC_R_CONSTRUCTION_2_NOT_CHECKED,
  FBC_R_CONSTRUCTION_2_RULES,
  fbcConstruction2RuleSets,
} from './fbc-construction-2-rules';
import { FBC_R_CODE } from './fbc-residential-ch3-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

type CatalogRule = {
  id: string;
  type: string;
  trigger: string;
  section_now: string;
  section_next: string;
  url: string;
  source: string;
};
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const RANGE = catalog.filter((r) => /^RC-(0(5[5-9]|[6-9]\d)|10[0-8])$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(fbcConstruction2RuleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const NEED = FBC_R_CONSTRUCTION_2_NEED;

// ---------------------------------------------------------------------------------------------------------------
// Fixtures.

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const W1 = uid(1);
const W4 = uid(4);
const HATCH = uid(500);

const withCode = <T extends ModelObject>(o: T, code: Values): T => ({ ...o, data: { ...o.data, code } }) as T;

type Layer = { material: string; thickness: number };
const DEFAULT_LAYERS: Layer[] = [
  { material: 'drywall', thickness: 0.5 },
  { material: 'stud', thickness: 3.5 },
  { material: 'drywall', thickness: 0.5 },
];
type WallOpts = { status?: string; layers?: Layer[]; code?: Values };
// Room A's four walls (status existing unless overridden), wall 1 along y = 0.
function walls(over: Record<string, WallOpts> = {}): ModelObject[] {
  return chain(1, rect(120, 120), 'right', F1).map((w) => {
    const o = over[w.id] ?? {};
    const layers = o.layers ?? DEFAULT_LAYERS;
    const obj = {
      ...w,
      data: {
        ...w.data,
        status: o.status ?? 'existing',
        attributes: {
          ...w.data.attributes,
          height: 96,
          bearing: false,
          layers,
          thickness: layers.reduce((s, l) => s + l.thickness, 0),
        },
      },
    } as ModelObject;
    return o.code ? withCode(obj, o.code) : obj;
  });
}

type RoomOpts = {
  status?: string;
  code?: Values;
  ceilingType?: string | null;
  floorFinish?: string;
  framing?: { known: string; lines: [] };
};
function roomA(o: RoomOpts = {}, roomType: string | null = 'bedroom'): ModelObject {
  const r = roomObj(ROOM_A, rect(120, 120), roomType ?? 'Room', F1);
  const obj = {
    ...r,
    data: {
      ...r.data,
      status: o.status ?? 'existing',
      attributes: {
        ...r.data.attributes,
        roomType,
        ceilingType: o.ceilingType ?? null,
        floorFinish: o.floorFinish ?? '',
        ...(o.framing ? { framing: o.framing } : {}),
      },
    },
  } as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}

// A fixture with a plan outline: center, axis (x), width along it, depth across it.
function fixture(
  n: number,
  kind: string,
  center: Point,
  size: { width: number; depth: number },
  o: { status?: string; code?: Values } = {},
): ModelObject {
  const obj = {
    id: uid(n),
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width: size.width, depth: size.depth },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
// A 60" x 30" tub along wall 1 (x 10 to 70, y 0 to 30): two of its corners on wall 1's inner face.
const tub = (status = 'new') => fixture(300, 'tub', { x: 40, y: 15 }, { width: 60, depth: 30 }, { status });

function hatch(width: number, depth: number, o: { status?: string; center?: Point; kind?: string } = {}): ModelObject {
  return {
    id: HATCH,
    type: 'access',
    data: {
      geometry: { center: o.center ?? { x: 90, y: 90 }, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind: o.kind ?? 'attic_hatch', width, depth },
    },
  } as unknown as ModelObject;
}

// A cabinet run off every wall from (40, 40) along +x with one 36" base box 24" deep.
const cabinets = (): ModelObject[] => [
  {
    id: uid(600),
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: null, start: { x: 40, y: 40 }, axis: { x: 1, y: 0 } },
      level: F1,
      attributes: { name: 'Run', base: [uid(601)], upper: [] },
    },
  } as unknown as ModelObject,
  {
    id: uid(601),
    type: 'cabinet_box',
    data: {
      status: 'new',
      level: F1,
      attributes: {
        code: 'B36',
        boxType: 'base',
        width: 36,
        depth: 24,
        height: 34.5,
        faceLayout: 'drawer_door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    },
  } as unknown as ModelObject,
];

// A thing at a point in room A: a device, duct run or hvac.
function thing(
  id: number,
  type: string,
  kind: string | null,
  o: { status?: string; at?: Point; code?: Values; extra?: Values } = {},
): ModelObject {
  const obj = {
    id: uid(id),
    type,
    data: {
      geometry: { point: o.at ?? { x: 30, y: 30 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { ...(kind === null ? {} : { kind }), ...(o.extra ?? {}) },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
const area = (type: string, status = 'new', attributes: Values = { dropHeight: 12 }): ModelObject =>
  ({
    id: uid(400),
    type,
    data: { geometry: { roomId: ROOM_A, boundary: rect(24, 120) }, status, level: F1, attributes },
  }) as unknown as ModelObject;

function opening(status = 'new'): ModelObject {
  return {
    id: uid(200),
    type: 'opening',
    data: {
      geometry: { center: { x: 60, y: -2 }, hostWallId: W1, axis: null },
      status,
      level: F1,
      attributes: {
        kind: 'window',
        width: 36,
        height: 48,
        roughOpening: { width: 38, height: 50 },
        sillHeight: 36,
        swing: null,
        hand: null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'typed',
      },
    },
  } as unknown as ModelObject;
}

function tileLayout(host: 'wall' | 'floor', status = 'new'): ModelObject {
  return {
    id: uid(700),
    type: 'tile_layout',
    data: {
      geometry: {
        host: host === 'wall' ? { kind: 'wall', wallId: W1, side: 'left', height: 96 } : { kind: 'floor', roomId: ROOM_A },
        start: { x: 0, y: 0 },
      },
      status,
      level: F1,
      attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 24, joint: 0.125 },
    },
  } as unknown as ModelObject;
}

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-622 catalog and registry (AC-EZD-622-4)', () => {
  it('the range holds 7 Automatic, 10 Needs data and 37 Reminder rules', () => {
    expect(RANGE).toHaveLength(54);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([7, 10, 37]);
  });

  it('a test fails if any catalog id in the range has no registered rule, in either edition', () => {
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      expect(RANGE.map((r) => r.id).filter((id) => !ids.has(id)), edition).toEqual([]);
    }
  });

  it("type, trigger, both sections and the url are the catalog's", () => {
    const typeOf = (t: string) => ({ Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' })[t];
    expect(Object.keys(FBC_R_CONSTRUCTION_2_META)).toEqual(RANGE.map((r) => r.id));
    for (const c of RANGE) {
      const rule = FBC_R_CONSTRUCTION_2_RULES.find((r) => r.id === c.id);
      expect(rule, c.id).toBeDefined();
      expect(rule?.code).toBe(FBC_R_CODE);
      expect(rule?.type, c.id).toBe(typeOf(c.type));
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(rule?.url, c.id).toBe(c.url === '' ? null : c.url);
      // Automatic and Needs data rules have a test; a Reminder has none.
      expect(rule?.test !== undefined, c.id).toBe(c.type !== 'Reminder');
    }
  });

  it('every result starts not yet verified (R19), RC-082 (source Unverified) included', () => {
    expect(RANGE.find((r) => r.id === 'RC-082')?.source).toBe('Unverified');
    const res = of(run([roomA(), ...walls(), thing(30, 'hvac', 'exhaust_fan', { extra: { mount: 'ceiling' } })]), 'RC-082');
    expect(res).toHaveLength(1);
    expect(res[0]?.unverified).toBe(true);
  });

  it('the never-run rules are listed as not checked, for both editions', () => {
    for (const edition of [FBC8, FBC9]) {
      const listed = notCheckedRuleIds(edition);
      for (const id of FBC_R_CONSTRUCTION_2_NOT_CHECKED) expect(listed, id).toContain(id);
    }
  });

  it("each value a rule names is the inspector's or project settings' own field words", () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.code_object.field.') || k.startsWith('office.code_project.field.'))
        .map(([, v]) => v),
    );
    for (const [k, v] of Object.entries(NEED)) expect(labels.has(v), k).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Automatic rules (AC-EZD-622-1).

describe('EZD-622 Automatic rules', () => {
  const bath = (backer?: string, tubStatus = 'new') => [
    roomA({}, 'bath'),
    ...walls(backer === undefined ? {} : { [W1]: { code: { backer_type: backer } } }),
    tub(tubStatus),
  ];

  describe('RC-062 no green board at a tub or shower (Settled row 2)', () => {
    it('fails on the wall bounding a new tub when its backer is water-resistant (paper-faced) gypsum', () => {
      expect(of(run(bath('moisture_resistant_gypsum')), 'RC-062')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail', values: { backer: 'moisture_resistant_gypsum' } }),
      ]);
    });

    it('fails on regular (paper-faced) gypsum too', () => {
      expect(of(run(bath('regular_gypsum')), 'RC-062')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail', values: { backer: 'regular_gypsum' } }),
      ]);
    });

    it('passes on cement board; a wall not bounding the tub is not read', () => {
      expect(of(run(bath('cement_board')), 'RC-062')).toEqual([]);
    });

    it('a backer not set is asked for on the wall, by its field name', () => {
      expect(of(run(bath()), 'RC-062')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'cannot_check', need: NEED.backerType }),
      ]);
    });

    it('an existing tub against an existing wall is not new work', () => {
      expect(of(run(bath('moisture_resistant_gypsum', 'existing')), 'RC-062')).toEqual([]);
    });
  });

  describe('RC-064 tile backer in tubs and showers (Settled row 2)', () => {
    it('fails on a backer that is not one of the four listed', () => {
      for (const backer of ['foam_board', 'moisture_resistant_gypsum', 'regular_gypsum']) {
        expect(of(run(bath(backer)), 'RC-064'), backer).toEqual([
          expect.objectContaining({ objectId: W1, status: 'fail', values: { backer } }),
        ]);
      }
    });

    it('passes on each of the four listed backers', () => {
      for (const backer of ['glass_mat_gypsum', 'fiber_reinforced_gypsum', 'fiber_cement', 'cement_board']) {
        expect(of(run(bath(backer)), 'RC-064'), backer).toEqual([]);
      }
    });

    it('reads the walls bounding a tile shower too, and asks for a backer not set', () => {
      const shower = {
        id: uid(310),
        type: 'tile_shower',
        data: { geometry: { footprint: rect(48, 36, 70, 0) }, status: 'new', level: F1, attributes: {} },
      } as unknown as ModelObject;
      expect(of(run([roomA({}, 'bath'), ...walls(), shower]), 'RC-064')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'cannot_check', need: NEED.backerType }),
      ]);
    });
  });

  describe('RC-071 no altering roof trusses', () => {
    it('fails for a new hatch whose narrower side is wider than 22-1/2 in.; a 22 in. by 30 in. hatch passes', () => {
      expect(of(run([roomA(), hatch(24, 30)]), 'RC-071')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail', values: { widthIn: 24, maxIn: 22.5 } }),
      ]);
      expect(of(run([roomA(), hatch(22, 30)]), 'RC-071')).toEqual([]);
    });

    it('fails for new equipment placed in the attic, and not for equipment elsewhere', () => {
      const heater = (location: string) =>
        fixture(320, 'water_heater', { x: 90, y: 90 }, { width: 22, depth: 22 }, { code: { equipment_location: location } });
      expect(of(run([roomA(), heater('attic')]), 'RC-071')).toEqual([
        expect.objectContaining({ objectId: uid(320), status: 'fail', values: { location: 'attic' } }),
      ]);
      expect(of(run([roomA(), heater('garage')]), 'RC-071')).toEqual([]);
    });
  });

  describe('RC-080 attic access size', () => {
    it('fails under 22 in. wide or 30 in. long, naming the measure', () => {
      expect(of(run([roomA(), hatch(20, 30)]), 'RC-080')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail', values: { measured: 20, required: 22 } }),
      ]);
      expect(of(run([roomA(), hatch(22, 28)]), 'RC-080')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail', values: { measured: 28, required: 30 } }),
      ]);
    });

    it('passes at 22 in. by 30 in., either way round; an access panel is not an attic hatch', () => {
      expect(of(run([roomA(), hatch(22, 30)]), 'RC-080')).toEqual([]);
      expect(of(run([roomA(), hatch(30, 22)]), 'RC-080')).toEqual([]);
      expect(of(run([roomA(), hatch(14, 14, { kind: 'access_panel' })]), 'RC-080')).toEqual([]);
    });
  });

  describe('RC-081 attic access location (Settled row 1)', () => {
    // The hatch over the base box (x 40 to 76) at (58, 40).
    const over = { center: { x: 58, y: 40 } };

    it('fails in a room where a cabinet box or a fixture sits under it', () => {
      expect(of(run([roomA({}, 'bedroom'), ...cabinets(), hatch(22, 30, over)]), 'RC-081')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail', values: { blocked: 1 } }),
      ]);
      const lav = fixture(330, 'lavatory', { x: 90, y: 90 }, { width: 20, depth: 18 });
      expect(of(run([roomA({}, 'bath'), lav, hatch(22, 30)]), 'RC-081')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail' }),
      ]);
    });

    it('passes in a Hallway, and in a room with nothing under it', () => {
      expect(of(run([roomA({}, 'hallway'), ...cabinets(), hatch(22, 30, over)]), 'RC-081')).toEqual([]);
      expect(of(run([roomA({}, 'bedroom'), ...cabinets(), hatch(22, 30)]), 'RC-081')).toEqual([]);
    });

    // A run off every wall from (40, 40) along +x with only an upper row: one member, 30" wide and 12" deep (x 40 to
    // 70, y 40 to 52), under the hatch at (55, 46).
    const upperRun = (member: ModelObject): ModelObject[] => [
      {
        id: uid(610),
        type: 'cabinet_run',
        data: {
          geometry: { hostWallId: null, start: { x: 40, y: 40 }, axis: { x: 1, y: 0 } },
          level: F1,
          attributes: { name: 'Uppers', base: [], upper: [member.id] },
        },
      } as unknown as ModelObject,
      member,
    ];
    const upperOver = { center: { x: 55, y: 46 } };

    it('fails with a wall cabinet box in the upper row under it', () => {
      const wallBox = {
        id: uid(611),
        type: 'cabinet_box',
        data: {
          status: 'new',
          level: F1,
          attributes: {
            code: 'W3030',
            boxType: 'wall',
            width: 30,
            depth: 12,
            height: 30,
            faceLayout: 'door_1',
            hingeSide: 'left',
            finishedEnds: 'none',
            catalogItemId: null,
            finish: null,
          },
        },
      } as unknown as ModelObject;
      expect(of(run([roomA({}, 'bedroom'), ...upperRun(wallBox), hatch(22, 30, upperOver)]), 'RC-081')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail', values: { blocked: 1 } }),
      ]);
    });

    it('fails with an open shelf in the upper row under it', () => {
      const shelf = {
        id: uid(612),
        type: 'cabinet_shelf',
        data: {
          status: 'new',
          level: F1,
          attributes: { code: 'OS30', width: 30, depth: 12, height: 30, shelfCount: 3, catalogItemId: null, finish: null },
        },
      } as unknown as ModelObject;
      expect(of(run([roomA({}, 'closet'), ...upperRun(shelf), hatch(22, 30, upperOver)]), 'RC-081')).toEqual([
        expect.objectContaining({ objectId: HATCH, status: 'fail', values: { blocked: 1 } }),
      ]);
    });
  });

  // EZD-654 (Q-0789): RC-089 and RC-093 run on the fireplace (fireplace-rules.test.ts); a project with no fireplace
  // raises none.
  it('RC-089 and RC-093 (fireplace) raise none on a project with no fireplace', () => {
    const busy = [roomA({ status: 'new' }, 'living'), ...walls({ [W1]: { status: 'new' } }), hatch(22, 30)];
    const res = run(busy, { attic_present: true });
    for (const id of ['RC-089', 'RC-093']) {
      expect(of(res, id), id).toEqual([]);
      expect(FBC_R_CONSTRUCTION_2_NOT_CHECKED, id).not.toContain(id);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Needs data rules (AC-EZD-622-1, AC-EZD-622-2).

describe('EZD-622 Needs data rules', () => {
  describe('RC-056 ceilings with texture', () => {
    const ceiling = (code: Values) => run([roomA({ status: 'new', code })]);

    it('a new room with no ceiling finish is asked for it (AC-EZD-622-2)', () => {
      expect(of(ceiling({}), 'RC-056')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'cannot_check', need: NEED.ceilingFinish }),
      ]);
    });

    it('textured: 1/2 in. board at 24 in. fails; at 16 in. it passes; 5/8 in. at 24 in. passes', () => {
      expect(of(ceiling({ ceiling_finish: 'textured', ceiling_board: 'half_inch_gypsum', ceiling_framing_spacing: 24 }), 'RC-056')).toEqual([
        expect.objectContaining({ status: 'fail', values: { boardIn: 0.5, spacingIn: 24, minIn: 0.625 } }),
      ]);
      expect(of(ceiling({ ceiling_finish: 'textured', ceiling_board: 'half_inch_gypsum', ceiling_framing_spacing: 16 }), 'RC-056')).toEqual([]);
      expect(of(ceiling({ ceiling_finish: 'textured', ceiling_board: 'five_eighths_type_x', ceiling_framing_spacing: 24 }), 'RC-056')).toEqual([]);
    });

    it('3/8 in. board may carry neither texture nor insulation', () => {
      expect(of(ceiling({ ceiling_finish: 'textured', ceiling_board_thickness: 0.375, ceiling_framing_spacing: 16 }), 'RC-056')).toEqual([
        expect.objectContaining({ status: 'fail', values: { boardIn: 0.375, minIn: 0.5 } }),
      ]);
      expect(of(ceiling({ ceiling_finish: 'smooth', ceiling_insulated: true, ceiling_board_thickness: 0.375 }), 'RC-056')).toEqual([
        expect.objectContaining({ status: 'fail' }),
      ]);
      expect(of(ceiling({ ceiling_finish: 'smooth', ceiling_board_thickness: 0.375 }), 'RC-056')).toEqual([]);
    });

    it('textured with no framing spacing names it', () => {
      expect(of(ceiling({ ceiling_finish: 'textured', ceiling_board: 'half_inch_gypsum' }), 'RC-056')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.ceilingFramingSpacing }),
      ]);
    });
  });

  describe('RC-057 garage ceiling under rooms', () => {
    const garage = (code: Values) => run([roomA({ status: 'new', code }, 'garage')]);

    it('asks whether a habitable room is above (AC-EZD-622-2)', () => {
      expect(of(garage({}), 'RC-057')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'cannot_check', need: NEED.roomAboveGarage }),
      ]);
    });

    it('with a room above: 1/2 in. board fails, 5/8 in. Type X at 24 in. passes, at 32 in. fails', () => {
      expect(of(garage({ room_above_garage: true, ceiling_board: 'half_inch_gypsum', ceiling_framing_spacing: 24 }), 'RC-057')).toEqual([
        expect.objectContaining({ status: 'fail', values: { board: 'half_inch_gypsum' } }),
      ]);
      expect(of(garage({ room_above_garage: true, ceiling_board: 'five_eighths_type_x', ceiling_framing_spacing: 24 }), 'RC-057')).toEqual([]);
      expect(of(garage({ room_above_garage: true, ceiling_board: 'five_eighths_type_x', ceiling_framing_spacing: 32 }), 'RC-057')).toEqual([
        expect.objectContaining({ status: 'fail', values: { spacingIn: 32, maxIn: 24 } }),
      ]);
    });

    it('no room above passes; a room that is not a garage is not read', () => {
      expect(of(garage({ room_above_garage: false }), 'RC-057')).toEqual([]);
      expect(of(run([roomA({ status: 'new' }, 'bedroom')]), 'RC-057')).toEqual([]);
    });
  });

  describe('RC-065 wood and hardboard paneling', () => {
    const panelWall = (code: Values, layers?: Layer[]) =>
      run([roomA(), ...walls({ [W1]: { status: 'new', code, ...(layers ? { layers } : {}) } })]);

    it('3/16 in. paneling at 16 in. over 1/2 in. drywall passes', () => {
      expect(of(panelWall({ paneling_thickness: 0.1875, stud_spacing: 16 }), 'RC-065')).toEqual([]);
    });

    it('framing at 24 in. fails; paneling under 1/4 in. with no 3/8 in. backer fails', () => {
      expect(of(panelWall({ paneling_thickness: 0.25, stud_spacing: 24 }), 'RC-065')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail', values: { spacingIn: 24, maxIn: 16 } }),
      ]);
      const noBacker = [{ material: 'stud', thickness: 3.5 }];
      expect(of(panelWall({ paneling_thickness: 0.1875, stud_spacing: 16 }, noBacker), 'RC-065')).toEqual([
        expect.objectContaining({ status: 'fail', values: { panelingIn: 0.1875, backerIn: 0, minIn: 0.375 } }),
      ]);
      // 1/4 in. paneling needs no backer.
      expect(of(panelWall({ paneling_thickness: 0.25, stud_spacing: 16 }, noBacker), 'RC-065')).toEqual([]);
    });

    it('a wall finished in paneling with no thickness or spacing names the value (AC-EZD-622-2)', () => {
      expect(of(panelWall({ finish_material: 'Wood paneling' }), 'RC-065')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.panelingThickness }),
      ]);
      expect(of(panelWall({ paneling_thickness: 0.25 }), 'RC-065')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.studSpacing }),
      ]);
    });
  });

  describe('RC-075 attic vent area', () => {
    // 1,500 sq ft of attic: 1/150 is 10 sq ft, 1,440 sq in.
    const changed = (project: Values) => run([roomA(), hatch(22, 30)], project);
    const attic = { attic_present: true, attic_area: 1500, attic_vent_area_existing: 1000 };

    it('fails under 1/150 of the attic area and passes at it', () => {
      expect(of(changed({ ...attic, attic_vent_area_new: 400 }), 'RC-075')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'fail', values: { ventSqIn: 1400, requiredSqIn: 1440 } }),
      ]);
      expect(of(changed({ ...attic, attic_vent_area_new: 440 }), 'RC-075')).toEqual([]);
    });

    it('names each value not set, once, on the room (AC-EZD-622-2)', () => {
      expect(of(changed({ attic_present: true }), 'RC-075')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'cannot_check', need: NEED.atticArea }),
      ]);
      expect(of(changed({ attic_present: true, attic_area: 1500 }), 'RC-075')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.atticVentExisting }),
      ]);
      expect(of(changed({ ...attic }), 'RC-075')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.atticVentNew }),
      ]);
    });

    it('no attic passes; a remodel that does not change the attic is not read', () => {
      expect(of(changed({ attic_present: false }), 'RC-075')).toEqual([]);
      expect(of(run([roomA(), ...walls({ [W1]: { status: 'new' } })], {}), 'RC-075')).toEqual([]);
    });
  });

  describe('RC-079 attic access required', () => {
    const removed = (project: Values, more: ModelObject[] = []) =>
      run([roomA(), hatch(22, 30, { status: 'demo' }), ...more], project);

    it('asks whether there is an attic when the only access is removed (AC-EZD-622-2)', () => {
      expect(of(removed({}), 'RC-079')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'cannot_check', need: NEED.atticPresent }),
      ]);
    });

    it('fails with an attic and no access left; passes with another access or no attic', () => {
      expect(of(removed({ attic_present: true }), 'RC-079')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'fail', values: { access: false } }),
      ]);
      const other = { ...hatch(22, 30, { status: 'existing', center: { x: 30, y: 30 } }), id: uid(501) } as ModelObject;
      expect(of(removed({ attic_present: true }, [other]), 'RC-079')).toEqual([]);
      expect(of(removed({ attic_present: false }), 'RC-079')).toEqual([]);
    });

    it('a remodel that touches no ceiling, hall or access is not read', () => {
      expect(of(run([roomA(), ...walls({ [W1]: { status: 'new' } })], { attic_present: true }), 'RC-079')).toEqual([]);
    });
  });

  // EZD-654 (Q-0789): these run on the fireplace (fireplace-rules.test.ts); a project with no fireplace raises none.
  it('RC-084, RC-087, RC-088, RC-092 and RC-100 (fireplace) raise none on a project with no fireplace', () => {
    const res = run([roomA({ status: 'new' }, 'living'), ...walls({ [W1]: { status: 'new' } })]);
    for (const id of ['RC-084', 'RC-087', 'RC-088', 'RC-092', 'RC-100']) {
      expect(of(res, id), id).toEqual([]);
      expect(FBC_R_CONSTRUCTION_2_NOT_CHECKED, id).not.toContain(id);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Reminders (AC-EZD-622-3): each appears once when its trigger object exists and not otherwise.

type Case = [string, () => ModelObject[], () => ModelObject[]];
const newDrywallWall = () => [roomA(), ...walls({ [W1]: { status: 'new' } })];
const noDrywallWall = () => [roomA(), ...walls({ [W1]: { status: 'new', layers: [{ material: 'stud', thickness: 3.5 }] } })];
const light = (status = 'new') => thing(31, 'device', 'recessed_light', { status });
const REMINDERS: Case[] = [
  ['RC-055', newDrywallWall, noDrywallWall],
  ['RC-058', () => [roomA(), area('soffit')], () => [roomA(), area('soffit', 'existing')]],
  ['RC-059', newDrywallWall, () => [roomA(), ...walls()]],
  [
    'RC-060',
    () => [roomA({ framing: { known: 'full_demo', lines: [] } })],
    () => [roomA({ framing: { known: 'new_construction', lines: [] } })],
  ],
  ['RC-061', () => [roomA(), ...walls(), tileLayout('wall')], () => [roomA(), ...walls(), tileLayout('floor')]],
  [
    'RC-063',
    () => [roomA({ status: 'new', floorFinish: 'Porcelain tile' })],
    () => [roomA({ status: 'new', floorFinish: 'Carpet' })],
  ],
  [
    'RC-066',
    () => [roomA(), ...walls({ [W1]: { status: 'new' } })],
    // Existing outer walls, not re-insulated.
    () => [roomA(), ...walls()],
  ],
  ['RC-067', () => [roomA(), ...walls(), opening()], () => [roomA(), ...walls(), opening('existing')]],
  [
    'RC-068',
    () => [roomA({ ceilingType: 'vaulted' }), light()],
    () => [roomA({ ceilingType: 'flat' }), light()],
  ],
  ['RC-069', () => [roomA(), light()], () => [roomA(), light('existing')]],
  ['RC-070', () => [roomA(), hatch(22, 30)], () => [roomA(), hatch(22, 30, { status: 'existing' })]],
  ['RC-073', () => [roomA({ status: 'new' })], () => [roomA()]],
  [
    'RC-074',
    () => [roomA({ ceilingType: 'single_slope' }), light()],
    () => [roomA({ ceilingType: 'tray' }), light()],
  ],
  [
    'RC-076',
    () => [roomA({ status: 'new', code: { ceiling_insulated: true } })],
    () => [roomA({ status: 'new', code: { ceiling_insulated: false } })],
  ],
  [
    'RC-082',
    () => [roomA(), fixture(340, 'hood', { x: 60, y: 10 }, { width: 30, depth: 20 })],
    () => [roomA(), fixture(340, 'hood', { x: 60, y: 10 }, { width: 30, depth: 20 }, { status: 'existing' })],
  ],
];

// EZD-654 (Q-0789): the fireplace Reminders RC-083 to RC-108 appear with a New fireplace (FIREPLACE_REMINDERS below).
const NEVER_REMINDERS = ['RC-072', 'RC-077', 'RC-078'];

// EZD-654 (Settled "Reminder triggers and RC-051"): each fireplace Reminder, on a New fireplace of the construction its
// applies_to names, and not on an existing one.
type FireplaceOpts = { construction?: string; status?: string };
const fireplace = (o: FireplaceOpts = {}): ModelObject =>
  ({
    id: uid(654),
    type: 'fireplace',
    data: {
      geometry: { center: { x: 60, y: 28 }, axis: { x: -1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        construction: o.construction ?? 'masonry',
        fuel: 'wood',
        openingWidth: 36,
        openingHeight: 24,
        hearthFront: 20,
        hearthSides: 12,
        chimney: 'masonry',
        surround: 'other',
        glassDoors: false,
        exteriorAir: false,
        fireboxDepth: null,
        rumford: null,
        hearthThickness: null,
        extensionThickness: null,
        fireboxFloorAbove: null,
        mantelHeight: null,
        mantelProjection: null,
        nearestTrim: null,
        manufacturerModel: null,
      },
    },
  }) as ModelObject;
const fireplaceCase = (id: string, construction: string): Case => [
  id,
  () => [roomA(), fireplace({ construction })],
  () => [roomA(), fireplace({ construction, status: 'existing' })],
];
const FIREPLACE_REMINDERS: Case[] = [
  ...['RC-083', 'RC-085', 'RC-086', 'RC-090', 'RC-091', 'RC-094', 'RC-095', 'RC-097', 'RC-098', 'RC-099', 'RC-107', 'RC-108'].map(
    (id) => fireplaceCase(id, 'masonry'),
  ),
  fireplaceCase('RC-096', 'masonry_heater'),
  ...['RC-101', 'RC-102', 'RC-103', 'RC-104', 'RC-105', 'RC-106'].map((id) => fireplaceCase(id, 'factory_built')),
];
REMINDERS.push(...FIREPLACE_REMINDERS);

describe('EZD-622 Reminders', () => {
  it('every Reminder in the range is either triggered from the model or listed as not checked', () => {
    const reminders = RANGE.filter((r) => r.type === 'Reminder').map((r) => r.id);
    expect(reminders).toHaveLength(37);
    expect([...REMINDERS.map(([id]) => id), ...NEVER_REMINDERS].sort()).toEqual(reminders);
    for (const id of NEVER_REMINDERS) expect(FBC_R_CONSTRUCTION_2_NOT_CHECKED, id).toContain(id);
  });

  for (const [id, present, absent] of REMINDERS) {
    it(`${id} appears once when its trigger object exists and not otherwise`, () => {
      const shown = of(run(present()), id);
      expect(shown, id).toHaveLength(1);
      expect(shown[0]?.status).toBe('reminder');
      expect(of(run(absent()), id), id).toEqual([]);
    });
  }

  it('the Reminders the model cannot trigger never appear', () => {
    const busy = [
      roomA({ status: 'new', ceilingType: 'vaulted', code: { ceiling_insulated: true } }, 'living'),
      ...walls({ [W1]: { status: 'new' }, [W4]: { status: 'new' } }),
      opening(),
      hatch(22, 30),
      light(),
      area('soffit'),
    ];
    const res = run(busy, { attic_present: true });
    for (const id of NEVER_REMINDERS) expect(of(res, id), id).toEqual([]);
  });

  it('a Reminder shows once however many objects trigger it', () => {
    const many = [roomA(), light(), thing(32, 'device', 'recessed_light'), thing(33, 'duct_run', null)];
    expect(of(run(many), 'RC-069')).toHaveLength(1);
  });
});
