// EZD-3116 (2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item in Plan ... and lists
// in the check results"; audit decision "Code checks (reversal 7)": markers appear after a run the user starts;
// AC-EZD-3116-1, -2): which objects of the last run carry a marker on the working plan, how many failing rules each
// has, and where its marker sits. Only `fail` results mark (cannot-check and checklist results do not); one marker per
// object; an object no longer in the model has none. Pure: the layer (CheckMarkers.tsx) draws them, nothing here
// changes the model.
import {
  interiorPoint,
  parseStoredObject,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import type { Objects } from '../model/patches';
import { idKey } from '../shared/ids';
import type { Bounds } from './view';

export type CheckMarkerTarget = { readonly objectId: string; readonly count: number };

// The failing results of a run, one target per object in the order the run lists them; a rule counts once per object
// (the results list's own key, check-status.ts groupResults). Project results (the scope of work match) mark nothing.
export function checkMarkerTargets(results: readonly CheckResult[]): CheckMarkerTarget[] {
  const seen = new Set<string>();
  const counts = new Map<string, { objectId: string; count: number }>();
  for (const r of results) {
    if (r.status !== 'fail' || r.objectType === 'project') continue;
    const key = `${r.ruleId}|${r.objectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = idKey(r.objectId);
    const c = counts.get(k);
    if (c === undefined) counts.set(k, { objectId: r.objectId, count: 1 });
    else c.count += 1;
  }
  return [...counts.values()];
}

// The targets whose object is still in the model (a deleted object loses its marker), with the stored key's id.
export function presentTargets(
  targets: readonly CheckMarkerTarget[],
  objects: Objects,
): CheckMarkerTarget[] {
  if (targets.length === 0) return [];
  const byKey = new Map<string, string>();
  for (const id of objects.keys()) byKey.set(idKey(id), id);
  const out: CheckMarkerTarget[] = [];
  for (const t of targets) {
    const id = byKey.get(idKey(t.objectId));
    if (id !== undefined) out.push({ objectId: id, count: t.count });
  }
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isPoint = (v: unknown): v is Point =>
  isRecord(v) && typeof v.x === 'number' && typeof v.y === 'number';

function parse(id: string, objects: Objects): ModelObject | null {
  const v = objects.get(id);
  if (v === undefined) return null;
  const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
  return r.ok ? r.object : null;
}

// A device's plan point: on its host wall at its offset (a wall-hosted item), on its run's side, else its stored
// point (devicePlanPoint). Only the device and its host are read, unless the host is a run, whose footprint reads its
// cabinets.
function devicePoint(id: string, objects: Objects): Point | null {
  const device = parse(id, objects);
  if (device === null || device.type !== 'device') return null;
  const host = device.data.geometry.host;
  let all: ModelObject[];
  if (host?.kind === 'run_side') {
    all = [];
    for (const k of objects.keys()) {
      const o = parse(k, objects);
      if (o !== null) all.push(o);
    }
  } else {
    const wall =
      host?.kind === 'wall' ? parse(findKey(objects, host.wallId) ?? host.wallId, objects) : null;
    all = wall === null ? [device] : [device, wall];
  }
  return devicePlanPoint(device, all);
}

function findKey(objects: Objects, id: string): string | undefined {
  if (objects.has(id)) return id;
  const want = idKey(id);
  for (const k of objects.keys()) if (idKey(k) === want) return k;
  return undefined;
}

// Where an object's marker sits, model inches: a device at its plan point, a room at its label's place (the same
// inside point the plan's room label uses), an object with a point or centre there, a wall at its middle; else the
// middle of what the plan draws of it (`drawn`); null when there is nothing to place it by.
export function markerPoint(objects: Objects, id: string, drawn: Bounds | null): Point | null {
  const key = findKey(objects, id);
  const v = key === undefined ? undefined : objects.get(key);
  if (key !== undefined && v !== undefined) {
    if (v.type === 'device') {
      const p = devicePoint(key, objects);
      if (p !== null) return p;
    }
    const g = v.data.geometry;
    if (isRecord(g)) {
      if (Array.isArray(g.boundary) && g.boundary.length >= 3 && g.boundary.every(isPoint))
        return interiorPoint(g.boundary);
      if (isPoint(g.point)) return { x: g.point.x, y: g.point.y };
      if (isPoint(g.center)) return { x: g.center.x, y: g.center.y };
      if (isPoint(g.start) && isPoint(g.end))
        return { x: (g.start.x + g.end.x) / 2, y: (g.start.y + g.end.y) / 2 };
    }
  }
  if (drawn === null) return null;
  return { x: (drawn.minX + drawn.maxX) / 2, y: (drawn.minY + drawn.maxY) / 2 };
}
