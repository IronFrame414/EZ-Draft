// EZD-621 (AC-EZD-621-1 to -4; vault/build/assumptions/EZD-621.md): Florida Residential construction chapters, RC-001
// to RC-054. Expected numbers come only from each rule's catalog check text (vault/spec/code-rules.json): RC-016 2x4
// (3-1/2 in.) at 16 or 24 in. o.c.; RC-020 10 ft (120 in.); RC-026 1/3 of the wall thickness, 8 in. behind, 4 ft long,
// lintel over 12 in.; RC-047 1/4 in. per side; RC-054 3/8 in. board at 16 in., 1/2 in. walls 24 in. and ceilings 16 in.,
// 5/8 in. at 24 in. Wind and approval values are the user's own entries. The fixture room A is 10' x 10' (120" x 120")
// with walls 1 to 4 (wall 1 along y = 0, wall 2 along x = 120); room B lies east of wall 2, so wall 2 is interior.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj, uid, F1, F2 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { en } from '../../server/messages/catalogs/en';
import {
  FBC_R_CONSTRUCTION_1_META,
  FBC_R_CONSTRUCTION_1_NEED,
  FBC_R_CONSTRUCTION_1_NOT_CHECKED,
  FBC_R_CONSTRUCTION_1_RULES,
  fbcConstruction1RuleSets,
  parseApprovedSize,
} from './fbc-construction-rules';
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
const RANGE = catalog.filter((r) => /^RC-0([0-4]\d|5[0-4])$/.test(r.id));

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(fbcConstruction1RuleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const NEED = FBC_R_CONSTRUCTION_1_NEED;

// ---------------------------------------------------------------------------------------------------------------
// Fixtures.

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const ROOM_B = uid(101);
const W1 = uid(1);
const W2 = uid(2);
const WIN = uid(200);
const WIN2 = uid(202);
const DOOR = uid(201);
const NOTE = uid(300);

const withCode = <T extends ModelObject>(o: T, code: Values): T => ({ ...o, data: { ...o.data, code } }) as T;

type Layer = { material: string; thickness: number };
const DEFAULT_LAYERS: Layer[] = [
  { material: 'drywall', thickness: 0.5 },
  { material: 'stud', thickness: 3.5 },
  { material: 'drywall', thickness: 0.5 },
];
type WallOpts = { status?: string; bearing?: boolean; layers?: Layer[]; height?: number; code?: Values };
// Room A's four walls (status existing unless overridden), wall 1 along y = 0.
function walls(over: Record<string, WallOpts> = {}, level = F1): ModelObject[] {
  return chain(1, rect(120, 120), 'right', level).map((w) => {
    const o = over[w.id] ?? {};
    const layers = o.layers ?? DEFAULT_LAYERS;
    const obj = {
      ...w,
      data: {
        ...w.data,
        status: o.status ?? 'existing',
        attributes: {
          ...w.data.attributes,
          height: o.height ?? 96,
          bearing: o.bearing ?? false,
          layers,
          thickness: layers.reduce((s, l) => s + l.thickness, 0),
        },
      },
    } as ModelObject;
    return o.code ? withCode(obj, o.code) : obj;
  });
}

function room(id: string, ring: Point[], roomType: string | null, o: { status?: string; code?: Values; level?: string } = {}) {
  const r = roomObj(id, ring, roomType ?? 'Room', o.level ?? F1);
  const obj = {
    ...r,
    data: { ...r.data, status: o.status ?? 'existing', attributes: { ...r.data.attributes, roomType } },
  } as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
const roomA = (o: Parameters<typeof room>[3] = {}, type: string | null = 'bedroom') => room(ROOM_A, rect(120, 120), type, o);
// Room B east of wall 2 (wall 2 is 4-1/2 in. thick, on the east side of x = 120).
const roomB = (o: Parameters<typeof room>[3] = {}) => room(ROOM_B, rect(120, 120, 124.5, 0), 'living', o);

type OpeningOpts = {
  status?: string;
  code?: Values;
  width?: number;
  height?: number;
  ro?: { width: number; height: number };
  impactRating?: string;
  shutterType?: string | null;
};
function opening(id: string, kind: 'door' | 'window', host: string, center: Point, o: OpeningOpts = {}): ModelObject {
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
        roughOpening: o.ro ?? { width: width + 2, height: height + 2 },
        sillHeight: kind === 'door' ? 0 : 36,
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: o.impactRating ?? 'not_rated',
        shutterType: o.shutterType ?? null,
        roughOpeningMode: 'typed',
      },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
// A window or door in wall 1 (outer), centered at x = 60; one in wall 2 (interior once room B is drawn).
const windowA = (o: OpeningOpts = {}, id = WIN, at = 60) => opening(id, 'window', W1, { x: at, y: -2 }, o);
const doorA = (o: OpeningOpts = {}) => opening(DOOR, 'door', W1, { x: 60, y: -2 }, o);
const doorW2 = (o: OpeningOpts = {}) => opening(DOOR, 'door', W2, { x: 122, y: 60 }, o);

const floor = (id: string, order: number): ModelObject =>
  ({ id, type: 'floor', data: { name: `Floor ${order}`, order } }) as unknown as ModelObject;
const TWO_FLOORS = [floor(F1, 1), floor(F2, 2)];

// A thing at a point in room A: a fixture, device, utility point, duct run, hvac or beam.
function thing(
  id: number,
  type: string,
  kind: string | null,
  o: { status?: string; level?: string; at?: Point; code?: Values } = {},
): ModelObject {
  const obj = {
    id: uid(id),
    type,
    data: {
      geometry: { point: o.at ?? { x: 30, y: 30 } },
      status: o.status ?? 'new',
      level: o.level ?? F1,
      attributes: kind === null ? {} : { kind },
    },
  } as unknown as ModelObject;
  return o.code ? withCode(obj, o.code) : obj;
}
const soffit = (status = 'new', level = F1): ModelObject =>
  ({
    id: uid(400),
    type: 'soffit',
    data: { geometry: { boundary: rect(24, 120) }, status, level, attributes: { dropHeight: 12 } },
  }) as unknown as ModelObject;

function note(action: 'delete' | 'demo' | 'opening', wallId: string, letterOnFile: boolean): ModelObject {
  return {
    id: NOTE,
    type: 'engineer_note',
    data: {
      geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
      status: 'existing',
      level: F1,
      attributes: {
        wallId,
        action,
        engineerName: letterOnFile ? 'A. Engineer, PE' : '',
        approvedText: letterOnFile ? 'Header 2-2x12 per letter' : '',
        fileId: null,
        letterOnFile,
      },
    },
  } as unknown as ModelObject;
}

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-621 catalog and registry (AC-EZD-621-4)', () => {
  it('the range holds 6 Automatic, 11 Needs data and 37 Reminder rules', () => {
    expect(RANGE).toHaveLength(54);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([6, 11, 37]);
  });

  it('a test fails if any catalog id in the range has no registered rule, in either edition', () => {
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      expect(RANGE.map((r) => r.id).filter((id) => !ids.has(id)), edition).toEqual([]);
    }
  });

  it('type, trigger, both sections and the url are the catalog\'s', () => {
    const typeOf = (t: string) => ({ Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' })[t];
    expect(Object.keys(FBC_R_CONSTRUCTION_1_META)).toEqual(RANGE.map((r) => r.id));
    for (const c of RANGE) {
      const rule = FBC_R_CONSTRUCTION_1_RULES.find((r) => r.id === c.id);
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

  it('every result starts not yet verified (R19), RC-016 (source Unverified) included', () => {
    expect(RANGE.find((r) => r.id === 'RC-016')?.source).toBe('Unverified');
    const w = walls({ [W2]: { status: 'new' } });
    const res = of(run([roomA(), roomB(), ...w]), 'RC-016');
    expect(res).toHaveLength(1);
    expect(res[0]?.unverified).toBe(true);
  });

  it('the never-run rules are listed as not checked, for both editions', () => {
    for (const edition of [FBC8, FBC9]) {
      const listed = notCheckedRuleIds(edition);
      for (const id of FBC_R_CONSTRUCTION_1_NOT_CHECKED) expect(listed, id).toContain(id);
    }
  });

  it('each value a rule names is the inspector\'s or project settings\' own field words', () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.code_object.field.') || k.startsWith('office.code_project.field.'))
        .map(([, v]) => v),
    );
    for (const [k, v] of Object.entries(NEED)) expect(labels.has(v), k).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Automatic rules (AC-EZD-621-1).

describe('EZD-621 Automatic rules', () => {
  describe('RC-015 bearing wall work (Settled row 1)', () => {
    const bearingW1 = (o: WallOpts = {}) => walls({ [W1]: { bearing: true, ...o } });

    it('a new opening on a bearing wall fails on the wall, as a warning, until the letter is on file', () => {
      const res = of(run([roomA(), ...bearingW1(), windowA()]), 'RC-015');
      expect(res).toHaveLength(1);
      expect(res[0]).toMatchObject({ objectId: W1, status: 'fail', severity: 'warning', values: { action: 'opening' } });
      // The note without the tick: still one warning, on the wall.
      expect(of(run([roomA(), ...bearingW1(), windowA(), note('opening', W1, false)]), 'RC-015')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail' }),
      ]);
    });

    it('passes when the note has "Engineer letter on file" ticked', () => {
      expect(of(run([roomA(), ...bearingW1(), windowA(), note('opening', W1, true)]), 'RC-015')).toEqual([]);
    });

    it('a new opening on a nonbearing wall, or an existing opening on a bearing wall, raises none', () => {
      expect(of(run([roomA(), ...walls(), windowA()]), 'RC-015')).toEqual([]);
      expect(of(run([roomA(), ...bearingW1(), windowA({ status: 'existing' })]), 'RC-015')).toEqual([]);
    });

    it('a Demo bearing wall is reported on its note until ticked', () => {
      const demo = bearingW1({ status: 'demo' });
      const res = of(run([roomA(), ...demo, note('demo', W1, false)]), 'RC-015');
      expect(res).toEqual([
        expect.objectContaining({ objectId: NOTE, status: 'fail', severity: 'warning', values: { action: 'demo' } }),
      ]);
      expect(of(run([roomA(), ...demo, note('demo', W1, true)]), 'RC-015')).toEqual([]);
    });

    it('a Demo bearing wall with no note is reported once on the room along it', () => {
      expect(of(run([roomA(), ...bearingW1({ status: 'demo' })]), 'RC-015')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'fail', severity: 'warning', values: { action: 'demo' } }),
      ]);
      expect(of(run([roomA(), ...walls({ [W1]: { status: 'demo' } })]), 'RC-015')).toEqual([]);
    });

    it('a deleted bearing wall (only its note left) is reported on the note until ticked', () => {
      // Nothing else in the drawing is new or demolished, so the note is listed as a note, not a warning.
      expect(of(run([roomA(), note('delete', uid(99), false)]), 'RC-015')).toEqual([
        expect.objectContaining({ objectId: NOTE, status: 'fail', severity: 'note', values: { action: 'delete' } }),
      ]);
      expect(of(run([roomA(), note('delete', uid(99), true)]), 'RC-015')).toEqual([]);
    });
  });

  describe('RC-020 fireblocking in walls taller than 10 ft', () => {
    it('fails for a new framed wall over 120 in. and passes at 120 in.', () => {
      expect(of(run([roomA(), ...walls({ [W1]: { status: 'new', height: 121 } })]), 'RC-020')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail', values: { heightIn: 121, maxIn: 120 } }),
      ]);
      expect(of(run([roomA(), ...walls({ [W1]: { status: 'new', height: 120 } })]), 'RC-020')).toEqual([]);
    });

    it('an existing tall wall is not new work', () => {
      expect(of(run([roomA(), ...walls({ [W1]: { height: 144 } })]), 'RC-020')).toEqual([]);
    });
  });

  describe('RC-027 lintel at a new masonry opening', () => {
    it('fails for a new opening in a masonry wall; none in a wall marked not masonry', () => {
      const masonry = walls({ [W1]: { code: { masonry_wall: true } } });
      expect(of(run([roomA(), ...masonry, windowA()]), 'RC-027')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'fail', values: { lintel: true } }),
      ]);
      const framed = walls({ [W1]: { code: { masonry_wall: false } } });
      expect(of(run([roomA(), ...framed, windowA()]), 'RC-027')).toEqual([]);
    });

    it('with Masonry wall not set it is asked for once, on the wall', () => {
      const res = of(run([roomA(), ...walls(), windowA(), windowA({}, WIN2, 20)]), 'RC-027');
      expect(res).toEqual([
        expect.objectContaining({ objectId: W1, status: 'cannot_check', need: NEED.masonryWall }),
      ]);
    });
  });

  describe('RC-042 windborne debris protection (Settled row 3)', () => {
    const wbd = { wind_borne_debris: true };
    it('fails for a new exterior window not impact rated and with no shutter', () => {
      expect(of(run([roomA(), ...walls(), windowA()], wbd), 'RC-042')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'fail' }),
      ]);
    });

    it('passes when impact rated or given a shutter', () => {
      expect(of(run([roomA(), ...walls(), windowA({ impactRating: 'impact_rated' })], wbd), 'RC-042')).toEqual([]);
      const shuttered = windowA({ impactRating: 'shutter', shutterType: 'accordion' });
      expect(of(run([roomA(), ...walls(), shuttered], wbd), 'RC-042')).toEqual([]);
    });

    it('a replacement in an existing opening counts; an existing window that is not one does not', () => {
      const replaced = windowA({ status: 'existing', code: { replacement_in_existing_opening: true } });
      expect(of(run([roomA(), ...walls(), replaced], wbd), 'RC-042')).toHaveLength(1);
      expect(of(run([roomA(), ...walls(), windowA({ status: 'existing' })], wbd), 'RC-042')).toEqual([]);
    });

    it('outside the region none; with the region not set it is asked for on the anchor room', () => {
      expect(of(run([roomA(), ...walls(), windowA()], { wind_borne_debris: false }), 'RC-042')).toEqual([]);
      expect(of(run([roomA(), ...walls(), windowA()]), 'RC-042')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'cannot_check', need: NEED.windBorneDebris }),
      ]);
    });

    it('a door is glazed by its glazed area: not set, it is asked for; zero, none', () => {
      expect(of(run([roomA(), ...walls(), doorA()], wbd), 'RC-042')).toEqual([
        expect.objectContaining({ objectId: DOOR, status: 'cannot_check', need: NEED.glazedArea }),
      ]);
      expect(of(run([roomA(), ...walls(), doorA({ code: { glazed_area: 0 } })], wbd), 'RC-042')).toEqual([]);
      expect(of(run([roomA(), ...walls(), doorA({ code: { glazed_area: 6 } })], wbd), 'RC-042')).toHaveLength(1);
    });
  });

  describe('RC-047 perimeter sealant joint in a masonry opening', () => {
    const masonry = () => walls({ [W1]: { code: { masonry_wall: true } } });
    it('passes at 1/4 in. per side and fails above it', () => {
      const tight = windowA({ ro: { width: 36.5, height: 48.5 } });
      // The app's automatic rough opening for a window adds 1/2 in. (1/4 in. a side): no result.
      expect(of(run([roomA(), ...masonry(), tight]), 'RC-047')).toEqual([]);
      const loose = windowA({ ro: { width: 38, height: 48.5 } });
      expect(of(run([roomA(), ...masonry(), loose]), 'RC-047')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'fail', values: { jointIn: 1, maxIn: 0.25 } }),
      ]);
    });

    it('a window in a wall that is not masonry raises none', () => {
      const framed = walls({ [W1]: { code: { masonry_wall: false } } });
      expect(of(run([roomA(), ...framed, windowA()]), 'RC-047')).toEqual([]);
    });
  });

  // EZD-652 (Q-0789): RC-031 runs on the glass block wall and window (glass-block-rules.test.ts); a New framed wall and
  // a window with no glass block raise none.
  it('RC-031 interior glass block panel: a wall or window with no glass block raises none', () => {
    expect(of(run([roomA(), ...walls({ [W1]: { status: 'new' } }), windowA()]), 'RC-031')).toEqual([]);
    expect(FBC_R_CONSTRUCTION_1_NOT_CHECKED).not.toContain('RC-031');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Needs data rules (AC-EZD-621-1, AC-EZD-621-2).

describe('EZD-621 Needs data rules', () => {
  describe('RC-001 HVHZ uses Chapter 44', () => {
    it('fails in the HVHZ, passes out of it, and asks for the County when the flag is not known', () => {
      expect(of(run([roomA({ status: 'new' })], { hvhz: true }), 'RC-001')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'fail' }),
      ]);
      expect(of(run([roomA({ status: 'new' })], { hvhz: false }), 'RC-001')).toEqual([]);
      expect(of(run([roomA({ status: 'new' })]), 'RC-001')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: 'County' }),
      ]);
    });
  });

  describe('RC-016 nonbearing partition framing (2x4 at 16 or 24 in.)', () => {
    const partition = (o: WallOpts) => [roomA(), roomB(), ...walls({ [W2]: { status: 'new', ...o } })];
    it('passes at 16 and 24 in., fails at 32 in., and asks for Stud spacing', () => {
      expect(of(run(partition({ code: { stud_spacing: 16 } })), 'RC-016')).toEqual([]);
      expect(of(run(partition({ code: { stud_spacing: 24 } })), 'RC-016')).toEqual([]);
      expect(of(run(partition({ code: { stud_spacing: 32 } })), 'RC-016')).toEqual([
        expect.objectContaining({ objectId: W2, status: 'fail', values: { spacingIn: 32, maxIn: 24 } }),
      ]);
      expect(of(run(partition({})), 'RC-016')).toEqual([
        expect.objectContaining({ objectId: W2, status: 'cannot_check', need: NEED.studSpacing }),
      ]);
    });

    it('a 2x3 partition fails; an outer, bearing or steel wall is not a wood partition', () => {
      const twoByThree = [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 2.5 },
        { material: 'drywall', thickness: 0.5 },
      ];
      // Room B moves with the thinner wall so wall 2 stays between the rooms.
      const res = of(
        run([
          roomA(),
          room(ROOM_B, rect(120, 120, 123.5, 0), 'living'),
          ...walls({ [W2]: { status: 'new', layers: twoByThree, code: { stud_spacing: 16 } } }),
        ]),
        'RC-016',
      );
      expect(res).toEqual([expect.objectContaining({ status: 'fail', values: { studDepthIn: 2.5, requiredIn: 3.5 } })]);
      expect(of(run([roomA(), ...walls({ [W1]: { status: 'new' } })]), 'RC-016')).toEqual([]);
      expect(of(run(partition({ bearing: true })), 'RC-016')).toEqual([]);
      expect(of(run(partition({ code: { framing_material: 'metal' } })), 'RC-016')).toEqual([]);
    });
  });

  describe('RC-025 nonbearing steel studs', () => {
    const steel = (code: Values, bearing = false) => [
      roomA(),
      roomB(),
      ...walls({ [W2]: { status: 'new', bearing, code: { framing_material: 'metal', ...code } } }),
    ];
    it('asks for the stud gauge or standard, passes on S220, fails on S240 for a nonbearing wall', () => {
      expect(of(run(steel({})), 'RC-025')).toEqual([
        expect.objectContaining({ objectId: W2, status: 'cannot_check', need: NEED.studGauge }),
      ]);
      expect(of(run(steel({ stud_gauge: '25 ga, AISI S220' })), 'RC-025')).toEqual([]);
      expect(of(run(steel({ stud_gauge: 'AISI S240' })), 'RC-025')).toEqual([
        expect.objectContaining({ status: 'fail', values: { standard: 'S240', required: 'S220' } }),
      ]);
      expect(of(run(steel({ stud_gauge: 'AISI S240' }, true)), 'RC-025')).toEqual([]);
    });

    it('a wood partition is not checked', () => {
      expect(of(run([roomA(), roomB(), ...walls({ [W2]: { status: 'new' } })]), 'RC-025')).toEqual([]);
    });
  });

  describe('RC-026 chases in masonry walls', () => {
    const block = (code: Values, thickness = 12) =>
      walls({ [W1]: { layers: [{ material: 'stud', thickness }], code: { masonry_wall: true, ...code } } });
    it('passes within 1/3 depth, 8 in. behind and 12 in. wide', () => {
      expect(of(run([roomA(), ...block({ recess_depth: 3, recess_width: 12 })]), 'RC-026')).toEqual([]);
    });

    it('fails deeper than 1/3 of the wall, with less than 8 in. behind, longer than 4 ft, or wider than 12 in.', () => {
      expect(of(run([roomA(), ...block({ recess_depth: 5, recess_width: 12 })]), 'RC-026')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail', values: { depthIn: 5, maxIn: 4 } }),
      ]);
      expect(of(run([roomA(), ...block({ recess_depth: 3, recess_width: 12 }, 9)]), 'RC-026')).toEqual([
        expect.objectContaining({ values: { behindIn: 6, requiredIn: 8 } }),
      ]);
      expect(of(run([roomA(), ...block({ recess_depth: 3, recess_width: 50 })]), 'RC-026')).toEqual([
        expect.objectContaining({ values: { widthIn: 50, maxIn: 48 } }),
      ]);
      expect(of(run([roomA(), ...block({ recess_depth: 3, recess_width: 14.5 })]), 'RC-026')).toEqual([
        expect.objectContaining({ values: { widthIn: 14.5, lintelOverIn: 12 } }),
      ]);
    });

    it('names the recess value not set; a wall not masonry is not checked', () => {
      expect(of(run([roomA(), ...block({ recess_depth: 3 })]), 'RC-026')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.recessWidth }),
      ]);
      expect(of(run([roomA(), ...block({ recess_width: 10 })]), 'RC-026')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.recessDepth }),
      ]);
      const plain = walls({ [W1]: { code: { recess_depth: 3, recess_width: 10 } } });
      expect(of(run([roomA(), ...plain]), 'RC-026')).toEqual([]);
    });
  });

  describe('RC-036 design pressure rating', () => {
    const site = { vult: 160, exposure_category: 'c', mean_roof_height: 15 };
    const rated = (rating: number) =>
      windowA({ code: { wall_zone: 'zone_5', required_design_pressure: 40, design_pressure_rating: rating } });
    it('passes when the rating meets the required pressure and fails below it', () => {
      expect(of(run([roomA(), ...walls(), rated(40)], site), 'RC-036')).toEqual([]);
      expect(of(run([roomA(), ...walls(), rated(30)], site), 'RC-036')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'fail', values: { ratingPsf: 30, requiredPsf: 40 } }),
      ]);
    });

    it('names each value not set: the site values on the anchor room, the opening values on the opening', () => {
      expect(of(run([roomA(), ...walls(), rated(50)], {}), 'RC-036')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, status: 'cannot_check', need: NEED.vult }),
      ]);
      expect(of(run([roomA(), ...walls(), windowA()], site), 'RC-036')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'cannot_check', need: NEED.wallZone }),
      ]);
      const noRating = windowA({ code: { wall_zone: 'zone_4', required_design_pressure: 40 } });
      expect(of(run([roomA(), ...walls(), noRating], site), 'RC-036')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'cannot_check', need: NEED.designPressureRating }),
      ]);
    });
  });

  describe('RC-037 product approval and label', () => {
    it('passes on a Florida approval or NOA number, fails on other text, and asks for it', () => {
      const w = (v?: string) => windowA(v === undefined ? {} : { code: { product_approval: v } });
      expect(of(run([roomA(), ...walls(), w('FL12345.1')]), 'RC-037')).toEqual([]);
      expect(of(run([roomA(), ...walls(), w('NOA 21-0517.03')]), 'RC-037')).toEqual([]);
      expect(of(run([roomA(), ...walls(), w('21-0517.03')]), 'RC-037')).toEqual([]);
      expect(of(run([roomA(), ...walls(), w('pending')]), 'RC-037')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'fail', values: { approval: 'pending' } }),
      ]);
      expect(of(run([roomA(), ...walls(), w()]), 'RC-037')).toEqual([
        expect.objectContaining({ objectId: WIN, status: 'cannot_check', need: NEED.productApproval }),
      ]);
    });

    it('an existing or interior opening is not checked', () => {
      const approval = { code: {} };
      expect(of(run([roomA(), ...walls(), windowA({ status: 'existing', ...approval })]), 'RC-037')).toEqual([]);
      expect(of(run([roomA(), roomB(), ...walls(), doorW2()]), 'RC-037')).toEqual([]);
    });
  });

  describe('RC-038 unit size within the approved size', () => {
    it('reads width x height in inches; passes within it, fails over it, and names it when not readable', () => {
      expect(parseApprovedSize('48 x 72')).toEqual({ width: 48, height: 72 });
      expect(parseApprovedSize('48" x 72"')).toEqual({ width: 48, height: 72 });
      expect(parseApprovedSize('large')).toBeNull();
      const w = (v?: string) => windowA(v === undefined ? {} : { code: { max_approved_size: v } });
      expect(of(run([roomA(), ...walls(), w('48 x 72')]), 'RC-038')).toEqual([]);
      expect(of(run([roomA(), ...walls(), w('30 x 72')]), 'RC-038')).toEqual([
        expect.objectContaining({
          status: 'fail',
          values: { widthIn: 36, heightIn: 48, maxWidthIn: 30, maxHeightIn: 72 },
        }),
      ]);
      expect(of(run([roomA(), ...walls(), w('large')]), 'RC-038')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.maxApprovedSize }),
      ]);
      expect(of(run([roomA(), ...walls(), w()]), 'RC-038')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.maxApprovedSize }),
      ]);
    });
  });

  describe('RC-054 gypsum thickness against framing spacing', () => {
    const newWall = (code: Values, board = 0.5) => [
      roomA(),
      ...walls({
        [W1]: {
          status: 'new',
          layers: [
            { material: 'drywall', thickness: board },
            { material: 'stud', thickness: 3.5 },
          ],
          code,
        },
      }),
    ];
    it('walls: 1/2 in. passes at 24 in. and fails at 32 in.; 3/8 in. fails above 16 in.', () => {
      expect(of(run(newWall({ stud_spacing: 24 })), 'RC-054')).toEqual([]);
      expect(of(run(newWall({ stud_spacing: 32 })), 'RC-054')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'fail', values: { boardIn: 0.5, spacingIn: 32, maxIn: 24 } }),
      ]);
      expect(of(run(newWall({ stud_spacing: 16 }, 0.375)), 'RC-054')).toEqual([]);
      expect(of(run(newWall({ stud_spacing: 24 }, 0.375)), 'RC-054')).toEqual([
        expect.objectContaining({ values: { boardIn: 0.375, spacingIn: 24, maxIn: 16 } }),
      ]);
      expect(of(run(newWall({})), 'RC-054')).toEqual([
        expect.objectContaining({ objectId: W1, status: 'cannot_check', need: NEED.studSpacing }),
      ]);
    });

    it('ceilings of a new room: 1/2 in. to 16 in., 5/8 in. to 24 in.; names spacing and board not set', () => {
      const ceiling = (code: Values) => [roomA({ status: 'new', code })];
      expect(of(run(ceiling({ ceiling_framing_spacing: 16, ceiling_board: 'half_inch_gypsum' })), 'RC-054')).toEqual([]);
      expect(of(run(ceiling({ ceiling_framing_spacing: 24, ceiling_board: 'half_inch_gypsum' })), 'RC-054')).toEqual([
        expect.objectContaining({ objectId: ROOM_A, values: { boardIn: 0.5, spacingIn: 24, maxIn: 16 } }),
      ]);
      expect(of(run(ceiling({ ceiling_framing_spacing: 24, ceiling_board_thickness: 0.625 })), 'RC-054')).toEqual([]);
      expect(of(run(ceiling({})), 'RC-054')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.ceilingFramingSpacing }),
      ]);
      expect(of(run(ceiling({ ceiling_framing_spacing: 16 })), 'RC-054')).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: NEED.ceilingBoardThickness }),
      ]);
      expect(of(run([roomA({ status: 'existing' })]), 'RC-054')).toEqual([]);
    });
  });

  // EZD-650 (Q-0789): RC-040 runs on the garage door (garage-door-rules.test.ts).
  // EZD-652 (Q-0789): RC-030 and RC-032 run on the glass block wall and window (glass-block-rules.test.ts).
  it('RC-030 and RC-032 (glass block) raise none on a window and door with no glass block', () => {
    const res = run([roomA(), ...walls(), windowA({ code: { required_design_pressure: 40 } }), doorA()], {
      wind_borne_debris: true,
    });
    for (const id of ['RC-030', 'RC-032']) {
      expect(of(res, id), id).toEqual([]);
      expect(FBC_R_CONSTRUCTION_1_NOT_CHECKED, id).not.toContain(id);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Reminders (AC-EZD-621-3): each appears, once, when its trigger object exists and not otherwise.

const masonryW1 = () => walls({ [W1]: { code: { masonry_wall: true } } });
const framedW1 = () => walls({ [W1]: { code: { masonry_wall: false } } });
const tub = (level = F1, status = 'new') => thing(10, 'fixture', 'tub', { level, status });
const toilet = (at?: Point) => thing(11, 'fixture', 'toilet', { at });
const device = (level = F1, status = 'new') => thing(12, 'device', 'receptacle_duplex', { level, status });

// EZD-654: a New masonry fireplace with the given surround.
const veneerFireplace = (surround: string): ModelObject =>
  ({
    id: uid(654),
    type: 'fireplace',
    data: {
      geometry: { center: { x: 60, y: 28 }, axis: { x: -1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        construction: 'masonry',
        fuel: 'wood',
        openingWidth: 36,
        openingHeight: 24,
        hearthFront: 20,
        hearthSides: 12,
        chimney: 'masonry',
        surround,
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

const REMINDERS: ReadonlyArray<[id: string, present: () => ModelObject[], absent: () => ModelObject[]]> = [
  ['RC-002', () => [...TWO_FLOORS, tub(F2)], () => [...TWO_FLOORS, tub(F1)]],
  ['RC-004', () => [...TWO_FLOORS, device(F2)], () => [...TWO_FLOORS, device(F1)]],
  ['RC-007', () => [...TWO_FLOORS, soffit('new', F1)], () => [...TWO_FLOORS, soffit('new', F2)]],
  ['RC-008', () => [roomA(), ...walls({ [W1]: { status: 'new' } })], () => [roomA(), ...walls()]],
  [
    'RC-009',
    () => [...TWO_FLOORS, room(ROOM_A, rect(120, 120), 'bath', { status: 'new', level: F2 })],
    () => [...TWO_FLOORS, room(ROOM_A, rect(120, 120), 'bath', { status: 'new', level: F1 })],
  ],
  ['RC-010', () => [roomA({}, 'bath'), toilet()], () => [...TWO_FLOORS, thing(11, 'fixture', 'toilet', { level: F2 })]],
  ['RC-011', () => [roomA({}, 'bath'), toilet()], () => [roomA({}, 'bath'), device()]],
  ['RC-012', () => [roomA({}, 'bath'), toilet()], () => [roomA({}, 'garage'), toilet()]],
  ['RC-013', () => [...walls({ [W1]: { status: 'new' } })], () => [...walls()]],
  [
    'RC-014',
    () => [...walls({ [W1]: { status: 'new' } })],
    () => [...walls({ [W1]: { status: 'new', code: { framing_material: 'metal' } } })],
  ],
  ['RC-017', () => [roomA(), device()], () => [roomA(), soffit()]],
  ['RC-018', () => [roomA(), thing(13, 'duct_run', null)], () => [roomA(), device()]],
  [
    'RC-019',
    () => [roomA(), roomB(), ...walls({ [W2]: { status: 'new' } }), doorW2()],
    () => [roomA(), roomB(), ...walls(), doorW2()],
  ],
  ['RC-021', () => [roomA(), soffit()], () => [roomA(), soffit('existing')]],
  ['RC-022', () => [roomA(), device()], () => [roomA(), device(F1, 'existing')]],
  ['RC-023', () => [roomA(), soffit()], () => [roomA(), soffit('existing')]],
  [
    'RC-024',
    () => [...walls({ [W1]: { status: 'new', bearing: true, code: { framing_material: 'metal' } } })],
    () => [...walls({ [W1]: { status: 'new', bearing: true } })],
  ],
  ['RC-028', () => [roomA(), ...masonryW1(), windowA()], () => [roomA(), ...framedW1(), windowA()]],
  ['RC-029', () => [roomA(), ...masonryW1(), thing(14, 'beam', null)], () => [roomA(), ...framedW1(), thing(14, 'beam', null)]],
  ['RC-035', () => [roomA(), ...walls(), doorA()], () => [roomA(), ...walls(), doorA({ status: 'existing' })]],
  ['RC-043', () => [roomA(), ...walls(), windowA()], () => [roomA(), ...walls(), doorA({ code: { glazed_area: 0 } })]],
  ['RC-044', () => [roomA(), ...masonryW1(), windowA()], () => [roomA(), ...framedW1(), windowA()]],
  ['RC-045', () => [roomA(), ...framedW1(), windowA()], () => [roomA(), ...masonryW1(), windowA()]],
  [
    'RC-049',
    () => [roomA(), ...walls(), windowA({ status: 'existing', impactRating: 'shutter', shutterType: 'roll_down' })],
    () => [roomA(), ...walls(), windowA({ status: 'existing' })],
  ],
  [
    'RC-050',
    () => [roomA(), ...walls({ [W1]: { status: 'new', code: { finish_material: 'Wood paneling' } } })],
    () => [roomA(), ...walls({ [W1]: { status: 'new' } })],
  ],
  [
    'RC-052',
    () => [roomA(), ...walls({ [W1]: { status: 'new', code: { finish_material: 'Plaster' } } })],
    () => [roomA(), ...walls({ [W1]: { status: 'new', code: { finish_material: 'Wood paneling' } } })],
  ],
  [
    'RC-053',
    () => [...walls({ [W1]: { status: 'new' } })],
    () => [...walls({ [W1]: { status: 'new', code: { framing_material: 'metal' } } })],
  ],
  // EZD-652 (Q-0789): the glass block Reminders, on a New wall with a Glass block layer.
  [
    'RC-033',
    () => [...walls({ [W1]: { status: 'new', layers: [{ material: 'glass_block', thickness: 4 }] } })],
    () => [...walls({ [W1]: { status: 'new' } })],
  ],
  [
    'RC-034',
    () => [...walls({ [W1]: { status: 'new', layers: [{ material: 'glass_block', thickness: 4 }] } })],
    () => [...walls({ [W1]: { status: 'new' } })],
  ],  // EZD-654 (Q-0789; Settled "Reminder triggers and RC-051"): a New fireplace with a masonry veneer surround.
  ['RC-051', () => [roomA(), veneerFireplace('masonry_veneer')], () => [roomA(), veneerFireplace('tile')]],
];

// EZD-652 (Q-0789): RC-033 and RC-034 appear with a New glass block wall (REMINDERS above).
// EZD-654 (Q-0789): RC-051 appears with a New fireplace with a masonry veneer surround (REMINDERS above).
const NEVER_REMINDERS = ['RC-003', 'RC-005', 'RC-006', 'RC-039', 'RC-041', 'RC-046', 'RC-048'];

describe('EZD-621 Reminders', () => {
  it('every Reminder in the range is either triggered from the model or listed as not checked', () => {
    const reminders = RANGE.filter((r) => r.type === 'Reminder').map((r) => r.id);
    expect(reminders).toHaveLength(37);
    expect([...REMINDERS.map(([id]) => id), ...NEVER_REMINDERS].sort()).toEqual(reminders);
    for (const id of NEVER_REMINDERS) expect(FBC_R_CONSTRUCTION_1_NOT_CHECKED, id).toContain(id);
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
      ...TWO_FLOORS,
      roomA({ status: 'new' }, 'bath'),
      ...masonryW1(),
      windowA({ impactRating: 'shutter', shutterType: 'accordion' }),
      tub(F2),
      device(F2),
      soffit(),
      thing(14, 'beam', null),
    ];
    const res = run(busy);
    for (const id of NEVER_REMINDERS) expect(of(res, id), id).toEqual([]);
  });

  it('a Reminder shows once however many objects trigger it', () => {
    const many = [roomA(), device(), thing(15, 'device', 'switch_single'), thing(16, 'device', 'receptacle_duplex')];
    expect(of(run(many), 'RC-022')).toHaveLength(1);
  });
});
