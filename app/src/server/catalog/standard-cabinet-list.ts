// EZD-3057 (AC-EZD-3057-4 "the catalog picker lists the seeded codes"; EZD-3031 standard configurations): the Plan
// Cabinet tool's picker read, `GET /api/catalog?view=cabinets`. The company library's live cabinet items that are
// standard configurations (install_specs carries a group and a counter flag, as geometry cabinets/catalog.ts reads
// them), in the catalog's order (subcategory, then width). The picker makes each box with cabinetFromCatalog; the
// server leaves the geometry cabinets module out, so the pages that read /api/catalog carry none of its messages.
// Session client (RLS: the claim tenant); no money.
import type { SupabaseClient } from '@supabase/supabase-js';
import { compareItems } from '../../lib/catalog/catalog';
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
};

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

export async function listStandardCabinets(client: SupabaseClient<Database>): Promise<StandardCabinetRow[]> {
  const { data, error } = await client
    .from('catalog_item')
    .select('id, name, subcategory, model, width, depth, height, install_specs')
    .eq('category', 'cabinets')
    .is('project_id', null)
    .is('deleted_at', null)
    .limit(CATALOG_LIST_MAX);
  if (error) throw error;
  const out: StandardCabinetRow[] = [];
  for (const r of data ?? []) {
    const specs = r.install_specs;
    if (typeof specs !== 'object' || specs === null || Array.isArray(specs)) continue;
    const { group, counter } = specs as Record<string, unknown>;
    const [width, depth, height] = [num(r.width), num(r.depth), num(r.height)];
    if (typeof group !== 'string' || typeof counter !== 'boolean') continue;
    if (r.model === null || width === null || depth === null || height === null) continue;
    out.push({
      id: r.id,
      name: r.name,
      subcategory: r.subcategory,
      model: r.model,
      width,
      depth,
      height,
      installSpecs: { group, counter },
    });
  }
  return out.sort(compareItems);
}
