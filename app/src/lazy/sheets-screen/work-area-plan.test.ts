// EZD-619 (Q-0787; AC-EZD-619-1, -2; vault/build/assumptions/EZD-619.md Settled rows "Where the work-area plan
// prints" and "Test numbers"): the cover's work-area plan. Expected numbers come from the Settled rows and the fixtures'
// room sizes, worked by hand:
// - Room A 240" x 252" = 60,480 sq in = 420 SF, its wall 1 New (EZD-620: the rooms holding a New or Demo wall are the
//   work area); room B 360" x 552" = 198,720 sq in = 1,380 SF. 420 of 1,800 SF = 23.33 % -> "23.3%", Level 2.
// - EB-019/020 boundary (EZD-620 Settled row): A 360" x 360" = 900 SF, B 900 SF: 50 % exactly -> "(50.0%)", Level 2;
//   A 360" x 360.4" = 129,744 sq in = 901 SF, B 360" x 359.6" = 129,456 sq in = 899 SF: 901 / 1,800 = 50.06 % ->
//   "(50.1%)", Level 3.
import type { ModelObject, Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1, F2 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { sheetNotesColumn } from '../../lib/sheets/sheet-set';
import { coverLayout, WORK_AREA_HATCH_IN, WORK_AREA_PEN_IN } from './cover-sheet';
import { workAreaNote, workAreaPlan, WORK_AREA_WORDS } from './work-area-plan';

const ROOM_A = uid(100);
const ROOM_B = uid(101);
const ROOM_C = uid(102);
const W1 = uid(1);

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];

const floor = (id: string, name: string, order: number) =>
  ({ id, type: 'floor', data: { name, order } }) as unknown as ModelObject;

// Room A with its four walls; wall 1 (along y = 0) has the given status. Room B, existing, elsewhere.
function house(aw: number, ad: number, bw: number, bd: number, wall1 = 'new', bLevel = F1): ModelObject[] {
  const walls = chain(1, rect(aw, ad), 'right').map((w) => ({
    ...w,
    data: { ...w.data, status: w.id === W1 ? wall1 : 'existing' },
  }));
  return [
    floor(F1, 'Floor 1', 1),
    ...walls,
    roomObj(ROOM_A, rect(aw, ad), 'Kitchen'),
    roomObj(ROOM_B, rect(bw, bd, 600, 0), 'Living', bLevel),
  ] as ModelObject[];
}

describe('EZD-619 work-area note (AC-EZD-619-1)', () => {
  it('a 420 SF work area in 1,800 SF of rooms reads "Work area 420 SF of 1,800 SF (23.3%) · Alteration level 2"', () => {
    const plan = workAreaPlan({ objects: house(240, 252, 360, 552) });
    expect(plan?.note).toBe('Work area 420 SF of 1,800 SF (23.3%) · Alteration level 2');
    expect(plan?.level).toBe(2);
  });

  it('the EB-019/020 boundary: 50 % exactly prints Level 2, 50 % + 1 SF prints Level 3', () => {
    expect(workAreaPlan({ objects: house(360, 360, 360, 360) })?.note).toBe(
      'Work area 900 SF of 1,800 SF (50.0%) · Alteration level 2',
    );
    expect(workAreaPlan({ objects: house(360, 360.4, 360, 359.6) })?.note).toBe(
      'Work area 901 SF of 1,800 SF (50.1%) · Alteration level 3',
    );
  });

  it('SF are whole with a thousands comma and the percent has one decimal', () => {
    expect(workAreaNote({ workAreaSqFt: 1200, buildingAreaSqFt: 2400, percent: 50, level: 2 })).toBe(
      'Work area 1,200 SF of 2,400 SF (50.0%) · Alteration level 2',
    );
  });
});

describe('EZD-619 work-area plan: floors and hatched rooms (AC-EZD-619-1), no block without a work area (AC-EZD-619-2)', () => {
  it('one outline per floor in floor order, the work-area room flagged', () => {
    const objects = [
      ...house(240, 252, 360, 552, 'new', F2),
      floor(F2, 'Floor 2', 2),
      roomObj(ROOM_C, rect(120, 120, 0, 600), 'Bath'),
    ] as ModelObject[];
    const plan = workAreaPlan({ objects })!;
    expect(plan.floors.map((f) => f.name)).toEqual(['Floor 1', 'Floor 2']);
    expect(plan.floors[0].rooms.map((r) => [r.id, r.work])).toEqual([
      [ROOM_A, true],
      [ROOM_C, false],
    ]);
    expect(plan.floors[1].rooms.map((r) => [r.id, r.work])).toEqual([[ROOM_B, false]]);
  });

  it('a Demo wall makes a work area too', () => {
    expect(workAreaPlan({ objects: house(240, 252, 360, 552, 'demo') })?.note).toBe(
      'Work area 420 SF of 1,800 SF (23.3%) · Alteration level 2',
    );
  });

  it('no New or Demo wall, door or window: no plan', () => {
    expect(workAreaPlan({ objects: house(240, 252, 360, 552, 'existing') })).toBeNull();
    expect(workAreaPlan({ objects: [] })).toBeNull();
  });
});

describe('EZD-619 cover layout of the work-area plan (Settled row 1)', () => {
  const layout = (objects: ModelObject[]) =>
    coverLayout({
      size: '24x36',
      sheets: [],
      titleBlock: null,
      notes: null,
      keyHeight: null,
      workArea: workAreaPlan({ objects }),
    });

  it('titled "Work area plan", marked NTS, with the note and the legend "Hatched: work area"', () => {
    const w = layout(house(240, 252, 360, 552)).workArea!;
    expect(w.title).toBe('Work area plan');
    expect(w.nts.text).toBe('NTS');
    expect(w.note.text).toBe('Work area 420 SF of 1,800 SF (23.3%) · Alteration level 2');
    expect(w.legend.text).toBe('Hatched: work area');
    expect(WORK_AREA_WORDS).toEqual({ title: 'Work area plan', nts: 'NTS', legend: 'Hatched: work area' });
  });

  it('only the work-area room is hatched, with 45° lines 1/8" apart at the room-hatch pen (0.18 mm), inside the block', () => {
    const w = layout(house(240, 252, 360, 552)).workArea!;
    const rooms = w.floors.flatMap((f) => f.rooms);
    const a = rooms.find((r) => r.id === ROOM_A)!;
    const b = rooms.find((r) => r.id === ROOM_B)!;
    expect(a.hatch.length).toBeGreaterThan(0);
    expect(b.hatch).toEqual([]);
    for (const s of a.hatch) {
      expect(Math.abs(s.to.y - s.from.y)).toBeCloseTo(Math.abs(s.to.x - s.from.x));
    }
    expect(WORK_AREA_HATCH_IN).toBe(1 / 8);
    expect(WORK_AREA_PEN_IN).toBeCloseTo(0.18 / 25.4);
    for (const p of rooms.flatMap((r) => r.points)) {
      expect(p.x).toBeGreaterThanOrEqual(w.x);
      expect(p.x).toBeLessThanOrEqual(w.x + w.width);
      expect(p.y).toBeGreaterThanOrEqual(w.y);
      expect(p.y).toBeLessThanOrEqual(w.y + w.height);
    }
  });

  it('model y up prints paper y down, at one scale for the whole plan', () => {
    const w = layout(house(240, 252, 360, 552)).workArea!;
    const a = w.floors[0].rooms.find((r) => r.id === ROOM_A)!.points;
    const b = w.floors[0].rooms.find((r) => r.id === ROOM_B)!.points;
    // rect(): (x, y), (x + w, y), (x + w, y + d), (x, y + d). Corner 3 is above corner 0 in the model.
    expect(a[3].y).toBeLessThan(a[0].y);
    const sa = (a[1].x - a[0].x) / 240;
    const sb = (b[1].x - b[0].x) / 360;
    expect(sb).toBeCloseTo(sa);
    expect((a[0].y - a[3].y) / 252).toBeCloseTo(sa);
  });

  it('beside the left blocks, not over them or the notes column', () => {
    const l = layout(house(240, 252, 360, 552));
    const index = l.blocks.find((b) => b.id === 'index')!;
    expect(l.workArea!.x).toBeGreaterThan(index.x + index.width);
    expect(l.workArea!.x + l.workArea!.width).toBeLessThan(sheetNotesColumn('24x36').x);
  });

  it('a project with no work area has no block', () => {
    expect(layout(house(240, 252, 360, 552, 'existing')).workArea).toBeNull();
  });
});
