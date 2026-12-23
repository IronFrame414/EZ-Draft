// EZD-3121 (2.5D build spec "Selections and materials > Surfaces that take a selection": "Floor of each room", "Ceiling
// of each room, including soffit and tray faces", "Cabinet boxes, doors and drawer fronts, end panels", "Counters",
// "Fixtures, appliances, hardware, lights", "Trim: base, casing, crown"; audit "Slots for cabinet doors, boxes and end
// panels, hardware, trim, soffit and tray faces ... Add slots"; AC-EZD-3121-1; vault/build/assumptions/EZD-3121.md):
// one shared material slot. An object may carry an optional `attributes.materials` map from its type's fixed slot keys
// to { selectionId } or absent. The map is strict, so a key of another type or an unknown key is refused. Optional
// everywhere, so every stored object stays valid and the schema version stays. Wall faces get their slots as zones in
// EZD-3122 and the backsplash in EZD-3123.
import * as z from 'zod/mini';

export const materialSlotValueSchema = z.strictObject({ selectionId: z.uuid() });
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

/**
 * The object's data with one slot set to `selectionId`, or cleared when it is null. Clearing the last slot removes the
 * map, so an object with no selection stores what it stored before this ticket. Pure: the input is not changed.
 */
export function withMaterialSlot<D extends { attributes: object }>(
  data: D,
  key: string,
  selectionId: string | null,
): D {
  const attrs = data.attributes as { materials?: Record<string, MaterialSlotValue> };
  const next: Record<string, MaterialSlotValue> = { ...(attrs.materials ?? {}) };
  if (selectionId === null) delete next[key];
  else next[key] = { selectionId };
  const attributes: Record<string, unknown> = { ...attrs };
  if (Object.keys(next).length === 0) delete attributes.materials;
  else attributes.materials = next;
  return { ...data, attributes } as D;
}
