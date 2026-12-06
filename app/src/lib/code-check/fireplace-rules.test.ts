// EZD-654 (AC-EZD-654-1 to -4; Q-0789; phase-57 EZD-654; vault/build/assumptions/EZD-654.md Settled rows). Expected
// outcomes come from each rule's catalog check text (vault/spec/code-rules.json), the acceptance criteria and the
// Settled rows: RC-084 firebox at least 20 in., a Rumford at least 12 in. and 1/3 of the opening width; RC-087 hearth at
// least 4 in.; RC-088 extension at least 2 in., or 3/8 in. with the firebox floor 8 in. or more above it; RC-089
// extension 16 in. in front and 8 in. each side, 20 in. and 12 in. for an opening of 6 sq ft or more; RC-092 trim
// 12 in. from the lining (8th Edition), 8 in. under 6 sq ft and 12 in. at 6 sq ft or more (9th); RC-093 nothing within
// 6 in. of the opening and within 12 in. 1/8 in. of projection per inch. Runs the app's full rule registry, asserting
// only on this ticket's rule ids.
import { runCodeCheck, type CheckResult, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_FIELDS, NOT_DRAWN, RULE_NEEDS } from '../../../../packages/geometry/src/code-check/needs-fields';
import { F1, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../server/messages/catalogs/en';
import { FIREPLACE_NEED } from './fireplace-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
const FP = uid(654);

type Attrs = Extract<ModelObject, { type: 'fireplace' }>['data']['attributes'];
// A New masonry wood fireplace with every code value set to a passing one; each test changes what it checks.
const BASE: Attrs = {
  construction: 'masonry',
  fuel: 'wood',
  openingWidth: 30,
  openingHeight: 24,
  hearthFront: 20,
  hearthSides: 12,
  chimney: 'masonry',
  surround: 'other',
  glassDoors: false,
  exteriorAir: false,
  fireboxDepth: 20,
  rumford: false,
  hearthThickness: 4,
  extensionThickness: 2,
  fireboxFloorAbove: 0,
  mantelHeight: 12,
  mantelProjection: 6,
  nearestTrim: 12,
  manufacturerModel: null,
};
function fireplace(over: Partial<Attrs> = {}, status: 'new' | 'existing' | 'demo' = 'new'): ModelObject {
  return {
    id: FP,
    type: 'fireplace',
    data: {
      geometry: { center: { x: 60, y: 28 }, axis: { x: -1, y: 0 } },
      status,
      level: F1,
      attributes: { ...BASE, ...over },
    },
  } as ModelObject;
}

function run(objects: ModelObject[], edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
}
const shown = (r: CheckResult[], id: string) =>
  r.filter((x) => x.ruleId === id && x.objectId === FP).map((x) => [x.status, x.need ?? null]);
const warns = (over: Partial<Attrs>, id: string, edition = FBC9) =>
  expect(shown(run([fireplace(over)], edition), id), `${id} ${JSON.stringify(over)}`).toEqual([['fail', null]]);
const passes = (over: Partial<Attrs>, id: string, edition = FBC9) =>
  expect(shown(run([fireplace(over)], edition), id), `${id} ${JSON.stringify(over)}`).toEqual([]);
const cannot = (over: Partial<Attrs>, id: string, need: string) =>
  expect(shown(run([fireplace(over)]), id), id).toEqual([['cannot_check', need]]);

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `RC-${String(from + i).padStart(3, '0')}`);
const RC_FIREPLACE = range(83, 108);
const ids = (r: CheckResult[]) => new Set(r.filter((x) => x.objectId === FP).map((x) => x.ruleId));

describe('AC-EZD-654-1 RC-089 hearth extension', () => {
  it('a 36 by 24 in. opening (6 sq ft) needs 20 in. in front and 12 in. each side', () => {
    warns({ openingWidth: 36, hearthFront: 16, hearthSides: 8 }, 'RC-089');
    warns({ openingWidth: 36, hearthFront: 20, hearthSides: 8 }, 'RC-089');
    warns({ openingWidth: 36, hearthFront: 16, hearthSides: 12 }, 'RC-089');
    passes({ openingWidth: 36, hearthFront: 20, hearthSides: 12 }, 'RC-089');
  });

  it('a 30 by 24 in. opening (5 sq ft) needs 16 in. and 8 in.', () => {
    passes({ openingWidth: 30, hearthFront: 16, hearthSides: 8 }, 'RC-089');
    warns({ openingWidth: 30, hearthFront: 15, hearthSides: 8 }, 'RC-089');
    warns({ openingWidth: 30, hearthFront: 16, hearthSides: 7 }, 'RC-089');
  });
});

describe('AC-EZD-654-2 RC-093 mantel clearance', () => {
  it('a mantel 5 in. above the opening warns whatever its projection', () => {
    for (const p of [0, 0.5, 6]) warns({ mantelHeight: 5, mantelProjection: p }, 'RC-093');
    warns({ mantelHeight: 5, mantelProjection: null }, 'RC-093');
  });

  it('a 6 in. deep mantel warns 10 in. above the opening and passes at 12 in.', () => {
    warns({ mantelHeight: 10, mantelProjection: 6 }, 'RC-093');
    passes({ mantelHeight: 12, mantelProjection: 6 }, 'RC-093');
  });

  it('a 1 in. deep mantel 8 in. above passes (1 in. is at most 8/8)', () => {
    passes({ mantelHeight: 8, mantelProjection: 1 }, 'RC-093');
    warns({ mantelHeight: 8, mantelProjection: 1.125 }, 'RC-093');
  });

  it('a mantel height not set, or a projection not set within 12 in., cannot be checked', () => {
    cannot({ mantelHeight: null }, 'RC-093', FIREPLACE_NEED.mantelHeight);
    cannot({ mantelHeight: 10, mantelProjection: null }, 'RC-093', FIREPLACE_NEED.mantelProjection);
  });
});

describe('AC-EZD-654-3 RC-084 firebox depth and RC-087 hearth thickness', () => {
  it('an 18 in. firebox warns and 20 in. passes', () => {
    warns({ fireboxDepth: 18 }, 'RC-084');
    passes({ fireboxDepth: 20 }, 'RC-084');
    // A Rumford not set is read as a standard firebox.
    warns({ fireboxDepth: 18, rumford: null }, 'RC-084');
  });

  it('a Rumford 12 in. deep with a 36 in. opening passes; 11 in., or 12 in. with a 39 in. opening (13 in.), warns', () => {
    passes({ rumford: true, fireboxDepth: 12, openingWidth: 36 }, 'RC-084');
    warns({ rumford: true, fireboxDepth: 11, openingWidth: 30 }, 'RC-084');
    warns({ rumford: true, fireboxDepth: 12, openingWidth: 39 }, 'RC-084');
  });

  it('a firebox depth not set cannot be checked', () => {
    cannot({ fireboxDepth: null }, 'RC-084', FIREPLACE_NEED.fireboxDepth);
  });

  it('a 3 in. hearth warns and 4 in. passes', () => {
    warns({ hearthThickness: 3 }, 'RC-087');
    passes({ hearthThickness: 4 }, 'RC-087');
    cannot({ hearthThickness: null }, 'RC-087', FIREPLACE_NEED.hearthThickness);
  });
});

describe('RC-088 extension thickness and RC-092 trim (Settled "RC-084 throat and RC-092 by edition")', () => {
  it('2 in. passes; 3/8 in. passes only with the firebox floor 8 in. or more above the extension', () => {
    passes({ extensionThickness: 2, fireboxFloorAbove: null }, 'RC-088');
    warns({ extensionThickness: 1.5, fireboxFloorAbove: 4 }, 'RC-088');
    passes({ extensionThickness: 0.375, fireboxFloorAbove: 8 }, 'RC-088');
    warns({ extensionThickness: 0.25, fireboxFloorAbove: 8 }, 'RC-088');
    cannot({ extensionThickness: null }, 'RC-088', FIREPLACE_NEED.extensionThickness);
    cannot({ extensionThickness: 1, fireboxFloorAbove: null }, 'RC-088', FIREPLACE_NEED.fireboxFloorAbove);
  });

  it('a 30 by 24 in. opening with trim at 10 in. warns at the 8th Edition and passes at the 9th', () => {
    warns({ openingWidth: 30, nearestTrim: 10 }, 'RC-092', FBC8);
    passes({ openingWidth: 30, nearestTrim: 10 }, 'RC-092', FBC9);
  });

  it('a 36 by 24 in. opening with trim at 10 in. warns at both editions', () => {
    warns({ openingWidth: 36, nearestTrim: 10 }, 'RC-092', FBC8);
    warns({ openingWidth: 36, nearestTrim: 10 }, 'RC-092', FBC9);
    passes({ openingWidth: 36, nearestTrim: 12 }, 'RC-092', FBC8);
    cannot({ nearestTrim: null }, 'RC-092', FIREPLACE_NEED.nearestTrim);
  });
});

describe('AC-EZD-654-4 which rules a fireplace brings', () => {
  const factory = { construction: 'factory_built' as const, chimney: 'factory_built' as const };

  it('RC-100 to RC-106 appear for a New factory-built fireplace and not for a masonry one', () => {
    const fb = run([fireplace(factory)]);
    for (const id of range(100, 106)) expect(ids(fb).has(id), id).toBe(true);
    expect(shown(fb, 'RC-100')).toEqual([['cannot_check', FIREPLACE_NEED.manufacturerModel]]);
    for (const id of range(101, 106)) expect(shown(fb, id), id).toEqual([['reminder', null]]);
    const masonry = run([fireplace()]);
    for (const id of range(100, 106)) expect(ids(masonry).has(id), id).toBe(false);
  });

  it('a masonry fireplace brings RC-083 to RC-095, RC-097 to RC-099, RC-107 and RC-108; a factory-built one none of them but RC-107', () => {
    const masonry = ids(run([fireplace({ mantelHeight: 5 })]));
    const reminders = [...range(83, 83), ...range(85, 86), ...range(90, 91), ...range(94, 95), ...range(97, 99), 'RC-107', 'RC-108'];
    for (const id of reminders) expect(masonry.has(id), id).toBe(true);
    expect(masonry.has('RC-096')).toBe(false);
    const fb = ids(run([fireplace(factory)]));
    for (const id of [...range(83, 99), 'RC-108']) expect(fb.has(id), id).toBe(false);
    expect(fb.has('RC-107')).toBe(true);
  });

  it('RC-096 appears for a New masonry heater only', () => {
    expect(shown(run([fireplace({ construction: 'masonry_heater' })]), 'RC-096')).toEqual([['reminder', null]]);
    expect(ids(run([fireplace({ construction: 'masonry_heater' })])).has('RC-083')).toBe(false);
  });

  it('G-070 (and G-050, G-059, G-071) appear for gas logs; G-072 for vented gas; EN-014 for wood', () => {
    const logs = ids(run([fireplace({ fuel: 'gas_logs' })]));
    for (const id of ['G-050', 'G-059', 'G-070', 'G-071']) expect(logs.has(id), id).toBe(true);
    expect(logs.has('G-072')).toBe(false);
    expect(logs.has('EN-014')).toBe(false);
    const vented = ids(run([fireplace({ fuel: 'vented_gas' })]));
    expect(vented.has('G-072')).toBe(true);
    expect(vented.has('G-070')).toBe(false);
    const wood = ids(run([fireplace({ fuel: 'wood' })]));
    expect(wood.has('EN-014')).toBe(true);
    for (const id of ['G-050', 'G-059', 'G-070', 'G-071', 'G-072']) expect(wood.has(id), id).toBe(false);
  });

  it('G-049 does not run on a fireplace (Settled "Gas-served fireplaces")', () => {
    expect(ids(run([fireplace({ fuel: 'gas_logs' })])).has('G-049')).toBe(false);
  });

  it('RC-051 appears for a masonry veneer surround', () => {
    expect(shown(run([fireplace({ surround: 'masonry_veneer' })]), 'RC-051')).toEqual([['reminder', null]]);
    expect(ids(run([fireplace({ surround: 'tile' })])).has('RC-051')).toBe(false);
  });

  it('an existing or demolished fireplace brings none of them', () => {
    for (const status of ['existing', 'demo'] as const) {
      const r = run([fireplace({ fuel: 'gas_logs', surround: 'masonry_veneer', mantelHeight: 5 }, status)]);
      expect(ids(r).size, status).toBe(0);
    }
  });

  it('none of RC-083 to RC-108, nor RC-051, EN-014, G-050, G-059 or G-070 to G-072, is in the Not checked line', () => {
    const turnedOn = [...RC_FIREPLACE, 'RC-051', 'EN-014', 'G-050', 'G-059', 'G-070', 'G-071', 'G-072'];
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      expect(turnedOn.filter((id) => listed.has(id)), edition).toEqual([]);
    }
  });
});

describe('EZD-654 the fireplace values a rule names', () => {
  it("are the fireplace inspector's own field words", () => {
    const labels = new Set(
      Object.entries(en)
        .filter(([k]) => k.startsWith('office.inspector.fireplace.'))
        .map(([, v]) => v),
    );
    for (const [k, v] of Object.entries(FIREPLACE_NEED)) expect(labels.has(v), k).toBe(true);
  });

  it('the needs map has no not drawn entry left for the fireplace rules; their fields are model values', () => {
    for (const id of ['RC-084', 'RC-087', 'RC-088', 'RC-089', 'RC-092', 'RC-093', 'RC-100']) {
      const keys = RULE_NEEDS[id];
      expect(keys, id).not.toBe(NOT_DRAWN);
      for (const key of keys as readonly string[]) {
        expect(CODE_FIELDS.find((f) => f.key === key)?.place, `${id} ${key}`).toBe('model');
      }
    }
  });
});
