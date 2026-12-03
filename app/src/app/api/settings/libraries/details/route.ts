// EZD-817 (S15h Tab: Details; Detail row Duplicate; Events emitted): the company detail library on Settings >
// Libraries. Order: 401, 403 (no Libraries switch), 400 (body), then the session client (RLS: the claim tenant).
// GET → 200 { details }: title, scale (or nts) and updatedAt, by title.
// POST { duplicateOf } → 201 { detail }: a copy of one library detail titled "{title} (copy)"; 404 when no visible
// row (another company's included). library.item_created (kind detail) is emitted after the insert; a failed emit
// does not fail the save.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { currentTenantId } from '../../../../../server/company/company';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import {
  duplicateLibraryDetail,
  listLibraryDetails,
  readLibraryDetail,
} from '../../../../../server/libraries/library-details';
import { requireApiPermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/libraries/details';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const duplicateSchema = z.strictObject({ duplicateOf: z.uuid() });

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_libraries');
    if (p instanceof Response) return p;
    const details = await listLibraryDetails(createSessionClient());
    return Response.json({ details }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_libraries');
    if (p instanceof Response) return p;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = duplicateSchema.safeParse(raw);
    if (!parsed.success) return fail(400, 'invalid_input');

    const client = createSessionClient();
    const source = await readLibraryDetail(client, parsed.data.duplicateOf);
    if (source === null) return fail(404, 'library_item_not_found');
    const tenantId = await currentTenantId(client);
    if (tenantId === null) return fail(403, 'permission_denied', 'error.not_authorized');
    const detail = await duplicateLibraryDetail(client, tenantId, source, p.session.appUserId);
    if (detail === null) return fail(404, 'library_item_not_found');

    try {
      await emit(
        'library.item_created',
        { itemId: detail.id, kind: 'detail' },
        { tenantId, actorId: p.session.appUserId },
      );
    } catch (e) {
      // The insert is committed; a failed emit does not fail the save.
      await reportError(new Error('library_item_created_event_failed'), {
        source: 'function',
        location: ROUTE,
        tags: { 'ezd.cause': errorType(e) },
      });
    }
    return Response.json({ detail }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
