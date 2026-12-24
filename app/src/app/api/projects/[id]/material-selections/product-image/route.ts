// EZD-3127 (2.5D build spec "Selection types", row Product image; "Sources": "Uploaded photos, with real size
// entered"; AC-EZD-3127-1, -2; vault/build/assumptions/EZD-3127.md): make or change a product image selection from an
// uploaded photo. POST (Edit model, project scope, no lock) multipart: `selection` the JSON record { kind:
// 'product_image', name, data: { imagePath, width, height, productName, link } } checked as the EZD-3124 routes check
// it (its imagePath is replaced by the server's), `file` the photo (a PNG, JPEG or WebP by its bytes, at most
// 4,000,000 bytes; needed for a new selection), `selectionId` the selection to change (absent for a new one). 201
// { selection } for a new one, 200 { selection } for a change. 400 invalid_input, file_required, file_type,
// file_too_large; 403 permission_denied; 404 project_not_found, selection_not_found. The server keeps a compressed
// copy in the company's own folder (server/selections/product-images.ts). Never stored (no-store).
// EZD-3128: a tile_plank record { imagePath, width, length, pattern, groutWidth, groutColor } is taken the same way,
// its one tile image uploaded as a product photo is (vault/build/assumptions/EZD-3128.md).
// EZD-3129: a stone_slab record { imagePath, width, height, vein } is taken the same way, its slab image uploaded as a
// product photo is (vault/build/assumptions/EZD-3129.md).
// EZD-3130: `readId` (instead of `file`) names the caller's own supplier link read (POST .../material-selections/
// read-link); its found image is kept as the photo would be. A file sent too wins. 404 read_not_found when the read is
// not the caller's own of this project, or is gone.
import { z } from 'zod';
import { TEXTURE_MAX_BYTES } from '../../../../../../lib/catalog/catalog';
import { parseSelectionInput } from '../../../../../../lib/selections/material-selection';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import {
  saveProductImage,
  type ProductImageRefusal,
} from '../../../../../../server/selections/product-images';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/material-selections/product-image';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

function refused(code: ProductImageRefusal): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'selection_not_found') return fail(404, 'selection_not_found');
  if (code === 'project_not_found') return fail(404, 'project_not_found');
  if (code === 'read_not_found') return fail(404, 'read_not_found');
  if (code === 'file_required' || code === 'file_type' || code === 'file_too_large')
    return fail(400, code, 'error.invalid_input');
  return fail(400, 'invalid_input');
}

type Ctx = { params: Promise<{ id: string }> };

function selectionOf(raw: FormDataEntryValue | null) {
  if (typeof raw !== 'string') return null;
  try {
    return parseSelectionInput(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    const form = await request.formData().catch(() => null);
    if (form === null) return fail(400, 'invalid_input');
    const selection = selectionOf(form.get('selection'));
    if (selection === null || selection.kind === 'color') return fail(400, 'invalid_input');
    const rawId = form.get('selectionId');
    const selectionId = rawId === null || rawId === '' ? null : rawId;
    if (selectionId !== null && !z.uuid().safeParse(selectionId).success)
      return fail(404, 'selection_not_found');
    const rawRead = form.get('readId');
    const readId = rawRead === null || rawRead === '' ? null : rawRead;
    if (readId !== null && !z.uuid().safeParse(readId).success) return fail(404, 'read_not_found');
    const file = form.get('file');
    if (file !== null && !(file instanceof Blob)) return fail(400, 'invalid_input');
    if (file instanceof Blob && file.size > TEXTURE_MAX_BYTES)
      return fail(400, 'file_too_large', 'error.invalid_input');
    const r = await saveProductImage(createSessionClient(), {
      projectId: id,
      selectionId: selectionId as string | null,
      selection,
      bytes: file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : null,
      readId: readId as string | null,
    });
    if (!r.ok) return refused(r.code);
    return Response.json({ selection: r.value }, { status: selectionId === null ? 201 : 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
