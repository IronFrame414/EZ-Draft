// EZD-2117 (S09 Controls "Spec sheet PDF is a file upload"; Permissions "Add product, edit fields ...: Edit catalog";
// vault/build/assumptions/EZD-1605.md Settled "Spec sheet PDF storage"; AC-EZD-2117-1): a catalog item's spec sheet,
// uploaded by the browser straight to Storage (server/catalog/catalog-files.ts).
//   POST JSON `{ size }` (bytes): 401, 403 without Edit catalog, 404 for a malformed id, 400 invalid_input, 400
//        file_too_large (over 52,428,800 bytes), 404 catalog_item_not_found, then 200 `{ upload }` (bucket, path, token,
//        url) for one PDF in the item's folder.
//   PUT JSON `{ path }` once uploaded: 401, 403, 404 as POST, 400 file_type (not a PDF), 400 spec_sheet_invalid (no such
//        upload of the caller's, too big, or another item's folder), then 200 `{ item }` with its Open link, and
//        catalog_item.updated naming the field `specSheet`.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import {
  finishSpecSheetUpload,
  startSpecSheetUpload,
  type ItemFileFailure,
} from '../../../../../server/catalog/catalog-files';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { can, requireApiPermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/[id]/spec-sheet';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const refused = (code: ItemFileFailure): Response =>
  code === 'catalog_item_not_found'
    ? fail(404, code)
    : code === 'upload_refused'
      ? fail(403, 'permission_denied', 'error.not_authorized')
      : fail(400, code, 'error.invalid_input');

async function failure(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

const startSchema = z.strictObject({ size: z.number().int().positive() });
const finishSchema = z.strictObject({ path: z.string().min(1).max(1024) });

export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'catalog_item_not_found');
    const body = startSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const started = await startSpecSheetUpload(createSessionClient(), id, body.data.size);
    if ('failed' in started) return refused(started.failed);
    return Response.json({ upload: started.upload }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function PUT(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'catalog_item_not_found');
    const body = finishSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const saved = await finishSpecSheetUpload(createSessionClient(), id, body.data.path, {
      seeCosts: can(p.ctx, 'see_company_costs'),
      seeSell: can(p.ctx, 'see_sell_prices'),
    });
    if ('failed' in saved) return refused(saved.failed);
    try {
      await emit(
        'catalog_item.updated',
        { itemId: id, category: saved.item.category, fields: ['specSheet'] },
        { tenantId: saved.tenantId, projectId: saved.item.projectId, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('catalog_item_updated_emit_failed'), { source: 'function', location: ROUTE });
    }
    return Response.json({ item: saved.item }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}
