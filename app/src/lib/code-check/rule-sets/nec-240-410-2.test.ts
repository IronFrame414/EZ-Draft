// EZD-635 slot · Code rules: NEC Art. 240-410 (2 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-635 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createRuleRegistry,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
  type RuleSet,
} from '@ezdraft/geometry';
import { chain, roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { en } from '../../../server/messages/catalogs/en';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-240-410-2';
import {
  NEC_240_410_2_META,
  NEC_240_410_2_NEED as NEED,
  NEC_240_410_2_RULES,
  slot,
} from './nec-240-410-2';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-635 rule set slot', () => {
  it('is EZD-635\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-635');
    expect(NOT_CHECKED.ticket).toBe('EZD-635');
  });

  it('gives sets only for the editions asked, each rule under its set\'s code and each rule id once per edition', () => {
    for (const set of sets) {
      expect(CODE_EDITIONS).toContain(set.edition);
      for (const rule of set.rules) expect(rule.code, rule.id).toBe(set.code);
    }
    for (const edition of CODE_EDITIONS) {
      const ids = idsOf(sets, edition);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('every not-checked id is one of its own rules, for each edition it is listed for', () => {
    const ninthOnly = new Set(NOT_CHECKED.ninthEditionOnly ?? []);
    for (const edition of CODE_EDITIONS) {
      const ids = new Set(idsOf(sets, edition));
      const listed = NOT_CHECKED.ruleIds.filter((id) => edition === 'fbc9_nec2023' || !ninthOnly.has(id));
      expect(listed.filter((id) => !ids.has(id))).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// EZD-635 (AC-EZD-635-1 to -4; vault/build/assumptions/EZD-635.md): NEC catalog rules NE3-057 to NE3-107. Expected
// numbers come only from each rule's catalog check text (vault/spec/code-rules.json) and the Settled rows: NE3-057
// 4-6 80 %, 7-9 70 %, 10-20 50 %; NE3-058 copper 60 C / 75 C 14 AWG 15/20, 12 AWG 20/25, 10 AWG 30/35, 60 C for 100 A
// or less; NE3-068 12 AWG 2.25 cu in. (Settled row 1: 18.0 cu in. holding nine 12 AWG allowances, 20.25, warns; 20.25
// passes); NE3-074 1/4 in.; NE3-080 50 lb; NE3-094 6 ft and 7 ft; NE3-099 60 C 12 AWG 20 A. The fixture room is
// 10' x 10' (120" x 120") with walls 1 to 4 (wall 1 along y = 0).

type CatalogRule = {
  id: string;
  type: string;
  trigger: string;
  section_now: string;
  section_next: string;
  url: string;
  needs: string;
};
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const nec3 = catalog.filter((r) => r.id.startsWith('NE3-'));
const RANGE = nec3.slice(
  nec3.findIndex((r) => r.id === 'NE3-057'),
  nec3.findIndex((r) => r.id === 'NE3-107') + 1,
);

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(sets);
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

// Fixtures.
const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM = uid(100);
const PANEL = uid(400);
const SUB = uid(401);
const C1 = uid(500);
const C2 = uid(501);
const DEV = uid(600);
const DEV2 = uid(601);
const HATCH = uid(700);
const TOP = uid(800);
const W1 = uid(1);

const withCode = <T extends ModelObject>(o: T, code?: Values): T =>
  (code === undefined ? o : ({ ...o, data: { ...o.data, code } } as T));
const walls = (code: Record<string, Values> = {}) =>
  chain(1, rect(120, 120), 'right', F1).map((w) =>
    withCode({ ...w, data: { ...w.data, status: 'existing' } } as ModelObject, code[w.id]),
  );
const room = (roomType: string | null, code?: Values) => {
  const r = roomObj(ROOM, rect(120, 120), 'Room', F1);
  return withCode(
    { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType } } } as ModelObject,
    code,
  );
};
const device = (
  id: string,
  kind: string,
  point: Point,
  o: { status?: string; code?: Values; circuit?: string | null } = {},
): ModelObject =>
  withCode(
    {
      id,
      type: 'device',
      data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes: { kind, circuit: o.circuit ?? null } },
    } as unknown as ModelObject,
    o.code,
  );
const circuit = (
  id: string,
  o: { status?: string; breaker?: number; wire?: string; material?: string; code?: Values } = {},
): ModelObject =>
  withCode(
    {
      id,
      type: 'circuit',
      data: {
        status: o.status ?? 'new',
        level: F1,
        attributes: {
          panel: PANEL,
          space: 1,
          poles: 1,
          name: 'Circuit',
          breaker: o.breaker ?? 20,
          protection: null,
          dedicated: false,
          load: 0,
          ...(o.wire === undefined ? {} : { wire: o.wire }),
          ...(o.material === undefined ? {} : { material: o.material }),
        },
      },
    } as unknown as ModelObject,
    o.code,
  );
const panel = (id: string, o: { status?: string; parent?: string | null; code?: Values; at?: Point } = {}): ModelObject =>
  withCode(
    {
      id,
      type: 'panel',
      data: {
        geometry: { point: o.at ?? { x: 60, y: 2 } },
        status: o.status ?? 'new',
        level: F1,
        attributes: { name: 'Panel', parentPanel: o.parent ?? null, serviceSize: null, mainBreaker: null, spaces: null },
      },
    } as unknown as ModelObject,
    o.code,
  );
const hatch = (code?: Values): ModelObject =>
  withCode(
    {
      id: HATCH,
      type: 'access',
      data: {
        geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
        status: 'existing',
        level: F1,
        attributes: { kind: 'attic_hatch', width: 22, depth: 30 },
      },
    } as unknown as ModelObject,
    code,
  );
const fixture = (id: string, type: 'hvac' | 'fixture', kind: string, status = 'new'): ModelObject =>
  ({
    id,
    type,
    data: {
      geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
      status,
      level: F1,
      attributes: { kind },
    },
  }) as unknown as ModelObject;
const countertop = (outline: Point[], status = 'new'): ModelObject =>
  ({
    id: TOP,
    type: 'countertop_piece',
    data: { geometry: { outline }, status, level: F1, attributes: { label: 'A', name: 'Top', edges: [] } },
  }) as unknown as ModelObject;

// A box on wall 1 (y = 0) on a 12 AWG circuit, with the fill values of Settled row 1: six conductors, one device,
// no clamps, three grounds = 6 + 2 + 0 + 1 = 9 allowances of 2.25 = 20.25 cu in.
const FILL: Values = {
  box_material: 'nonmetallic',
  box_volume: 20.25,
  box_conductors: 6,
  box_devices: 1,
  box_clamps: false,
  box_grounds: 3,
};
const boxModel = (code: Values, wire: string | null = '12') => [
  ...walls(),
  room('bedroom'),
  circuit(C1, { wire: wire ?? undefined, status: 'existing' }),
  device(DEV, 'receptacle_duplex', { x: 60, y: 0 }, { code, circuit: C1 }),
];

describe('EZD-635 NEC Art. 240-410 (2 of 4): every catalog rule is registered (AC-EZD-635-4)', () => {
  it('the range is NE3-057 to NE3-107: 5 Automatic, 13 Needs data and 33 Reminders, all registered for both editions', () => {
    expect(RANGE).toHaveLength(51);
    const count = (t: string) => RANGE.filter((r) => r.type === t).length;
    expect([count('Automatic'), count('Needs data'), count('Reminder')]).toEqual([5, 13, 33]);
    const app = appRuleRegistry();
    for (const edition of [FBC8, FBC9]) {
      const ids = new Set(app.ruleIds(edition));
      expect(RANGE.map((r) => r.id).filter((id) => !ids.has(id)), edition).toEqual([]);
    }
  });

  it('each rule copies its catalog type, trigger, sections for both editions and url', () => {
    const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
    expect(Object.keys(NEC_240_410_2_META)).toEqual(RANGE.map((r) => r.id));
    const byId = new Map(NEC_240_410_2_RULES.map((r) => [r.id, r]));
    for (const c of RANGE) {
      const rule = byId.get(c.id);
      expect(rule, c.id).toBeDefined();
      expect(rule?.code, c.id).toBe('NEC');
      expect(rule?.type, c.id).toBe(TYPE[c.type]);
      expect(rule?.trigger, c.id).toBe(c.trigger.replace(/-/g, '_'));
      expect(rule?.sections, c.id).toEqual({ [FBC8]: c.section_now, [FBC9]: c.section_next });
      expect(rule?.url, c.id).toBe(c.url === '' ? null : c.url);
    }
  });

  it('every rule starts not yet verified', () => {
    const results = run([circuit(C1, { wire: '12', breaker: 30 })]);
    expect(of(results, 'NE3-058')[0]?.unverified).toBe(true);
  });

  it('the not-checked ids are this range’s Reminders and are listed in the closing line', () => {
    expect([...NOT_CHECKED.ruleIds]).toEqual([
      'NE3-076',
      'NE3-083',
      'NE3-084',
      'NE3-087',
      'NE3-092',
      'NE3-098',
      'NE3-104',
      'NE3-105',
      'NE3-107',
    ]);
    const listed = new Set(notCheckedRuleIds(FBC9));
    for (const id of NOT_CHECKED.ruleIds) {
      expect(listed.has(id), id).toBe(true);
      expect(RANGE.find((r) => r.id === id)?.type, id).toBe('Reminder');
    }
  });

  it('every value a rule names is a field the inspector shows by those words', () => {
    const fields: Record<string, string> = {
      bundled: 'bundled_conductors',
      location: 'location_class',
      boxMaterial: 'box_material',
      boxVolume: 'box_volume',
      boxConductors: 'box_conductors',
      boxDevices: 'box_devices',
      boxClamps: 'box_clamps',
      boxGrounds: 'box_grounds',
      finishAtDevice: 'finish_at_device',
      addedFinish: 'added_finish_thickness',
      luminaireWeight: 'luminaire_weight',
      fanRatedBox: 'light_fan_rated_box',
      abandonedBox: 'abandoned_box',
      wiringMethod: 'wiring_method',
      masonryWall: 'masonry_wall',
      atticAccess: 'attic_access_type',
    };
    const words = en as Record<string, unknown>;
    for (const [k, field] of Object.entries(fields))
      expect(words[`office.code_object.field.${field}`], k).toBe(NEED[k as keyof typeof NEED]);
    expect(words['office.electrical.circuit.wire_label']).toBe(NEED.wire);
  });
});

describe('EZD-635 Automatic and Needs data rules: a failing and a passing fixture (AC-EZD-635-1); a value not set gives cannot-check naming it (AC-EZD-635-2)', () => {
  it('NE3-057: a new circuit with more than three bundled conductors warns with its adjustment; three passes', () => {
    const at = (n: number | undefined) =>
      of(run([circuit(C1, { wire: '12', code: n === undefined ? undefined : { bundled_conductors: n } })]), 'NE3-057');
    expect(at(3)).toEqual([]);
    expect(at(4)[0]).toMatchObject({ status: 'fail', severity: 'warning', values: { conductors: 4, percent: 80 } });
    expect(at(9)[0]?.values).toEqual({ conductors: 9, percent: 70 });
    expect(at(20)[0]?.values).toEqual({ conductors: 20, percent: 50 });
    expect(at(undefined)[0]).toMatchObject({ status: 'cannot_check', need: 'Current-carrying conductors bundled' });
  });

  it('NE3-058: 12 AWG copper on a 25 A breaker warns (60 C, 20 A); on 20 A passes; over 100 A uses 75 C', () => {
    expect(of(run([circuit(C1, { wire: '12', breaker: 25 })]), 'NE3-058')[0]).toMatchObject({
      status: 'fail',
      values: { wire: '12', breaker: 25, ampacity: 20 },
    });
    expect(of(run([circuit(C1, { wire: '12', breaker: 20 })]), 'NE3-058')).toEqual([]);
    expect(of(run([circuit(C1, { wire: '10', breaker: 30 })]), 'NE3-058')).toEqual([]);
    expect(of(run([circuit(C1, { wire: '2', breaker: 110 })]), 'NE3-058')).toEqual([]);
    expect(of(run([circuit(C1, { wire: '2', breaker: 125 })]), 'NE3-058')[0]?.values).toEqual({
      wire: '2',
      breaker: 125,
      ampacity: 115,
    });
    expect(of(run([circuit(C1)]), 'NE3-058')[0]).toMatchObject({ status: 'cannot_check', need: 'Wire' });
    expect(of(run([circuit(C1, { wire: '12', material: 'aluminum' })]), 'NE3-058')[0]?.need).toBe(NEED.ampacity);
  });

  it('NE3-058 leaves an NM circuit to NE3-099 (one result per circuit)', () => {
    const nm = run([circuit(C1, { wire: '12', breaker: 25, code: { wiring_method: 'nm_cable' } })]);
    expect(of(nm, 'NE3-058')).toEqual([]);
    expect(of(nm, 'NE3-099')).toHaveLength(1);
  });

  it('NE3-099: an NM circuit on 10 AWG with a 40 A breaker warns (60 C, 30 A); 30 A passes', () => {
    const nm = (wire: string | undefined, breaker: number) =>
      of(run([circuit(C1, { wire, breaker, code: { wiring_method: 'nm_cable' } })]), 'NE3-099');
    expect(nm('10', 40)[0]).toMatchObject({ status: 'fail', values: { wire: '10', breaker: 40, ampacity: 30 } });
    expect(nm('10', 30)).toEqual([]);
    expect(nm('6', 50)).toEqual([]);
    expect(nm('8', 50)[0]?.values).toEqual({ wire: '8', breaker: 50, ampacity: 40 });
    expect(nm(undefined, 20)[0]).toMatchObject({ status: 'cannot_check', need: 'Wire' });
    expect(of(run([circuit(C1, { wire: '10', breaker: 40, code: { wiring_method: 'emt' } })]), 'NE3-099')).toEqual([]);
  });

  it('NE3-059: a new panel in a damp or wet location warns; dry passes; not set is asked on its room', () => {
    const at = (code?: Values, roomCode?: Values) => run([...walls(), room('garage', roomCode), panel(PANEL, { code })]);
    expect(of(at({ location_class: 'wet' }), 'NE3-059')[0]).toMatchObject({
      status: 'fail',
      objectId: PANEL,
      values: { location: 'wet' },
    });
    expect(of(at({ location_class: 'dry' }), 'NE3-059')).toEqual([]);
    expect(of(at(undefined, { location_class: 'damp' }), 'NE3-059')[0]).toMatchObject({ status: 'fail', objectId: PANEL });
    expect(of(at(), 'NE3-059')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Location', objectId: ROOM }),
    ]);
    expect(of(run([panel(PANEL, { status: 'existing' })]), 'NE3-059')).toEqual([]);
  });

  it('NE3-066: a new box in a wet location warns; dry passes; not set names the location', () => {
    const at = (code?: Values) => run([...walls(), room('bath'), device(DEV, 'receptacle_duplex', { x: 60, y: 0 }, { code })]);
    expect(of(at({ location_class: 'wet' }), 'NE3-066')[0]).toMatchObject({ status: 'fail', objectId: DEV });
    expect(of(at({ location_class: 'dry' }), 'NE3-066')).toEqual([]);
    expect(of(at(), 'NE3-066')[0]).toMatchObject({ status: 'cannot_check', need: 'Location', objectId: ROOM });
  });

  it('NE3-067 and NE3-068 (Settled row 1): 18.0 cu in. holding 20.25 cu in. of 12 AWG allowances warns; 20.25 passes', () => {
    const fail18 = of(run(boxModel({ ...FILL, box_volume: 18 })), 'NE3-067');
    expect(fail18).toEqual([
      expect.objectContaining({ status: 'fail', severity: 'warning', objectId: DEV, values: { volume: 18, fill: 20.25 } }),
    ]);
    expect(of(run(boxModel(FILL)), 'NE3-067')).toEqual([]);
    // One result per box: the parts never report on their own.
    const all = run(boxModel({ ...FILL, box_volume: 18 }));
    for (const id of ['NE3-068', 'NE3-069', 'NE3-070', 'NE3-071', 'NE3-072']) expect(of(all, id), id).toEqual([]);
  });

  it('NE3-069 to NE3-072: each part of the fill counts by its check text', () => {
    // NE3-069: one more conductor (10 allowances, 22.5) over 20.25 warns.
    expect(of(run(boxModel({ ...FILL, box_conductors: 7 })), 'NE3-067')[0]?.values).toEqual({ volume: 20.25, fill: 22.5 });
    // NE3-070: internal clamps add one allowance.
    expect(of(run(boxModel({ ...FILL, box_clamps: true })), 'NE3-067')[0]?.values).toEqual({ volume: 20.25, fill: 22.5 });
    // NE3-071: a second device adds two allowances.
    expect(of(run(boxModel({ ...FILL, box_devices: 2 })), 'NE3-067')[0]?.values).toEqual({ volume: 20.25, fill: 24.75 });
    // NE3-072: up to four grounds count one allowance; the fifth adds a quarter.
    expect(of(run(boxModel({ ...FILL, box_grounds: 4 })), 'NE3-067')).toEqual([]);
    expect(of(run(boxModel({ ...FILL, box_grounds: 5 })), 'NE3-067')[0]?.values).toEqual({ volume: 20.25, fill: 20.8125 });
    // No grounds: no allowance (8 allowances, 18.0).
    expect(of(run(boxModel({ ...FILL, box_volume: 18, box_grounds: 0 })), 'NE3-067')).toEqual([]);
    // 14 AWG at 2.0 cu in.: 9 allowances = 18.0 fits an 18.0 box.
    expect(of(run(boxModel({ ...FILL, box_volume: 18 }, '14')), 'NE3-067')).toEqual([]);
  });

  it('AC-EZD-635-2 NE3-067 to NE3-072: a value not set names it, and a metal box names Table 314.16(A)', () => {
    const need = (code: Values, wire: string | null = '12') => of(run(boxModel(code, wire)), 'NE3-067')[0];
    const without = (key: string) => Object.fromEntries(Object.entries(FILL).filter(([k]) => k !== key));
    expect(need(without('box_volume'))).toMatchObject({ status: 'cannot_check', need: 'Box volume' });
    expect(need(without('box_conductors'))).toMatchObject({ status: 'cannot_check', need: 'Conductors in box' });
    expect(need(without('box_clamps'))).toMatchObject({ status: 'cannot_check', need: 'Box has internal clamps' });
    expect(need(without('box_devices'))).toMatchObject({ status: 'cannot_check', need: 'Devices in box' });
    expect(need(without('box_grounds'))).toMatchObject({ status: 'cannot_check', need: 'Ground wires in box' });
    expect(need(without('box_material'))).toMatchObject({ status: 'cannot_check', need: 'Box material' });
    expect(need({ ...FILL, box_material: 'metal' })?.need).toContain('Table 314.16(A)');
    // The wire size is the circuit's; not set is asked on the circuit.
    expect(of(run(boxModel(FILL, null)), 'NE3-067')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Wire', objectId: C1 }),
    ]);
  });

  it('NE3-074: 1/2 in. of tile over a box in noncombustible finish warns; 1/4 in. passes; combustible must be flush', () => {
    const at = (code?: Values) => of(run([...walls(), device(DEV, 'switch_single', { x: 60, y: 0 }, { code })]), 'NE3-074');
    expect(at({ finish_at_device: 'noncombustible', added_finish_thickness: 0.5 })[0]).toMatchObject({
      status: 'fail',
      values: { measured: 0.5, required: 0.25 },
    });
    expect(at({ finish_at_device: 'noncombustible', added_finish_thickness: 0.25 })).toEqual([]);
    expect(at({ finish_at_device: 'combustible', added_finish_thickness: 0.25 })[0]?.values).toEqual({
      measured: 0.25,
      required: 0,
    });
    expect(at({ finish_at_device: 'combustible', added_finish_thickness: 0 })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: 'Finish at device' });
    expect(at({ finish_at_device: 'noncombustible' })[0]).toMatchObject({ need: 'Added finish thickness' });
  });

  it('NE3-080: a new ceiling luminaire over 50 lb warns; 50 lb passes; not set names the weight', () => {
    const at = (code?: Values) => of(run([device(DEV, 'recessed_light', { x: 60, y: 60 }, { code })]), 'NE3-080');
    expect(at({ luminaire_weight: 60 })[0]).toMatchObject({ status: 'fail', values: { weight: 60, limit: 50 } });
    expect(at({ luminaire_weight: 50 })).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: 'Luminaire weight' });
  });

  it('NE3-081 (Settled row 2): a receptacle on no wall line is a floor receptacle; one on a wall passes', () => {
    const floor = of(run([...walls(), device(DEV, 'receptacle_duplex', { x: 60, y: 60 })]), 'NE3-081');
    expect(floor).toEqual([expect.objectContaining({ status: 'fail', severity: 'warning', objectId: DEV })]);
    expect(of(run([...walls(), device(DEV, 'receptacle_duplex', { x: 60, y: 0 })]), 'NE3-081')).toEqual([]);
    // Settled row 2: its Checklist item, a title that loads with the check list (office.check_panel.*).
    expect((en as Record<string, unknown>)['office.check_panel.rule.ne3_081']).toBe('Listed floor box required');
    // A switch is not a receptacle.
    expect(of(run([...walls(), device(DEV, 'switch_single', { x: 60, y: 60 })]), 'NE3-081')).toEqual([]);
  });

  it('NE3-082 (Settled row 2): a new ceiling light in a bedroom with no fan-rated box warns; yes passes', () => {
    const at = (type: string | null, code?: Values) =>
      of(run([...walls(), room(type), device(DEV, 'recessed_light', { x: 60, y: 60 }, { code })]), 'NE3-082');
    expect(at('bedroom', { light_fan_rated_box: false })).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DEV }),
    ]);
    expect(at('living', { light_fan_rated_box: true })).toEqual([]);
    // NE4-029's Fan-rated box field, when set on the light, is read first.
    expect(at('bedroom', { fan_rated_box: false })).toEqual([expect.objectContaining({ status: 'fail' })]);
    expect(at('bedroom', { fan_rated_box: true, light_fan_rated_box: false })).toEqual([]);
    expect(at('kitchen')[0]).toMatchObject({ status: 'cannot_check', need: 'Fan-rated box', objectId: DEV });
    // A bath is not one of the rooms; a room with no type is asked for its type.
    expect(at('bath', { light_fan_rated_box: false })).toEqual([]);
    expect(at(null)[0]).toMatchObject({ status: 'cannot_check', need: 'Room type', objectId: ROOM });
  });

  it('NE3-086 (Settled row 3): a Demo box left with a blank cover under a new countertop warns; removed passes', () => {
    const at = (answer: string | undefined, top: boolean) =>
      of(
        run([
          ...walls(),
          room('kitchen'),
          device(DEV, 'receptacle_duplex', { x: 60, y: 0 }, {
            status: 'demo',
            code: answer === undefined ? undefined : { abandoned_box: answer },
          }),
          ...(top ? [countertop(rect(96, 25.5, 12, 0))] : []),
        ]),
        'NE3-086',
      );
    expect(at('blank_cover', true)).toEqual([
      expect.objectContaining({ status: 'fail', objectId: ROOM, values: { boxes: 1 } }),
    ]);
    expect(at('blank_cover', false)).toEqual([]);
    // A New base cabinet box on wall 1 over the device covers it too; an Existing one does not.
    const cabinet = (status: string): ModelObject[] => [
      {
        id: uid(810),
        type: 'cabinet_run',
        data: { geometry: { hostWallId: W1, start: { x: 12, y: 0 }, axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Run', base: [uid(811)], upper: [] } },
      } as unknown as ModelObject,
      {
        id: uid(811),
        type: 'cabinet_box',
        data: {
          status,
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
    const underCabinet = (status: string) =>
      of(
        run([
          ...walls(),
          room('kitchen'),
          device(DEV, 'receptacle_duplex', { x: 30, y: 0 }, { status: 'demo', code: { abandoned_box: 'blank_cover' } }),
          ...cabinet(status),
        ]),
        'NE3-086',
      );
    expect(underCabinet('new')).toEqual([expect.objectContaining({ status: 'fail', objectId: ROOM, values: { boxes: 1 } })]);
    expect(underCabinet('existing')).toEqual([]);
    expect(at('removed', true)).toEqual([]);
    expect(at(undefined, false)[0]).toMatchObject({
      status: 'cannot_check',
      need: 'Abandoned or relocated box',
      objectId: ROOM,
    });
    // An existing (kept) device is not asked.
    expect(of(run([...walls(), room('kitchen'), device(DEV, 'receptacle_duplex', { x: 60, y: 0 }, { status: 'existing' })]), 'NE3-086')).toEqual([]);
  });

  it('NE3-090: a new NM circuit to a box in a wet location or in an unfurred masonry wall warns; EMT passes', () => {
    const at = (code: Values | undefined, devCode?: Values, wallCode?: Values, studless = false) => {
      const ws = walls(wallCode ? { [W1]: wallCode } : {}).map((w) =>
        studless && w.id === W1 && w.type === 'wall'
          ? ({
              ...w,
              data: {
                ...w.data,
                attributes: { ...w.data.attributes, layers: [{ material: 'drywall', thickness: 0.5 }] },
              },
            } as ModelObject)
          : w,
      );
      return of(
        run([...ws, room('bedroom'), circuit(C1, { wire: '12', code }), device(DEV, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C1, code: devCode })]),
        'NE3-090',
      );
    };
    expect(at({ wiring_method: 'nm_cable' }, { location_class: 'wet' })[0]).toMatchObject({
      status: 'fail',
      objectId: C1,
      values: { location: 'wet' },
    });
    expect(at({ wiring_method: 'emt' }, { location_class: 'wet' })).toEqual([]);
    expect(at({ wiring_method: 'nm_cable' }, { location_class: 'dry' })).toEqual([]);
    expect(at({ wiring_method: 'nm_cable' }, undefined, { masonry_wall: true }, true)[0]).toMatchObject({
      status: 'fail',
      values: { masonry: true },
    });
    // A furred masonry wall (with a stud layer) is fine.
    expect(at({ wiring_method: 'nm_cable' }, undefined, { masonry_wall: true }, false)).toEqual([]);
    expect(at({ wiring_method: 'nm_cable' }, undefined, undefined, true)).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Masonry wall', objectId: W1 }),
    ]);
    expect(at(undefined)[0]).toMatchObject({ status: 'cannot_check', need: 'Wiring method', objectId: C1 });
  });

  it('NE3-094: with new NM wiring, a scuttle needs guards within 6 ft and a permanent stair within 7 ft; no NM, none', () => {
    const at = (code?: Values, method = 'nm_cable') =>
      of(run([hatch(code), circuit(C1, { wire: '12', code: { wiring_method: method } })]), 'NE3-094');
    expect(at({ attic_access_type: 'scuttle' })[0]).toMatchObject({
      status: 'fail',
      objectId: HATCH,
      values: { access: 'scuttle', guard_ft: 6 },
    });
    expect(at({ attic_access_type: 'permanent_stair' })[0]?.values).toEqual({ access: 'permanent_stair', guard_ft: 7 });
    expect(at({ attic_access_type: 'scuttle' }, 'emt')).toEqual([]);
    expect(at()[0]).toMatchObject({ status: 'cannot_check', need: 'Attic access type' });
  });
});

describe('EZD-635 Reminders appear when their trigger object exists and not otherwise (AC-EZD-635-3)', () => {
  const nm = (id = C1) => circuit(id, { wire: '12', code: { wiring_method: 'nm_cable' } });
  const cases: { ids: string[]; with: () => ModelObject[]; without: () => ModelObject[] }[] = [
    {
      ids: ['NE3-060', 'NE3-062', 'NE3-063'],
      with: () => [panel(PANEL)],
      without: () => [panel(PANEL, { status: 'existing' })],
    },
    {
      ids: ['NE3-061'],
      with: () => [circuit(C1, { wire: '12' })],
      without: () => [panel(PANEL, { status: 'existing' }), circuit(C1, { wire: '12', status: 'existing' })],
    },
    {
      ids: ['NE3-064', 'NE3-065', 'NE3-075', 'NE3-077', 'NE3-078', 'NE3-079'],
      with: () => [device(DEV, 'switch_single', { x: 60, y: 0 })],
      without: () => [device(DEV, 'switch_single', { x: 60, y: 0 }, { status: 'existing' }), device(DEV2, 'data', { x: 30, y: 0 })],
    },
    {
      ids: ['NE3-073'],
      with: () => [device(DEV, 'switch_single', { x: 60, y: 0 }, { code: { box_material: 'nonmetallic' } })],
      without: () => [device(DEV, 'switch_single', { x: 60, y: 0 }, { code: { box_material: 'metal' } })],
    },
    {
      ids: ['NE3-085'],
      with: () => [circuit(C1, { wire: '4', breaker: 70 })],
      without: () => [circuit(C1, { wire: '6', breaker: 50 })],
    },
    {
      ids: ['NE3-088'],
      with: () => [circuit(C1, { wire: '12', code: { wiring_method: 'mc_cable' } })],
      without: () => [nm()],
    },
    {
      ids: ['NE3-089', 'NE3-093', 'NE3-095', 'NE3-096', 'NE3-097', 'NE3-101'],
      with: () => [nm()],
      without: () => [circuit(C1, { wire: '12', code: { wiring_method: 'emt' } }), circuit(C2, { wire: '12', status: 'existing', code: { wiring_method: 'nm_cable' } })],
    },
    {
      ids: ['NE3-091'],
      with: () => [...walls(), room('garage'), device(DEV, 'receptacle_duplex', { x: 60, y: 0 })],
      without: () => [...walls(), room('bedroom'), device(DEV, 'receptacle_duplex', { x: 60, y: 0 })],
    },
    {
      ids: ['NE3-100'],
      with: () => [nm(C1), nm(C2)],
      without: () => [nm(C1)],
    },
    {
      ids: ['NE3-102', 'NE3-103'],
      with: () => [panel(PANEL, { status: 'existing' }), panel(SUB, { parent: PANEL })],
      without: () => [panel(PANEL)],
    },
    {
      ids: ['NE3-106'],
      with: () => [fixture(uid(900), 'hvac', 'condenser'), fixture(uid(901), 'fixture', 'water_heater')],
      without: () => [fixture(uid(900), 'hvac', 'condenser', 'existing'), fixture(uid(901), 'fixture', 'dishwasher')],
    },
  ];
  for (const c of cases) {
    it(`${c.ids.join(', ')}: once with the trigger, never without`, () => {
      const withIt = run(c.with());
      const without = run(c.without());
      for (const id of c.ids) {
        expect(of(withIt, id), id).toEqual([expect.objectContaining({ status: 'reminder', type: 'reminder' })]);
        expect(of(without, id), id).toEqual([]);
      }
    });
  }

  it('the Reminders whose trigger is not in the model never appear, and are named as not checked', () => {
    const everything = [
      ...walls(),
      room('garage'),
      panel(PANEL),
      panel(SUB, { parent: PANEL }),
      nm(C1),
      nm(C2),
      device(DEV, 'receptacle_duplex', { x: 60, y: 0 }, { circuit: C1 }),
      device(DEV2, 'recessed_light', { x: 60, y: 60 }, { circuit: C1 }),
      fixture(uid(900), 'hvac', 'condenser'),
      fixture(uid(901), 'fixture', 'disposal'),
    ];
    const results = run(everything);
    for (const id of NOT_CHECKED.ruleIds) expect(of(results, id), id).toEqual([]);
  });

  it('the Reminders and checks run under the 8th Edition too, with its sections', () => {
    const r = of(run([...walls(), room('garage'), device(DEV, 'switch_single', { x: 60, y: 0 })], FBC8), 'NE3-073');
    expect(r[0]).toMatchObject({ status: 'reminder', section: '314.17(C)' });
    expect(of(run([...walls(), room('garage'), device(DEV, 'switch_single', { x: 60, y: 0 })]), 'NE3-073')[0]?.section).toBe('314.17');
  });
});
