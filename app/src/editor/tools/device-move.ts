// EZD-602 (S06 "Canvas drag device: Moves device"): the electrical devices of a level, which the move drag takes.
// Kept out of model-changes.ts, which the editor entry loads (11 Budgets); only the drawing engine reads this.
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import type { Objects } from '../model/patches';

export type DeviceObject = Extract<ModelObject, { type: 'device' }>;
export function devicesOn(objects: Objects, level: string): DeviceObject[] {
  const lvl = level.toLowerCase();
  const out: DeviceObject[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'device') continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok && r.object.type === 'device') out.push(r.object);
  }
  return out;
}

// EZD-3070 (AC-EZD-3070-1, -2): the cabinet run members and runs of a level, which Plan drags move along their host
// (moves/host-drag.ts dragCabinet). The runs are read so each member's row, and so its zone, is known.
const CABINET_TYPES: ReadonlySet<string> = new Set([
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);
export function cabinetsOn(objects: Objects, level: string): ModelObject[] {
  const lvl = level.toLowerCase();
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    if (!CABINET_TYPES.has(v.type)) continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}
