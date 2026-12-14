// EZD-120d Build step 7 (vault/plans/EZD-120d.md section 3 and Decided "loadOutboxActor"; Q-0503): who is
// signed in, as the device outbox knows them (app user, company, membership). Null when signed out or without
// an active membership; a failed read rejects.
// EZD-2156: all three come from the shared request context (one database call per request).
import type { Actor } from '../../lib/outbox/outbox';
import { getRequestContext } from '../request-context/request-context';

export async function loadOutboxActor(): Promise<Actor | null> {
  const request = await getRequestContext();
  if (request === null || request.permissions === null || request.tenantId === null) return null;
  return {
    appUserId: request.session.appUserId,
    tenantId: request.tenantId,
    membershipId: request.permissions.membershipId,
  };
}
