// EZD-207a Build step 6 (vault/plans/EZD-207a.md Decided "Drawing list", "Batches", "Colours"; 11 rule 4; ARCH
// Drawing list (EZD-238); Q-0530; Q-0558): the open floor's drawing list, merged into one vertex buffer per layer
// and kind (segments also per role), in draw order and status colour. No DOM.
// EZD-204b Build step 6 (vault/plans/EZD-204b.md Decided "Colour"; AC-EZD-204-4): the `flagged` layer in error red.
// EZD-235 Build step 7 (vault/plans/EZD-235.md Decided "D-Label"; 11 rule 2): `planDrawingList` passes `options` on.
// EZD-214 (S03 Decisions; 09m Phase switch; Q-0668 (a)): an object whose status the phase view hides is left out of
// the drawing list; a hidden opening then cuts nothing, so its wall is drawn whole.
// EZD-729 (AC-EZD-729-1): a shown sink's supply and drain locations join the list while the Plumbing layer is
// shown (PLUMBING_LOCATION_TYPE in the layer filter).
// EZD-216 (09-calculations Q-0664 "Text paper sizes", "Plan display scale"): `planAnnotation` sizes stored dimension
// and note text at its paper size on the plan, at the plan scale: model inches = paper × 12 ÷ scale, so it shows at
// paper × 96 px × zoom (glyph quads are PT_TO_MODEL_IN model inches per point).
// EZD-3037a (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan": "Walls are colored
// by phase: existing dark gray, new in the accent color, demo as a dashed red outline"; AC-EZD-3037a-1;
// vault/build/assumptions/EZD-3037a.md): every phase is drawn at once, each in its own token. Demo has no fill and
// every demo line is cut into dashes: the sheets' hidden dash (SHEET_HIDDEN_DASH_IN, 3/32" dash and 1/16" gap on
// paper, which the demo plan's removed lines use) at the quarter-inch plan scale, so 4 1/2" dash and 3" gap.
// EZD-3039 (spec "Generated views > Working plan": "Wall cabinets draw dashed over base cabinets. Tall cabinets and
// appliance spaces draw with an X."; vault/build/assumptions/EZD-3039.md): the hosted cabinets join the list
// (geometry cabinetPlanItems), and a `dash` line is cut into the same dashes as demo.
// EZD-3085 (spec "Working plan": "Stacked symbols are offset with leaders, the same as on sheets"; AC-EZD-3085-3): the
// shown wall-hosted devices (those on the visible layers) are stacked 10" apart with leaders, as on the sheets.
import {
  type AnnotationScale,
  PLUMBING_LOCATION_TYPE,
  buildDrawingList,
  plumbingLocationItems,
  type FixtureObject,
  type DrawingListOptions,
  parseStoredObject,
  type DrawingItem,
  type DrawingLayer,
  type DrawingList,
  type LineWeightRole,
  type ModelObject,
  type Point,
  cornerConflictMarkerItems,
  cabinetPlanItems,
} from '@ezdraft/geometry';
import { ShapeUtils, Vector2 } from 'three';
import { objectShownBy, type PhaseFilter } from '../../lib/plan/phase-view';
import { pinItems, type PinObject } from './pins';
import type { Objects } from '../model/patches';
import { resolveOpenFloor } from '../floors/floors';
import { tokenRgb, type Rgb } from './color';
import { PT_TO_MODEL_IN } from './glyph-atlas';
import type { Bounds } from './view';

export type PlanBatch = {
  key: string;
  kind: 'segments' | 'fill';
  layer: DrawingLayer;
  role: LineWeightRole | null;
  color: Rgb;
  order: number;
  positions: Float32Array;
};

export const ARC_SEGMENT_DEG = 5;
export const PLAN_DIMENSION_TEXT_PT = 10.5;
export const PLAN_ROOM_LABEL_PT = 11.25;

/** The plan's text sizes at a plan scale (plan inches per foot). */
export function planAnnotation(scale: number): AnnotationScale {
  return { paperPtPerIn: 12 / (scale * PT_TO_MODEL_IN), modelInPerPt: PT_TO_MODEL_IN };
}

const LAYER_TOKEN: Record<DrawingLayer, `--ez-${string}`> = {
  existing: '--ez-slate-400',
  demo: '--ez-red',
  new: '--ez-cobalt',
  rooms: '--ez-slate-300',
  dimensions: '--ez-slate-400',
  flagged: '--ez-red',
  // EZD-912: the architect reference copy in a detail, the lightest slate.
  reference: '--ez-slate-300',
};

// EZD-3037a: demo is an outline only, so only Existing and New are filled.
const FILLED_LAYERS: ReadonlySet<DrawingLayer> = new Set(['existing', 'new']);

/**
 * EZD-3037a: the demo dash and gap in model inches: the sheets' hidden dash (sheet-svg.ts SHEET_HIDDEN_DASH_IN, 3/32"
 * and 1/16" on paper) ÷ the quarter-inch scale (1/48). Written out, not imported, so the sheet module stays out of the
 * Plan bundle (EZD-702b AC-3); phases-together.test.ts pins it to the sheet values.
 */
export const DEMO_DASH_IN: readonly [number, number] = [4.5, 3];

function parsedObjects(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, value] of objects) {
    const r = parseStoredObject({
      id,
      type: value.type,
      schema_version: value.schemaVersion,
      data: value.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

// EZD-6001 (vault/plans/EZD-6001.md D-Open; Q-0509; Q-0690 (a)): the open floor is the floor the user chose this
// session when it is still a floor, else the lowest floor (by order, then id); null when there is no floor.
export function openFloorId(objects: Objects, chosen: string | null): string | null {
  return resolveOpenFloor(objects, chosen);
}

// EZD-6001: the drawing list of the open floor (`chosen` as in `openFloorId`).
export function planDrawingList(
  objects: Objects,
  options: DrawingListOptions,
  phase: PhaseFilter | null,
  chosen: string | null,
): DrawingList | null {
  const parsed = parsedObjects(objects);
  const level = resolveOpenFloor(objects, chosen);
  if (level === null) return null;
  const shown =
    phase === null
      ? parsed
      : parsed.filter((o) => {
          const d = o.data as { status?: unknown; attributes?: { kind?: unknown } };
          // EZD-3036: the id lets the filter test the object's model layer.
          return objectShownBy(phase, o.type, d.status, d.attributes?.kind, o.id);
        });
  const list = buildDrawingList(
    { objects: shown },
    {
      level,
      dimensionTextPt: PLAN_DIMENSION_TEXT_PT,
      roomHatch: null,
      roomLabelPt: PLAN_ROOM_LABEL_PT,
    },
    [],
    { stackSymbols: () => true, ...options },
  );
  const plumbing = shown.flatMap((o) =>
    o.type === 'fixture' &&
    o.data.level.toLowerCase() === level.toLowerCase() &&
    objectShownBy(phase, PLUMBING_LOCATION_TYPE, o.data.status)
      ? plumbingLocationItems(o as FixtureObject)
      : [],
  );
  // EZD-220: pins of the open floor, drawn here since the geometry drawing list has no pin items (Q-0704).
  const pins = shown.flatMap((o) =>
    o.type === 'pin' && o.data.level.toLowerCase() === level.toLowerCase()
      ? pinItems(o as PinObject)
      : [],
  );
  // EZD-3039 (AC-EZD-3039-1 to -4): the shown hosted cabinets, under their model layers (a hidden layer's cabinets
  // are not in `shown`), each in its phase colour; wall cabinets last so their dashes show over the base cabinets. Their
  // walls and runs are read from the whole model, so a hidden Walls layer leaves them drawn.
  const cabinets = cabinetPlanItems(shown, level, parsed);
  // EZD-3060 (ticket "It never prints as a wall and has no thickness"): each shown room line of the open floor, one
  // dashed thin line on the Rooms layer, on the working plan only (the sheets' drawing list leaves it out).
  const roomLines = shown.flatMap((o): DrawingItem[] =>
    o.type === 'room_line' && o.data.level.toLowerCase() === level.toLowerCase()
      ? [
          {
            kind: 'line',
            role: 'hidden',
            layer: 'rooms',
            objectId: o.id,
            from: o.data.geometry.start,
            to: o.data.geometry.end,
            dash: true,
          },
        ]
      : [],
  );
  // EZD-3021 (AC-EZD-3021-3): the corner conflict flags of the shown cabinets, on the working plan only.
  const extra = [
    ...roomLines,
    ...cabinets,
    ...plumbing,
    ...pins,
    ...cornerConflictMarkerItems(shown, level),
  ];
  return extra.length === 0 ? list : { ...list, items: [...list.items, ...extra] };
}

export function arcPoints(
  center: Point,
  radius: number,
  startAngle: number,
  endAngle: number,
): Point[] {
  let sweep = endAngle - startAngle;
  if (sweep <= 0) sweep += 360;
  const n = Math.max(1, Math.ceil(sweep / ARC_SEGMENT_DEG));
  const points: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((startAngle + (sweep * i) / n) * Math.PI) / 180;
    points.push({ x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) });
  }
  return points;
}

type Pending = Omit<PlanBatch, 'positions'> & { values: number[] };

export function buildPlanBatches(list: DrawingList | null): PlanBatch[] {
  if (list === null) return [];
  const pending = new Map<string, Pending>();
  const target = (layer: DrawingLayer, kind: 'segments' | 'fill', role: LineWeightRole | null) => {
    const key = kind === 'fill' ? `${layer}:fill` : `${layer}:segments:${role}`;
    let batch = pending.get(key);
    if (batch === undefined) {
      const order = layer === 'dimensions' ? 4 : layer === 'rooms' ? 1 : kind === 'fill' ? 2 : 3;
      batch = { key, kind, layer, role, color: tokenRgb(LAYER_TOKEN[layer]), order, values: [] };
      pending.set(key, batch);
    }
    return batch.values;
  };
  const solid = (values: number[], a: Point, b: Point) => {
    values.push(a.x, a.y, 0, b.x, b.y, 0);
  };
  // EZD-3037a: a demo line is its dashes, each from the line's start; the last dash may be cut short.
  const dashed = (values: number[], a: Point, b: Point) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return;
    const [dash, gap] = DEMO_DASH_IN;
    const at = (d: number): Point => ({
      x: a.x + ((b.x - a.x) * d) / length,
      y: a.y + ((b.y - a.y) * d) / length,
    });
    for (let d = 0; d < length - 1e-9; d += dash + gap) solid(values, at(d), at(Math.min(d + dash, length)));
  };

  for (const item of list.items) {
    // EZD-3039: a line marked `dash` (a wall cabinet's outline) is dashed in any layer, with the demo dash.
    const segment = item.layer === 'demo' || item.dash === true ? dashed : solid;
    if (item.kind === 'line') {
      segment(target(item.layer, 'segments', item.role), item.from, item.to);
    } else if (item.kind === 'arc') {
      const values = target(item.layer, 'segments', item.role);
      const points = arcPoints(item.center, item.radius, item.startAngle, item.endAngle);
      for (let i = 1; i < points.length; i++) segment(values, points[i - 1], points[i]);
    } else if (item.kind === 'hatch') {
      const values = target(item.layer, 'segments', item.role);
      for (const s of item.segments) segment(values, s.from, s.to);
    } else if (item.kind === 'fill') {
      if (!FILLED_LAYERS.has(item.layer) || item.points.length < 3) continue;
      // three's triangulation calls Vector2 methods and may drop a closing point, so it gets its own copies.
      const contour = item.points.map((p) => new Vector2(p.x, p.y));
      const triangles = ShapeUtils.triangulateShape(contour, []);
      if (triangles.length === 0) continue;
      const values = target(item.layer, 'fill', null);
      for (const triangle of triangles) {
        for (const index of triangle) {
          const p = contour[index];
          values.push(p.x, p.y, 0);
        }
      }
    }
  }

  return [...pending.values()]
    .filter((b) => b.values.length > 0)
    .sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ values, ...rest }) => ({ ...rest, positions: Float32Array.from(values) }));
}

export function drawingBounds(list: DrawingList | null): Bounds | null {
  if (list === null) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (p: Point) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const item of list.items) {
    // EZD-216 (S03 "Fit to screen | fit model to view"): dimensions are not the model; Fit leaves them out.
    if (item.layer === 'dimensions') continue;
    if (item.kind === 'line') {
      add(item.from);
      add(item.to);
    } else if (item.kind === 'arc') {
      arcPoints(item.center, item.radius, item.startAngle, item.endAngle).forEach(add);
    } else if (item.kind === 'fill') {
      item.points.forEach(add);
    } else if (item.kind === 'hatch') {
      item.boundary.forEach(add);
      for (const s of item.segments) {
        add(s.from);
        add(s.to);
      }
    } else {
      add(item.at);
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}
