// EZD-102 Step 6 (vault/plans/EZD-102.md): the one permission check (03b rule 1; ARCH can() contract).
// The key is checked first, then project scope, so a 403 says nothing about the project (Q-0202: a
// scoped user passes only for listed projects). requireApiPermission is the server-route order: session
// (401) → context → check; a thrown context load is the route's 500. Pattern: requireApiSession in
// app/src/server/auth/session.ts.
import type { PermissionKey } from '../../lib/permissions/catalog';
import { notSignedInResponse, type Session } from '../auth/session';
import { getRequestContext } from '../request-context/request-context';
import type { PermissionContext } from './context';

export type Permitted = { session: Session; ctx: PermissionContext };

type Target = { projectId: string };

const headers = { 'Cache-Control': 'no-store' };

const permissionDenied = () =>
  Response.json(
    { error: { code: 'permission_denied', message_key: 'error.not_authorized' } },
    { status: 403, headers },
  );

const projectNotFound = () =>
  Response.json(
    { error: { code: 'project_not_found', message_key: 'error.project_not_found' } },
    { status: 404, headers },
  );

export function can(
  ctx: PermissionContext | null,
  permission: PermissionKey,
  target?: Target,
): boolean {
  if (ctx === null || !ctx.permissions.has(permission)) return false;
  if (target && ctx.scope === 'listed' && !ctx.listedProjectIds.has(target.projectId)) return false;
  return true;
}

export function requirePermission(
  ctx: PermissionContext | null,
  permission: PermissionKey,
  target?: Target,
): Response | null {
  if (ctx === null || !ctx.permissions.has(permission)) return permissionDenied();
  if (target && ctx.scope === 'listed' && !ctx.listedProjectIds.has(target.projectId)) {
    return projectNotFound();
  }
  return null;
}

// EZD-118 Build step 5 (vault/plans/EZD-118.md Decided "Any-of check"): one key, or a non-empty list of which
// any one suffices; the first listed key the context holds is used for the target check, none is the same 403.
export async function requireApiPermission(
  permission: PermissionKey | readonly [PermissionKey, ...PermissionKey[]],
  target?: Target,
): Promise<Permitted | Response> {
  // EZD-2156 (AC-EZD-2156-2): one read answers both the session (401) and the context (403).
  const request = await getRequestContext();
  if (request === null) return notSignedInResponse();
  const { session, permissions: ctx } = request;
  if (ctx === null) return permissionDenied();
  const keys: readonly PermissionKey[] = typeof permission === 'string' ? [permission] : permission;
  const held = keys.find((k) => ctx.permissions.has(k));
  if (held === undefined) return permissionDenied();
  const refused = requirePermission(ctx, held, target);
  if (refused) return refused;
  return { session, ctx };
}
