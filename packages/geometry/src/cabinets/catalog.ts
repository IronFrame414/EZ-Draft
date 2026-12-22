// EZD-3031 (2.5D model build spec "Decisions" row "Cabinets": "Standard configurations with editable sizes"; "Model
// data > Cabinet": catalogCode, group and counter "From the catalog", width, depth and boxHeight "From the catalog;
// editable"; AC-EZD-3031-2, -3; vault/build/assumptions/EZD-3031.md): a cabinet box's attributes from a catalog item.
// The code is the item's model, the size its width, depth and height, and group and counter come from its
// install_specs (supabase/migrations/20261221153000_standard_cabinet_configurations.sql). The result is a whole
// cabinet_box attributes object; its sizes are plain attributes, so they stay editable after placing.
import type {
  CabinetBoxData,
  CabinetBoxType,
  CabinetFaceLayout,
  CabinetGroup,
  CabinetHingeSide,
} from '../schema';
import { CABINET_CODE_MAX, CABINET_GROUPS } from '../schema';

export type CabinetCatalogItem = {
  id?: string | null;
  subcategory: string | null;
  model: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  // The row's install_specs: { group, counter } for a standard configuration.
  installSpecs: unknown;
};

export type CabinetFromCatalog = CabinetBoxData['attributes'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The seeded subcategories to box types; an appliance space is an appliance panel (the sample kitchen's RNG30, DW24).
const BOX_TYPES: Readonly<Record<string, CabinetBoxType>> = {
  base: 'base',
  drawer_base: 'drawer_base',
  sink_base: 'sink_base',
  wall: 'wall',
  tall: 'tall',
  appliance: 'appliance_panel',
};

// The face each box type starts with, as the sample kitchen's boxes (fixtures/sample-kitchen.ts).
function faceOf(boxType: CabinetBoxType, width: number): CabinetFaceLayout {
  switch (boxType) {
    case 'drawer_base':
      return 'drawers_3';
    case 'sink_base':
      return 'false_drawer_doors_2';
    case 'wall':
      return width >= 24 ? 'doors_2' : 'door_1';
    case 'tall':
      return 'doors_2';
    case 'appliance_panel':
      return 'open';
    default:
      return 'drawer_door_1';
  }
}

function hingeOf(face: CabinetFaceLayout): CabinetHingeSide {
  if (face === 'doors_2' || face === 'false_drawer_doors_2' || face === 'drawer_doors_2') return 'pair';
  if (face === 'door_1' || face === 'drawer_door_1' || face === 'false_drawer_door_1') return 'left';
  return 'none';
}

const size = (n: number | null): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** The cabinet box a catalog item places, or null when the item is not a standard cabinet configuration. */
export function cabinetFromCatalog(item: CabinetCatalogItem): CabinetFromCatalog | null {
  const code = typeof item.model === 'string' ? item.model.trim() : '';
  if (code === '' || code.length > CABINET_CODE_MAX) return null;
  if (!size(item.width) || !size(item.depth) || !size(item.height)) return null;
  const specs =
    typeof item.installSpecs === 'object' && item.installSpecs !== null
      ? (item.installSpecs as Record<string, unknown>)
      : {};
  const group = specs.group;
  if (typeof group !== 'string' || !(CABINET_GROUPS as readonly string[]).includes(group)) return null;
  if (typeof specs.counter !== 'boolean') return null;
  const sub = item.subcategory;
  const boxType = sub !== null && Object.hasOwn(BOX_TYPES, sub) ? BOX_TYPES[sub]! : 'base';
  const faceLayout = faceOf(boxType, item.width);
  return {
    code,
    boxType,
    width: item.width,
    depth: item.depth,
    height: item.height,
    faceLayout,
    hingeSide: hingeOf(faceLayout),
    finishedEnds: 'none',
    catalogItemId: typeof item.id === 'string' && UUID.test(item.id) ? item.id : null,
    finish: null,
    group: group as CabinetGroup,
    counter: specs.counter,
  };
}
