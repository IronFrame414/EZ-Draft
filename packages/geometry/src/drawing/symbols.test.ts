// EZD-3030 AC-EZD-3030-1 to -4 (2.5D build spec "Generated views > Flattened plan sheets" and "Elevations"): the
// symbol drawing library. Expected values come from the ticket's id list, the AC wording (centred within 1/64",
// 90 degrees equals the 0-degree drawing turned about its point) and the EZD-602 duplex description (a 4" circle
// crossed by two lines a third of its radius from the centre, 1.5 radii each way).
import { describe, expect, it } from 'vitest';
import type { Point } from '../schema';
import { elevationSymbol, planSymbol, SYMBOL_IDS, SYMBOL_NAMES } from './symbols';
import type { DrawingItem } from './types';

const TICKET_IDS = [
  'receptacle',
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_240v',
  'receptacle_floor',
  'switch',
  'switch_3way',
  'switch_dimmer',
  'wall_sconce',
  'recessed_light',
  'pendant',
  'ceiling_fixture',
  'ceiling_fan',
  'ice_maker_box',
  'sink',
  'toilet',
  'tub',
  'shower',
  'cabinet_box',
  'dedicated_circuit',
  'supply_drain_tag',
];

const AT: Point = { x: 37.25, y: -12.5 };
const TOL = 1 / 64;

/** The bounding box of an elevation drawing's lines, full circles and fills; text sits at the point (none here). */
function box(items: readonly DrawingItem[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const it of items) {
    if (it.kind === 'line') {
      xs.push(it.from.x, it.to.x);
      ys.push(it.from.y, it.to.y);
    } else if (it.kind === 'arc') {
      expect(it.endAngle - it.startAngle).toBe(360);
      xs.push(it.center.x - it.radius, it.center.x + it.radius);
      ys.push(it.center.y - it.radius, it.center.y + it.radius);
    } else if (it.kind === 'fill') {
      for (const p of it.points) {
        xs.push(p.x);
        ys.push(p.y);
      }
    } else if (it.kind === 'text') {
      expect(it.at.x).toBeCloseTo(AT.x, 9);
      expect(it.at.y).toBeCloseTo(AT.y, 9);
    }
  }
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

const turn = (p: Point, deg: number): Point => {
  const r = (deg * Math.PI) / 180;
  const dx = p.x - AT.x;
  const dy = p.y - AT.y;
  return {
    x: AT.x + dx * Math.cos(r) - dy * Math.sin(r),
    y: AT.y + dx * Math.sin(r) + dy * Math.cos(r),
  };
};

/** The 0-degree item turned `deg` about AT (a full circle stays 0 to 360). */
function turnItem(it: DrawingItem, deg: number): DrawingItem {
  switch (it.kind) {
    case 'line':
      return { ...it, from: turn(it.from, deg), to: turn(it.to, deg) };
    case 'arc':
      return it.endAngle - it.startAngle === 360
        ? { ...it, center: turn(it.center, deg) }
        : {
            ...it,
            center: turn(it.center, deg),
            startAngle: it.startAngle + deg,
            endAngle: it.endAngle + deg,
          };
    case 'fill':
      return { ...it, points: it.points.map((p) => turn(p, deg)) };
    case 'hatch':
      return it;
    case 'text':
      return { ...it, at: turn(it.at, deg), rotationDeg: it.rotationDeg + deg };
  }
}

/** Deep compare with numbers equal within 1e-9. */
function expectClose(a: unknown, b: unknown, path = ''): void {
  if (typeof a === 'number' && typeof b === 'number') {
    expect(Math.abs(a - b), `${path}: ${a} vs ${b}`).toBeLessThan(1e-9);
  } else if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    expect(Object.keys(a).sort(), path).toEqual(Object.keys(b).sort());
    for (const k of Object.keys(a))
      expectClose(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
        `${path}.${k}`,
      );
  } else {
    expect(a, path).toEqual(b);
  }
}

describe('EZD-3030 AC-EZD-3030-1: every id draws in plan and elevation; an unknown id draws nothing', () => {
  it('SYMBOL_IDS lists exactly the ticket ids, each with a display name key', () => {
    expect(SYMBOL_IDS.map((s) => s.id)).toEqual(TICKET_IDS);
    for (const s of SYMBOL_IDS) expect(SYMBOL_NAMES[s.nameKey].length).toBeGreaterThan(0);
  });
  it.each(TICKET_IDS)('%s has a non-empty plan and elevation drawing', (id) => {
    expect(planSymbol(id, AT, 0).length).toBeGreaterThan(0);
    expect(elevationSymbol(id, AT).length).toBeGreaterThan(0);
  });
  it('an unknown id returns an empty list', () => {
    expect(planSymbol('not_a_symbol', AT, 0)).toEqual([]);
    expect(elevationSymbol('not_a_symbol', AT)).toEqual([]);
    expect(planSymbol('toString', AT, 0)).toEqual([]);
  });
  it('the items carry the given layer and object id', () => {
    for (const it of planSymbol('switch', AT, 0, { layer: 'existing', objectId: 'd1' })) {
      expect(it.layer).toBe('existing');
      expect(it.objectId).toBe('d1');
    }
  });
});

describe('EZD-3030 AC-EZD-3030-2: elevation symbols centred; plan symbols turn with the rotation', () => {
  it.each(TICKET_IDS)('%s elevation box is centred on the point within 1/64"', (id) => {
    const b = box(elevationSymbol(id, AT));
    expect(Math.abs((b.minX + b.maxX) / 2 - AT.x)).toBeLessThanOrEqual(TOL);
    expect(Math.abs((b.minY + b.maxY) / 2 - AT.y)).toBeLessThanOrEqual(TOL);
  });
  it.each(TICKET_IDS)(
    '%s at 90 degrees equals the 0-degree drawing turned about its point',
    (id) => {
      const turned = planSymbol(id, AT, 0).map((it) => turnItem(it, 90));
      expectClose(planSymbol(id, AT, 90), turned);
    },
  );
});

describe('EZD-3030 AC-EZD-3030-3: the receptacle and switch variants draw differently', () => {
  it('receptacle, GFCI and dedicated give three different plan drawings', () => {
    const d = ['receptacle', 'receptacle_gfci', 'receptacle_dedicated'].map((id) =>
      JSON.stringify(planSymbol(id, AT, 0)),
    );
    expect(new Set(d).size).toBe(3);
  });
  it('switch, 3-way and dimmer give three different plan drawings', () => {
    const d = ['switch', 'switch_3way', 'switch_dimmer'].map((id) =>
      JSON.stringify(planSymbol(id, AT, 0)),
    );
    expect(new Set(d).size).toBe(3);
  });
});

describe('EZD-3030 AC-EZD-3030-4: the duplex and single switch are the plan marks EZD-602 drew', () => {
  const base = { layer: 'new', objectId: 'r1' } as const;
  it('the duplex is a 4" circle crossed by two lines 4/3" from the centre, 6" each way', () => {
    const c = { x: 10, y: 20 };
    expect(planSymbol('receptacle', c, 0, base)).toEqual([
      { ...base, kind: 'arc', role: 'beyond', center: c, radius: 4, startAngle: 0, endAngle: 360 },
      {
        ...base,
        kind: 'line',
        role: 'beyond',
        from: { x: 10 - 4 / 3, y: 14 },
        to: { x: 10 - 4 / 3, y: 26 },
      },
      {
        ...base,
        kind: 'line',
        role: 'beyond',
        from: { x: 10 + 4 / 3, y: 14 },
        to: { x: 10 + 4 / 3, y: 26 },
      },
    ]);
  });
  it('the single switch is a 4" circle with S at its centre, at the given text size', () => {
    const c = { x: 10, y: 20 };
    const items = planSymbol('switch', c, 0, { ...base, textPt: 9 });
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      ...base,
      kind: 'arc',
      role: 'beyond',
      center: c,
      radius: 4,
      startAngle: 0,
      endAngle: 360,
    });
    expect(items[1]).toMatchObject({
      ...base,
      kind: 'text',
      text: 'S',
      sizePt: 9,
      at: c,
      rotationDeg: 0,
    });
  });
});
