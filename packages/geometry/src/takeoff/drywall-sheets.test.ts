// EZD-3107 (2.5D build spec "Takeoff > Building materials": "Drywall sheets: net wall area plus ceiling area, / sheet
// area (4x8 or 4x12), plus waste (default 12%)"; AC-EZD-3107-1 to -4; vault/build/assumptions/EZD-3107.md). Every
// expected number is worked by hand here (from the ACs), never from running the code.
//
// Sample kitchen: net wall 47,768 sq in (EZD-3099) + flat ceiling 145 1/2 x 169 1/2 = 24,662.25 sq in (EZD-3103)
// = 72,430.25 sq in / 144 = 502.99 SF. 12% waste: 563.35 SF; / 32 (4x8) = 17.6, 18 sheets; / 48 (4x12) = 11.74,
// 12 sheets. 0% waste: 502.99 / 32 = 15.72, 16 sheets. The line's total, rounded up to 0.1 as the drywall line
// always has: 72,430.25 x 1.12 / 144 = 563.346, 563.4.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import { roomFinishTakeoff, type TakeoffSettings } from './takeoff';

const settings = (drywall: number, sheet: number): TakeoffSettings => ({
  waste: { tile: 10, drywall, paint: 5, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: sheet,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
});

const sample = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const drywall = (objects: readonly ModelObject[], s: TakeoffSettings) => {
  const found = roomFinishTakeoff(objects, s).filter((l) => l.item === 'drywall');
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe('EZD-3107 drywall sheets, all scope', () => {
  it('AC-EZD-3107-1: sample kitchen, 4x8 sheets, 12% waste: 18 sheets from 502.99 SF', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = drywall(objects, settings(12, 32));
    expect(l).toMatchObject({
      roomId: room.id,
      roomName: 'Kitchen',
      trade: 'drywall',
      unit: 'SF',
      qty: 503,
      waste: { material: 'drywall', pct: 12 },
      total: 563.4,
      count: { unit: 'sheets', value: 18 },
    });
  });

  it('AC-EZD-3107-2: the same with 4x12 sheets is 12 sheets', () => {
    expect(drywall(sample(), settings(12, 48)).count).toEqual({ unit: 'sheets', value: 12 });
  });

  it('AC-EZD-3107-3: with drywall waste 0 the 4x8 count is 16 sheets', () => {
    const l = drywall(sample(), settings(0, 32));
    expect(l.count).toEqual({ unit: 'sheets', value: 16 });
    expect(l.waste).toEqual({ material: 'drywall', pct: 0 });
  });

  it('AC-EZD-3107-4: the source ids name the room, its wall faces and the openings taken off', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const kept = objects
      .filter((o) => o.type === 'wall' && o.data.status !== 'demo')
      .map((o) => o.id);
    const demo = objects.find((o) => o.type === 'wall' && o.data.status === 'demo')!;
    const openings = objects
      .filter(
        (o) =>
          o.type === 'opening' &&
          (o.data.attributes.kind === 'door' || o.data.attributes.kind === 'window'),
      )
      .map((o) => o.id);
    expect(openings).toHaveLength(2);
    const ids = drywall(objects, settings(12, 32)).sourceIds;
    expect(ids[0]).toBe(room.id);
    expect([...ids.slice(1)].sort()).toEqual([...kept, ...openings].sort());
    expect(ids).not.toContain(demo.id);
  });

  it('the drywall line reads the same areas as the wall net and ceiling area lines', () => {
    const lines = roomFinishTakeoff(sample(), settings(12, 32));
    const net = lines.find((l) => l.item === 'wall_net')!.qty;
    const ceiling = lines.find((l) => l.item === 'ceiling_area')!.qty;
    // 331.7 + 171.3 = 503.0
    expect(net + ceiling).toBeCloseTo(503, 5);
    expect(lines.find((l) => l.item === 'drywall')!.qty).toBe(503);
  });

  it('an unset drywall waste keeps the quantity with no total and no sheet count', () => {
    const s = settings(12, 32);
    const l = drywall(sample(), { ...s, waste: { ...s.waste, drywall: null } });
    expect(l).toMatchObject({ qty: 503, total: null, count: { unit: 'sheets', value: null } });
  });
});
