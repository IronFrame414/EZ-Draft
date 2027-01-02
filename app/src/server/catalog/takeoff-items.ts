// EZD-2242: its own module, with no message keys, so the takeoff_snapshot job (and every page that reaches the job
// registry) does not carry the catalog module's words.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createsDataOf, type CatalogTakeoffRow } from '../../lib/catalog/creates-takeoff';
import type { Database } from '../db/database.types';

// EZD-2242 (spec readiness audit 2027-01-02 R3; AC-EZD-2242-4): the takeoff items of the catalog items a model links,
// and only those: the ids given (uuids, MODEL_ITEM_IDS_MAX at most, from modelCatalogItemIds), in the company library
// or the project's own items. The live takeoff reads through the session client (RLS: the caller's company); the
// snapshot job through the jobs client, with `tenantId` set, as every one of its reads. No money.
export async function loadCatalogTakeoffItems(
  client: SupabaseClient<Database>,
  ids: readonly string[],
  scope: { projectId: string; tenantId?: string },
): Promise<CatalogTakeoffRow[]> {
  if (ids.length === 0) return [];
  let q = client
    .from('catalog_item')
    .select('id, takeoff_items')
    .in('id', [...ids])
    .or(`project_id.is.null,project_id.eq.${scope.projectId}`)
    .not('takeoff_items', 'is', null);
  if (scope.tenantId !== undefined) q = q.eq('tenant_id', scope.tenantId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? [])
    .map((r) => ({ id: r.id, takeoffItems: createsDataOf(r).takeoffItems }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
