// EZD-103a Step 8 (vault/plans/EZD-103a.md Decided "Loader", "Active-member count",
// `settingsPermissionContext`; S15 Controls; AC-EZD-103-6): what the Settings shell shows, read through the
// session client (RLS: the tenant row is the claim tenant). Null means the load failed.
// EZD-108 Step 15: `userName` (the name already read for the initials) for the avatar menu.
// EZD-1711 (AC-EZD-1711-2): `billed` (billing on and the company has a billing account and is not exempt) decides
// the Billing nav entry; read with the others, and a failed billing read counts as not billed.
import type { SupabaseClient } from '@supabase/supabase-js';
import { initialsFor } from '../../lib/users/initials';
import type { Session } from '../auth/session';
import type { Database } from '../db/database.types';
import { can, getPermissionContext, type PermissionContext } from '../permissions';
import { billingEnabled } from '../billing/config';
import { loadBillingState } from '../billing/state';

export type SettingsShellData = {
  companyName: string;
  initials: string;
  userName: string | null;
  activeMembers: number | null;
  billed?: boolean;
  // EZD-1609 (S15e Entry points "Settings nav Catalog (badge = item count)"): with settings_catalog, the company's live
  // catalog items; null otherwise.
  catalogItems?: number | null;
};

// EZD-1609: the company's live catalog items (catalog_settings_counts, kind 'total'). Kept here, not imported from
// server/catalog, so every page's import graph stays without the catalog's category labels (EZD-1995).
async function readCatalogItems(client: SupabaseClient<Database>): Promise<number | null> {
  const { data, error } = await client.rpc('catalog_settings_counts');
  if (error) return null;
  return (data ?? []).find((r) => r.kind === 'total')?.items ?? 0;
}

async function readBilled(client: SupabaseClient<Database>): Promise<boolean> {
  if (!billingEnabled()) return false;
  try {
    return (await loadBillingState(client)).applies;
  } catch {
    return false;
  }
}

export async function loadSettingsShellData(
  client: SupabaseClient<Database>,
  session: Session,
  ctx: PermissionContext | null,
): Promise<SettingsShellData | null> {
  const [tenant, user, billed, catalogItems] = await Promise.all([
    client.from('tenant').select('id, name').maybeSingle(),
    client.from('app_user').select('name').eq('id', session.appUserId).maybeSingle(),
    readBilled(client),
    can(ctx, 'settings_catalog') ? readCatalogItems(client).catch(() => null) : Promise.resolve(null),
  ]);
  if (tenant.error || user.error) return null;
  const userName = user.data?.name ?? null;
  const initials = initialsFor(userName, session.email);
  if (tenant.data === null) {
    return { companyName: '', initials, userName, activeMembers: null, billed: false };
  }
  let activeMembers: number | null = null;
  if (can(ctx, 'settings_users')) {
    const { count, error } = await client
      .from('membership')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenant.data.id)
      .eq('status', 'active');
    if (error) return null;
    activeMembers = count ?? 0;
  }
  return {
    companyName: tenant.data.name,
    initials,
    userName,
    activeMembers,
    billed,
    ...(catalogItems === null ? {} : { catalogItems }),
  };
}

// One context load per request (React cache() inside getPermissionContext), shared by layout and page; a
// rejected load is 'failed' so the layout shows the load error and the page renders nothing.
export function settingsPermissionContext(): Promise<PermissionContext | null | 'failed'> {
  return getPermissionContext().then(
    (c) => c,
    () => 'failed' as const,
  );
}
