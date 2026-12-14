// EZD-2156 (AC-EZD-2156-1, -2): who is calling, read with one database call (public.request_context()) in place
// of the current_app_user_id → current_permissions → tenant chain. getSession, getPermissionContext,
// currentTenantId, requireApiPermission and the office layout's outbox actor all read this one answer.
// Null means no session: missing settings, an Auth error, an unlinked auth user or an ended session (Q-0052 (c)),
// or a 42501 once the verified token's exp has passed (EZD-395: a failed refresh sent the call as anon). Any
// other database failure rejects (Q-0168 (b)). `permissions` is null without an active membership in the claim
// tenant. getRequestContext is the per-request copy (React cache: one read for a page render, shared by its
// layout, page and components); readRequestContext always reads.
import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPermissionKey } from '../../lib/permissions/catalog';
import type { Session } from '../auth/session';
import { createSessionClient } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { noteLastActive } from './last-active';

export type RequestContext = {
  session: Session;
  tenantId: string | null;
  permissions: PermissionContext | null;
};

export function accessTokenEnded(exp: unknown, nowMs: number): boolean {
  return typeof exp === 'number' && Number.isFinite(exp) && exp * 1000 <= nowMs;
}

export async function readRequestContext(): Promise<RequestContext | null> {
  let client: SupabaseClient<Database>;
  try {
    client = createSessionClient();
  } catch {
    return null;
  }
  const { data: claimsData, error: claimsError } = await client.auth.getClaims();
  const claims = claimsData?.claims;
  if (claimsError || !claims?.sub) return null;
  const { data, error } = await client.rpc('request_context');
  if (error) {
    if (error.code === '42501' && accessTokenEnded(claims.exp, Date.now())) return null;
    throw error;
  }
  // database.types.ts says every column is a string; the function returns no row for an unlinked user or an
  // ended session, and null tenant and membership columns when the caller has none.
  const row = data?.[0] as
    | {
        app_user_id: string | null;
        tenant_id: string | null;
        membership_id: string | null;
        project_scope: string | null;
        permission_keys: string[] | null;
        listed_project_ids: string[] | null;
      }
    | undefined;
  const appUserId = row?.app_user_id ?? null;
  if (!row || appUserId === null) return null;
  const permissions: PermissionContext | null =
    row.membership_id === null
      ? null
      : {
          appUserId,
          membershipId: row.membership_id,
          // membership.scope is check-constrained to all | listed; anything else narrows to listed.
          scope: row.project_scope === 'all' ? 'all' : 'listed',
          permissions: new Set((row.permission_keys ?? []).filter(isPermissionKey)),
          listedProjectIds: new Set(row.listed_project_ids ?? []),
        };
  if (permissions) await noteLastActive(client, permissions.membershipId);
  return {
    session: { authUserId: claims.sub, appUserId, email: claims.email as string },
    tenantId: row.tenant_id,
    permissions,
  };
}

export const getRequestContext = cache(readRequestContext);
