// EZD-811 (AC-EZD-811-1 "A section line across the fixture wall opens a new detail holding one closed region per wall
// layer."; S10 Entry points "cut from model (section line on a plan or elevation)"; vault/build/assumptions/EZD-811.md
// Settled "What the cut makes", "Plan bubble data"): the detail page's side of a plan callout. A Cut from model
// detail holds one closed rectangle per wall layer the section line cuts (@ezdraft/geometry/detail sectionCut), each
// a `cut` role shape on the detail's first layer, no hatch. The callout is written with the detail, in the same edit
// (Open row "Callout and detail are stored together"). Pure; no React.
import {
  CURRENT_SCHEMA_VERSION,
  detailCalloutDataSchema,
  parseStoredObject,
  type DetailCalloutData,
  type DetailShape,
  type DetailStart,
  type ModelObject,
} from '@ezdraft/geometry';
import { elevationSectionCut, sectionCut } from '@ezdraft/geometry/detail';
import type { Change, Objects } from '../model/patches';
import type { CalloutRequest } from './detail-rail';
import { NEW_DETAIL_STARTS } from './detail-model';

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;

function parsedOf<T extends ModelObject['type']>(objects: Objects, type: T | null): Of<T>[] {
  const out: Of<T>[] = [];
  for (const [id, v] of objects) {
    if (type !== null && v.type !== type) continue;
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok && (type === null || r.object.type === type)) out.push(r.object as Of<T>);
  }
  return out;
}

/** The section line's cut: one closed `cut` rectangle per wall layer, on `layerId`, left to right along the line. */
export function cutShapes(
  objects: Objects,
  r: CalloutRequest,
  layerId: string,
  newId: () => string,
): DetailShape[] {
  const [a, b] = r.points;
  if (r.kind !== 'section' || a === undefined || b === undefined) return [];
  const shape = (region: { a: { x: number; y: number }; b: { x: number; y: number } }): DetailShape => ({
    id: newId(),
    kind: 'rectangle',
    role: 'cut',
    layer: layerId,
    a: { x: region.a.x, y: region.a.y },
    b: { x: region.b.x, y: region.b.y },
  });
  // EZD-2035 (AC-EZD-2035-2): a section drawn on an elevation is the vertical cut at its first point's distance along
  // the wall: the wall's layers, and each cabinet box and countertop it crosses.
  if (r.elevation !== undefined)
    return elevationSectionCut(r.elevation, a.x, parsedOf(objects, null)).map(shape);
  return sectionCut({ a, b }, r.level, parsedOf(objects, 'wall'), parsedOf(objects, 'opening')).map(shape);
}

/** The plan callout stored for `detailId`, or null when the request does not make a valid one. */
export function calloutChange(id: string, r: CalloutRequest, detailId: string): Change | null {
  const data: DetailCalloutData = {
    geometry: { points: r.points.map((p) => ({ x: p.x, y: p.y })) },
    level: r.level,
    attributes: {
      kind: r.kind,
      detailId,
      ...(r.elevation === undefined ? {} : { elevation: { wallId: r.elevation.wallId, side: r.elevation.side } }),
    },
  };
  if (!detailCalloutDataSchema.safeParse(data).success) return null;
  return {
    id,
    value: {
      type: 'detail_callout',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: data as unknown as Record<string, unknown>,
    },
  };
}

/**
 * The New detail start tiles (S10 Decision 10 order): with a plan section line, Cut from model joins after Blank and
 * is the one chosen; otherwise the tiles stand as they are (Open row "Cut from model tile").
 */
export function startsFor(r: CalloutRequest | null): {
  starts: readonly DetailStart[];
  initial: DetailStart;
} {
  if (r === null || r.kind !== 'section') return { starts: NEW_DETAIL_STARTS, initial: 'blank' };
  return { starts: ['blank', 'cut', ...NEW_DETAIL_STARTS.filter((s) => s !== 'blank')], initial: 'cut' };
}
