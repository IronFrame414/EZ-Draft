// EZD-2246 (AC-EZD-2246-2, -3; spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper": "Plans use a
// standard architectural scale ... chosen as the largest that fits the drawing area"; audit spec Q1 "Plan scale must
// drop below 1/4\" = 1'-0\" where a plan does not fit on letter"; S15c Minimum scale check, Broward 3/16" = 1'-0"): the
// issue checklist's minimum scale check reads each default plan at the scale its sheet is printed at, the scale the PDF
// and the preview take.
//
// Expected values, from the sheet frame (lib/sheets/sheet-set.ts) and the fit rule (lib/sheets/viewport.ts): a letter
// sheet is 11" x 8.5"; its margin is 8.5/48 = 0.177", its title block 11/8 = 1.375" and its notes column 0.3 x 11 =
// 3.3", so its drawing area is 11 - 0.177 - 1.375 - 0.177 - 3.3 - 2 x 0.177 = 5.62" wide. A 32' x 24' plan is 6" wide at
// 3/16" (too wide) and 4" wide at 1/8" (it fits, with 1.6", 12.9' of plan, to spare for its dimensions and tags), so on
// letter it is fitted to 1/8", below Broward's 3/16". On 24x36 (margin 0.5", title block 4.5", notes 10.8") the area is
// 18.7" wide: the same plan is 8" wide at 1/4", so it prints at 1/4" or larger, not below 3/16". The database is a
// stub that answers every read with no rows (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type SheetSize, type StoredObject } from '@ezdraft/geometry';
import { buildSetPages, setShownScales } from '../jobs/pdf-export/set-pages';
import { defaultSheetSetData, FLOOR_PLAN_SHEET } from '../../lib/sheets/sheet-set';
import { DEFAULT_SCALE, sheetScaleLabel, sheetViewports } from '../../lib/sheets/viewport';
import { belowMinimumScale } from '../../lib/submittal-profiles/enforcement';
import { sheetJobInputs } from '../../lazy/sheets/renderer';
import { sheetJob } from '../../workers/sheet-job';
import { AS_NOTED } from '../../lib/title-block/sheet-title-block';

const BROWARD_MIN = 0.1875;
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
// A 384" x 288" (32' x 24') house.
const HOUSE: StoredObject[] = [
  stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
  wall(id(2), { x: 0, y: 0 }, { x: 384, y: 0 }),
  wall(id(3), { x: 384, y: 0 }, { x: 384, y: 288 }),
  wall(id(4), { x: 384, y: 288 }, { x: 0, y: 288 }),
  wall(id(5), { x: 0, y: 288 }, { x: 0, y: 0 }),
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

const objectsOn = (size: SheetSize) => [...HOUSE, stored(id(30), 'sheet_set', { ...defaultSheetSetData('permit'), size })];

async function shownOn(size: SheetSize) {
  const objects = objectsOn(size);
  const input = { tenantId: id(90), projectId: id(91), objects, scopeTrades: [], kind: 'permit' as const };
  const pages = await buildSetPages(stubDb(), input);
  const sheets = pages.sheets.map((s) => s.number);
  const all = await setShownScales(stubDb(), { tenantId: id(90), objects, kind: 'permit', sheets });
  expect(all.size).toBe(size);
  return { pages, sheets, shown: all.bySize[size], all };
}

describe('EZD-2246 the minimum scale check reads the scale the plan is printed at', () => {
  // AC-EZD-2246-1: what the checklist read before this ticket (stated in the commit message): the sheet's default
  // viewport from sheetViewports, whose plan is DEFAULT_SCALE.plan, 1/4", whatever the paper. The checklist now reads the
  // printed scale instead, which on letter is 1/8" for this plan.
  it('AC-EZD-2246-1: the default viewport the old check read says 1/4" on letter; the printed scale it reads now is 1/8"', async () => {
    const vp = sheetViewports(defaultSheetSetData('permit'), FLOOR_PLAN_SHEET, [{ id: F1, name: 'Floor 1' }]).find(
      (v) => v.kind === 'plan',
    );
    expect(vp?.scale).toBe(DEFAULT_SCALE.plan);
    expect(DEFAULT_SCALE.plan).toBe('1/4');
    expect(belowMinimumScale(BROWARD_MIN, [{ sheet: FLOOR_PLAN_SHEET, kind: 'plan', scale: vp!.scale }])).toEqual([]);
    const { shown } = await shownOn('8.5x11');
    expect(shown.find((v) => v.sheet === FLOOR_PLAN_SHEET && v.kind === 'plan')?.scale).toBe('1/8');
  });

  it('AC-EZD-2246-2: a plan that fits only at 1/8" on letter is below a 3/16" minimum; on 24x36 it is not', async () => {
    const letter = await shownOn('8.5x11');
    const a2 = letter.shown.find((v) => v.sheet === FLOOR_PLAN_SHEET && v.kind === 'plan');
    expect(a2).toEqual({ sheet: FLOOR_PLAN_SHEET, kind: 'plan', scale: '1/8', fitted: true });
    const below = belowMinimumScale(BROWARD_MIN, letter.shown);
    expect(below).toContainEqual({ sheet: FLOOR_PLAN_SHEET, scale: '1/8' });
    for (const b of below) expect(b.scale).toBe('1/8');

    const big = await shownOn('24x36');
    expect(belowMinimumScale(BROWARD_MIN, big.shown)).toEqual([]);
    const a2Big = big.shown.find((v) => v.sheet === FLOOR_PLAN_SHEET && v.kind === 'plan');
    expect(['1/2', '3/8', '1/4']).toContain(a2Big!.scale);
  });

  it('AC-EZD-2246-3: the checklist takes the scale the PDF prints on every sheet, on any paper', async () => {
    for (const size of ['8.5x11', '11x17', '24x36'] as const) {
      const { pages, sheets, shown } = await shownOn(size);
      for (const sheet of sheets) {
        const label = sheetScaleLabel(shown.filter((v) => v.sheet === sheet)) ?? AS_NOTED;
        expect(pages.pages.get(sheet)!.scaleLabel, `${size} ${sheet}`).toBe(label);
      }
    }
  });

  it('the scales worked out for another paper size are the ones a set on that paper prints', async () => {
    const letter = await shownOn('8.5x11');
    for (const size of ['11x17', '24x36'] as const) expect(letter.all.bySize[size]).toEqual((await shownOn(size)).shown);
  });

  it('AC-EZD-2246-3: the preview draws the default plan at the scale the checklist reads', async () => {
    for (const size of ['8.5x11', '24x36'] as const) {
      const { shown } = await shownOn(size);
      const objects = new Map(
        objectsOn(size).map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data }]),
      );
      const [input] = sheetJobInputs({
        objects: objects as never,
        size,
        sheet: FLOOR_PLAN_SHEET,
        viewports: [{ id: null, kind: 'plan', level: null, view: 'proposed', scale: '1/4' }],
      });
      expect(input?.fit).toBe(true);
      const a2 = shown.find((v) => v.sheet === FLOOR_PLAN_SHEET && v.kind === 'plan')!;
      expect(sheetJob(input).scale, size).toBe(a2.scale);
    }
  });
});
