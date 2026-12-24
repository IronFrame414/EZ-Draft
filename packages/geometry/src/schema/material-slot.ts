// EZD-3121 (2.5D build spec "Selections and materials > Surfaces that take a selection": "Floor of each room", "Ceiling
// of each room, including soffit and tray faces", "Cabinet boxes, doors and drawer fronts, end panels", "Counters",
// "Fixtures, appliances, hardware, lights", "Trim: base, casing, crown"; audit "Slots for cabinet doors, boxes and end
// panels, hardware, trim, soffit and tray faces ... Add slots"; AC-EZD-3121-1; vault/build/assumptions/EZD-3121.md):
// one shared material slot. An object may carry an optional `attributes.materials` map from its type's fixed slot keys
// to { selectionId } or absent. The map is strict, so a key of another type or an unknown key is refused. Optional
// everywhere, so every stored object stays valid and the schema version stays. Wall faces get their slots as zones in
// EZD-3122 and the backsplash in EZD-3123.
import * as z from 'zod/mini';

// EZD-3129 (2.5D build spec "Selection types", row Stone or slab: "Image at true size; the user can place where it
// falls"; AC-EZD-3129-3; vault/build/assumptions/EZD-3129.md): a slot may also carry a placement, the offset in inches
// of the slab image's corner from the surface's own origin (x along the surface, y up it). Optional, so every stored
// slot stays valid; any finite number, negative included, so a slab larger than the surface can show its middle. It is
// read only while the slot's selection is a stone or slab (materials/slab-placement.ts).
export const slotPlacementSchema = z.strictObject({
  x: z.number().check(z.refine(Number.isFinite)),
  y: z.number().check(z.refine(Number.isFinite)),
});
export type SlotPlacement = z.infer<typeof slotPlacementSchema>;

export const materialSlotValueSchema = z.strictObject({
  selectionId: z.uuid(),
  placement: z.optional(slotPlacementSchema),
});
export type MaterialSlotValue = z.infer<typeof materialSlotValueSchema>;

// The slot keys of each object type that takes a selection.
export const ROOM_SLOT_KEYS = ['floor', 'ceiling', 'trim_base', 'trim_casing', 'trim_crown'] as const;
export const SOFFIT_SLOT_KEYS = ['soffit_face'] as const;
export const TRAY_SLOT_KEYS = ['tray_face'] as const;
export const CABINET_BOX_SLOT_KEYS = ['box', 'fronts', 'end_panels', 'hardware'] as const;
export const COUNTER_SLOT_KEYS = ['counter'] as const;
export const FIXTURE_SLOT_KEYS = ['body'] as const;
export const LIGHT_SLOT_KEYS = ['body'] as const;

export type RoomSlotKey = (typeof ROOM_SLOT_KEYS)[number];
export type CabinetBoxSlotKey = (typeof CABINET_BOX_SLOT_KEYS)[number];
export type MaterialSlotKey =
  | RoomSlotKey
  | (typeof SOFFIT_SLOT_KEYS)[number]
  | (typeof TRAY_SLOT_KEYS)[number]
  | CabinetBoxSlotKey
  | (typeof COUNTER_SLOT_KEYS)[number]
  | (typeof FIXTURE_SLOT_KEYS)[number];

export type MaterialsMap<K extends string> = { [P in K]?: MaterialSlotValue };

/** The optional, strict materials map holding exactly `keys`, each optional. */
export function materialsMapSchema<const K extends readonly [string, ...string[]]>(keys: K) {
  const shape = Object.fromEntries(keys.map((k) => [k, z.optional(materialSlotValueSchema)])) as {
    [P in K[number]]: z.ZodMiniOptional<typeof materialSlotValueSchema>;
  };
  return z.optional(z.strictObject(shape));
}

export const roomMaterialsSchema = materialsMapSchema(ROOM_SLOT_KEYS);
export const soffitMaterialsSchema = materialsMapSchema(SOFFIT_SLOT_KEYS);
export const trayMaterialsSchema = materialsMapSchema(TRAY_SLOT_KEYS);
export const cabinetBoxMaterialsSchema = materialsMapSchema(CABINET_BOX_SLOT_KEYS);
export const counterMaterialsSchema = materialsMapSchema(COUNTER_SLOT_KEYS);
export const fixtureMaterialsSchema = materialsMapSchema(FIXTURE_SLOT_KEYS);
export const lightMaterialsSchema = materialsMapSchema(LIGHT_SLOT_KEYS);

// The device kinds that are lights and so take a body slot (existing-details.ts DEVICE_KINDS; spec "lights").
export const LIGHT_DEVICE_KINDS = ['recessed_light', 'pendant', 'wall_sconce', 'ceiling_fan'] as const;
export const isLightDeviceKind = (kind: string): boolean =>
  (LIGHT_DEVICE_KINDS as readonly string[]).includes(kind);

/** The selection in one slot of a materials map, or null when the slot is empty. */
export function slotSelection(
  materials: Readonly<Record<string, MaterialSlotValue | undefined>> | undefined,
  key: string,
): string | null {
  return materials?.[key]?.selectionId ?? null;
}

/** EZD-3129: the placement stored in one slot, or null when the slot is empty or has none. */
export function slotPlacementValue(
  materials: Readonly<Record<string, MaterialSlotValue | undefined>> | undefined,
  key: string,
): SlotPlacement | null {
  const p = materials?.[key]?.placement;
  return p === undefined ? null : { x: p.x, y: p.y };
}

/**
 * The object's data with one slot set to `selectionId`, or cleared when it is null. Clearing the last slot removes the
 * map, so an object with no selection stores what it stored before this ticket. Pure: the input is not changed.
 * EZD-3129: choosing another selection keeps the slot's placement (it is ignored while the selection is not a slab);
 * Clear removes it with the slot.
 */
export function withMaterialSlot<D extends { attributes: object }>(
  data: D,
  key: string,
  selectionId: string | null,
): D {
  const attrs = data.attributes as { materials?: Record<string, MaterialSlotValue> };
  const next: Record<string, MaterialSlotValue> = { ...(attrs.materials ?? {}) };
  if (selectionId === null) delete next[key];
  else next[key] = { ...next[key], selectionId };
  const attributes: Record<string, unknown> = { ...attrs };
  if (Object.keys(next).length === 0) delete attributes.materials;
  else attributes.materials = next;
  return { ...data, attributes } as D;
}

/**
 * EZD-3129: the object's data with the placement of one filled slot set, or removed when it is null; the data
 * unchanged when the slot is empty (a placement needs a selection). Pure.
 */
export function withSlotPlacement<D extends { attributes: object }>(
  data: D,
  key: string,
  placement: SlotPlacement | null,
): D {
  const attrs = data.attributes as { materials?: Record<string, MaterialSlotValue> };
  const value = attrs.materials?.[key];
  if (value === undefined) return data;
  const nextValue: MaterialSlotValue = { selectionId: value.selectionId };
  if (placement !== null) nextValue.placement = { x: placement.x, y: placement.y };
  return { ...data, attributes: { ...attrs, materials: { ...attrs.materials, [key]: nextValue } } } as D;
}
