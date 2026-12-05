// EZD-817 (S15h Detail row; Events emitted; "Editing a library detail does not change copies already placed in
// projects"): rename or delete one company library detail. Order: 401, 403 (no Libraries switch), 404 for a malformed
// id, 400 (body), 404 when no visible row (another company's included), then the write. A rename to the same title is
// 200 with no write and no event. library.item_updated / library.item_deleted (kind detail) are emitted after the
// write commits; a failed emit does not fail it. Project copies are separate model objects and never change here.
// EZD-814 (S15h Open and Add; vault/build/assumptions/EZD-814.md Settled "S15h Open and Add"): the detail editor in
// library mode reads and saves the row here (Libraries switch).
// GET → 200 { detail: { id, title, scale, data } | null, hatches, parts }: the row's content (`new`: null, for Add) and
// the company's custom hatches and parts for the editor's lists; 404 when no visible row.
// PUT { data } → 200 { detail } (the row's content replaced) or 201 { detail } (Add: a new row with this id); the content
// is kept without placement, underlay or extrusions. 400 when data is not a detail. library.item_updated (fields
// data) or library.item_created (kind detail) after the write.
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
import { detailDataSchema } from '@ezdraft/geometry';
import { loadLibraryHatches, loadLibraryParts } from '../../../../../../server/details/detail';
import {
  readLibraryDetailContent,
  saveDetailToLibrary,
  writeLibraryDetailContent,
} from '../../../../../../server/details/library-copy';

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

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_libraries');
    if (p instanceof Response) return p;
    const { id } = await params;
    const adding = id === 'new';
    if (!adding && !z.uuid().safeParse(id).success) return fail(404, 'library_item_not_found');
    const client = createSessionClient();
    const [detail, hatches, parts] = await Promise.all([
      adding ? Promise.resolve(null) : readLibraryDetailContent(client, id),
      loadLibraryHatches(client),
      loadLibraryParts(client),
    ]);
    if (!adding && detail === null) return fail(404, 'library_item_not_found');
    return Response.json({ detail, hatches, parts }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

const contentSchema = z.strictObject({ data: z.unknown() });

export async function PUT(request: Request, { params }: Ctx): Promise<Response> {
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
    const body = contentSchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const data = detailDataSchema.safeParse(body.data.data);
    if (!data.success) return fail(400, 'invalid_input');

    const client = createSessionClient();
    const tenantId = await currentTenantId(client);
    if (tenantId === null) return fail(403, 'permission_denied', 'error.not_authorized');
    let detail = await writeLibraryDetailContent(client, id, data.data);
    const created = detail === null;
    if (detail === null) {
      // Add: the editor names the new row. An id another company holds is refused by the database.
      if ((await readLibraryDetail(client, id)) !== null) return fail(404, 'library_item_not_found');
      try {
        detail = await saveDetailToLibrary(client, tenantId, data.data, p.session.appUserId, id);
      } catch {
        return fail(404, 'library_item_not_found');
      }
    }
    try {
      if (created)
        await emit(
          'library.item_created',
          { itemId: id, kind: 'detail' },
          { tenantId, actorId: p.session.appUserId },
        );
      else
        await emit(
          'library.item_updated',
          { itemId: id, kind: 'detail', fields: ['data'] },
          { tenantId, actorId: p.session.appUserId },
        );
    } catch (e) {
      await reportEmitFailure(
        created ? 'library_item_created_event_failed' : 'library_item_updated_event_failed',
        e,
      );
    }
    return Response.json({ detail }, { status: created ? 201 : 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
