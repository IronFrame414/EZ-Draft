// EZD-102 Step 5 (vault/plans/EZD-102.md): the signed-in member's permission set, loaded once per request
// through public.current_permissions() (one indexed query; 11 rule 10). Null means no active membership
// in the claim tenant, or an ended session (42501 from the policy helpers, Q-0052 (c)); any other database
// error rejects (Q-0168 (b)). Pattern: getSession in app/src/server/auth/session.ts.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPermissionKey, type PermissionKey } from '../../lib/permissions/catalog';
import type { Database } from '../db/database.types';
import { getRequestContext } from '../request-context/request-context';

export type PermissionContext = {
  appUserId: string;
  membershipId: string;
  scope: 'all' | 'listed';
  permissions: ReadonlySet<PermissionKey>;
  listedProjectIds: ReadonlySet<string>;
};

export async function loadPermissionContext(
  client: SupabaseClient<Database>,
  appUserId: string,
): Promise<PermissionContext | null> {
  const { data, error } = await client.rpc('current_permissions');
  if (error) {
    if (error.code === '42501') return null;
    throw error;
  }
  const row = data?.[0];
  if (!row) return null;
  return {
    appUserId,
    membershipId: row.membership_id,
    // membership.scope is check-constrained to all | listed; anything else narrows to listed.
    scope: row.project_scope === 'all' ? 'all' : 'listed',
    permissions: new Set(row.permission_keys.filter(isPermissionKey)),
    listedProjectIds: new Set(row.listed_project_ids),
  };
}

// EZD-2156 (AC-EZD-2156-1, -3): the signed-in member's set comes from the shared request context (one database
// call per request, ../request-context); the last-active touch (EZD-104, Q-0695) runs after the response and at
// most once per interval (../request-context/last-active). loadPermissionContext above stays the live read on a
// given client.
export async function getPermissionContext(): Promise<PermissionContext | null> {
  return (await getRequestContext())?.permissions ?? null;
}

export function permissionList(ctx: PermissionContext | null): PermissionKey[] {
  return ctx ? [...ctx.permissions].sort() : [];
}
