// EZD-662 (AC-EZD-662-3; phase-57 EZD-662 "Plan symbol: the drafting valve mark (two triangles tip to tip, 6 in.)
// with its tag RPZ, DC, PVB, AVB, TMV, REG, BWV or AAV, in the drawing list"; tags: vault/build/assumptions/EZD-662.md
// Settled "Layer and wording"; mark height 3" and the tag 1" clear on the right: Open rows). Expected values by hand: a
// valve at (55, 2) draws its mark from x 52 to 58 as four lines: the diagonals (52, 3.5)-(58, 0.5) and
// (52, 0.5)-(58, 3.5), which cross at the tips on (55, 2), and the bases x 52 and x 58 from y 0.5 to 3.5. The tag is 4.5" tall, 4.5 / (12 / 18) = 6.75 pt at the sheet scale, its left
// edge 1" clear of the mark (x 59), level with the point.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import { SHEET_ANNOTATION_SCALE } from '../dimensions/items';
import { symbolIdOf, SYSTEM_SYMBOLS } from '../drawing/symbol-key';
import type { DrawingItem } from '../drawing/types';
import { moveSelection } from '../moves/selection';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, VALVE_KINDS, type ModelObject, type ValveKind } from '../schema';
import { utilityPointPickShape } from '../selection/shapes';
import type { UtilityPointObject } from './fixtures';
import { valveItems, valvePlanItems, type ValveObject } from './valve-drawing';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const V = '00000000-0000-4000-8000-000000000031';
const p = (x: number, y: number) => ({ x, y });

const BACKFLOW: readonly string[] = ['rpz', 'double_check', 'pvb', 'avb'];
const valve = (kind: ValveKind, status: 'existing' | 'demo' | 'new' = 'new', id = V): ValveObject => ({
  id,
  type: 'valve',
  data: {
    geometry: { point: p(55, 2) },
    status,
    level: F1,
    attributes: { kind, serves: BACKFLOW.includes(kind) ? 'potable' : null },
  },
});

const TAGS: Record<ValveKind, string> = {
  rpz: 'RPZ',
  double_check: 'DC',
  pvb: 'PVB',
  avb: 'AVB',
  mixing: 'TMV',
  gas_regulator: 'REG',
  backwater: 'BWV',
  aav: 'AAV',
};

const lines = (items: DrawingItem[]) =>
  items.flatMap((i) => (i.kind === 'line' ? [[i.layer, i.role, i.from, i.to]] : []));

describe('EZD-662 AC-3 each kind draws the valve mark with its tag', () => {
  it('two triangles tip to tip, 6" long, meeting at the point: two diagonals and two bases', () => {
    const items = valveItems(valve('rpz'), SHEET_ANNOTATION_SCALE);
    expect(lines(items)).toEqual([
      ['new', 'beyond', p(52, 3.5), p(58, 0.5)],
      ['new', 'beyond', p(52, 0.5), p(58, 3.5)],
      ['new', 'beyond', p(52, 3.5), p(52, 0.5)],
      ['new', 'beyond', p(58, 3.5), p(58, 0.5)],
    ]);
  });

  it('every kind writes its tag beside the mark, 6.75 pt on a sheet, 1" clear on the right', () => {
    for (const kind of VALVE_KINDS) {
      const items = valveItems(valve(kind), SHEET_ANNOTATION_SCALE);
      const texts = items.filter((i) => i.kind === 'text');
      expect(texts, kind).toHaveLength(1);
      const t = texts[0]!;
      if (t.kind !== 'text') throw new Error('not text');
      expect(t.text).toBe(TAGS[kind]);
      expect(t.sizePt).toBe(6.75);
      expect(t.at.x - (t.widthPt * SHEET_ANNOTATION_SCALE.modelInPerPt) / 2).toBeCloseTo(59, 9);
      expect(t.at.y).toBe(2);
    }
  });

  it('every item is in the valve status layer', () => {
    for (const status of ['existing', 'demo', 'new'] as const)
      for (const i of valveItems(valve('aav', status), SHEET_ANNOTATION_SCALE)) expect(i.layer).toBe(status);
  });

  it('the drawing list holds the mark and tag of each valve through extraItems, under its id; not without them', () => {
    const objects: ModelObject[] = [
      { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } },
      ...VALVE_KINDS.map((k, n) => valve(k, 'new', `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`)),
    ];
    const opts = { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 };
    // EZD-662 (11 Budgets): the valves are drawn through extraItems, so their code stays out of the first download.
    expect(buildDrawingList({ objects }, opts).items.filter((i) => i.objectId !== F1)).toEqual([]);
    const list = buildDrawingList({ objects }, opts, [], {
      extraItems: (onFloor) => valvePlanItems(onFloor, SHEET_ANNOTATION_SCALE),
    });
    VALVE_KINDS.forEach((k, n) => {
      const id = `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
      const mine = list.items.filter((i) => i.objectId === id);
      expect(mine.filter((i) => i.kind === 'line'), k).toHaveLength(4);
      expect(mine.filter((i) => i.kind === 'text').map((i) => (i.kind === 'text' ? i.text : ''))).toEqual([TAGS[k]]);
    });
  });

  it('the symbol key lists each kind, with the plumbing symbols', () => {
    for (const k of VALVE_KINDS) {
      expect(symbolIdOf(valve(k))).toBe(`valve.${k}`);
      expect(SYSTEM_SYMBOLS.find((s) => s.id === `valve.${k}`)?.group).toBe('plumbing');
    }
  });
});

describe('EZD-662 a valve picks and moves as one point', () => {
  it('picks by the utility point 6" square, which holds its mark', () => {
    const s = utilityPointPickShape(valve('pvb') as unknown as UtilityPointObject);
    if (s.kind !== 'quad') throw new Error('not a quad');
    expect(s.points).toEqual([p(58, 5), p(52, 5), p(52, -1), p(58, -1)]);
  });

  it('a move by (10, -4) moves its point to (65, -2) and keeps it valid', () => {
    const r = moveSelection([valve('backwater')], [V], p(10, -4));
    if (!r.ok) throw new Error('move refused');
    const moved: readonly ModelObject[] = r.changed;
    const v = moved.find((o) => o.id === V) as ValveObject | undefined;
    expect(v?.data.geometry.point).toEqual(p(65, -2));
    expect(parseStoredObject({ id: V, type: 'valve', schema_version: CURRENT_SCHEMA_VERSION, data: v!.data }).ok).toBe(true);
  });
});
