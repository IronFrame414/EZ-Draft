// EZD-814 (S10 "Save to company library (not in mockup) | Inspector or Library tab | Saves the detail to the company
// library"; S10 Decision 9 "Saving to the company detail library needs Edit catalog."; vault/build/assumptions/
// EZD-814.md Settled "Save to company library"): the open project detail saved as a new company library row, without
// its placement, underlay or extrusions. Order: 401, 403 (no Edit catalog), 404 (a malformed id or a project out of
// the member's scope), 400 (body: { data } must be a detail the schema accepts), then the session client (RLS: the
// claim tenant).
// POST { data } → 201 { detail }. library.item_created (kind detail) is emitted after the insert (the event registry
// has no detail_library.saved; vault/build/assumptions/EZD-814.md); a failed emit does not fail the save.
import { z } from 'zod';
import { detailDataSchema } from '@ezdraft/geometry';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { currentTenantId } from '../../../../../../server/company/company';
import { errorType } from '../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { saveDetailToLibrary } from '../../../../../../server/details/library-copy';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/details/library';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({ data: z.unknown() });

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_catalog', { projectId: id });
    if (denied) return denied;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = bodySchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const detail = detailDataSchema.safeParse(body.data.data);
    if (!detail.success) return fail(400, 'invalid_input');

    const client = createSessionClient();
    const tenantId = await currentTenantId(client);
    if (tenantId === null) return fail(403, 'permission_denied', 'error.not_authorized');
    const saved = await saveDetailToLibrary(client, tenantId, detail.data, p.session.appUserId);

    try {
      await emit(
        'library.item_created',
        { itemId: saved.id, kind: 'detail' },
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
    return Response.json({ detail: saved }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
