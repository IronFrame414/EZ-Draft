// EZD-3053 (decision "Spec Q9": "Every side of an island or peninsula run gets its own elevation, viewed from outside
// the run facing that side"; 2.5D build spec "Generated views > Elevations": "floor line ... cabinets with doors,
// drawers and toe kick, counters", Dimensions "Base cabinet height and counter height", "Overall inside length";
// "Geometry and height rules > Cabinet heights" rules 2, 6 and 7; AC-EZD-3053-1 to -3;
// vault/build/assumptions/EZD-3053.md): one side of an island or peninsula run as a drawing list, in elevation inches
// (x left to right for the viewer, from 0 at the leftmost edge drawn, the counter's overhang included; y up from the
// floor). Pure, no DOM.
// - Sides in the run's own frame (faces.ts runSideFaces): front is the axis's left, left the run's start end. The
//   viewer stands outside that side facing the run, and their right is worked out from the side's outward normal n
//   as the wall faces' rule (orientation.ts): (-n.y, n.x). So the front runs far end to start end, the back start end
//   to far end, the left end front to back and the right end back to front.
// - The base row's members, each at its offset on the run (else end to end), boxes by the height rules (EZD-3017
//   hostedCabinetHeights: the run's base height for base members), each on a toe kick (rule 7). The front shows the
//   door and drawer faces (cabinetFaces) and an appliance space's code; the back and the ends show one plain panel per
//   box. An end shows the member at that end.
// - The counter: one 1 1/2" slab (rule 6) per stretch of butted counter-bearing members with the same top and status,
//   reaching the run's overhang past an end it meets; on an end, the run's depth plus its front and back overhangs.
//   It is drawn after the cabinets (in front of them), and carries how far it stands toward the viewer (the side's
//   own overhang). An appliance space has no toe kick, as on a wall face.
// - Dimensions: the base height and the counter height right of the drawing, the overall length under the floor line.
// - EZD-3054 (decision "Spec Q9": devices are placed on a run side as on a wall): the cabinets' frame for devices on
//   this side: cabinetStart is the x of the cabinets' end at the viewer's left (past the overhang on that end) and
//   cabinetLength how far they run to the right, so a run side device at offset t draws at x = cabinetStart + t
//   (electrical/device-place.ts devicePlanPoint reads the same offset on the plan).
import { cabinetFaces, type CabinetFace } from '../cabinets/elevation';
import {
  CABINET_COUNTERTOP_THICKNESS,
  cabinetHasCounter,
  hostedCabinetHeights,
  toeKickSize,
} from '../cabinets/heights';
import type { CabinetRun, CabinetRunMember } from '../cabinets/run';
import { modelLayerOf } from '../drawing/model-layers';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { DrawingItem, DrawingLayer } from '../drawing/types';
import type { DeviceRunSide, ModelObject, ObjectStatus, Point, StoredObject } from '../schema';
import type { FaceCabinet, FaceCounter } from './face-cabinets';
import { FACE_CABINET_CODE_PT } from './face-cabinets';
import {
  ELEVATION_ANNOTATION_SCALE,
  ELEVATION_CABINET_LANE_IN,
  ELEVATION_LENGTH_OFFSET_IN,
  elevationDimension,
  type ElevationDimension,
} from './face-dimensions';
import { FLOOR_LINE_OVERHANG_IN } from './face-elevation';
import {
  peninsulaAttachedEnd,
  runBaseHeightOf,
  runBaseMembers,
  runKindOf,
  runLengthDepth,
  runOverhangOf,
} from './faces';

export type RunSideCounter = FaceCounter & {
  /** How far the slab stands past the boxes toward the viewer (the side's own overhang), inches. */
  readonly towardViewer: number;
};

export type RunSideElevation = {
  readonly runId: string;
  readonly side: DeviceRunSide;
  /** The drawing's width: the run's length (front, back) or depth (ends) plus the overhangs either side. */
  readonly width: number;
  /** The highest point drawn (the counter top, or a tall box's top). */
  readonly top: number;
  /** EZD-3054: the x of the cabinets' end at the viewer's left; a run side device's offset is measured from it. */
  readonly cabinetStart: number;
  /** EZD-3054: the cabinets' length along this side from cabinetStart, inches: the offsets a device may take. */
  readonly cabinetLength: number;
  readonly floorLine: { readonly from: Point; readonly to: Point };
  /** The members seen from this side, left to right for the viewer. */
  readonly cabinets: FaceCabinet[];
  readonly counters: RunSideCounter[];
  readonly dimensions: ElevationDimension[];
  /** Every item in drawing order: floor line, cabinets, counters (in front), dimensions. */
  readonly items: DrawingItem[];
};

const lower = (s: string) => s.toLowerCase();
const tol = 1e-9;

// A base row member's group: a box's own, else 'base' (cabinets/hosting.ts cabinetGroup for the base row; read here
// so the editor's first-load chunks need not export it, faces.ts).
const groupOf = (c: CabinetRunMember) =>
  (c.type === 'cabinet_box' ? c.data.attributes.group : undefined) ?? 'base';

function statusOf(v: unknown): ObjectStatus {
  return v === 'existing' || v === 'demo' || v === 'new' ? v : 'new';
}

function rect(
  items: DrawingItem[],
  objectId: string,
  layer: DrawingLayer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const pts = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
    { x: x0, y: y0 },
  ];
  for (let i = 0; i + 1 < pts.length; i++)
    items.push({ kind: 'line', layer, objectId, role: 'beyond', from: pts[i]!, to: pts[i + 1]! });
}

// The toe kick trim height on the run's base row, or null.
function toeKickTrimHeight(objects: readonly ModelObject[], runId: string): number | null {
  const trim = objects.find(
    (o) =>
      o.type === 'cabinet_trim' &&
      o.data.attributes.kind === 'toe_kick' &&
      o.data.geometry.row === 'base' &&
      lower(o.data.geometry.runId) === lower(runId),
  );
  return trim !== undefined && trim.type === 'cabinet_trim' ? trim.data.attributes.height : null;
}

/**
 * The elevation of one side of an island or peninsula run; null when the run is not in the model, is a wall run, or
 * the side is a peninsula's attached end (it has none). `islandBaseHeight` is the project's island_base_height.
 */
export function runSideElevation(
  objects: readonly ModelObject[],
  runId: string,
  side: DeviceRunSide,
  islandBaseHeight?: number,
): RunSideElevation | null {
  const run = objects.find(
    (o): o is CabinetRun => o.type === 'cabinet_run' && lower(o.id) === lower(runId),
  );
  if (run === undefined) return null;
  const kind = runKindOf(run);
  if (kind !== 'island' && kind !== 'peninsula') return null;
  if (peninsulaAttachedEnd(run, objects) === side) return null;

  const { length: L, depth: D } = runLengthDepth(run, objects);
  const oh = runOverhangOf(run);
  const along = side === 'front' || side === 'back';
  const width = along ? L + oh.left + oh.right : D + oh.front + oh.back;
  // The viewer's x of a run point: u along the axis from the start, v from the back toward the front.
  const xOfU = (u: number) => (side === 'front' ? L + oh.right - u : u + oh.left);
  const xOfV = (v: number) => (side === 'left' ? D + oh.front - v : v + oh.back);
  const span = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];

  const stored: StoredObject[] = objects.map((o) => ({
    id: o.id,
    type: o.type,
    schema_version: 0,
    data: o.data,
  }));
  const toeKick = toeKickSize(toeKickTrimHeight(objects, run.id)).height;

  // The base row's members with their run offsets (their own when hosted on this run, else end to end).
  let at = 0;
  const placed = runBaseMembers(run, objects).map((c) => {
    const g = c.data.geometry;
    const u0 =
      g !== undefined && g.host.kind === 'run' && lower(g.host.runId) === lower(run.id)
        ? g.offset
        : at;
    at = Math.max(at, u0 + c.data.attributes.width);
    return { c, u0, u1: u0 + c.data.attributes.width };
  });
  const seen = along
    ? placed
    : placed.length === 0
      ? []
      : [
          placed.reduce((best, p) =>
            side === 'left' ? (p.u0 < best.u0 ? p : best) : p.u1 > best.u1 ? p : best,
          ),
        ];

  const cabinets: FaceCabinet[] = [];
  const bearing: { fc: FaceCabinet; u0: number; u1: number }[] = [];
  for (const { c, u0, u1 } of seen) {
    const group = groupOf(c);
    // A member hosted on the run takes the height rules (rule 2, its own override first); one standing in the run's
    // list only stands on the floor to its own height if tall, else to the run's base height.
    const box = hostedCabinetHeights(c, 'base', objects, islandBaseHeight) ?? {
      bottom: 0,
      top: group === 'tall' ? c.data.attributes.height : runBaseHeightOf(run, islandBaseHeight),
    };
    const [x0, x1] = along
      ? span(xOfU(u0), xOfU(u1))
      : span(xOfV(0), xOfV(c.data.attributes.depth));
    const status = statusOf(c.data.status);
    const self = stored.find((o) => lower(o.id) === lower(c.id))!;
    const layer =
      modelLayerOf(self, stored) ?? (group === 'tall' ? 'tall_cabinets' : 'base_cabinets');
    const shownKick = group === 'base' || group === 'tall' ? toeKick : 0;
    const faceBottom = box.bottom + shownKick;
    const faceHeight = Math.max(box.top - faceBottom, 0);
    const plain: CabinetFace[] =
      c.type === 'cabinet_shelf'
        ? []
        : [{ kind: 'panel', x: x0, y: faceBottom, width: x1 - x0, height: faceHeight }];
    const faces: CabinetFace[] =
      side !== 'front'
        ? plain
        : group === 'appliance'
          ? []
          : c.type === 'cabinet_box'
            ? cabinetFaces(c.data.attributes.faceLayout, x0, faceBottom, x1 - x0, faceHeight)
            : plain;
    const items: DrawingItem[] = [];
    rect(items, c.id, status, x0, box.bottom, x1, box.top);
    if (shownKick > 0) rect(items, c.id, status, x0, box.bottom, x1, faceBottom);
    for (const f of faces) rect(items, c.id, status, f.x, f.y, f.x + f.width, f.y + f.height);
    const code = c.data.attributes.code;
    if (side === 'front' && group === 'appliance' && code.length > 0)
      items.push({
        kind: 'text',
        layer: status,
        objectId: c.id,
        text: code,
        font: 'dm-mono-400',
        sizePt: FACE_CABINET_CODE_PT,
        widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], code, FACE_CABINET_CODE_PT),
        at: { x: (x0 + x1) / 2, y: (box.bottom + box.top) / 2 },
        rotationDeg: 0,
        align: 'center',
      });
    const fc: FaceCabinet = {
      objectId: c.id,
      objectType: c.type,
      code,
      group,
      status,
      layer,
      x0,
      x1,
      bottom: box.bottom,
      top: box.top,
      toeKick: shownKick,
      faces,
      items,
    };
    cabinets.push(fc);
    if (cabinetHasCounter(c, 'base') && group !== 'tall') bearing.push({ fc, u0, u1 });
  }
  cabinets.sort((p, q) => p.x0 - q.x0);

  // Rule 6: one slab per stretch of butted counter-bearing members with the same top and status (run offsets).
  const stretches: { ids: string[]; status: ObjectStatus; u0: number; u1: number; top: number }[] = [];
  for (const b of [...bearing].sort((p, q) => p.u0 - q.u0)) {
    const last = stretches[stretches.length - 1];
    if (
      last !== undefined &&
      Math.abs(last.u1 - b.u0) < tol &&
      Math.abs(last.top - b.fc.top) < tol &&
      last.status === b.fc.status
    ) {
      last.u1 = b.u1;
      last.ids.push(b.fc.objectId);
    } else
      stretches.push({ ids: [b.fc.objectId], status: b.fc.status, u0: b.u0, u1: b.u1, top: b.fc.top });
  }
  const towardViewer = oh[side];
  const counters: RunSideCounter[] = stretches.map((r) => {
    const [x0, x1] = along
      ? span(
          xOfU(r.u0 - (Math.abs(r.u0) < tol ? oh.left : 0)),
          xOfU(r.u1 + (Math.abs(r.u1 - L) < tol ? oh.right : 0)),
        )
      : [0, width];
    const top = r.top + CABINET_COUNTERTOP_THICKNESS;
    const items: DrawingItem[] = [];
    rect(items, r.ids[0]!, r.status, x0, r.top, x1, top);
    return {
      cabinetIds: side === 'front' ? [...r.ids].reverse() : [...r.ids],
      status: r.status,
      layer: r.status === 'demo' ? 'demo' : 'base_cabinets',
      x0,
      x1,
      bottom: r.top,
      top,
      items,
      towardViewer,
    };
  });

  // EZD-3054: the base row runs from its first member's start to L along the axis (0 when it is empty).
  const u0 = placed.length === 0 ? 0 : Math.min(...placed.map((p) => p.u0));
  const cabinetStart =
    side === 'front' ? xOfU(L) : side === 'back' ? xOfU(u0) : side === 'left' ? xOfV(D) : xOfV(0);
  const cabinetLength = along ? Math.max(L - u0, 0) : D;

  const floorLine = {
    from: { x: -FLOOR_LINE_OVERHANG_IN, y: 0 },
    to: { x: width + FLOOR_LINE_OVERHANG_IN, y: 0 },
  };
  const top = Math.max(0, ...cabinets.map((c) => c.top), ...counters.map((c) => c.top));

  // Dimensions: one per distinct base box height and counter height, in lanes right of the drawing; the overall length
  // under the floor line.
  const dimensions: ElevationDimension[] = [];
  const push = (d: ElevationDimension | null) => {
    if (d !== null) dimensions.push(d);
  };
  const RIGHT = { x: 1, y: 0 };
  const lanes = (n: number) => width + ELEVATION_CABINET_LANE_IN * n;
  const distinct = <T extends { top: number }>(xs: readonly T[]) => {
    const out: T[] = [];
    for (const t of xs) if (!out.some((o) => Math.abs(o.top - t.top) < 1 / 64)) out.push(t);
    return out.sort((p, q) => p.top - q.top);
  };
  let lane = 1;
  for (const c of distinct(cabinets.filter((c) => c.group !== 'tall'))) {
    const x = lanes(lane++);
    push(
      elevationDimension(
        'base_cabinet_height',
        c.objectId,
        { x: width, y: 0 },
        { x: width, y: c.top },
        RIGHT,
        x - width,
        ELEVATION_ANNOTATION_SCALE,
      ),
    );
  }
  for (const k of distinct(counters)) {
    const x = lanes(lane++);
    push(
      elevationDimension(
        'counter_height',
        k.cabinetIds[0]!,
        { x: width, y: 0 },
        { x: width, y: k.top },
        RIGHT,
        x - width,
        ELEVATION_ANNOTATION_SCALE,
      ),
    );
  }
  push(
    elevationDimension(
      'inside_length',
      run.id,
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: 0, y: -1 },
      ELEVATION_LENGTH_OFFSET_IN,
      ELEVATION_ANNOTATION_SCALE,
    ),
  );

  const items: DrawingItem[] = [
    { kind: 'line', layer: 'rooms', objectId: run.id, role: 'cut', from: floorLine.from, to: floorLine.to },
    ...cabinets.flatMap((c) => c.items),
    ...counters.flatMap((c) => c.items),
    ...dimensions.flatMap((d) => d.items),
  ];
  return {
    runId: run.id,
    side,
    width,
    top,
    cabinetStart,
    cabinetLength,
    floorLine,
    cabinets,
    counters,
    dimensions,
    items,
  };
}
