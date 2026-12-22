// EZD-3065 (2.5D build spec "Input and editing > Inspector fields" Device row "Type, height to center, from wall start,
// circuit"; "Geometry and height rules > Walls" with audit decision row 1 "Keep inside-face"; audit decision "Devices
// (reversal 3)"; AC-EZD-3065-1..4; vault/build/assumptions/EZD-3065.md): one device's Type, Height to center, From wall
// start and Circuit, as the inspector shows and edits them. A wall-hosted device's offset is stored on the wall's inside
// face, so From wall start is the offset as stored, no conversion. Each edit is one change set, so one undo step.
// Pure: no React, no DOM.
import {
  DEVICE_KINDS,
  formatLength,
  parseLength,
  parseStoredObject,
  pointInRing,
  roomCeilingRecord,
  wallInsideLength,
  type DeviceHost,
  type DeviceKind,
  type ModelObject,
  type WallObject,
} from '@ezdraft/geometry';
import { deviceDiscipline, deviceHostAllowed } from '@ezdraft/geometry/electrical';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import type { MessageKey } from '../../../server/messages/catalog';
import { assignChanges, panelLetter } from '../../electrical/circuits';
import { circuitNumber } from '../../electrical/electrical';
import type { Change, Objects } from '../../model/patches';
import { idKey, sameId } from '../../shared/ids';
// A height to center shows in inches (AC-EZD-3065-1 "Height to center 16"").
import { inchText } from '../../shared/inch-text';
import { levelModelObjects } from '../inspector-edits';

export type DeviceCircuitOption = { id: string; label: string };

export type DeviceFieldsView = {
  id: string;
  kind: DeviceKind;
  /** The host kind, or null for a free plan point (no host). */
  host: DeviceHost['kind'] | null;
  /** The kinds Type offers: the device's discipline, each able to sit on the device's host. */
  types: DeviceKind[];
  /** Height to center as shown (16"); editable on a wall or run side. */
  height: string | null;
  /** True when the height is read only (a ceiling device: the room's ceiling height). */
  heightReadOnly: boolean;
  /** From wall start as shown (2' 6"); a wall host only. */
  fromWallStart: string | null;
  /** The circuit id, or null on no circuit. */
  circuit: string | null;
  circuits: DeviceCircuitOption[];
};

export type DeviceFieldEdit =
  | { field: 'kind'; value: DeviceKind }
  | { field: 'height'; text: string }
  | { field: 'fromWallStart'; text: string }
  | { field: 'circuit'; value: string | null };

export type DeviceFieldResult =
  { ok: true; changes: Change[] } | { ok: false; messageKey: MessageKey };

const FAILED: DeviceFieldResult = { ok: false, messageKey: 'office.device.fields.edit_failed' };
const REFUSED: DeviceFieldResult = { ok: false, messageKey: 'office.length.refused' };
const PAST_END: DeviceFieldResult = { ok: false, messageKey: 'office.device.fields.past_wall_end' };

// The EV charger's and the disconnect's own fields: the schema refuses them on any other kind (EZD-665).
const EV_FIELDS = [
  'connection',
  'receptacleRating',
  'volts',
  'outputAmps',
  'loadManagement',
  'holsterHeight',
  'inUseCover',
] as const;
const DISCONNECT_FIELDS = ['servesObjectId', 'lockable'] as const;

type DeviceData = {
  // EZD-3013: a wall or run-side device need store no point.
  geometry: { point?: { x: number; y: number }; host?: DeviceHost };
  level: string;
  attributes: Record<string, unknown> & { kind: DeviceKind; circuit?: string | null };
};

function findDevice(
  objects: Objects,
  id: string,
): { id: string; value: ObjectValue; data: DeviceData } | null {
  const key = idKey(id);
  for (const [k, v] of objects)
    if (idKey(k) === key) {
      if (v.type !== 'device') return null;
      const parsed = parseStoredObject({
        id: k,
        type: 'device',
        schema_version: v.schemaVersion,
        data: v.data,
      });
      if (!parsed.ok || parsed.object.type !== 'device') return null;
      return { id: k, value: v, data: parsed.object.data as unknown as DeviceData };
    }
  return null;
}

/** Every circuit of the model, by panel (main panels first) then space: "A-12 Small appl. 1". */
export function deviceCircuitOptions(objects: Objects): DeviceCircuitOption[] {
  const panels: { id: string; name: string; parent: boolean }[] = [];
  const circuits: { id: string; panel: string; space: number; poles: 1 | 2; name: string }[] = [];
  for (const [k, v] of objects) {
    const a = (v.data as { attributes?: Record<string, unknown> }).attributes;
    if (a === undefined) continue;
    if (v.type === 'panel' && typeof a.name === 'string')
      panels.push({ id: k, name: a.name, parent: typeof a.parentPanel === 'string' });
    if (
      v.type === 'circuit' &&
      typeof a.panel === 'string' &&
      typeof a.space === 'number' &&
      (a.poles === 1 || a.poles === 2)
    )
      circuits.push({
        id: k,
        panel: a.panel,
        space: a.space,
        poles: a.poles,
        name: typeof a.name === 'string' ? a.name : '',
      });
  }
  const ordered = [...panels.filter((p) => !p.parent), ...panels.filter((p) => p.parent)];
  const out: DeviceCircuitOption[] = [];
  for (const p of ordered) {
    const letter = panelLetter(p.name);
    for (const c of circuits
      .filter((c) => sameId(c.panel, p.id))
      .sort((x, y) => x.space - y.space)) {
      const tag = `${letter}-${circuitNumber(c.space, c.poles)}`;
      out.push({ id: c.id, label: c.name.trim() === '' ? tag : `${tag} ${c.name.trim()}` });
    }
  }
  return out;
}

/** The kinds Type offers: the same discipline, and (with a host) only kinds that may sit on that host. */
export function deviceTypeOptions(kind: DeviceKind, host: DeviceHost['kind'] | null): DeviceKind[] {
  const discipline = deviceDiscipline(kind);
  return DEVICE_KINDS.filter(
    (k) =>
      deviceDiscipline(k) === discipline &&
      (k === kind || host === null || deviceHostAllowed(k, host)),
  );
}

/** The height of the ceiling over a ceiling device: the ceiling record of the room it stands in; null in no room. */
function ceilingHeightOver(
  all: readonly ModelObject[],
  point: { x: number; y: number },
): number | null {
  for (const o of all)
    if (o.type === 'room' && pointInRing(point, o.data.geometry.boundary))
      return roomCeilingRecord(o, all).height;
  return null;
}

function hostWall(all: readonly ModelObject[], host: DeviceHost): WallObject | null {
  if (host.kind !== 'wall') return null;
  const w = all.find((o) => o.type === 'wall' && sameId(o.id, host.wallId));
  return (w as WallObject | undefined) ?? null;
}

/** One device's Type, Height to center, From wall start and Circuit; null when the id names no device. */
export function deviceFieldsView(objects: Objects, id: string): DeviceFieldsView | null {
  const d = findDevice(objects, id);
  if (d === null) return null;
  const host = d.data.geometry.host ?? null;
  const kind = d.data.attributes.kind;
  let height: string | null = null;
  let heightReadOnly = false;
  if (host !== null && (host.kind === 'wall' || host.kind === 'run_side'))
    height = inchText(host.height);
  else if (host !== null && host.kind === 'ceiling') {
    heightReadOnly = true;
    const at = d.data.geometry.point;
    const h = at === undefined ? null : ceilingHeightOver(levelModelObjects(objects, d.data.level), at);
    height = h === null ? '' : inchText(h);
  }
  const circuit = d.data.attributes.circuit;
  return {
    id: d.id,
    kind,
    host: host?.kind ?? null,
    types: deviceTypeOptions(kind, host?.kind ?? null),
    height,
    heightReadOnly,
    fromWallStart: host !== null && host.kind === 'wall' ? formatLength(host.offset, 16) : null,
    circuit: typeof circuit === 'string' ? circuit : null,
    circuits: deviceCircuitOptions(objects),
  };
}

function changed(d: { id: string; value: ObjectValue }, data: unknown): DeviceFieldResult {
  const parsed = parseStoredObject({
    id: d.id,
    type: 'device',
    schema_version: d.value.schemaVersion,
    data,
  });
  if (!parsed.ok) return FAILED;
  return {
    ok: true,
    changes: [
      {
        id: d.id,
        value: {
          type: 'device',
          schemaVersion: d.value.schemaVersion,
          data: data as ObjectValue['data'],
        },
      },
    ],
  };
}

/**
 * One edit to a device's Type, Height to center, From wall start or Circuit: one change set (one undo step), or the
 * message it is refused with, the device unchanged. Text that is not feet and inches is refused with the length
 * message; an offset past the wall's inside length with its own.
 */
export function deviceFieldEdit(
  objects: Objects,
  id: string,
  edit: DeviceFieldEdit,
): DeviceFieldResult {
  const d = findDevice(objects, id);
  if (d === null) return FAILED;
  const raw = d.value.data as Record<string, unknown> & {
    geometry: Record<string, unknown>;
    attributes: Record<string, unknown>;
  };
  const host = d.data.geometry.host;

  if (edit.field === 'circuit') {
    const changes = assignChanges(objects, [d.id], edit.value);
    return changes === null ? FAILED : { ok: true, changes };
  }

  if (edit.field === 'kind') {
    if (!deviceTypeOptions(d.data.attributes.kind, host?.kind ?? null).includes(edit.value))
      return FAILED;
    const attributes: Record<string, unknown> = { ...raw.attributes, kind: edit.value };
    // Leaving the EV charger or the disconnect drops its own fields, which no other kind may carry.
    if (edit.value !== 'ev_charger') for (const f of EV_FIELDS) delete attributes[f];
    if (edit.value !== 'disconnect') for (const f of DISCONNECT_FIELDS) delete attributes[f];
    return changed(d, { ...raw, attributes });
  }

  if (host === undefined || (host.kind !== 'wall' && host.kind !== 'run_side')) return FAILED;
  if (edit.field === 'height') {
    const r = parseLength(edit.text, 'positive');
    if (!r.ok) return REFUSED;
    return changed(d, {
      ...raw,
      geometry: { ...raw.geometry, host: { ...host, height: r.inches } },
    });
  }

  // From wall start: a wall host only, 0 to the wall's inside length.
  if (host.kind !== 'wall') return FAILED;
  const r = parseLength(edit.text, 'other');
  if (!r.ok) return REFUSED;
  const all = levelModelObjects(objects, d.data.level);
  const wall = hostWall(all, host);
  if (wall === null) return FAILED;
  const walls = all.filter((o): o is WallObject => o.type === 'wall');
  if (r.inches > wallInsideLength(wall, host.side, walls)) return PAST_END;
  return changed(d, { ...raw, geometry: { ...raw.geometry, host: { ...host, offset: r.inches } } });
}
