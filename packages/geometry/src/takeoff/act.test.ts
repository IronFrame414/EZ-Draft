// EZD-1611c (AC-EZD-1611c-1; 09i Takeoff rules, ACT rows; vault/build/assumptions/EZD-1611c.md Settled "ACT lines",
// "Test numbers"): the ACT fixture returns its expected JSON. Every expected number is worked by hand in
// fixtures/act.md (the settled 12' x 10' room: 3 mains, 3 main pieces, 4 wall angle pieces, 9 hanger wires), never
// from running this code.
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import expected from './fixtures/act.expected.json';
import model from './fixtures/act.model.json';
import kbExpected from './fixtures/kitchen-bath.expected.json';
import { actTakeoff, takeoff, type TakeoffActLine, type TakeoffAllSettings } from './index';

const parse = (objects: unknown[]): ModelObject[] =>
  (objects as StoredObject[]).map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
const objects = parse(model.objects);
const lines = expected.lines as TakeoffActLine[];
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

describe('EZD-1611c ACT takeoff', () => {
  it('AC-EZD-1611c-1 the ACT fixture returns its expected JSON', () => {
    expect(actTakeoff(objects, expected.settings, { scope: 'new' })).toEqual(lines);
  });

  it('the settled 12 x 10 room: 3 mains in 3 pieces, 4 wall angle pieces, 9 hanger wires', () => {
    const office = actTakeoff(objects, expected.settings, { scope: 'new' }).filter((l) => l.roomId === uid(0x31));
    const by = (item: string) => office.find((l) => l.item === item)!;
    expect(by('act_main')).toMatchObject({ qty: 36, count: { unit: 'pieces', value: 3 } });
    expect(by('act_wall_angle')).toMatchObject({ qty: 44, count: { unit: 'pieces', value: 4 } });
    expect(by('act_hanger_wire').qty).toBe(9);
    // A 2 x 4 grid has no 2 ft tees.
    expect(office.some((l) => l.item === 'act_cross_tee_2')).toBe(false);
  });

  it('missing settings read the formulas table numbers (waste 5%, mains and hangers at 4 ft)', () => {
    expect(actTakeoff(objects, {}, { scope: 'new' })).toEqual(lines);
  });

  it('an ACT waste not entered keeps the tile count with no total', () => {
    const tile = actTakeoff(objects, { ...expected.settings, actWaste: null }, { scope: 'new' })[0]!;
    expect(tile).toMatchObject({
      item: 'act_tile',
      qty: 18,
      waste: { material: 'act', pct: null },
      total: null,
    });
  });

  it('the Defaults spacings change the mains and hangers', () => {
    // Mains at 2 ft: ceil(10 / 2) = 5 mains of 12' = 60 LF, 5 pieces; hangers at 6 ft: 5 x ceil(12 / 6) = 10.
    const office = actTakeoff(objects, { actMainSpacingIn: 24, hangerSpacingIn: 72 }, { scope: 'new' }).filter(
      (l) => l.roomId === uid(0x31),
    );
    expect(office.find((l) => l.item === 'act_main')).toMatchObject({
      qty: 60,
      count: { unit: 'pieces', value: 5 },
    });
    expect(office.find((l) => l.item === 'act_hanger_wire')!.qty).toBe(10);
  });

  it('a grid on a Demo room, or a Demo grid, gives no line', () => {
    const demo = objects.map((o) =>
      o.type === 'act_grid' && o.id === uid(0x51)
        ? { ...o, data: { ...o.data, status: 'demo' as const } }
        : o,
    );
    expect(actTakeoff(demo, {}, { scope: 'new' }).some((l) => l.roomId === uid(0x31))).toBe(false);
  });

  it('the whole takeoff puts the ACT lines in their rooms under the Ceiling trade', () => {
    const settings = {
      ...kbExpected.settings,
      countertopWaste: null,
      wireSlack: 15,
    } as TakeoffAllSettings;
    expect(takeoff(objects, settings, { scope: 'new' })).toEqual(lines);
  });
});
