// EZD-652 (AC-EZD-652-1 to -3; Q-0789; phase-57 EZD-652 "Turns on RC-030, RC-031, RC-032, RC-033, RC-034. Panel size
// is wall length times height, or window width times height"; vault/build/assumptions/EZD-652.md Settled rows). The
// expected outcomes come from each rule's catalog check text (vault/spec/code-rules.json) and the acceptance criteria:
// RC-030 standard units at least 3-7/8 in., thin hollow 3-1/8 in., thin solid 3 in.; RC-031 interior panels at most
// 250 sq ft standard or 150 sq ft thin, 25 ft wide, 20 ft high; RC-032 exterior thin-unit panels at most 85 sq ft, 15 ft
// wide, 10 ft high and not above 20 psf, standard-unit panels 144 sq ft at 20 psf. Runs the app's full rule registry,
// asserting only on this ticket's rule ids.
import {
  createOpeningData,
  createWallData,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_FIELDS, NOT_DRAWN, RULE_NEEDS } from '../../../../packages/geometry/src/code-check/needs-fields';
import { F1, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { GLASS_BLOCK_NEED } from './glass-block-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
const IDS = ['RC-030', 'RC-031', 'RC-032', 'RC-033', 'RC-034'];
type Unit = { unitType: 'standard' | 'thin' | 'solid_thin'; thickness: number } | null;
type Wall = Extract<ModelObject, { type: 'wall' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;

function run(objects: ModelObject[], edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
}
const on = (results: CheckResult[], id: string, objectId: string) =>
  results.filter((r) => r.ruleId === id && r.objectId === objectId);
const shown = (results: CheckResult[], id: string, objectId: string) =>
  on(results, id, objectId).map((r) => [r.status, r.need ?? null]);

const WALL = uid(652);
const WIN = uid(653);
const P = (x: number, y: number): Point => ({ x, y });

// A wall along x from (0, 0), `length` long and `height` high. Glass block: one 4 in. Glass block layer. `exterior`
// is its Exterior wall Code value (EZD-616), which decides inside or outside.
function wall(o: {
  length: number;
  height?: number;
  glass?: boolean;
  unit?: Unit;
  exterior: boolean;
  status?: 'new' | 'existing';
}): Wall {
  const made = createWallData({ start: P(0, 0), end: P(o.length, 0), level: F1, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall data');
  const glass = o.glass ?? true;
  const data = {
    ...made.data,
    status: o.status ?? 'new',
    attributes: {
      ...made.data.attributes,
      height: o.height ?? 96,
      ...(glass
        ? { thickness: 4, layers: [{ material: 'glass_block' as const, thickness: 4 }], glassBlockUnit: o.unit ?? null }
        : {}),
    },
    code: { exterior_wall: o.exterior },
  };
  return { id: WALL, type: 'wall', data } as Wall;
}

// A window in a 40 ft wall (not glass block), `width` by `height` inches, centred at x = 240.
function infill(o: {
  width: number;
  height: number;
  unit?: Unit;
  pressure?: number | null;
  exterior: boolean;
  glass?: boolean;
  status?: 'new' | 'existing';
}): ModelObject[] {
  const host = wall({ length: 480, height: 144, glass: false, exterior: o.exterior, status: 'existing' });
  const data = createOpeningData({ kind: 'window', host, center: P(240, 0), status: o.status ?? 'new' });
  const attributes = {
    ...data.attributes,
    width: o.width,
    height: o.height,
    roughOpening: { width: o.width + 0.5, height: o.height + 0.5 },
    infill: (o.glass ?? true) ? ('glass_block' as const) : null,
    glassBlockUnit: o.unit ?? null,
    designPressure: o.pressure ?? null,
  };
  return [host, { id: WIN, type: 'opening', data: { ...data, attributes } } as Opening];
}

const STD = (thickness = 3.875): Unit => ({ unitType: 'standard', thickness });
const THIN = (thickness = 3.125): Unit => ({ unitType: 'thin', thickness });
const SOLID = (thickness = 3): Unit => ({ unitType: 'solid_thin', thickness });
const warns = (r: CheckResult[], id: string, objectId: string) =>
  on(r, id, objectId).map((x) => [x.status, x.severity]);

describe('EZD-652 the glass block rules leave the Not checked list', () => {
  it('RC-030 to RC-034 are not named in either edition', () => {
    for (const edition of [FBC8, FBC9]) {
      const ids = notCheckedRuleIds(edition);
      for (const id of IDS) expect(ids, `${edition} ${id}`).not.toContain(id);
    }
  });
});

describe('EZD-652 the glass block values are the model’s own', () => {
  it('RC-030 and RC-032 read the glass block unit and design wind pressure, entered in the inspector; none is not drawn', () => {
    expect(RULE_NEEDS['RC-030']).toEqual(['glass_block_unit']);
    expect(RULE_NEEDS['RC-032']).toEqual(['glass_block_unit', 'glass_block_design_pressure']);
    for (const id of IDS) expect(RULE_NEEDS[id], id).not.toBe(NOT_DRAWN);
    for (const key of ['glass_block_unit', 'glass_block_design_pressure'])
      expect(CODE_FIELDS.find((f) => f.key === key)?.place, key).toBe('model');
  });
});

describe('EZD-652 RC-030 glass block unit thickness (AC-EZD-652-1)', () => {
  const at = (unit: Unit) => run([wall({ length: 96, unit, exterior: false })]);

  it('a standard unit 3 1/2 in. thick warns and 3 7/8 in. passes', () => {
    for (const edition of [FBC8, FBC9]) {
      const r = run([wall({ length: 96, unit: STD(3.5), exterior: false })], edition);
      expect(warns(r, 'RC-030', WALL)).toEqual([['fail', 'warning']]);
    }
    expect(on(at(STD(3.875)), 'RC-030', WALL)).toEqual([]);
  });

  it('a thin hollow unit 3 1/8 in. passes and 3 in. warns; a thin solid unit 3 in. passes', () => {
    expect(on(at(THIN(3.125)), 'RC-030', WALL)).toEqual([]);
    expect(warns(at(THIN(3)), 'RC-030', WALL)).toEqual([['fail', 'warning']]);
    expect(on(at(SOLID(3)), 'RC-030', WALL)).toEqual([]);
    expect(warns(at(SOLID(2.875)), 'RC-030', WALL)).toEqual([['fail', 'warning']]);
  });

  it('a unit not set is cannot-check naming the unit type and thickness', () => {
    expect(shown(at(null), 'RC-030', WALL)).toEqual([['cannot_check', GLASS_BLOCK_NEED.unit]]);
    expect(GLASS_BLOCK_NEED.unit).toBe('Unit type and unit thickness');
  });

  it('a glass block window is checked the same way', () => {
    const r = run(infill({ width: 32, height: 32, unit: STD(3.5), pressure: 20, exterior: true }));
    expect(warns(r, 'RC-030', WIN)).toEqual([['fail', 'warning']]);
  });

  it('an Existing glass block wall and a wall with no Glass block layer are not checked', () => {
    expect(on(run([wall({ length: 96, unit: STD(3.5), exterior: false, status: 'existing' })]), 'RC-030', WALL)).toEqual([]);
    expect(on(run([wall({ length: 96, glass: false, exterior: false })]), 'RC-030', WALL)).toEqual([]);
  });
});

describe('EZD-652 RC-031 interior glass block panel size (AC-EZD-652-2)', () => {
  const at = (length: number, height: number, unit: Unit = STD(), exterior = false) =>
    run([wall({ length, height, unit, exterior })]);

  it('a standard-unit wall 24 ft long and 11 ft high (264 sq ft) warns; 20 ft by 12 ft (240 sq ft) passes', () => {
    for (const edition of [FBC8, FBC9]) {
      const r = run([wall({ length: 288, height: 132, unit: STD(), exterior: false })], edition);
      expect(warns(r, 'RC-031', WALL)).toEqual([['fail', 'warning']]);
      expect(on(r, 'RC-031', WALL)[0]?.values).toMatchObject({ areaSqFt: 264, maxSqFt: 250 });
    }
    expect(on(at(240, 144), 'RC-031', WALL)).toEqual([]);
  });

  it('a thin-unit wall over 150 sq ft warns (16 ft by 10 ft, 160 sq ft); 15 ft by 10 ft (150 sq ft) passes', () => {
    expect(warns(at(192, 120, THIN()), 'RC-031', WALL)).toEqual([['fail', 'warning']]);
    expect(warns(at(192, 120, SOLID()), 'RC-031', WALL)).toEqual([['fail', 'warning']]);
    expect(on(at(180, 120, THIN()), 'RC-031', WALL)).toEqual([]);
  });

  it('a panel 26 ft wide warns, even with its unit not set; 21 ft high warns', () => {
    expect(warns(at(312, 96), 'RC-031', WALL)).toEqual([['fail', 'warning']]);
    expect(warns(at(312, 96, null), 'RC-031', WALL)).toEqual([['fail', 'warning']]);
    expect(warns(at(96, 252), 'RC-031', WALL)).toEqual([['fail', 'warning']]);
  });

  it('a unit not set on a panel within the width and height is cannot-check naming it', () => {
    expect(shown(at(240, 96, null), 'RC-031', WALL)).toEqual([['cannot_check', GLASS_BLOCK_NEED.unit]]);
  });

  it('an outside glass block wall is not an interior panel', () => {
    expect(on(at(288, 132, STD(), true), 'RC-031', WALL)).toEqual([]);
  });

  it('an interior glass block window is checked by its width times its height', () => {
    const r = run(infill({ width: 312, height: 48, unit: STD(), exterior: false }));
    expect(warns(r, 'RC-031', WIN)).toEqual([['fail', 'warning']]);
    expect(on(r, 'RC-032', WIN)).toEqual([]);
  });
});

describe('EZD-652 RC-032 exterior glass block panels (AC-EZD-652-3)', () => {
  const at = (width: number, height: number, unit: Unit, pressure: number | null) =>
    run(infill({ width, height, unit, pressure, exterior: true }));

  it('a thin-unit exterior infill at 25 psf design pressure warns', () => {
    for (const edition of [FBC8, FBC9]) {
      const r = run(infill({ width: 48, height: 48, unit: THIN(), pressure: 25, exterior: true }), edition);
      expect(warns(r, 'RC-032', WIN)).toEqual([['fail', 'warning']]);
    }
    expect(warns(at(48, 48, SOLID(), 25), 'RC-032', WIN)).toEqual([['fail', 'warning']]);
  });

  it('a thin-unit infill of 90 sq ft at 20 psf warns; 10 ft wide by 8 ft high (80 sq ft) at 20 psf passes', () => {
    // 90 sq ft: 9 ft wide by 10 ft high, within 15 ft wide and 10 ft high.
    expect(warns(at(108, 120, THIN(), 20), 'RC-032', WIN)).toEqual([['fail', 'warning']]);
    expect(on(at(120, 96, THIN(), 20), 'RC-032', WIN)).toEqual([]);
  });

  it('a thin-unit infill 16 ft wide or 11 ft high warns', () => {
    expect(warns(at(192, 48, THIN(), 20), 'RC-032', WIN)).toEqual([['fail', 'warning']]);
    expect(warns(at(72, 132, THIN(), 20), 'RC-032', WIN)).toEqual([['fail', 'warning']]);
  });

  it('a standard-unit infill at 20 psf is held to 144 sq ft; above 20 psf it is cannot-check naming the code figure', () => {
    expect(warns(at(156, 144, STD(), 20), 'RC-032', WIN)).toEqual([['fail', 'warning']]); // 156 sq ft
    expect(on(at(144, 144, STD(), 20), 'RC-032', WIN)).toEqual([]); // 144 sq ft
    expect(shown(at(48, 48, STD(), 25), 'RC-032', WIN)).toEqual([['cannot_check', GLASS_BLOCK_NEED.figure]]);
  });

  it('the design pressure or the unit not set is cannot-check naming it', () => {
    expect(shown(at(48, 48, THIN(), null), 'RC-032', WIN)).toEqual([['cannot_check', 'Design wind pressure']]);
    expect(shown(at(48, 48, STD(), null), 'RC-032', WIN)).toEqual([['cannot_check', 'Design wind pressure']]);
    expect(shown(at(48, 48, null, 20), 'RC-032', WIN)).toEqual([['cannot_check', GLASS_BLOCK_NEED.unit]]);
  });

  it('a window with no glass block infill, and an Existing glass block window, are not checked', () => {
    expect(on(run(infill({ width: 48, height: 48, unit: THIN(), pressure: 25, exterior: true, glass: false })), 'RC-032', WIN)).toEqual([]);
    expect(on(run(infill({ width: 48, height: 48, unit: THIN(), pressure: 25, exterior: true, status: 'existing' })), 'RC-032', WIN)).toEqual([]);
  });
});

describe('EZD-652 RC-033 and RC-034 Reminders (AC-EZD-652-3)', () => {
  const reminders = (r: CheckResult[]) =>
    r.filter((x) => x.ruleId === 'RC-033' || x.ruleId === 'RC-034').map((x) => [x.ruleId, x.objectId]);

  it('appear once with a New glass block wall', () => {
    expect(reminders(run([wall({ length: 96, unit: STD(), exterior: false })]))).toEqual([
      ['RC-033', WALL],
      ['RC-034', WALL],
    ]);
  });

  it('appear once with a New glass block window', () => {
    expect(reminders(run(infill({ width: 48, height: 48, unit: STD(), pressure: 20, exterior: true })))).toEqual([
      ['RC-033', WIN],
      ['RC-034', WIN],
    ]);
  });

  it('do not appear without one', () => {
    expect(reminders(run([wall({ length: 96, glass: false, exterior: false })]))).toEqual([]);
    expect(reminders(run(infill({ width: 48, height: 48, exterior: true, glass: false })))).toEqual([]);
    expect(reminders(run([wall({ length: 96, unit: STD(), exterior: false, status: 'existing' })]))).toEqual([]);
  });
});
