// EZD-3037a (AC-EZD-3037a-1, -2; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan":
// "Walls are colored by phase: existing dark gray, new in the accent color, demo as a dashed red outline"; audit
// reversal 5 "all phases shown together by color"; vault/build/assumptions/EZD-3037a.md). Expected values from the
// spec and the tokens, never the code: Existing in the plan's existing gray (#7a828e, --ez-slate-400), New in the
// accent (--ez-cobalt, oklch(0.55 0.17 262)), Demo in --ez-red (oklch(0.6 0.19 28)) as an outline (no fill) dashed
// with the sheets' hidden dash (3/32" on, 1/16" off on paper) at the 1/4" plan scale: 4 1/2" on, 3" off.
import type { ObjectStatus, Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { COLOR_TOKENS } from '../../styles/color-tokens';
import { createLayerSetting } from '../layers/layer-setting';
import { createModelLayerState } from '../layers/model-layer-state';
import type { Objects } from '../model/patches';
import { createPhaseSetting } from '../status/phase-setting';
import { baseObjects, uid, withWalls } from '../tools/test-utils/fixtures';
import { QUARTER_INCH_SCALE, SHEET_HIDDEN_DASH_IN } from '@ezdraft/geometry/drawing';
import { buildPlanBatches, DEMO_DASH_IN, planDrawingList, type PlanBatch } from './batches';

const pt = (x: number, y: number): Point => ({ x, y });

function withStatus(objects: Objects, id: string, status: ObjectStatus): Map<string, ObjectValue> {
  const next = new Map(objects);
  const v = next.get(id)!;
  next.set(id, { ...v, data: { ...v.data, status } });
  return next;
}

// uid(1) Existing (0,0)-(144,0); uid(2) New (0,60)-(144,60); uid(3) Demo (0,120)-(144,120).
function threeWalls(): Map<string, ObjectValue> {
  let o: Map<string, ObjectValue> = withWalls(baseObjects(), 1, [pt(0, 0), pt(144, 0)], false);
  o = withWalls(o, 2, [pt(0, 60), pt(144, 60)], false);
  o = withWalls(o, 3, [pt(0, 120), pt(144, 120)], false);
  o = withStatus(o, uid(2), 'new');
  return withStatus(o, uid(3), 'demo');
}

// As create-controllers.ts opens a project: the View from the stored phase_default, the layer setting over it, and the
// session's model layer store with every layer on (create-controllers turns Demo on whatever the view; the e2e
// phase-view.spec.ts B1 reload proves that in the editor), sorting the open model's objects.
function open(view: 'existing' | 'proposed', objects: Objects) {
  const phase = createPhaseSetting({ view, canEdit: false, save: async () => true });
  const layers = createLayerSetting(phase);
  layers.attachModelLayers(createModelLayerState(), () => objects);
  return { phase, layers };
}

const hex = (h: string) => ({
  r: parseInt(h.slice(1, 3), 16) / 255,
  g: parseInt(h.slice(3, 5), 16) / 255,
  b: parseInt(h.slice(5, 7), 16) / 255,
});
// The oklch tokens as sRGB (CSS Color 4), to 3 decimals: cobalt oklch(0.55 0.17 262), red oklch(0.6 0.19 28).
const EXISTING_GRAY = hex('#7a828e');
const ACCENT = { r: 0.2122, g: 0.4211, b: 0.8278 };
const RED = { r: 0.8567, g: 0.2621, b: 0.2234 };

function near(got: { r: number; g: number; b: number }, want: typeof got, label: string) {
  expect(Math.abs(got.r - want.r), `${label} r`).toBeLessThanOrEqual(0.001);
  expect(Math.abs(got.g - want.g), `${label} g`).toBeLessThanOrEqual(0.001);
  expect(Math.abs(got.b - want.b), `${label} b`).toBeLessThanOrEqual(0.001);
}

const drawnIds = (objects: Objects, filter: Parameters<typeof planDrawingList>[2]) =>
  new Set(planDrawingList(objects, {}, filter, null)!.items.map((i) => i.objectId?.toLowerCase()));

// The segment lengths of a segments batch, in model inches.
function lengths(b: PlanBatch): number[] {
  const out: number[] = [];
  for (let i = 0; i < b.positions.length; i += 6) {
    out.push(Math.hypot(b.positions[i + 3]! - b.positions[i]!, b.positions[i + 4]! - b.positions[i + 1]!));
  }
  return out;
}

describe('EZD-3037a AC-1 the plan draws existing, new and demo together by colour', () => {
  it('the demo dash is the sheets\' hidden dash at the 1/4" scale: 4 1/2" on, 3" off', () => {
    expect(DEMO_DASH_IN).toEqual([4.5, 3]);
    expect(SHEET_HIDDEN_DASH_IN.map((v) => v / QUARTER_INCH_SCALE)).toEqual([...DEMO_DASH_IN]);
  });

  it('the tokens are the existing gray, the accent and the red', () => {
    expect(COLOR_TOKENS['--ez-slate-400']).toBe('#7a828e');
    expect(COLOR_TOKENS['--ez-cobalt']).toBe('oklch(0.55 0.17 262)');
    expect(COLOR_TOKENS['--ez-red']).toBe('oklch(0.6 0.19 28)');
  });

  it('one existing, one new and one demo wall are all drawn, each in its colour; demo is a dashed outline', () => {
    const objects = threeWalls();
    const { layers } = open('existing', objects);
    const list = planDrawingList(objects, {}, layers, null)!;
    const ids = new Set(list.items.map((i) => i.objectId?.toLowerCase()));
    expect([ids.has(uid(1)), ids.has(uid(2)), ids.has(uid(3))]).toEqual([true, true, true]);

    const batches = buildPlanBatches(list);
    const byKey = new Map(batches.map((b) => [b.key, b]));
    near(byKey.get('existing:fill')!.color, EXISTING_GRAY, 'existing fill');
    near(byKey.get('existing:segments:cut')!.color, EXISTING_GRAY, 'existing lines');
    near(byKey.get('new:fill')!.color, ACCENT, 'new fill');
    near(byKey.get('new:segments:cut')!.color, ACCENT, 'new lines');
    near(byKey.get('demo:segments:cut')!.color, RED, 'demo lines');
    // An outline: no demo fill.
    expect(byKey.has('demo:fill')).toBe(false);

    // Solid: the existing wall's two faces are one 144" line each.
    expect(lengths(byKey.get('existing:segments:cut')!)).toEqual([144, 144]);
    // Dashed: each 144" face is dashes of 4 1/2" from its start every 7 1/2" (4 1/2" on, 3" off): 19 whole dashes
    // (starts 0 to 135) and a last one from 142 1/2" to the end, 1 1/2" long; both faces, 40 dashes.
    const demo = lengths(byKey.get('demo:segments:cut')!);
    expect(demo).toHaveLength(40);
    const face = [...Array<number>(19).fill(4.5), 1.5];
    demo.forEach((l, i) => expect(l, `dash ${i}`).toBeCloseTo(face[i % 20]!, 6));
    const p = byKey.get('demo:segments:cut')!.positions;
    // The first face's second dash starts 7 1/2" from its first: a 3" gap.
    expect(Math.hypot(p[6]! - p[0]!, p[7]! - p[1]!)).toBeCloseTo(7.5, 6);
  });
});

describe('EZD-3037a AC-2 the Demo layer, not the view, hides demo', () => {
  it('turning the Demo layer off hides demo objects only', () => {
    const objects = threeWalls();
    const { layers } = open('existing', objects);
    layers.modelLayers().set('demo', { visible: false });
    const ids = drawnIds(objects, layers);
    expect([ids.has(uid(1)), ids.has(uid(2)), ids.has(uid(3))]).toEqual([true, true, false]);
    layers.modelLayers().set('demo', { visible: true });
    expect(drawnIds(objects, layers).has(uid(3))).toBe(true);
  });

  it("a project that stored view 'proposed' opens with all three phases drawn", () => {
    const objects = threeWalls();
    const { phase, layers } = open('proposed', objects);
    expect(phase.get().view).toBe('proposed');
    const ids = drawnIds(objects, layers);
    expect([ids.has(uid(1)), ids.has(uid(2)), ids.has(uid(3))]).toEqual([true, true, true]);
    // The stored view still sets what new work is drawn as.
    expect(phase.newObjectStatus()).toBe('new');
  });

  it('switching the view changes nothing drawn', () => {
    const objects = threeWalls();
    const { phase, layers } = open('existing', objects);
    const before = planDrawingList(objects, {}, layers, null);
    phase.setView('proposed');
    expect(planDrawingList(objects, {}, layers, null)).toEqual(before);
    expect(phase.newObjectStatus()).toBe('new');
  });
});
