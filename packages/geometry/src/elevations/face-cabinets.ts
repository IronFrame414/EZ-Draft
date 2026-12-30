// EZD-3045 (2.5D build spec "Generated views > Elevations": "cabinets with doors, drawers and toe kick, counters";
// "Geometry and height rules > Cabinet heights" rules 1 to 4, 6 and 7; AC-EZD-3045-1 to -4;
// vault/build/assumptions/EZD-3045.md): the cabinets drawn on one wall face's elevation, in elevation inches (x left
// to right for the viewer inside the room, EZD-3016; y up from the floor). Pure, no DOM.
// - Each member hosted on this wall and side (EZD-3006 cabinetsOnWall) draws its box at the face frame's x of its
//   offset to offset + width (mirrored on a mirrored face), from its bottom to its top by the height rules (EZD-3017
//   hostedCabinetHeights).
// - A base or tall box stands on a toe kick 4" high (rule 7; the run's toe kick trim height when one is set); its door
//   and drawer faces fill the box above the toe kick, as cabinetFaces gives them for its face layout. A wall box's
//   faces fill the whole box. A filler, panel or corner shows one panel face; a shelf none.
// - An appliance space draws as an outlined box with its code in the middle, no faces and no toe kick.
// - The counter is a 1 1/2" slab (rule 6) over each stretch of butted counter-bearing members (cabinetHasCounter)
//   with the same box top and status, from the box top to the box top + 1 1/2". A member without the flag (RNG30)
//   breaks the stretch.
// - Items carry the object's status as their drawing layer, so demo cabinets draw in the demo style; `layer` is the
//   model layer the cabinet falls on (modelLayerOf: Base, Wall or Tall cabinets, or Demo).
import { cabinetFaces, type CabinetFace } from '../cabinets/elevation';
import {
  CABINET_COUNTERTOP_THICKNESS,
  cabinetHasCounter,
  hostedCabinetHeights,
  toeKickSize,
} from '../cabinets/heights';
import { cabinetsOnWall } from '../cabinets/hosting';
import type { CabinetRunMember } from '../cabinets/run';
import { modelLayerOf, type ModelLayer } from '../drawing/model-layers';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { DrawingItem, DrawingLayer, LineWeightRole } from '../drawing/types';
import type { CabinetGroup, ModelObject, ObjectStatus, StoredObject } from '../schema';
import type { ElevationFace } from './faces';

/** The size of an appliance space's code, points (the symbol library's sheet text minimum). */
export const FACE_CABINET_CODE_PT = 6.75;

export type FaceCabinet = {
  readonly objectId: string;
  readonly objectType: CabinetRunMember['type'];
  readonly code: string;
  readonly group: CabinetGroup;
  readonly status: ObjectStatus;
  /** The model layer it is drawn under. */
  readonly layer: ModelLayer;
  /** The box, left to right for the viewer, floor up. */
  readonly x0: number;
  readonly x1: number;
  readonly bottom: number;
  readonly top: number;
  /** The toe kick's height under a base or tall box; 0 for a wall box or an appliance space. */
  readonly toeKick: number;
  /** Door, drawer and panel faces, in elevation x and y. */
  readonly faces: CabinetFace[];
  readonly items: DrawingItem[];
};

export type FaceCounter = {
  /** The members it runs over, left to right. */
  readonly cabinetIds: string[];
  readonly status: ObjectStatus;
  readonly layer: ModelLayer;
  readonly x0: number;
  readonly x1: number;
  readonly bottom: number;
  readonly top: number;
  readonly items: DrawingItem[];
};

export type FaceCabinets = {
  readonly cabinets: FaceCabinet[];
  readonly counters: FaceCounter[];
};

type FaceRef = Pick<ElevationFace, 'wallId' | 'side' | 'frame'>;

const lower = (s: string) => s.toLowerCase();
const tol = 1e-9;

function statusOf(v: unknown): ObjectStatus {
  return v === 'existing' || v === 'demo' || v === 'new' ? v : 'new';
}

function rect(
  items: DrawingItem[],
  objectId: string,
  layer: DrawingLayer,
  role: LineWeightRole,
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
    items.push({ kind: 'line', layer, objectId, role, from: pts[i]!, to: pts[i + 1]! });
}

// The toe kick trim height of the run whose base row holds `id`, or null.
function toeKickTrimHeight(objects: readonly ModelObject[], id: string): number | null {
  const run = objects.find(
    (o) => o.type === 'cabinet_run' && o.data.attributes.base.some((m) => lower(m) === lower(id)),
  );
  if (run === undefined) return null;
  const trim = objects.find(
    (o) =>
      o.type === 'cabinet_trim' &&
      o.data.attributes.kind === 'toe_kick' &&
      o.data.geometry.row === 'base' &&
      lower(o.data.geometry.runId) === lower(run.id),
  );
  return trim !== undefined && trim.type === 'cabinet_trim' ? trim.data.attributes.height : null;
}

/** The cabinets and counters drawn on `face`'s elevation: cabinets nearest the wall's start first, counters left to right. */
export function faceCabinets(objects: readonly ModelObject[], face: FaceRef): FaceCabinets {
  const X = (s: number) => face.frame.offset + face.frame.along * s;
  const stored: StoredObject[] = objects.map((o) => ({
    id: o.id,
    type: o.type,
    schema_version: 0,
    data: o.data,
  }));
  const cabinets: FaceCabinet[] = [];
  const bearing: FaceCabinet[] = [];
  for (const { cabinet: c, offset, group } of cabinetsOnWall(objects, face.wallId, face.side)) {
    const row = group === 'wall' ? 'upper' : 'base';
    const span = hostedCabinetHeights(c, row, objects);
    if (span === null) continue;
    const width = c.data.attributes.width;
    const a = X(offset);
    const b = X(offset + width);
    const x0 = Math.min(a, b);
    const x1 = Math.max(a, b);
    const status = statusOf(c.data.status);
    const self = stored.find((o) => lower(o.id) === lower(c.id))!;
    const layer =
      modelLayerOf(self, stored) ??
      (group === 'wall' ? 'wall_cabinets' : group === 'tall' ? 'tall_cabinets' : 'base_cabinets');
    const toeKick =
      group === 'base' || group === 'tall'
        ? toeKickSize(toeKickTrimHeight(objects, c.id)).height
        : 0;
    const faceBottom = span.bottom + toeKick;
    const faceHeight = Math.max(span.top - faceBottom, 0);
    const faces: CabinetFace[] =
      group === 'appliance'
        ? []
        : c.type === 'cabinet_box'
          ? cabinetFaces(c.data.attributes.faceLayout, x0, faceBottom, x1 - x0, faceHeight)
          : c.type === 'cabinet_shelf'
            ? []
            : [{ kind: 'panel', x: x0, y: faceBottom, width: x1 - x0, height: faceHeight }];
    const items: DrawingItem[] = [];
    rect(items, c.id, status, 'beyond', x0, span.bottom, x1, span.top);
    if (toeKick > 0) rect(items, c.id, status, 'beyond', x0, span.bottom, x1, faceBottom);
    for (const f of faces)
      rect(items, c.id, status, 'beyond', f.x, f.y, f.x + f.width, f.y + f.height);
    const code = c.data.attributes.code;
    if (group === 'appliance' && code.length > 0)
      items.push({
        kind: 'text',
        layer: status,
        objectId: c.id,
        text: code,
        font: 'dm-mono-400',
        sizePt: FACE_CABINET_CODE_PT,
        widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], code, FACE_CABINET_CODE_PT),
        at: { x: (x0 + x1) / 2, y: (span.bottom + span.top) / 2 },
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
      bottom: span.bottom,
      top: span.top,
      toeKick,
      faces,
      items,
    };
    cabinets.push(fc);
    if (group !== 'wall' && cabinetHasCounter(c, 'base')) bearing.push(fc);
  }

  // Rule 6: one slab per stretch of butted counter-bearing members with the same box top and status.
  const runs: { ids: string[]; status: ObjectStatus; x0: number; x1: number; top: number }[] = [];
  for (const c of [...bearing].sort((p, q) => p.x0 - q.x0)) {
    const last = runs[runs.length - 1];
    if (
      last !== undefined &&
      Math.abs(last.x1 - c.x0) < tol &&
      Math.abs(last.top - c.top) < tol &&
      last.status === c.status
    ) {
      last.x1 = c.x1;
      last.ids.push(c.objectId);
    } else runs.push({ ids: [c.objectId], status: c.status, x0: c.x0, x1: c.x1, top: c.top });
  }
  const counters: FaceCounter[] = runs.map((r) => {
    const items: DrawingItem[] = [];
    const top = r.top + CABINET_COUNTERTOP_THICKNESS;
    rect(items, r.ids[0]!, r.status, 'beyond', r.x0, r.top, r.x1, top);
    return {
      cabinetIds: r.ids,
      status: r.status,
      layer: r.status === 'demo' ? 'demo' : 'base_cabinets',
      x0: r.x0,
      x1: r.x1,
      bottom: r.top,
      top,
      items,
    };
  });
  return { cabinets, counters };
}
