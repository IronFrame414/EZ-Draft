// EZD-3089 (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit spec Q1 "Plan scale must drop
// below 1/4" = 1'-0" where a plan does not fit on letter"; AC-EZD-3089-2, -4): the permit PDF prints a default plan
// viewport at the largest standard scale that fits its column, and its title block prints that scale; a viewport the
// user set keeps its scale on any paper. Expected values: a 40' x 30' plan is 10" x 7.5" at 1/4" = 1'-0", wider than a
// letter sheet's 11" less its margins and notes column, and well inside a 24x36 sheet; the scale labels are 09h's. The
// database is a stub that answers every read with no rows (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type SheetSize, type StoredObject } from '@ezdraft/geometry';
import { buildSetPages } from './set-pages';
import { defaultSheetSetData, FLOOR_PLAN_SHEET } from '../../../lib/sheets/sheet-set';
import { viewportScaleFactor, viewportScaleLabel } from '../../../lib/sheets/viewport';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F1 = id(1);
const stored = (sid: string, type: string, data: unknown): StoredObject => ({
  id: sid,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});
const wall = (sid: string, start: { x: number; y: number }, end: { x: number; y: number }) =>
  stored(sid, 'wall', {
    geometry: { start, end },
    status: 'new',
    level: F1,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  });
// A 480" x 360" (40' x 30') house.
const HOUSE: StoredObject[] = [
  stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
  wall(id(2), { x: 0, y: 0 }, { x: 480, y: 0 }),
  wall(id(3), { x: 480, y: 0 }, { x: 480, y: 360 }),
  wall(id(4), { x: 480, y: 360 }, { x: 0, y: 360 }),
  wall(id(5), { x: 0, y: 360 }, { x: 0, y: 0 }),
];

function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
  } as never;
}

function set(size: SheetSize, scale?: '3/8'): StoredObject {
  const data = { ...defaultSheetSetData('permit'), size };
  if (scale !== undefined) {
    data.viewports = [{ id: id(40), sheet: FLOOR_PLAN_SHEET, kind: 'plan', level: null, view: 'proposed', scale }];
    data.viewportSheets = [FLOOR_PLAN_SHEET];
  }
  return stored(id(30), 'sheet_set', data);
}

async function a2(size: SheetSize, scale?: '3/8') {
  const pages = await buildSetPages(stubDb(), {
    tenantId: id(90),
    projectId: id(91),
    objects: [...HOUSE, set(size, scale)],
    scopeTrades: [],
    kind: 'permit',
  });
  const page = pages.pages.get(FLOOR_PLAN_SHEET)!;
  const plan = page.viewports.find((v) => v.marks !== false)!;
  return { label: page.scaleLabel, scale: plan.scale };
}

describe('EZD-3089 the permit PDF prints a default plan at the largest scale that fits', () => {
  it('on letter a 40\' x 30\' plan drops below 1/4" = 1\'-0", and the title block prints the scale used', async () => {
    const letter = await a2('8.5x11');
    const below = (['3/16', '1/8', 'nts'] as const).find((s) => viewportScaleLabel(s) === letter.label);
    expect(below).toBeDefined();
    expect(letter.scale).toBe(viewportScaleFactor(below!));
  });

  it('on 24x36 the same plan prints at 1/4" = 1\'-0" or larger, and the title block says which', async () => {
    const big = await a2('24x36');
    const at = (['1/2', '3/8', '1/4'] as const).find((s) => viewportScaleLabel(s) === big.label);
    expect(at).toBeDefined();
    expect(big.scale).toBe(viewportScaleFactor(at!));
  });

  it('AC-EZD-3089-4: a viewport the user set to 3/8" prints at 3/8" on any paper, and its title block says so', async () => {
    for (const size of ['8.5x11', '11x17', '24x36'] as const) {
      const r = await a2(size, '3/8');
      expect(r.label).toBe('3/8" = 1\'-0"');
      expect(r.scale).toBe(0.375 / 12);
    }
  });
});
