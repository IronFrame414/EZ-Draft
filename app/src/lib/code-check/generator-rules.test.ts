// EZD-658 (Q-0789; phase-57 EZD-658; AC-EZD-658-1 to -3; vault/build/assumptions/EZD-658.md): the Standby generator
// rules switched on. Expected values come from the ticket and the catalog (vault/spec/code-rules.json): the Reminders'
// applies_to name a permanently installed (standby) generator; G-002, G-010 and G-023 name a gas appliance outdoors or
// at grade; NE4-076 needs "Generator kW, transfer type (manual/automatic)"; NE4-074 is 445.18(D) in the 2020 NEC and
// 445.19(C) in the 2023.
//
// The house: room A (0,0)-(120,120) with its walls. A generator at (200,60) is outside every room; at (60,60) inside.
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { NOT_DRAWN, RULE_NEEDS } from '@ezdraft/geometry/code-check';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { checkDetail } from '../../editor/check/CheckResultsPanel';
import { en } from '../../server/messages/catalogs/en';
import { createT } from '../messages/t';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const EDITIONS = [FBC8, FBC9];
const registry = appRuleRegistry();
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const GEN = uid(658);

const house = (): ModelObject[] => {
  const r = roomObj(ROOM_A, rect(120, 120), 'Room', F1);
  return [
    ...chain(1, rect(120, 120)).map((w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject),
    { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'living' } } } as ModelObject,
  ];
};

type Attrs = { fuel?: string | null; outdoor?: boolean | null; kw?: number | null; transfer?: string | null };
const generator = (a: Attrs = {}, status = 'new', at: Point = { x: 200, y: 60 }): ModelObject =>
  ({
    id: GEN,
    type: 'hvac',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 } },
      status,
      level: F1,
      attributes: { kind: 'generator', width: 48, depth: 30, ...a },
    },
  }) as unknown as ModelObject;
const gasPoint = (serves: string | null): ModelObject =>
  ({
    id: uid(659),
    type: 'utility_point',
    data: {
      geometry: { point: { x: 200, y: 90 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'gas', servesObjectId: serves, label: null },
    },
  }) as unknown as ModelObject;

const EVERY_GENERATOR = ['R3-149', 'M-103', 'NE4-074', 'NE4-075', 'NE4-077', 'NE4-078', 'NE4-081'];
const GAS_OUTDOOR = ['G-002', 'G-010', 'G-023'];
const ON = [...EVERY_GENERATOR, 'NE4-076', ...GAS_OUTDOOR, 'G-030'];
const shown = (results: CheckResult[], ids: readonly string[]) => ids.filter((id) => of(results, id).length > 0);

describe('EZD-658 a New standby generator brings its rules (AC-EZD-658-1)', () => {
  it.each(EDITIONS)('R3-149, M-103, NE4-074, NE4-075, NE4-077, NE4-078 and NE4-081 appear once, in the Checklist (%s)', (edition) => {
    const r = run([...house(), generator({ fuel: 'diesel', outdoor: true, kw: 22, transfer: 'automatic' })], edition);
    for (const id of EVERY_GENERATOR) {
      expect(of(r, id), id).toHaveLength(1);
      expect(of(r, id)[0]).toMatchObject({ status: 'reminder', objectId: GEN });
    }
  });

  it('none of them appears with no generator, even in a model with other new hvac work', () => {
    const g = generator() as unknown as { data: { attributes: object } };
    const furnace = {
      ...g,
      id: uid(700),
      data: { ...g.data, attributes: { ...g.data.attributes, kind: 'gas_furnace' } },
    } as unknown as ModelObject;
    for (const edition of EDITIONS) {
      expect(shown(run(house(), edition), ON), edition).toEqual([]);
      expect(shown(run([...house(), furnace, gasPoint(uid(700))], edition), ON)).toEqual([]);
    }
  });

  it('an Existing generator brings none of them (the triggers are new work)', () => {
    const r = run([...house(), generator({ fuel: 'natural_gas', outdoor: true }, 'existing')]);
    expect(shown(r, ON)).toEqual([]);
  });

  it('NE4-074 takes its section by edition: 445.18(D) in the 2020 NEC, 445.19(C) in the 2023', () => {
    const g = generator({ fuel: 'diesel' });
    expect(of(run([...house(), g], FBC8), 'NE4-074')[0]?.section).toBe('445.18(D)');
    expect(of(run([...house(), g], FBC9), 'NE4-074')[0]?.section).toBe('445.19(C)');
  });

  it('with a generator in the model the Check list no longer names them; NE4-079 and NE4-080 stay not checked', () => {
    for (const edition of EDITIONS) {
      const listed = notCheckedRuleIds(edition);
      for (const id of [...EVERY_GENERATOR, 'NE4-076', ...GAS_OUTDOOR]) expect(listed, `${edition} ${id}`).not.toContain(id);
      expect(listed).toEqual(expect.arrayContaining(['NE4-079', 'NE4-080']));
    }
  });
});

describe('EZD-658 gas and outdoor (AC-EZD-658-2)', () => {
  it.each(['natural_gas', 'lp'])('a %s outdoor generator also brings G-002, G-010 and G-023, and G-030', (fuel) => {
    for (const edition of EDITIONS) {
      const r = run([...house(), generator({ fuel, outdoor: true })], edition);
      expect(shown(r, [...GAS_OUTDOOR, 'G-030']), edition).toEqual([...GAS_OUTDOOR, 'G-030']);
      for (const id of GAS_OUTDOOR) expect(of(r, id)[0]).toMatchObject({ status: 'reminder', objectId: GEN });
    }
  });

  it('a diesel outdoor generator brings none of G-002, G-010, G-023 (nor G-030)', () => {
    for (const edition of EDITIONS) {
      const r = run([...house(), generator({ fuel: 'diesel', outdoor: true })], edition);
      expect(shown(r, [...GAS_OUTDOOR, 'G-030']), edition).toEqual([]);
    }
  });

  it('a gas generator set Outdoor no brings G-030 but not the outdoor rules', () => {
    const r = run([...house(), generator({ fuel: 'natural_gas', outdoor: false })]);
    expect(shown(r, [...GAS_OUTDOOR, 'G-030'])).toEqual(['G-030']);
  });

  it('with Outdoor not set, a gas generator outside every room is outdoors and one inside a room is not', () => {
    expect(shown(run([...house(), generator({ fuel: 'lp' })]), GAS_OUTDOOR)).toEqual(GAS_OUTDOOR);
    expect(shown(run([...house(), generator({ fuel: 'lp' }, 'new', { x: 60, y: 60 })]), GAS_OUTDOOR)).toEqual([]);
  });

  it('with Fuel not set it is gas only when a gas utility point serves it', () => {
    expect(shown(run([...house(), generator({ outdoor: true })]), [...GAS_OUTDOOR, 'G-030'])).toEqual([]);
    expect(shown(run([...house(), generator({ outdoor: true }), gasPoint(GEN)]), GAS_OUTDOOR)).toEqual(GAS_OUTDOOR);
  });
});

describe('EZD-658 NE4-076 standby capacity (AC-EZD-658-3)', () => {
  const ne4076 = (a: Attrs, edition = FBC9) => of(run([...house(), generator({ fuel: 'diesel', ...a })], edition), 'NE4-076');
  const line = (r: CheckResult) => checkDetail(t, r, 'Standby generator') ?? '';

  it.each(EDITIONS)('a generator with no kW and no transfer is cannot-check, naming the generator kW and transfer (%s)', (edition) => {
    const [r] = ne4076({}, edition);
    expect(r).toMatchObject({ status: 'cannot_check', objectId: GEN, type: 'needs_data' });
    expect(r!.need).toContain('Generator kW');
    expect(r!.need).toContain('Transfer');
    expect(line(r!)).toContain('Generator kW');
    expect(line(r!)).toContain('Transfer');
  });

  it('with no kW but a transfer it names the generator kW; with a kW but no transfer it names Transfer', () => {
    const [noKw] = ne4076({ transfer: 'manual' });
    expect(noKw).toMatchObject({ status: 'cannot_check', need: 'Generator kW' });
    expect(line(noKw!)).toBe('Generator kW not set in Standby generator');
    const [noTransfer] = ne4076({ kw: 22 });
    expect(noTransfer).toMatchObject({ status: 'cannot_check', need: 'Transfer' });
  });

  it('with kW and transfer typed it is the sizing item, carrying the kW and transfer (Settled "NE4-076")', () => {
    for (const transfer of ['manual', 'automatic']) {
      const [r] = ne4076({ kw: 22, transfer });
      expect(r).toMatchObject({ status: 'fail', values: { kw: 22, transfer } });
      expect(line(r!)).toContain('Generator 22 kW');
      expect(line(r!)).toContain('loads run at once (manual transfer)');
      expect(line(r!)).toContain('full transferred load (automatic transfer)');
    }
  });

  it('is no longer a not-drawn rule in the needs map: it reads the generator kW and transfer', () => {
    expect(RULE_NEEDS['NE4-076']).not.toBe(NOT_DRAWN);
    expect(RULE_NEEDS['NE4-076']).toEqual(['generator_kw', 'generator_transfer']);
  });
});
