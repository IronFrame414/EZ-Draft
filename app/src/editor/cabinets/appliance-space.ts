// EZD-2241 (spec readiness audit 2027-01-02 R2; 2.5D build spec "Model data > Catalog item" "Items it creates on other
// sheets (a dishwasher adds a dedicated circuit and a supply and drain)", behavior test 8; audit table "items each
// appliance creates when placed"; AC-EZD-2241-1 to -3; vault/build/assumptions/EZD-2241.md): an appliance space (DW24,
// RNG30, REF36) placed with the Cabinet tool, in Plan or in Elevation, creates the items its appliance's catalog entry
// lists, through the same createdItems the catalog drawer's drop uses (catalog-place.ts, EZD-3034). Pure.
//   - The appliance is the one the catalog read (GET /api/catalog?view=cabinets) lists for the space, the one that
//     creates no gas point first: RNG30 is electric by default; the gas range is the inspector's choice.
//   - createdItems reads a fixture, so the box stands in as one: its id, level, width and depth, centred on its plan
//     footprint with its back toward the wall it is hosted on (catalog-place.ts boxSnap's axis). Every created item
//     carries sourceCabinetId, the box's id, so deleting the box deletes them (edit-changes.ts createdItemIds).
//   - A moved box moves its created devices and points by as much as its footprint's centre moved (createdItemsFollow,
//     with the box standing in as a fixture before and after). Circuits stay.
//   - Nothing is made on opening: only a placement or the inspector's choice writes items.
import {
  CURRENT_SCHEMA_VERSION,
  cabinetPlanFootprint,
  parseStoredObject,
  type FixtureKind,
  type ModelObject,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import {
  CREATED_ITEM_KINDS,
  createdItemIds,
  createdItems,
  createdItemsFollow,
  sourceCabinetIdOf,
  type CreatedItemKind,
  type CreatedItemsElectrical,
} from '@ezdraft/geometry/appliance-items';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';

/** An appliance a standard appliance space places (the catalog read's `appliances` entry). */
export type SpaceAppliance = {
  readonly id: string;
  readonly name: string;
  readonly subcategory: string | null;
  readonly creates: readonly { kind: CreatedItemKind }[];
  readonly electrical: CreatedItemsElectrical | null;
};

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Box = Extract<ModelObject, { type: 'cabinet_box' }>;
type Defaults = Readonly<Record<string, unknown>> | null | undefined;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function electricalOf(v: unknown): CreatedItemsElectrical | null {
  if (typeof v !== 'object' || v === null) return null;
  const { va, volts, dedicated } = v as Record<string, unknown>;
  if (typeof va !== 'number' || !Number.isFinite(va) || va < 0) return null;
  if ((volts !== 120 && volts !== 240) || typeof dedicated !== 'boolean') return null;
  return { va, volts, dedicated };
}

/** The read's `appliances` as the tool uses them; entries outside the shape are left out, none reads as undefined. */
export function spaceAppliancesOf(v: unknown): SpaceAppliance[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: SpaceAppliance[] = [];
  for (const e of v) {
    if (typeof e !== 'object' || e === null) continue;
    const o = e as Record<string, unknown>;
    if (typeof o.id !== 'string' || !UUID.test(o.id) || typeof o.name !== 'string') continue;
    if (!Array.isArray(o.creates)) continue;
    const creates = o.creates.map((c) => (c as { kind?: unknown } | null)?.kind);
    if (
      creates.length === 0 ||
      creates.some((k) => !(CREATED_ITEM_KINDS as readonly unknown[]).includes(k))
    )
      continue;
    out.push({
      id: o.id,
      name: o.name,
      subcategory: typeof o.subcategory === 'string' ? o.subcategory : null,
      creates: creates.map((kind) => ({ kind: kind as CreatedItemKind })),
      electrical: electricalOf(o.electrical),
    });
  }
  return out.length === 0 ? undefined : out;
}

/** Whether the appliance creates a gas point (the gas range). */
export const isGasAppliance = (a: SpaceAppliance): boolean =>
  a.creates.some((c) => c.kind === 'gas');

/** The appliance a space places by default: the first that creates no gas point, else the first. */
export function defaultSpaceAppliance(
  appliances: readonly SpaceAppliance[] | undefined,
): SpaceAppliance | null {
  if (appliances === undefined || appliances.length === 0) return null;
  return appliances.find((a) => !isGasAppliance(a)) ?? appliances[0]!;
}

// The fixture kind the circuit is sized for (created-items.ts createdCircuitSize reads range, cooktop, wall oven and
// water heater): the appliance's subcategory without its fuel (range_electric, range_gas: range).
function kindOf(a: SpaceAppliance): FixtureKind {
  const sub = (a.subcategory ?? '').replace(/_(electric|gas)$/, '');
  return (sub.length > 0 ? sub : 'dishwasher') as FixtureKind;
}

/** The box as the fixture createdItems reads: centred on its footprint, its back to the left of its axis. */
export function boxStandIn(
  box: Box,
  model: readonly ModelObject[],
  kind: FixtureKind = 'dishwasher',
): Fixture | null {
  const f = cabinetPlanFootprint(box, model);
  if (f === null) return null;
  const [a, b, c, d] = f;
  const fx = d.x - a.x;
  const fy = d.y - a.y;
  const L = Math.hypot(fx, fy);
  if (L === 0) return null;
  const front = { x: fx / L, y: fy / L };
  const center: Point = { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
  return {
    id: box.id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 0 - front.y, y: front.x + 0 } },
      status: box.data.status,
      level: box.data.level,
      attributes: {
        kind,
        width: box.data.attributes.width,
        depth: box.data.attributes.depth,
      },
    },
  } as Fixture;
}

export type SpaceItemsInput = {
  /** The box just placed (or the box whose appliance changes). */
  box: Box;
  appliance: SpaceAppliance;
  /** The whole model (every floor: the panel may be on another), without the box. */
  model: readonly ModelObject[];
  defaults?: Defaults;
  newId: () => string;
  status: ObjectStatus;
};

/** The items the appliance creates for the box, each naming the box as its sourceCabinetId. */
export function spaceApplianceItems(input: SpaceItemsInput): ModelObject[] {
  const { box, appliance, model } = input;
  const others = model.filter((o) => idKey(o.id) !== idKey(box.id));
  const standIn = boxStandIn(box, [...others, box], kindOf(appliance));
  if (standIn === null) return [];
  return createdItems({
    appliance: standIn,
    creates: appliance.creates,
    electrical: appliance.electrical,
    objects: others,
    circuitName: appliance.name,
    defaults: input.defaults ?? null,
    newId: input.newId,
    status: input.status,
  });
}

export const objectChange = (o: ModelObject): Change => ({
  id: o.id,
  value: {
    type: o.type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

/** The created items' changes for a placed box, or none when the choice is not an appliance space. */
export function spaceApplianceChanges(
  input: Omit<SpaceItemsInput, 'appliance' | 'box'> & {
    box: Change;
    appliances: readonly SpaceAppliance[] | undefined;
  },
): Change[] {
  const appliance = defaultSpaceAppliance(input.appliances);
  const v = input.box.value;
  if (appliance === null || v === null || v.type !== 'cabinet_box') return [];
  const box = { id: input.box.id, type: 'cabinet_box', data: v.data } as unknown as Box;
  return spaceApplianceItems({ ...input, box, appliance }).map(objectChange);
}

/** Every object of the store that parses, in store order. */
export function parsedModel(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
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

const hasCreated = (objects: Objects, boxId: string): boolean =>
  createdItemIds(objects, [boxId]).length > 0;

/**
 * AC-EZD-2241-3: the created devices and points of the moved boxes among `moved`, each moved as its box's footprint
 * centre moved. `objects` is the store before the move; items that are in `moved` themselves are left as moved.
 */
export function spaceFollowChanges(objects: Objects, moved: readonly ModelObject[]): Change[] {
  const boxes = moved.filter(
    (o): o is Box => o.type === 'cabinet_box' && hasCreated(objects, o.id),
  );
  if (boxes.length === 0) return [];
  const before = parsedModel(objects);
  const swapped = new Map(moved.map((o) => [idKey(o.id), o]));
  const after = before.map((o) => swapped.get(idKey(o.id)) ?? o);
  const was: Fixture[] = [];
  const now: Fixture[] = [];
  for (const b of boxes) {
    const old = before.find(
      (o): o is Box => o.type === 'cabinet_box' && idKey(o.id) === idKey(b.id),
    );
    const from = old === undefined ? null : boxStandIn(old, before);
    const to = boxStandIn(b, after);
    if (from === null || to === null) continue;
    was.push(from);
    now.push(to);
  }
  if (was.length === 0) return [];
  const skip = new Set(moved.map((o) => idKey(o.id)));
  return createdItemsFollow([...before, ...was], now, skip).map(objectChange);
}

/** The appliance among `appliances` the box was placed as: the gas one when a gas point names the box. */
export function currentSpaceAppliance(
  objects: Objects,
  boxId: string,
  appliances: readonly SpaceAppliance[],
): SpaceAppliance | null {
  const ids = createdItemIds(objects, [boxId]);
  if (ids.length === 0) return null;
  const gas = ids.some((id) => {
    const v = objects.get(id);
    return (
      v?.type === 'utility_point' &&
      (v.data.attributes as { kind?: unknown } | undefined)?.kind === 'gas'
    );
  });
  return appliances.find((a) => isGasAppliance(a) === gas) ?? null;
}

/**
 * AC-EZD-2241-1 (RNG30 "gas as a choice in the inspector"): the box's created items replaced by the ones `appliance`
 * creates, as one change set (one undo step). Empty when the box is not in the store.
 */
export function swapSpaceApplianceChanges(
  objects: Objects,
  boxId: string,
  appliance: SpaceAppliance,
  opts: { defaults?: Defaults; newId: () => string; status: ObjectStatus },
): Change[] {
  const model = parsedModel(objects);
  const box = model.find((o): o is Box => o.type === 'cabinet_box' && idKey(o.id) === idKey(boxId));
  if (box === undefined) return [];
  const gone = new Set(createdItemIds(objects, [box.id]).map(idKey));
  const rest = model.filter((o) => !gone.has(idKey(o.id)) && sourceCabinetIdOf(o.data) !== box.id);
  const made = spaceApplianceItems({ ...opts, box, appliance, model: rest });
  return [
    ...[...gone].map((id): Change => ({ id: idOf(objects, id), value: null })),
    ...made.map(objectChange),
  ];
}

// The store's own spelling of an id (the store keys are as written).
function idOf(objects: Objects, key: string): string {
  for (const k of objects.keys()) if (idKey(k) === key) return k;
  return key;
}
