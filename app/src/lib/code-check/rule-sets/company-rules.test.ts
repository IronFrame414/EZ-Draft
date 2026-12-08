// EZD-2034 slot · Company rules C-01 to C-10: the slot's own test file (EZD-2063, AC-EZD-2063-1). AC-EZD-2034-2 and -3
// for the rules built here (C-07 EC verification note, C-09 Bearing wall opened), the registration of all ten, the
// switches read from Defaults and each rule's line starting "Company rule". Expected values come from
// vault/spec/code-check-rules.md "Company rules", S06 ("Every electrical sheet carries the note that the electrical
// contractor of record verifies the design") and EZD-215's engineer note actions, never from running the code. The
// geometry rules' own cases are in packages/geometry/src/code-check/rules/company-rules/index.test.ts.
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import {
  COMPANY_DW_DISPOSAL_SHARED_DEFAULT as GEOMETRY_DW_DEFAULT,
  COMPANY_RULE_IDS as GEOMETRY_IDS,
  COMPANY_RULES_PROJECT_KEY,
  COMPANY_SPARE_SPACES_DEFAULT as GEOMETRY_SPARE_DEFAULT,
} from '@ezdraft/geometry/code-check/rules/company-rules';
import { chain, roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { checkDetail } from '../../../editor/check/CheckResultsPanel';
import { en } from '../../../server/messages/catalogs/en';
import { companyRuleTitle } from '../../../server/code-check/code-rules';
import { sheetsWithoutEcNote } from '../../../server/code-check/check-run';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { codeCheckDefaults } from '../../defaults/check-values';
import {
  COMPANY_DW_DISPOSAL_SHARED_DEFAULT,
  COMPANY_RULE_IDS,
  COMPANY_SPARE_SPACES_DEFAULT,
  companyRuleKey,
} from '../../defaults/registry';
import { createT } from '../../messages/t';
import { defaultSheetSet } from '../../sheets/sheet-set';
import { appRuleRegistry } from '../registry';
import { COMPANY_RULE_SET, EC_NOTE_MISSING_SHEETS, slot } from './company-rules';

const FBC9 = 'fbc9_nec2023';
const IDS = ['C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08', 'C-09', 'C-10'];
const registry = createRuleRegistry(slot.ruleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], project: Values = {}): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition: FBC9, registry, verifiedRuleIds: new Set(), project });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

// ---------------------------------------------------------------------------------------------------------------
// Fixtures: room A, 120 in. square, its walls 1 to 4 (wall 1 along y = 0).

const rect = (w: number, d: number): Point[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: d },
  { x: 0, y: d },
];
const ROOM_A = uid(100);
const W1 = uid(1);
const WIN = uid(200);
const NOTE = uid(300);

function roomA(): ModelObject {
  const r = roomObj(ROOM_A, rect(120, 120), 'Kitchen', F1);
  return { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'kitchen' } } } as ModelObject;
}
function walls(w1: { bearing?: boolean; status?: string } = {}): ModelObject[] {
  return chain(1, rect(120, 120), 'right', F1).map((w) => {
    const mine = w.id === W1;
    return {
      ...w,
      data: {
        ...w.data,
        status: mine ? (w1.status ?? 'existing') : 'existing',
        attributes: { ...w.data.attributes, bearing: mine ? (w1.bearing ?? false) : false },
      },
    } as ModelObject;
  });
}
function windowOnW1(status = 'new'): ModelObject {
  return {
    id: WIN,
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
function note(action: 'delete' | 'demo' | 'opening'): ModelObject {
  return {
    id: NOTE,
    type: 'engineer_note',
    data: {
      geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
      status: 'existing',
      level: F1,
      attributes: { wallId: W1, action, engineerName: '', approvedText: '', fileId: null, letterOnFile: false },
    },
  } as unknown as ModelObject;
}
// A New receptacle with no circuit in room A (C-10).
const bareReceptacle = (): ModelObject =>
  ({
    id: uid(500),
    type: 'device',
    data: { geometry: { point: { x: 30, y: 30 } }, status: 'new', level: F1, attributes: { kind: 'receptacle_duplex' } },
  }) as ModelObject;

// ---------------------------------------------------------------------------------------------------------------

describe('EZD-2034 the company rules slot', () => {
  it('registers C-01 to C-10, in order, as company rules on every edition', () => {
    expect(slot).toMatchObject({ ticket: 'EZD-2034', code: 'company', part: 'C-01 to C-10' });
    expect(COMPANY_RULE_SET.map((r) => r.id)).toEqual(IDS);
    for (const r of COMPANY_RULE_SET) expect(r, r.id).toMatchObject({ code: 'company', type: 'automatic', url: null });
    const app = appRuleRegistry();
    for (const edition of CODE_EDITIONS) expect(app.ruleIds(edition).filter((id) => /^C-\d\d$/.test(id))).toEqual(IDS);
  });

  it('the Defaults registry names the same rules and defaults as the geometry rules', () => {
    expect([...COMPANY_RULE_IDS]).toEqual([...GEOMETRY_IDS]);
    expect(COMPANY_SPARE_SPACES_DEFAULT).toBe(GEOMETRY_SPARE_DEFAULT);
    expect(COMPANY_DW_DISPOSAL_SHARED_DEFAULT).toBe(GEOMETRY_DW_DEFAULT);
  });

  it('each company rule has its name for the Check list and Settings > Code edition (code-check-rules.md Check column)', () => {
    expect(IDS.map(companyRuleTitle)).toEqual([
      'Dedicated refrigerator circuit',
      'Dedicated microwave circuit',
      'Dedicated dishwasher circuit',
      'Dedicated disposal circuit',
      'Voltage drop threshold',
      'Panel spaces left',
      'EC verification note',
      'Device height notes',
      'Bearing wall opened',
      'Fixture not on a circuit',
    ]);
  });
});

describe('AC-EZD-2034-3 C-07 EC verification note', () => {
  it('an electrical sheet without the "EC of record verifies" note warns, once, on the project', () => {
    const r = of(run([roomA(), ...walls()], { [EC_NOTE_MISSING_SHEETS]: ['E3.0'] }), 'C-07');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', objectId: ROOM_A, code: 'company', values: { sheets: 'E3.0' } });
  });
  it('every electrical sheet with the note does not', () => {
    expect(of(run([roomA(), ...walls()], { [EC_NOTE_MISSING_SHEETS]: [] }), 'C-07')).toEqual([]);
  });
  it('the default permit set prints the note on E1.0 and E2.0 (EZD-708b); a sheet the note is not printed on is named', () => {
    const sheets = defaultSheetSet([]);
    expect(sheetsWithoutEcNote({ size: '24x36', sheets })).toEqual([]);
    const odd = [...sheets, { number: 'EL-1', title: 'Electrical', group: 'electrical' as const, viewports: [] }];
    expect(sheetsWithoutEcNote({ size: '24x36', sheets: odd })).toEqual(['EL-1']);
  });
});

describe('AC-EZD-2034-3 C-09 Bearing wall opened', () => {
  it('a bearing wall opened with no engineer note warns on the wall', () => {
    const r = of(run([roomA(), ...walls({ bearing: true }), windowOnW1()]), 'C-09');
    expect(r).toEqual([expect.objectContaining({ objectId: W1, status: 'fail', severity: 'warning' })]);
  });
  it('with its engineer note it does not (the letter is RC-015\'s to ask for)', () => {
    expect(of(run([roomA(), ...walls({ bearing: true }), windowOnW1(), note('opening')]), 'C-09')).toEqual([]);
  });
  it('a bearing wall removed (Demo) with no engineer note warns, on the room along it; with one it does not', () => {
    expect(of(run([roomA(), ...walls({ bearing: true, status: 'demo' })]), 'C-09')).toEqual([
      expect.objectContaining({ objectId: ROOM_A, status: 'fail', severity: 'warning' }),
    ]);
    expect(of(run([roomA(), ...walls({ bearing: true, status: 'demo' }), note('demo')]), 'C-09')).toEqual([]);
    expect(of(run([roomA(), ...walls({ bearing: true, status: 'demo' }), note('delete')]), 'C-09')).toEqual([]);
  });
  it('a nonbearing wall opened, or an existing opening on a bearing wall, does not', () => {
    expect(of(run([roomA(), ...walls(), windowOnW1()]), 'C-09')).toEqual([]);
    expect(of(run([roomA(), ...walls({ bearing: true }), windowOnW1('existing')]), 'C-09')).toEqual([]);
  });
});

describe('AC-EZD-2034-2 the switches in Defaults', () => {
  const failing = () => [roomA(), ...walls({ bearing: true }), windowOnW1(), bareReceptacle()];

  it('every rule is on by default: the Defaults values give every switch on', () => {
    const v = codeCheckDefaults({})[COMPANY_RULES_PROJECT_KEY] as { on: Record<string, boolean> };
    expect(v.on).toEqual(Object.fromEntries(IDS.map((id) => [id, true])));
    const results = run(failing(), codeCheckDefaults({}));
    expect(of(results, 'C-09')).toHaveLength(1);
    expect(of(results, 'C-10')).toHaveLength(1);
  });

  it('a rule switched off in Defaults gives no warning; the others still run', () => {
    const stored = { [companyRuleKey('C-09')]: false, [companyRuleKey('C-10')]: false };
    const off = run(failing(), codeCheckDefaults(stored));
    expect(of(off, 'C-09')).toEqual([]);
    expect(of(off, 'C-10')).toEqual([]);
    const onlyNine = run(failing(), codeCheckDefaults({ [companyRuleKey('C-09')]: false }));
    expect(of(onlyNine, 'C-10')).toHaveLength(1);
  });

  it('the Defaults values reach the rules: shared dishwasher and disposal, spare spaces, the drop threshold, height notes', () => {
    const v = codeCheckDefaults({
      company_rule_dw_disposal_shared: true,
      company_rule_spare_spaces: 4,
      voltage_drop_warning: 3,
      device_height_notes: true,
    })[COMPANY_RULES_PROJECT_KEY];
    expect(v).toMatchObject({ dwDisposalShared: true, spareSpaces: 4, voltageDropWarning: 3, deviceHeightNotes: true });
    expect(codeCheckDefaults({})[COMPANY_RULES_PROJECT_KEY]).toMatchObject({
      dwDisposalShared: false,
      spareSpaces: 2,
      voltageDropWarning: null,
      deviceHeightNotes: false,
    });
  });
});

describe('AC-EZD-2034-2 each warning\'s text starts "Company rule"', () => {
  const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
  const result = (ruleId: string, values: Record<string, string | number>): CheckResult => ({
    ruleId,
    code: 'company',
    edition: FBC9,
    section: null,
    url: null,
    type: 'automatic',
    status: 'fail',
    severity: 'warning',
    objectId: uid(1),
    objectType: 'fixture',
    values,
    unverified: true,
  });
  const VALUES: Record<string, Record<string, string | number>> = {
    'C-05': { percent: 3.1, threshold: 3 },
    'C-06': { left: 1, spare: 2 },
    'C-07': { sheets: 'E3.0' },
  };

  it('every rule\'s fail line, and C-05\'s Needs-a-value line', () => {
    for (const id of IDS) {
      const line = checkDetail(t, result(id, VALUES[id] ?? { circuit: 'Ckt 1' }), 'Refrigerator');
      expect(line, id).toMatch(/^Company rule/);
    }
    const missing: CheckResult = { ...result('C-05', {}), status: 'cannot_check', need: 'Voltage-drop warning' };
    delete missing.values;
    expect(checkDetail(t, missing, 'Ckt 1')).toBe('Company rule: Voltage-drop warning not set in Defaults');
  });

  it('the lines carry the values the rules report', () => {
    expect(checkDetail(t, result('C-01', { circuit: 'Ckt 3' }), 'Refrigerator')).toBe(
      'Company rule: the refrigerator shares circuit Ckt 3',
    );
    expect(checkDetail(t, result('C-05', VALUES['C-05']!), 'Ckt 1')).toBe(
      'Company rule: voltage drop 3.1% is above the 3% set in Defaults',
    );
    expect(checkDetail(t, result('C-10', {}), 'Receptacle')).toBe('Company rule: Receptacle is on no circuit');
  });
});
