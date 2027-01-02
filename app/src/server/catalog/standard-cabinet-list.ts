// EZD-3057 (AC-EZD-3057-4 "the catalog picker lists the seeded codes"; EZD-3031 standard configurations): the Plan
// Cabinet tool's picker read, `GET /api/catalog?view=cabinets`. The company library's live cabinet items that are
// standard configurations (install_specs carries a group and a counter flag, as geometry cabinets/catalog.ts reads
// them), in the catalog's order (subcategory, then width). The picker makes each box with cabinetFromCatalog; the
// server leaves the geometry cabinets module out, so the pages that read /api/catalog carry none of its messages.
// Session client (RLS: the claim tenant); no money.
// EZD-2241 (spec readiness audit 2027-01-02 R2; AC-EZD-2241-1): an appliance space (DW24, RNG30, REF36) also carries
// `appliances`, the company library's live appliance items whose install_specs.space is its code (the link
// 20261222090000_standard_appliances.sql stores "so placing the space can find its appliance"), each with its name,
// subcategory, creates list and electrical data; the one that creates no gas point first (RNG30: electric by default).
// A row no appliance names has no `appliances` key.
import type { SupabaseClient } from '@supabase/supabase-js';
import { compareItems } from '../../lib/catalog/catalog';
import { createsDataOf, type CreatedItem } from '../../lib/catalog/creates-takeoff';
import { utilityDataOf, type CatalogElectrical } from '../../lib/catalog/utility-data';
import type { Database } from '../db/database.types';
import { CATALOG_LIST_MAX } from './catalog';

export type StandardCabinetRow = {
  id: string;
  name: string;
  subcategory: string | null;
  model: string;
  width: number;
  depth: number;
  height: number;
  installSpecs: { group: string; counter: boolean };
  appliances?: SpaceAppliance[];
};

/** EZD-2241: an appliance a standard appliance space places. */
export type SpaceAppliance = {
  id: string;
  name: string;
  subcategory: string | null;
  creates: CreatedItem[];
  electrical: CatalogElectrical | null;
};

const hasGas = (a: SpaceAppliance) => a.creates.some((c) => c.kind === 'gas');

// EZD-2241: the library's live appliances by the space code they name (upper case), the electric ones first.
async function appliancesBySpace(
  client: SupabaseClient<Database>,
): Promise<Map<string, SpaceAppliance[]>> {
  const { data, error } = await client
    .from('catalog_item')
    .select('id, name, subcategory, install_specs, creates, electrical')
    .eq('category', 'appliances')
    .is('project_id', null)
    .is('deleted_at', null)
    .limit(CATALOG_LIST_MAX);
  if (error) throw error;
  const out = new Map<string, SpaceAppliance[]>();
  for (const r of data ?? []) {
    const specs = r.install_specs;
    if (typeof specs !== 'object' || specs === null || Array.isArray(specs)) continue;
    const space = (specs as Record<string, unknown>).space;
    if (typeof space !== 'string' || space.length === 0) continue;
    const creates = createsDataOf(r).creates;
    if (creates === null || creates.length === 0) continue;
    const key = space.toUpperCase();
    const list = out.get(key) ?? [];
    list.push({
      id: r.id,
      name: r.name,
      subcategory: r.subcategory,
      creates,
      electrical: utilityDataOf(r).electrical,
    });
    out.set(key, list);
  }
  for (const list of out.values())
    list.sort((a, b) => Number(hasGas(a)) - Number(hasGas(b)) || a.name.localeCompare(b.name));
  return out;
}

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

export async function listStandardCabinets(client: SupabaseClient<Database>): Promise<StandardCabinetRow[]> {
  const [{ data, error }, spaces] = await Promise.all([
    client
      .from('catalog_item')
      .select('id, name, subcategory, model, width, depth, height, install_specs')
      .eq('category', 'cabinets')
      .is('project_id', null)
      .is('deleted_at', null)
      .limit(CATALOG_LIST_MAX),
    appliancesBySpace(client),
  ]);
  if (error) throw error;
  const out: StandardCabinetRow[] = [];
  for (const r of data ?? []) {
    const specs = r.install_specs;
    if (typeof specs !== 'object' || specs === null || Array.isArray(specs)) continue;
    const { group, counter } = specs as Record<string, unknown>;
    const [width, depth, height] = [num(r.width), num(r.depth), num(r.height)];
    if (typeof group !== 'string' || typeof counter !== 'boolean') continue;
    if (r.model === null || width === null || depth === null || height === null) continue;
    const appliances = spaces.get(r.model.toUpperCase());
    out.push({
      id: r.id,
      name: r.name,
      subcategory: r.subcategory,
      model: r.model,
      width,
      depth,
      height,
      installSpecs: { group, counter },
      ...(appliances === undefined ? {} : { appliances }),
    });
  }
  return out.sort(compareItems);
}
