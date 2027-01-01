// EZD-3117 (2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item in Plan, Elevation
// and 3D"; audit decision "Code checks (reversal 7)"; AC-EZD-3117-1, -3): the check markers on the elevation shown.
// The marked objects are EZD-3116's (checkMarkerTargets: one per object with a failing result in the run the list
// shows). A marker draws on each marked item the face draws (a device or fixture at its symbol's centre, its offset
// for the viewer and its true height; a cabinet at its box's middle) while its layer is shown. A wall or room is not an
// item on the face and draws none. Pure: the canvas draws them over the drawing, and nothing here reaches a sheet.
import type { CheckResult } from '@ezdraft/geometry';
import type { FaceCabinet, FaceDevice } from '@ezdraft/geometry/elevations';
import type { ModelLayer } from '@ezdraft/geometry/drawing';
import { checkMarkerTargets } from '../../editor/plan/check-markers';

export type ElevationMarker = {
  readonly objectId: string;
  /** The failing rules on the object. */
  readonly count: number;
  /** Elevation inches: x left to right for the viewer, y up from the floor. */
  readonly x: number;
  readonly y: number;
};

type Placed = { readonly objectId: string; readonly layer: ModelLayer; readonly x: number; readonly y: number };

export function elevationMarkers(
  results: readonly CheckResult[] | null,
  devices: readonly FaceDevice[],
  cabinets: readonly FaceCabinet[],
  shown: (layer: ModelLayer) => boolean,
): ElevationMarker[] {
  if (results === null || results.length === 0) return [];
  const targets = checkMarkerTargets(results);
  if (targets.length === 0) return [];
  const placed = new Map<string, Placed>();
  for (const d of devices)
    placed.set(d.objectId.toLowerCase(), { objectId: d.objectId, layer: d.layer, x: d.center.x, y: d.center.y });
  for (const c of cabinets)
    placed.set(c.objectId.toLowerCase(), {
      objectId: c.objectId,
      layer: c.layer,
      x: (c.x0 + c.x1) / 2,
      y: (c.bottom + c.top) / 2,
    });
  const out: ElevationMarker[] = [];
  for (const t of targets) {
    const p = placed.get(t.objectId.toLowerCase());
    if (p === undefined || !shown(p.layer)) continue;
    out.push({ objectId: p.objectId, count: t.count, x: p.x, y: p.y });
  }
  return out;
}
