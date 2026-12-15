// EZD-2117 (S09 Controls "Texture/photo for rendering"; S09 Decision 9 "A Texture/photo field allows upload of a
// different one"; Permissions "Add product, edit fields ...: Edit catalog"; AC-EZD-2117-2): a catalog item's own
// texture/photo. POST multipart `file` (a PNG, JPEG or WebP of at most 4,000,000 bytes): 401, 403 without Edit catalog,
// 404 for a malformed id, 400 invalid_input (no file), 400 file_type, 400 file_too_large, 404 catalog_item_not_found,
// then 200 `{ item }`: the server stores a 256 px thumbnail and a 1024 px texture in the company catalog folder and the
// item's card and 3D finish use them; catalog_item.updated names the field `texture`.
import { z } from 'zod';
import { TEXTURE_MAX_BYTES } from '../../../../../lib/catalog/catalog';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { storeItemTexture, type ItemFileFailure } from '../../../../../server/catalog/catalog-files';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { can, requireApiPermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/[id]/texture';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const refused = (code: ItemFileFailure): Response =>
  code === 'catalog_item_not_found'
    ? fail(404, code)
    : code === 'upload_refused'
      ? fail(403, 'permission_denied', 'error.not_authorized')
      : fail(400, code, 'error.invalid_input');

export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'catalog_item_not_found');
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof Blob)) return fail(400, 'invalid_input');
    if (file.size > TEXTURE_MAX_BYTES) return fail(400, 'file_too_large', 'error.invalid_input');
    const saved = await storeItemTexture(createSessionClient(), id, new Uint8Array(await file.arrayBuffer()), {
      seeCosts: can(p.ctx, 'see_company_costs'),
      seeSell: can(p.ctx, 'see_sell_prices'),
    });
    if ('failed' in saved) return refused(saved.failed);
    try {
      await emit(
        'catalog_item.updated',
        { itemId: id, category: saved.item.category, fields: ['texture'] },
        { tenantId: saved.tenantId, projectId: saved.item.projectId, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('catalog_item_updated_emit_failed'), { source: 'function', location: ROUTE });
    }
    return Response.json({ item: saved.item }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
