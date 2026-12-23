// EZD-3062 (2.5D build spec "Input and editing > Placement behavior": "Door or window: clicking a wall centers the
// opening at the click, clamped to the wall, and refused if it overlaps another opening"; "Model data > Opening" kind
// cased opening; AC-EZD-3062-1, -2, -3). Expected values are the acceptance criteria's: a wall of inside length 120"
// (the stored line is the inside face, audit decision row 1), a 32" door, a 36" window centred at 60".
import { describe, expect, it } from 'vitest';
import { buildDrawingList, type DrawingView } from '../drawing';
import type { OpeningKind, Point } from '../schema';
import type { WallObject } from '../walls';
import { ID, LEVEL_1, roomWalls, wallObj } from '../walls/test-utils/fixtures';
import { createOpeningData, type OpeningObject } from './opening';
import { openingPreview } from './placement';

const P = (x: number, y: number): Point => ({ x, y });
// A 120" x 96" room; W1 runs (0,0) to (120,0), its inside length 120".
const room = (): WallObject[] => roomWalls(120, 96);
const W1 = (): WallObject => room()[0]!;

const click = (
  at: number,
  opts: { kind?: OpeningKind; width?: number; openings?: OpeningObject[]; walls?: WallObject[]; host?: WallObject } = {},
) =>
  openingPreview({
    kind: opts.kind ?? 'door',
    host: opts.host ?? W1(),
    walls: opts.walls ?? room(),
    openings: opts.openings ?? [],
    point: P(at, 3),
    width: opts.width ?? 32,
    flipped: false,
  });

const VIEW: DrawingView = {
  level: LEVEL_1,
  dimensionTextPt: 6.75,
  roomHatch: { angleDeg: 45, spacingIn: 6 },
  roomLabelPt: 11.25,
};

const offsetOf = (r: ReturnType<typeof click>): number | null => (r.ok ? (r.data.geometry.offset ?? null) : null);

// A 36" window centred 60" from W1's start: it spans 42" to 78".
const windowAt60 = (): OpeningObject => {
  const data = createOpeningData({ kind: 'window', host: W1(), center: P(60, 0) });
  expect(data.attributes.width).toBe(36);
  return { id: ID.N1, type: 'opening', data };
};

describe('EZD-3062 placement: centred at the click, clamped to the wall', () => {
  it('AC-EZD-3062-1: a 32" door clicked at 60" stores centre 60"', () => {
    const r = click(60);
    expect(offsetOf(r)).toBeCloseTo(60, 6);
    if (r.ok) expect(r.data.geometry.center.x).toBeCloseTo(60, 6);
  });

  it('AC-EZD-3062-1: clicked at 5" it stores centre 16" (spans 0 to 32)', () => {
    expect(offsetOf(click(5))).toBeCloseTo(16, 6);
  });

  it('AC-EZD-3062-1: clicked at 118" it stores centre 104" (spans 88 to 120)', () => {
    expect(offsetOf(click(118))).toBeCloseTo(104, 6);
  });

  it('a click past either end of the wall clamps the same way', () => {
    expect(offsetOf(click(-10))).toBeCloseTo(16, 6);
    expect(offsetOf(click(200))).toBeCloseTo(104, 6);
  });

  it('a lone wall of length 120" clamps the same way', () => {
    const lone = wallObj(ID.W1, P(0, 0), P(120, 0), { thicknessSide: 'right' });
    expect(offsetOf(click(5, { host: lone, walls: [lone] }))).toBeCloseTo(16, 6);
    expect(offsetOf(click(118, { host: lone, walls: [lone] }))).toBeCloseTo(104, 6);
  });
});

describe('EZD-3062 placement: refused on overlap', () => {
  it('AC-EZD-3062-2: with a 36" window at 60", a 32" door clicked at 80" (64 to 96) is refused as an overlap', () => {
    const r = click(80, { openings: [windowAt60()] });
    expect(r).toEqual({ ok: false, reason: 'overlap' });
  });

  it('AC-EZD-3062-2: clicked at 100" (84 to 116) it is placed with centre 100"', () => {
    expect(offsetOf(click(100, { openings: [windowAt60()] }))).toBeCloseTo(100, 6);
  });

  it('touching the window edge is not an overlap: a click at 94" spans 78 to 110', () => {
    expect(offsetOf(click(94, { openings: [windowAt60()] }))).toBeCloseTo(94, 6);
  });

  it('a clamped click is still refused when the clamped span overlaps', () => {
    // A window at 20" spans 2 to 38; a door clicked at 5" clamps to 0 to 32, which overlaps it.
    const data = createOpeningData({ kind: 'window', host: W1(), center: P(20, 0) });
    const r = click(5, { openings: [{ id: ID.N1, type: 'opening', data }] });
    expect(r).toEqual({ ok: false, reason: 'overlap' });
  });
});

describe('EZD-3062 cased opening placement', () => {
  it('AC-EZD-3062-3: placed by the same rule, kind cased opening, with no swing, no hand and sill 0', () => {
    const at60 = click(60, { kind: 'cased_opening' });
    expect(offsetOf(at60)).toBeCloseTo(60, 6);
    expect(offsetOf(click(5, { kind: 'cased_opening' }))).toBeCloseTo(16, 6);
    expect(offsetOf(click(118, { kind: 'cased_opening' }))).toBeCloseTo(104, 6);
    expect(click(80, { kind: 'cased_opening', openings: [windowAt60()] })).toEqual({ ok: false, reason: 'overlap' });
    if (!at60.ok) throw new Error('not placed');
    expect(at60.data.attributes).toMatchObject({
      kind: 'cased_opening',
      width: 32,
      swing: null,
      hand: null,
      sillHeight: 0,
    });
  });

  it('AC-EZD-3062-3: the placed cased opening draws the wall gap with no leaf and no swing arc on the plan', () => {
    const r = click(60, { kind: 'cased_opening' });
    if (!r.ok) throw new Error('not placed');
    const cased: OpeningObject = { id: ID.D1, type: 'opening', data: r.data };
    const items = buildDrawingList({ objects: [...room(), cased] }, VIEW).items;
    const own = items.filter((i) => 'objectId' in i && i.objectId === ID.D1);
    expect(own.filter((i) => i.kind === 'arc')).toEqual([]);
    expect(own.filter((i) => i.kind === 'line' && i.role === 'cut')).toEqual([]);
    // The same click as a door draws its leaf and arc, so the check above is not empty by accident.
    const d = click(60, { kind: 'door' });
    if (!d.ok) throw new Error('door not placed');
    const doorItems = buildDrawingList(
      { objects: [...room(), { id: ID.D1, type: 'opening', data: d.data }] },
      VIEW,
    ).items.filter((i) => 'objectId' in i && i.objectId === ID.D1);
    expect(doorItems.some((i) => i.kind === 'arc')).toBe(true);
  });
});
