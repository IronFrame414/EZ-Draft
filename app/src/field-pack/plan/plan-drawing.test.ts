// EZD-1405 (AC-EZD-1405-1 "Tapping a detail bubble opens the detail read-only"; AC-EZD-1405-2 "The room plan shows its
// dimensions, and each layer toggle hides its objects"; vault/build/assumptions/EZD-1405.md Settled "Dimensions",
// "Layers sheet", "Test numbers": seeded walls of known lengths, the dimension labels reading those lengths in the 03g
// display, `12' 6"` (09-calculations Q-0568)). The Plan tab's drawing, pure: what each layer holds and what a toggle
// leaves out; the bubble a callout draws and the detail it opens.
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYERS, FIELD_LAYERS, toggleLayer } from '../plan-layers';
import {
  PLAN_IN_PER_PT,
  PLAN_LAYERS,
  detailView,
  planDrawing,
  planLevel,
  fieldPlanData,
  roomFinishes,
  type PlanItem,
} from './plan-drawing';
import { SHEET_PEN_IN, sheetDash } from '@ezdraft/geometry';
import { shownMarks } from './FieldPlan';
import { markOf, marksOf, type Mark } from './marks';
import {
  CALLOUT,
  DEMO_WALL,
  DETAIL,
  DEVICE,
  EXISTING_WALL,
  F1,
  FLOOR_TILE,
  PIECE,
  PROFILE,
  ROOM,
  SHAPE,
  W,
  seeded,
  seededStored,
} from './test-model';

const texts = (items: readonly PlanItem[]) => items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));
// The marks the phone draws (marks.ts), as the Layers switches show them.
const markTexts = (marks: readonly Mark[]) => marks.flatMap((m) => (m.k === 't' ? [m.t] : []));
const markIds = (marks: readonly Mark[]) => new Set(marks.map((m) => m.id.toLowerCase()));
const shownItems = (items: readonly PlanItem[], on: ReadonlySet<string>) => shownMarks(marksOf(items, PLAN_IN_PER_PT), on);

describe('EZD-1405 Plan tab drawing', () => {
  const objects = seeded();
  const level = planLevel(objects, ROOM);
  const drawing = planDrawing(objects, level);

  it('opens on the room floor', () => {
    expect(level).toBe(F1);
    expect(planLevel(objects, null)).toBe(F1);
  });

  it('AC-EZD-1405-2: the room plan shows its dimensions, 12\' 6" and 10\' 6", on the Dimensions layer', () => {
    const dims = drawing.items.filter((i) => i.group === 'dimensions');
    expect(texts(dims)).toContain(`12' 6"`);
    expect(texts(dims)).toContain(`10' 6"`);
    expect(markTexts(shownItems(drawing.items, DEFAULT_LAYERS))).toContain(`12' 6"`);
  });

  it('puts each object in its layer: the walls by status, the detector in Electrical', () => {
    const groupOf = (id: string) => new Set(drawing.items.filter((i) => i.objectId === id).map((i) => i.group));
    expect(groupOf(W(1))).toEqual(new Set(['new']));
    expect(groupOf(EXISTING_WALL)).toEqual(new Set(['existing']));
    expect(groupOf(DEMO_WALL)).toEqual(new Set(['demo']));
    expect(groupOf(DEVICE)).toEqual(new Set(['electrical']));
  });

  it('AC-EZD-1405-2: each layer toggle hides its objects and leaves the others', () => {
    const all = new Set<string>(PLAN_LAYERS);
    const everything = shownItems(drawing.items, all);
    for (const layer of PLAN_LAYERS) {
      const own = drawing.items.filter((i) => i.group === layer);
      expect(own.length, layer).toBeGreaterThan(0);
      const off = new Set(all);
      off.delete(layer);
      const shown = shownItems(drawing.items, off);
      expect(shown.some((m) => m.g === layer), layer).toBe(false);
      expect(shown.length, layer).toBe(everything.length - own.length);
    }
    // Dimensions off: no dimension text left on the plan.
    const noDims = shownItems(drawing.items, new Set(['existing', 'demo', 'new', 'electrical']));
    expect(markTexts(noDims)).not.toContain(`12' 6"`);
    // The bubble stays whatever is toggled.
    expect(markIds(shownItems(drawing.items, new Set())).has(CALLOUT.toLowerCase())).toBe(true);
  });

  it('opens as A3.0 Proposed: Demo off, the rest on; a switch flips one layer', () => {
    expect([...FIELD_LAYERS]).toEqual(['existing', 'demo', 'new', 'electrical', 'dimensions', 'photo_pins']);
    expect(DEFAULT_LAYERS.has('demo')).toBe(false);
    const shown = markIds(shownItems(drawing.items, DEFAULT_LAYERS));
    expect(shown.has(DEMO_WALL.toLowerCase())).toBe(false);
    expect(shown.has(EXISTING_WALL.toLowerCase())).toBe(true);
    const withDemo = toggleLayer(DEFAULT_LAYERS, 'demo');
    expect(markIds(shownItems(drawing.items, withDemo)).has(DEMO_WALL.toLowerCase())).toBe(true);
    expect(toggleLayer(withDemo, 'demo').has('demo')).toBe(false);
  });

  it('AC-EZD-1405-1: the detail bubble names its detail, and opens that detail as it prints', () => {
    expect(drawing.callouts).toEqual([
      expect.objectContaining({ id: CALLOUT, detailId: DETAIL, at: { x: 60, y: 30 }, label: '3' }),
    ]);
    const d = detailView(objects, DETAIL);
    expect(d).not.toBeNull();
    expect(d!.number).toBe(3);
    expect(d!.title).toBe('Sink base blocking');
    // The detail's one line, as drawn.
    expect(d!.items.some((i) => i.kind === 'line' && i.objectId === SHAPE)).toBe(true);
    expect(detailView(objects, '7fffffff-1111-4111-8111-111111111111')).toBeNull();
  });

  it('Settled "Detail bubbles": a detail\'s extrusion comes with its profile and length, for the small orbit viewer', () => {
    const d = detailView(objects, DETAIL);
    // The 10" x 1 3/4" rectangle, extruded 48".
    expect(d!.pieces).toHaveLength(1);
    expect(d!.pieces[0]!.id).toBe(PIECE);
    expect(d!.pieces[0]!.length).toBe(48);
    const xs = d!.pieces[0]!.polygon.map((p) => p.x);
    const ys = d!.pieces[0]!.polygon.map((p) => p.y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 10, 2, 3.75]);
    // An extrusion whose profile is gone (or no longer closes) is left out.
    const gone = objects.map((o) =>
      o.id === DETAIL
        ? { ...o, data: { ...o.data, shapes: (o.data as { shapes: { id: string }[] }).shapes.filter((x) => x.id !== PROFILE) } }
        : o,
    );
    expect(detailView(gone as typeof objects, DETAIL)!.pieces).toEqual([]);
  });

  it('room fits: the room box is its outline', () => {
    expect(drawing.rooms.get(ROOM)).toEqual({ minX: 0, minY: 0, maxX: 150, maxY: 126 });
  });

  it('lists the room finishes by name, catalog name before typed text, no prices', () => {
    expect(roomFinishes(objects, ROOM, { [FLOOR_TILE]: 'Porcelain 12x24, Ash' })).toEqual([
      { where: 'floor', name: 'Porcelain 12x24, Ash' },
    ]);
    expect(roomFinishes(objects, ROOM, {})).toEqual([{ where: 'floor', name: 'LVP' }]);
  });

  it('the Plan data built on the server: the room, its floor, its finishes and the opened detail', () => {
    const plan = fieldPlanData(seededStored(), {});
    expect(plan.firstLevel).toBe(F1);
    expect(plan.floors.map((f) => f.level)).toEqual([F1]);
    expect(plan.rooms).toEqual([
      expect.objectContaining({ id: ROOM, level: F1, box: { minX: 0, minY: 0, maxX: 150, maxY: 126 }, finishes: [{ where: 'floor', name: 'LVP' }] }),
    ]);
    const dims = plan.floors[0]!.items.filter((m) => m.g === 'dimensions');
    expect(markTexts(dims)).toContain(`12' 6"`);
    expect(plan.details.map((d) => [d.id, d.number, d.title])).toEqual([[DETAIL, 3, 'Sink base blocking']]);
    // The opened detail fills the box of its drawing: the 24" line and the 10" x 1 3/4" profile above it.
    expect(plan.details[0]!.box).toEqual({ minX: 0, minY: 0, maxX: 24, maxY: 3.75 });
  });

  it("the phone draws with the sheet's own pens and dashes, at the drawing's scale", () => {
    const line = (role: 'cut' | 'hidden' | 'center', layer: 'new' | 'demo' | 'reference') =>
      markOf({ kind: 'line', role, layer, objectId: 'o', from: { x: 0, y: 0 }, to: { x: 12, y: 6 } }, PLAN_IN_PER_PT);
    // One paper inch is 72 points; the plan's 1/4" scale is 48 model inches to the paper inch.
    const perPaperIn = 72 * PLAN_IN_PER_PT;
    expect(perPaperIn).toBeCloseTo(48, 6);
    const cut = line('cut', 'new');
    // Model y is up, the phone's is down.
    expect(cut).toMatchObject({ k: 'l', id: 'o', l: 'new', a: [0, -0, 12, -6] });
    expect((cut as { w: number }).w).toBeCloseTo(SHEET_PEN_IN.cut * perPaperIn, 3);
    expect('d' in cut).toBe(false);
    const dashes = (m: Mark) => (m as { d?: string }).d?.split(' ').map(Number);
    const want = (role: 'hidden' | 'center' | 'cut', layer: 'new' | 'demo') =>
      sheetDash(role, layer)!.map((x) => Math.round(x * perPaperIn * 1000) / 1000);
    expect(dashes(line('hidden', 'new'))).toEqual(want('hidden', 'new'));
    expect(dashes(line('center', 'new'))).toEqual(want('center', 'new'));
    expect(dashes(line('cut', 'demo'))).toEqual(want('cut', 'demo'));
    expect(line('cut', 'reference')).toMatchObject({ r: 1 });
  });

  it('a text keeps its sheet size against the drawing, and a quarter circle is one arc', () => {
    const text = markOf(
      { kind: 'text', layer: 'dimensions', objectId: 't', text: `12' 6"`, font: 'dm-mono-400', sizePt: 9, widthPt: 30, at: { x: 75, y: -18 }, rotationDeg: 90, align: 'center' },
      PLAN_IN_PER_PT,
    );
    // 9 pt at 48 model inches to the paper inch: 9 / 72 x 48 = 6 model inches tall.
    expect(text).toEqual({ k: 't', id: 't', l: 'dimensions', x: 75, y: 18, z: 6, t: `12' 6"`, m: 1, a: -90 });
    const arc = markOf(
      { kind: 'arc', role: 'beyond', layer: 'new', objectId: 'a', center: { x: 0, y: 0 }, radius: 30, startAngle: 0, endAngle: 90 },
      PLAN_IN_PER_PT,
    );
    expect(arc).toMatchObject({ k: 'p', p: 'M30 0A30 30 0 0 0 0 -30' });
  });
});
