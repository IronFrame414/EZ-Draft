// EZD-602 (S06 Controls "Device toolbar: Receptacle ... Attributes: circuit, GFCI/AFCI, type (duplex, 240V)", "Switch",
// "Light (same objects as RCP)", "Low voltage", "Smoke/CO, Fan (same objects as RCP)", "Canvas right-click | Context
// menu: assign to circuit, set GFCI/AFCI, delete. | Edit model."; 03f:13 "receptacles (GFCI/AFCI, height, circuit),
// switches (3-way, dimmer), lights (type tag), fans, detectors, low voltage"; AC-EZD-602-1; vault/build/assumptions.md
// EZD-602): placing a device from the toolbar, and the right-click edits of placed devices. Each is one change set,
// so one undo step. Pure: no React, no DOM.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  wallDirection,
  wallFaceOffsets,
  wallLength,
  type DeviceKind,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
import {
  deviceHostAllowed,
  receptaclePlacement,
  type ReceptaclePlacementHost,
} from '@ezdraft/geometry/electrical';
import { formatInches } from '../../lib/catalog/catalog';
import type { MessageParams } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Change, Objects } from '../model/patches';
import { openFloorId } from '../plan/batches';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { assignChanges } from './circuits';
import { chosenKind, TOOLBAR_KINDS, type DeviceToolbarItem } from './toolbar-items';
import type { ElectricalToolbarState, ToolbarProtection } from './toolbar-state';
import { sameId } from '../shared/ids';

// EZD-3023: how far outside a wall's faces a click still reads as on that wall, inches (assumptions/EZD-3023.md).
export const TOOLBAR_WALL_CAPTURE_IN = 6;

const CABINET_TYPES = new Set([
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

// The walls on the floor and every cabinet run and member, parsed: what the over-counter rule reads (EZD-3071: and
// the 3D place-on-face tool).
export function counterObjects(objects: Objects, level: string): ModelObject[] {
  const lvl = level.toLowerCase();
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const onFloor =
      v.type === 'wall' && typeof v.data.level === 'string' && v.data.level.toLowerCase() === lvl;
    if (!onFloor && !CABINET_TYPES.has(v.type)) continue;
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

/**
 * EZD-3023: the wall face a plan click is on, and its offset from the wall's start: the nearest wall whose body, grown
 * by TOOLBAR_WALL_CAPTURE_IN past each face, holds the click between its ends; the face nearer the click. Null when
 * the click is on no wall.
 */
export function wallFaceAt(
  objects: readonly ModelObject[],
  at: Point,
): { host: ReceptaclePlacementHost & { kind: 'wall' }; offset: number } | null {
  let best: { host: ReceptaclePlacementHost & { kind: 'wall' }; offset: number; d: number } | null =
    null;
  for (const o of objects) {
    if (o.type !== 'wall') continue;
    const w = o as WallObject;
    const u = wallDirection(w);
    if (u === null) continue;
    const { start } = w.data.geometry;
    const along = (at.x - start.x) * u.x + (at.y - start.y) * u.y;
    if (along < 0 || along > wallLength(w.data.geometry)) continue;
    // Across the wall along its left normal; the faces are at oL and oR (oR <= oL).
    const across = (at.x - start.x) * -u.y + (at.y - start.y) * u.x;
    const { oL, oR } = wallFaceOffsets(w);
    const d = across > oL ? across - oL : across < oR ? oR - across : 0;
    if (d > TOOLBAR_WALL_CAPTURE_IN || (best !== null && d >= best.d)) continue;
    const side = Math.abs(across - oL) <= Math.abs(across - oR) ? 'left' : 'right';
    best = { host: { kind: 'wall', wallId: w.id, side }, offset: along, d };
  }
  return best === null ? null : { host: best.host, offset: best.offset };
}

export type ToolbarPlacement = {
  change: Change;
  /** EZD-3023: the placement notice when a rule changed what the user clicked. */
  message: { key: MessageKey; params: MessageParams } | null;
};

/**
 * The change one placement makes, or null when the item and kind do not make a valid device.
 * EZD-3022: a kind with a default mounting height stores it (the project's Defaults at the click, `ctx.mounting`;
 * the spec's number while there are none), so a later change to the Defaults leaves the placed device as it is. The
 * toolbar places a free plan point (no host), so the height is the EZD-603 attributes.height (assumptions EZD-3022).
 * EZD-3023: with the model's objects, a receptacle clicked on a wall face over a counter takes the over-counter rule
 * (receptaclePlacement): counter top + 6" as a GFCI, with the notice. The rule runs only here, at the click.
 */
export function toolbarPlacement(
  item: DeviceToolbarItem,
  kind: string,
  at: Point,
  ctx: {
    level: string;
    newId: () => string;
    status: ObjectStatus;
    protection: ToolbarProtection;
    mounting?: Readonly<Record<string, unknown>> | null;
    objects?: Objects;
  },
): ToolbarPlacement | null {
  if (!TOOLBAR_KINDS[item].includes(kind)) return null;
  const counters = ctx.objects === undefined ? [] : counterObjects(ctx.objects, ctx.level);
  const face = wallFaceAt(counters, at);
  const placed = receptaclePlacement({
    objects: counters,
    defaults: ctx.mounting,
    host: face?.host ?? { kind: 'none' },
    offset: face?.offset ?? 0,
    kind: kind as DeviceKind,
  });
  const attributes: Record<string, unknown> = { kind: placed.kind };
  // Only a receptacle is placed with GFCI/AFCI (S06 Receptacle attributes); a device starts on no circuit.
  if (item === 'receptacle' && ctx.protection !== null) attributes.protection = ctx.protection;
  if (placed.height !== null) attributes.height = placed.height;
  const id = ctx.newId();
  const data = {
    geometry: { point: { x: at.x, y: at.y } },
    status: ctx.status,
    level: ctx.level,
    attributes,
  };
  const parsed = parseStoredObject({
    id,
    type: 'device',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!parsed.ok) return null;
  return {
    change: { id, value: { type: 'device', schemaVersion: CURRENT_SCHEMA_VERSION, data } },
    message:
      placed.message === null
        ? null
        : {
            key: 'office.ceiling.device.over_counter',
            params: { height: formatInches(placed.message.height) },
          },
  };
}

/** The change one placement makes (toolbarPlacement without the notice). */
export function placeToolbarDevice(
  item: DeviceToolbarItem,
  kind: string,
  at: Point,
  ctx: Parameters<typeof toolbarPlacement>[3],
): Change | null {
  return toolbarPlacement(item, kind, at, ctx)?.change ?? null;
}

export type ToolbarReceiverDeps = {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  toolbar: { get(): ElectricalToolbarState };
  chosenFloor: () => string | null;
  newStatus: () => ObjectStatus;
  newId: () => string;
  select: (ids: readonly string[]) => void;
  // EZD-3023: with params, for a notice that names a value (the over-counter height).
  onMessage: (key: MessageKey, params?: MessageParams) => void;
  // EZD-3022: the open project's effective Defaults, read at each click (absent: the spec's mounting heights).
  mounting?: () => Readonly<Record<string, unknown>> | null;
};

/** The armed toolbar item's receiver: each click places one device of its chosen kind and selects it. */
export function toolbarDeviceReceiver(deps: ToolbarReceiverDeps): PlanPointerReceiver {
  return (e: PlanPointerEvent) => {
    if (e.kind !== 'click') return;
    const s = deps.toolbar.get();
    const item = s.armed as DeviceToolbarItem | null;
    if (item === null || !Object.hasOwn(TOOLBAR_KINDS, item)) return;
    const objects = deps.store.getState().objects;
    const level = openFloorId(objects, deps.chosenFloor());
    if (level === null) return;
    const placed = toolbarPlacement(item, chosenKind(s.kinds, item), e.model, {
      level,
      newId: deps.newId,
      status: deps.newStatus(),
      protection: s.protection,
      mounting: deps.mounting?.() ?? null,
      objects,
    });
    if (placed === null) {
      deps.onMessage('office.ceiling.device.place_failed');
      return;
    }
    deps.store.applyEdit([placed.change]);
    deps.select([placed.change.id]);
    // EZD-3023: the editor's short notice when the over-counter rule changed the height and kind.
    if (placed.message !== null) deps.onMessage(placed.message.key, placed.message.params);
  };
}

// ---- Right-click: assign to circuit, set GFCI/AFCI, delete ----

function findOf(objects: Objects, id: string, type: string): [string, ObjectValue] | null {
  for (const [k, v] of objects) if (sameId(k, id)) return v.type === type ? [k, v] : null;
  return null;
}

/** The devices among the ids, by their stored ids. */
export function selectedDevices(objects: Objects, ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const d = findOf(objects, id, 'device');
    if (d !== null) out.push(d[0]);
  }
  return out;
}

function setAttributes(
  objects: Objects,
  ids: readonly string[],
  patch: Record<string, unknown>,
): Change[] | null {
  const changes: Change[] = [];
  for (const id of ids) {
    const d = findOf(objects, id, 'device');
    if (d === null) return null;
    const [key, value] = d;
    const data = value.data as { attributes: Record<string, unknown> };
    const next = { ...value.data, attributes: { ...data.attributes, ...patch } };
    const parsed = parseStoredObject({
      id: key,
      type: 'device',
      schema_version: value.schemaVersion,
      data: next,
    });
    if (!parsed.ok) return null;
    changes.push({ id: key, value: { ...value, data: next } });
  }
  return changes.length === 0 ? null : changes;
}

/**
 * Puts the devices on the circuit (null: on no circuit), or null when an id is not a device or not a circuit.
 * EZD-604: through `assignChanges`, so the circuit's device order follows the right-click menu too.
 */
export function assignCircuitChanges(
  objects: Objects,
  deviceIds: readonly string[],
  circuitId: string | null,
): Change[] | null {
  if (selectedDevices(objects, deviceIds).length === 0) return null;
  return assignChanges(objects, deviceIds, circuitId);
}

/** Sets the devices' own GFCI/AFCI (null: none). */
export function protectionChanges(
  objects: Objects,
  deviceIds: readonly string[],
  protection: ToolbarProtection,
): Change[] | null {
  return setAttributes(objects, deviceIds, { protection });
}

/** Removes the devices. */
export function deleteDeviceChanges(
  objects: Objects,
  deviceIds: readonly string[],
): Change[] | null {
  const ids = selectedDevices(objects, deviceIds);
  return ids.length === 0 ? null : ids.map((id) => ({ id, value: null }));
}

/**
 * The device menu a right-click or long-press at `at` opens in electrical mode, or null when no device is under it.
 * The device is selected first unless it is already in the selection (EZD-233).
 */
export function deviceMenuAt(
  objects: Objects,
  selection: {
    pickAt(model: Point): string[];
    getUi(): { ids: readonly string[] };
    select(ids: readonly string[]): void;
  },
  model: Point,
  client: Point,
): { at: Point; ids: readonly string[] } | null {
  const hit = selection.pickAt(model)[0];
  if (hit === undefined || selectedDevices(objects, [hit]).length === 0) return null;
  if (!selection.getUi().ids.some((id) => sameId(id, hit))) selection.select([hit]);
  return { at: client, ids: selection.getUi().ids };
}

/** EZD-3049: a wall-hosted placement's one change, and the notice when a rule changed what was clicked. */
export type WallPlacement = {
  change: Change;
  message: { key: MessageKey; params: MessageParams } | null;
};

/**
 * EZD-3049: the device placed on wall `wallId`'s `side` face at `offset` (inches from the wall's start), the one
 * placement 3D's place on a face (lazy/scene-3d/place-on-face.ts) and the Elevation's Electrical tool share. The height and kind are the
 * over-counter rule's (receptaclePlacement: a duplex or GFCI receptacle over a counter goes to the counter top plus the
 * project's height as a GFCI, with the notice), else the kind's default mounting height; a kind with no default takes
 * `clickHeight` to 1", or is not placed without one. Null when the wall is not in the model or the kind may not sit
 * on a wall.
 */
export function placeAtOffset(input: {
  objects: Objects;
  wallId: string;
  side: 'left' | 'right';
  offset: number;
  clickHeight?: number;
  kind: DeviceKind;
  mounting: Readonly<Record<string, unknown>> | null | undefined;
  newId: () => string;
  status: ObjectStatus;
}): WallPlacement | null {
  const { objects, kind, offset } = input;
  if (!deviceHostAllowed(kind, 'wall') || !Number.isFinite(offset)) return null;
  let wallId: string | null = null;
  for (const [k, v] of objects) if (v.type === 'wall' && sameId(k, input.wallId)) wallId = k;
  const wallValue = wallId === null ? undefined : objects.get(wallId);
  if (wallId === null || wallValue === undefined) return null;
  const level = wallValue.data.level;
  if (typeof level !== 'string') return null;
  const placed = receptaclePlacement({
    objects: counterObjects(objects, level),
    defaults: input.mounting,
    host: { kind: 'wall', wallId, side: input.side },
    offset,
    kind,
  });
  const height =
    placed.height ??
    (input.clickHeight === undefined
      ? null
      : Math.max(1, Math.round(input.clickHeight)));
  if (height === null) return null;
  const id = input.newId();
  const data = {
    geometry: { host: { kind: 'wall', wallId, side: input.side, offset, height } },
    status: input.status,
    level,
    attributes: { kind: placed.kind },
  };
  const ok = parseStoredObject({ id, type: 'device', schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!ok.ok) return null;
  return {
    change: { id, value: { type: 'device', schemaVersion: CURRENT_SCHEMA_VERSION, data } },
    message:
      placed.message === null
        ? null
        : {
            key: 'office.ceiling.device.over_counter',
            params: { height: formatInches(placed.message.height) },
          },
  };
}
