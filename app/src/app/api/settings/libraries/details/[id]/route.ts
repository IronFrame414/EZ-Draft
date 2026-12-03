// EZD-817 (S15h Detail row; Events emitted; "Editing a library detail does not change copies already placed in
// projects"): rename or delete one company library detail. Order: 401, 403 (no Libraries switch), 404 for a malformed
// id, 400 (body), 404 when no visible row (another company's included), then the write. A rename to the same title is
// 200 with no write and no event. library.item_updated / library.item_deleted (kind detail) are emitted after the
// write commits; a failed emit does not fail it. Project copies are separate model objects and never change here.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { currentTenantId } from '../../../../../../server/company/company';
import { errorType } from '../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../server/events';
import {
  deleteLibraryDetail,
  parseDetailRename,
  readLibraryDetail,
  renameLibraryDetail,
} from '../../../../../../server/libraries/library-details';
import { requireApiPermission } from '../../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/libraries/details/[id]';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

async function reportEmitFailure(code: string, e: unknown) {
  await reportError(new Error(code), {
    source: 'function',
    location: ROUTE,
    tags: { 'ezd.cause': errorType(e) },
  });
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_libraries');
    if (p instanceof Response) return p;
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'library_item_not_found');
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const title = parseDetailRename(raw);
    if (title === null) return fail(400, 'library_name_required');

    const client = createSessionClient();
    const before = await readLibraryDetail(client, id);
    if (before === null) return fail(404, 'library_item_not_found');
    if (title === before.title) {
      const detail = {
        id: before.id,
        title: before.title,
        scale: before.scale,
        updatedAt: before.updatedAt,
      };
      return Response.json({ detail }, { status: 200, headers });
    }
    const detail = await renameLibraryDetail(client, id, title);
    if (detail === null) return fail(404, 'library_item_not_found');

    try {
      const tenantId = await currentTenantId(client);
      if (tenantId === null) throw new Error('library_tenant_missing');
      await emit(
        'library.item_updated',
        { itemId: id, kind: 'detail', fields: ['name'] },
        { tenantId, actorId: p.session.appUserId },
      );
    } catch (e) {
      await reportEmitFailure('library_item_updated_event_failed', e);
    }
    return Response.json({ detail }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function DELETE(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_libraries');
    if (p instanceof Response) return p;
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'library_item_not_found');

    const client = createSessionClient();
    const before = await readLibraryDetail(client, id);
    if (before === null) return fail(404, 'library_item_not_found');
    // The event names the company; read it before the row is gone.
    const tenantId = await currentTenantId(client);
    if (!(await deleteLibraryDetail(client, id))) return fail(404, 'library_item_not_found');

    try {
      if (tenantId === null) throw new Error('library_tenant_missing');
      await emit(
        'library.item_deleted',
        { itemId: id, kind: 'detail', name: before.title },
        { tenantId, actorId: p.session.appUserId },
      );
    } catch (e) {
      await reportEmitFailure('library_item_deleted_event_failed', e);
    }
    return Response.json({ deleted: id }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
