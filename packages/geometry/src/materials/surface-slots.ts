// EZD-3121 (2.5D build spec "Selections and materials > Surfaces that take a selection"; audit "Slots for cabinet doors,
// boxes and end panels, hardware, trim, soffit and tray faces ... Add slots"; AC-EZD-3121-2, -3;
// vault/build/assumptions/EZD-3121.md): every visible surface that takes a selection, listed once, for 3D, renders,
// takeoff and approval. Pure.
//
//   - Room: floor, ceiling, trim base, casing and crown. An empty floor or ceiling slot reads the old
//     floorFinishItemId or ceilingFinishItemId.
//   - Soffit and tray faces: from each room's ceiling record (ceiling/record.ts), one face slot per soffit and per tray.
//   - Cabinet box: box, fronts (doors and drawer fronts), end panels and hardware. An empty box slot reads the box's
//     catalogItemId.
//   - Counter: one per counter run (code-check/hosted-facts.ts, the one definition of a counter run), held on the
//     cabinet run of the counter run's first box; `partId` is that box, so two counter runs over one cabinet run are
//     told apart. One per countertop piece too, whose empty slot reads materialItemId.
//   - Fixture and appliance body; light body (the light device kinds). An empty body slot reads the catalogItemId.
//
// Demo objects are left out (spec "demo hidden by default"); a counter run is left out when all its boxes are demo.
// A slot with no selection and no old finish is the standard neutral material.
import { hostedFacts } from '../code-check/hosted-facts';
import { roomCeilingRecord } from '../ceiling/record';
import {
  CABINET_BOX_SLOT_KEYS,
  ROOM_SLOT_KEYS,
  isLightDeviceKind,
  slotSelection,
  type MaterialSlotKey,
  type MaterialSlotValue,
  type ModelDocument,
  type ModelObject,
  type ObjectType,
} from '../schema';

export type SurfaceSlotSource = 'selection' | 'catalog' | 'neutral';

export type SurfaceSlot = {
  /** The object that stores the slot. */
  objectId: string;
  objectType: ObjectType;
  slot: MaterialSlotKey;
  /** A counter run's first box, so each counter run is listed once; null on every other surface. */
  partId: string | null;
  /** The selection in the slot, or null when the slot is empty. */
  selectionId: string | null;
  /** The old catalog finish, read only where the slot is empty; null when there is none or the slot is set. */
  catalogItemId: string | null;
  /** Where the surface's material comes from: its selection, the old catalog finish, or the standard neutral. */
  source: SurfaceSlotSource;
};

type Materials = Readonly<Record<string, MaterialSlotValue | undefined>> | undefined;
type Of<T extends ObjectType> = Extract<ModelObject, { type: T }>;
const lower = (id: string) => id.toLowerCase();

function entry(
  object: { id: string; type: ObjectType },
  materials: Materials,
  slot: MaterialSlotKey,
  oldItemId: string | null | undefined,
  partId: string | null = null,
): SurfaceSlot {
  const selectionId = slotSelection(materials, slot);
  const catalogItemId = selectionId === null ? (oldItemId ?? null) : null;
  return {
    objectId: object.id,
    objectType: object.type,
    slot,
    partId,
    selectionId,
    catalogItemId,
    source: selectionId !== null ? 'selection' : catalogItemId !== null ? 'catalog' : 'neutral',
  };
}

/** Every visible surface of the model that takes a selection, once each, in the model's object order. */
export function surfaceSlots(model: ModelDocument): SurfaceSlot[] {
  const objects = model.objects;
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  const out: SurfaceSlot[] = [];
  const seenFaces = new Set<string>();

  // The cabinet run whose rows hold a box, for a counter run on a wall face.
  const runOfBox = new Map<string, Of<'cabinet_run'>>();
  for (const o of objects)
    if (o.type === 'cabinet_run')
      for (const id of [...o.data.attributes.base, ...o.data.attributes.upper]) runOfBox.set(lower(id), o);
  const countersByRun = new Map<string, SurfaceSlot[]>();
  for (const r of hostedFacts(model).counterRuns) {
    const members = r.memberIds.map((id) => byId.get(lower(id)));
    if (members.every((m) => m === undefined || ('status' in m.data && m.data.status === 'demo'))) continue;
    const first = r.memberIds[0];
    if (first === undefined) continue;
    // On a wall face: the cabinet run listing the first of the counter run's boxes that any run lists.
    const run =
      r.host.kind === 'run'
        ? byId.get(lower(r.host.runId))
        : r.memberIds.map((id) => runOfBox.get(lower(id))).find((x) => x !== undefined);
    if (run === undefined || run.type !== 'cabinet_run') continue;
    const list = countersByRun.get(lower(run.id)) ?? [];
    list.push(entry(run, run.data.attributes.materials, 'counter', null, first));
    countersByRun.set(lower(run.id), list);
  }

  for (const o of objects) {
    if ('status' in o.data && o.data.status === 'demo') continue;
    switch (o.type) {
      case 'room': {
        const a = o.data.attributes;
        const old: Partial<Record<MaterialSlotKey, string | null | undefined>> = {
          floor: a.floorFinishItemId,
          ceiling: a.ceilingFinishItemId,
        };
        for (const key of ROOM_SLOT_KEYS) out.push(entry(o, a.materials, key, old[key]));
        const record = roomCeilingRecord(o, objects);
        for (const s of record.soffits) {
          const soffit = byId.get(lower(s.soffitId));
          if (soffit?.type !== 'soffit' || soffit.data.status === 'demo' || seenFaces.has(lower(soffit.id))) continue;
          seenFaces.add(lower(soffit.id));
          out.push(entry(soffit, soffit.data.attributes.materials, 'soffit_face', null));
        }
        const tray = record.tray === null ? undefined : byId.get(lower(record.tray.shapeId));
        if (tray?.type === 'ceiling_shape' && tray.data.status !== 'demo' && !seenFaces.has(lower(tray.id))) {
          seenFaces.add(lower(tray.id));
          out.push(entry(tray, tray.data.attributes.materials, 'tray_face', null));
        }
        break;
      }
      case 'cabinet_box':
        for (const key of CABINET_BOX_SLOT_KEYS)
          out.push(
            entry(o, o.data.attributes.materials, key, key === 'box' ? o.data.attributes.catalogItemId : null),
          );
        break;
      case 'cabinet_run':
        out.push(...(countersByRun.get(lower(o.id)) ?? []));
        break;
      case 'countertop_piece':
        out.push(entry(o, o.data.attributes.materials, 'counter', o.data.attributes.materialItemId));
        break;
      case 'fixture':
        out.push(entry(o, o.data.attributes.materials, 'body', o.data.attributes.catalogItemId));
        break;
      case 'device':
        if (isLightDeviceKind(o.data.attributes.kind))
          out.push(entry(o, o.data.attributes.materials, 'body', o.data.attributes.catalogItemId));
        break;
      default:
        break;
    }
  }
  return out;
}
