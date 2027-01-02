// EZD-3052 (2.5D build spec "Input and editing > Tools by view", Elevation "Cabinet"; "Placement behavior" Cabinet:
// "pick from the catalog, then click near a wall to add it to that wall's run"; AC-EZD-3052-1 to -4;
// vault/build/assumptions/EZD-3052.md): the Elevation screen's Cabinet tool, without React.
// - The list is the Plan Cabinet tool's (EZD-3057): the company's standard configurations (EZD-3031) from
//   GET /api/catalog?view=cabinets, each made into its box with cabinetFromCatalog.
// - A click at elevation x on a wall face: x turned back into the wall's offset (faceOffsetAt, un-mirrored as in
//   EZD-3049), then EZD-3020's placeCabinetOnWall decides the place, and the box is the one the Plan's Cabinet tool adds
//   (cabinet-tool.ts; that file is in the editor's first load, so the few lines are repeated here, not shared). The click's y is not read: the height rules (EZD-3017 heights.ts) stand a base box on the floor at the
//   wall's base height, hang a wall box from the wall's wall-cabinet top and stand a tall box on the floor.
// - One applyEdit, so one undo step; the new box is selected and its layer turned on if it was off, as the Elevation's
//   other placing tools do. A refusal shows EZD-3020's message and adds nothing.
// - The preview is the same computation without the write: where the box will be drawn, or that it is refused.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  wallCabinetHeights,
  type ModelObject,
  type ObjectStatus,
  type StoredObject,
} from '@ezdraft/geometry';
import {
  CABINET_PLACEMENT_MESSAGE_KEYS,
  cabinetFromCatalog,
  hostedCabinetHeights,
  placeCabinetOnWall,
  type CabinetCatalogItem,
  type CabinetRunMember,
} from '@ezdraft/geometry/cabinets';
import { modelLayerOf, type ModelLayer } from '@ezdraft/geometry/drawing';
import { faceOffsetAt, type ElevationFace } from '@ezdraft/geometry/elevations';
import { spaceApplianceChanges, spaceAppliancesOf } from '../../editor/cabinets/appliance-space';
import type { CabinetChoice } from '../../editor/cabinets/cabinet-tool';
import type { ToolBase } from '../../editor/electrical/DeviceTools';
import type { ModelLayerState } from '../../editor/layers/model-layer-state';
import type { Change, Objects } from '../../editor/model/patches';
import type { MessageKey } from '../../server/messages/catalog';

/** The message a click with no cabinet chosen shows (the Plan Cabinet tool's). */
export const ELEVATION_CABINET_PICK_FIRST: MessageKey = 'office.cabinet_tool.pick_first';

type Row = CabinetCatalogItem & { id: string; name: string; appliances?: unknown };

// EZD-2241: an appliance space keeps the appliances the read links to it, as the Plan's picker does.
/** Each catalog row as the box it places; a row that makes no box (not a standard configuration) is left out. */
export function elevationCabinetChoices(rows: readonly Row[]): CabinetChoice[] {
  return rows.flatMap((r) => {
    const attributes = cabinetFromCatalog(r);
    if (attributes === null) return [];
    const appliances = spaceAppliancesOf(r.appliances);
    return [{ id: r.id, code: attributes.code, name: r.name, attributes, ...(appliances === undefined ? {} : { appliances }) }];
  });
}

/** The standard configurations the Cabinet tool's card lists, read as the Plan's picker reads them. */
export async function loadElevationCabinets(): Promise<CabinetChoice[]> {
  const res = await fetch('/api/catalog?view=cabinets', { cache: 'no-store', credentials: 'same-origin' });
  if (!res.ok) throw new Error(`catalog_${res.status}`);
  const body = (await res.json()) as { cabinets?: Row[] };
  return elevationCabinetChoices(body.cabinets ?? []);
}

export function modelOf(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

/** Where a placed box is drawn on the face: elevation x from x0 to x1, inches up from bottom to top. */
export type CabinetPreview = {
  readonly x0: number;
  readonly x1: number;
  readonly bottom: number;
  readonly top: number;
};

type FacePart = Pick<ElevationFace, 'wallId' | 'side' | 'frame' | 'insideLength'>;

export type ElevationCabinetPlace =
  | {
      kind: 'placed';
      object: ModelObject;
      change: Change;
      preview: CabinetPreview;
    }
  | { kind: 'refused'; message: MessageKey };

/**
 * What a click at elevation x on `face` with `choice` adds: the hosted box (its change, and where it is drawn), a
 * refusal with EZD-3020's message, or null when x is off the face's inside length or the wall is not in the model.
 */
export function cabinetPlaceAt(
  model: readonly ModelObject[],
  face: FacePart,
  x: number,
  choice: CabinetChoice,
  status: ObjectStatus,
  newId: () => string,
): ElevationCabinetPlace | null {
  const clickOffset = faceOffsetAt(face, x);
  if (clickOffset === null) return null;
  const wall = model.find((o) => o.type === 'wall' && o.id.toLowerCase() === face.wallId.toLowerCase());
  if (wall === undefined || wall.type !== 'wall') return null;
  const group = choice.attributes.group ?? 'base';
  const placed = placeCabinetOnWall({
    objects: model,
    wallId: face.wallId,
    side: face.side,
    group,
    width: choice.attributes.width,
    boxHeight: choice.attributes.height,
    clickOffset,
  });
  if (!placed.ok) return { kind: 'refused', message: CABINET_PLACEMENT_MESSAGE_KEYS[placed.reason] as MessageKey };
  // The same box the Plan's Cabinet tool adds (cabinet-tool.ts cabinetToolClick): hosted on the face, no stored height.
  const change: Change = {
    id: newId(),
    value: {
      type: 'cabinet_box',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { host: { kind: 'wall', wallId: face.wallId, side: face.side }, offset: placed.offset },
        status,
        level: wall.data.level,
        attributes: { ...choice.attributes, group },
      },
    },
  };
  const r = { change, offset: placed.offset };
  const object = {
    id: r.change.id,
    type: 'cabinet_box',
    data: r.change.value!.data,
  } as unknown as CabinetRunMember;
  const span = hostedCabinetHeights(object, group === 'wall' ? 'upper' : 'base', [...model, object]) ?? {
    // Not reached for a box hosted on a wall in the model; the wall's own heights as a fallback.
    bottom: group === 'wall' ? wallCabinetHeights(wall).wallTop - choice.attributes.height : 0,
    top: group === 'wall' ? wallCabinetHeights(wall).wallTop : choice.attributes.height,
  };
  const a = face.frame.offset + face.frame.along * r.offset;
  const b = face.frame.offset + face.frame.along * (r.offset + choice.attributes.width);
  return {
    kind: 'placed',
    object,
    change: r.change,
    preview: { x0: Math.min(a, b) + 0, x1: Math.max(a, b) + 0, bottom: span.bottom, top: span.top },
  };
}

/** The layer a placed box draws on (drawing/model-layers.ts, by its box type), turned on when it was off. */
function layerOfBox(object: ModelObject, model: readonly ModelObject[]): ModelLayer | null {
  const stored = (o: ModelObject): StoredObject => ({ id: o.id, type: o.type, schema_version: 0, data: o.data });
  return modelLayerOf(stored(object), [...model, object].map(stored));
}

export type ElevationCabinetDeps = {
  readonly base: Pick<ToolBase, 'store' | 'newId' | 'newStatus' | 'select' | 'onMessage'> | null;
  readonly layers?: Pick<ModelLayerState, 'get' | 'set'> | null;
  // EZD-2241: the project's Defaults, the mounting heights of the devices an appliance space creates.
  readonly mounting?: Readonly<Record<string, unknown>> | null;
};

/**
 * A click at elevation x on `face` with the Cabinet tool on: the chosen box hosted on the face's wall and side where
 * EZD-3020 puts it, as one change. Returns the new box's id; null when nothing was placed (no tool base yet, no cabinet
 * chosen, which says so, x off the face, or a refusal, which shows its message).
 */
export function placeCabinetInElevation(
  face: FacePart,
  x: number,
  choice: CabinetChoice | undefined,
  deps: ElevationCabinetDeps,
): string | null {
  const base = deps.base;
  if (base === null) return null;
  if (faceOffsetAt(face, x) === null) return null;
  if (choice === undefined) {
    base.onMessage(ELEVATION_CABINET_PICK_FIRST);
    return null;
  }
  const model = modelOf(base.store.getState().objects);
  const status = base.newStatus();
  const r = cabinetPlaceAt(model, face, x, choice, status, base.newId);
  if (r === null) return null;
  if (r.kind === 'refused') {
    base.onMessage(r.message);
    return null;
  }
  // EZD-2241 (AC-EZD-2241-1): an appliance space adds the items its appliance creates, in the same edit.
  const created = spaceApplianceChanges({
    box: r.change,
    appliances: choice.appliances,
    model,
    defaults: deps.mounting ?? null,
    newId: base.newId,
    status,
  });
  base.store.applyEdit([r.change, ...created]);
  const layer = layerOfBox(r.object, model);
  if (layer !== null && deps.layers && !deps.layers.get(layer).visible)
    deps.layers.set(layer, { visible: true });
  base.select([r.change.id]);
  return r.change.id;
}

/** The preview at elevation x: where the box would be drawn, 'refused', or null (off the face, nothing chosen). */
export function cabinetPreviewAt(
  model: readonly ModelObject[],
  face: FacePart,
  x: number,
  choice: CabinetChoice | undefined,
): CabinetPreview | 'refused' | null {
  if (choice === undefined) return null;
  const r = cabinetPlaceAt(model, face, x, choice, 'new', () => PREVIEW_ID);
  if (r === null) return null;
  return r.kind === 'refused' ? 'refused' : r.preview;
}

const PREVIEW_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
