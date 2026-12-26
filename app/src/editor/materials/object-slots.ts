// EZD-3125 (2.5D build spec "Selections and materials": "Every visible surface in the model has a material slot, and a
// client selection fills it"; AC-EZD-3125-1, -2; vault/build/assumptions/EZD-3125.md): the material slots of one
// selected object, as the inspector's Material section lists them, and the change that fills or clears one. Pure.
//
//   - Room: floor, ceiling, base trim, casing, crown (EZD-3121 ROOM_SLOT_KEYS).
//   - Cabinet box: box, fronts, end panels, hardware. Countertop piece: counter. Fixture and light device: body.
//   - Soffit: its face. Tray ceiling shape: its face (a coffer or crown shape takes none).
//   - Wall: each band (EZD-3122) and each area zone (EZD-3123) of its left face, then its right face. A face with no
//     zones has no slot here: it wears the side's old finish, which the 3D Apply finish control sets (EZD-1007).
//
// The object slots of EZD-3121 hold `{ selectionId }` under `attributes.materials`; a wall zone holds `selectionId`
// itself. A demo object lists none (spec "demo hidden by default", as surfaceSlots).
// EZD-3129: an object slot also reports its stored placement (the slab image's offset, schema/material-slot.ts), and
// placementChange sets it, one undo step. A wall zone holds its selection id alone and takes no placement.
import {
  CABINET_BOX_SLOT_KEYS,
  COUNTER_SLOT_KEYS,
  FIXTURE_SLOT_KEYS,
  LIGHT_SLOT_KEYS,
  ROOM_SLOT_KEYS,
  SOFFIT_SLOT_KEYS,
  TRAY_SLOT_KEYS,
  isLightDeviceKind,
  slotPlacementValue,
  slotSelection,
  withMaterialSlot,
  withSlotPlacement,
  type MaterialSlotValue,
  type SlotPlacement,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';

export type WallFace = 'left' | 'right';

/** What a slot is, for its label: a fixed slot key of the object, or a zone of a wall face. */
export type SlotPlace =
  | { kind: 'slot'; slot: string }
  | { kind: 'band'; face: WallFace; n: number }
  | { kind: 'backsplash'; face: WallFace }
  | { kind: 'area'; face: WallFace; n: number };

export type ObjectSlot = {
  /** Unique within the object: the slot key, or `faces.<face>.<band id>` / `faceAreas.<face>.<area id>`. */
  key: string;
  place: SlotPlace;
  /** The stored selection, or null when the slot is empty. */
  selectionId: string | null;
  /** EZD-3129: the stored placement of an object slot, or null (none stored, or a wall zone, which takes none). */
  placement: SlotPlacement | null;
};

type Attrs = Record<string, unknown>;
type Materials = Readonly<Record<string, MaterialSlotValue | undefined>> | undefined;
type Zone = { id: string; selectionId: string | null; kind?: string };

function find(objects: Objects, id: string) {
  const key = idKey(id);
  for (const [k, v] of objects) if (idKey(k) === key) return { id: k, value: v };
  return null;
}

const attrsOf = (data: Record<string, unknown>): Attrs =>
  typeof data.attributes === 'object' && data.attributes !== null ? (data.attributes as Attrs) : {};

/** The fixed slot keys an object of this type and these attributes takes; [] when it takes none. */
export function slotKeysOf(type: string, attrs: Attrs): readonly string[] {
  switch (type) {
    case 'room':
      return ROOM_SLOT_KEYS;
    case 'cabinet_box':
      return CABINET_BOX_SLOT_KEYS;
    case 'countertop_piece':
      return COUNTER_SLOT_KEYS;
    case 'fixture':
      return FIXTURE_SLOT_KEYS;
    case 'device':
      return typeof attrs.kind === 'string' && isLightDeviceKind(attrs.kind) ? LIGHT_SLOT_KEYS : [];
    case 'soffit':
      return SOFFIT_SLOT_KEYS;
    case 'ceiling_shape':
      return attrs.kind === 'tray' ? TRAY_SLOT_KEYS : [];
    default:
      return [];
  }
}

function faceLists(attrs: Attrs, field: 'faces' | 'faceAreas'): Record<WallFace, Zone[]> {
  const f = attrs[field] as Partial<Record<WallFace, Zone[]>> | undefined;
  return { left: f?.left ?? [], right: f?.right ?? [] };
}

function wallSlots(attrs: Attrs): ObjectSlot[] {
  const out: ObjectSlot[] = [];
  const bands = faceLists(attrs, 'faces');
  const areas = faceLists(attrs, 'faceAreas');
  for (const face of ['left', 'right'] as const) {
    bands[face].forEach((b, i) =>
      out.push({ key: `faces.${face}.${b.id}`, place: { kind: 'band', face, n: i + 1 }, selectionId: b.selectionId, placement: null }),
    );
    let n = 0;
    for (const a of areas[face]) {
      const place: SlotPlace = a.kind === 'backsplash' ? { kind: 'backsplash', face } : { kind: 'area', face, n: ++n };
      out.push({ key: `faceAreas.${face}.${a.id}`, place, selectionId: a.selectionId, placement: null });
    }
  }
  return out;
}

/** The slots of the object `id`, in the order the Material section lists them; [] when it is gone or takes none. */
export function objectSlots(objects: Objects, id: string): ObjectSlot[] {
  const found = find(objects, id);
  if (found === null) return [];
  const { type, data } = found.value;
  if (data.status === 'demo') return [];
  const attrs = attrsOf(data);
  if (type === 'wall') return wallSlots(attrs);
  const materials = attrs.materials as Materials;
  return slotKeysOf(type, attrs).map((slot) => ({
    key: slot,
    place: { kind: 'slot', slot },
    selectionId: slotSelection(materials, slot),
    placement: slotPlacementValue(materials, slot),
  }));
}

function withZone(attrs: Attrs, key: string, selectionId: string | null): Attrs | null {
  const [field, face, zoneId] = key.split('.') as ['faces' | 'faceAreas', WallFace, string];
  const lists = faceLists(attrs, field);
  const list = lists[face];
  if (!list.some((z) => z.id === zoneId)) return null;
  return {
    ...attrs,
    [field]: { ...lists, [face]: list.map((z) => (z.id === zoneId ? { ...z, selectionId } : z)) },
  };
}

/**
 * The change that puts `selectionId` in the slot `key` of the object `id`, or empties it when null; null when the
 * object or slot is gone or nothing changes. Applied alone it is one undo step.
 */
export function slotChange(objects: Objects, id: string, key: string, selectionId: string | null): Change | null {
  const found = find(objects, id);
  if (found === null) return null;
  const slot = objectSlots(objects, id).find((s) => s.key === key);
  if (slot === undefined || slot.selectionId === selectionId) return null;
  const data = found.value.data;
  if (found.value.type === 'wall') {
    const attributes = withZone(attrsOf(data), key, selectionId);
    if (attributes === null) return null;
    return { id: found.id, value: { ...found.value, data: { ...data, attributes } } };
  }
  const next = withMaterialSlot(data as { attributes: object }, key, selectionId);
  return { id: found.id, value: { ...found.value, data: next as Record<string, unknown> } };
}

/**
 * EZD-3129: the change that sets the placement of the filled object slot `key` (a materials map slot, not a wall zone)
 * to `placement`; null when the object or slot is gone, the slot is empty or a wall zone, or nothing changes. An
 * unset slot reads as 0, 0, so setting 0, 0 there changes nothing. Applied alone it is one undo step.
 */
export function placementChange(
  objects: Objects,
  id: string,
  key: string,
  placement: SlotPlacement,
): Change | null {
  const found = find(objects, id);
  if (found === null || found.value.type === 'wall') return null;
  if (!Number.isFinite(placement.x) || !Number.isFinite(placement.y)) return null;
  const slot = objectSlots(objects, id).find((s) => s.key === key);
  if (slot === undefined || slot.place.kind !== 'slot' || slot.selectionId === null) return null;
  const was = slot.placement ?? { x: 0, y: 0 };
  if (was.x === placement.x && was.y === placement.y) return null;
  const data = found.value.data;
  const next = withSlotPlacement(data as { attributes: object }, key, placement);
  return { id: found.id, value: { ...found.value, data: next as Record<string, unknown> } };
}

/** EZD-3135b: one client approval of a slot (GET /api/projects/[id]/surface-approvals), naming the selection approved. */
export type SlotApproval = { objectId: string; slotKey: string; selectionId: string; approvedAt: string };

/**
 * EZD-3135b (AC-EZD-3135b-2): when the slot was approved, the approval time, but only while the slot still holds the
 * selection the client approved; a slot whose selection changed, or was cleared, since reads as not approved (null).
 */
export function slotApprovedAt(
  approvals: readonly SlotApproval[],
  objectId: string,
  slot: Pick<ObjectSlot, 'key' | 'selectionId'>,
): string | null {
  if (slot.selectionId === null) return null;
  const id = objectId.toLowerCase();
  const a = approvals.find((x) => x.objectId.toLowerCase() === id && x.slotKey === slot.key);
  return a !== undefined && a.selectionId.toLowerCase() === slot.selectionId.toLowerCase() ? a.approvedAt : null;
}
