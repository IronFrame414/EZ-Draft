// EZD-917 (S12 Controls Tool: Link "Click a tag, then a box in the plan to link", Plan card box click "with Link tool,
// completes a link"; S12 Permissions "Tag, link, Read codes: Add markup, plus edit lock"; S12 Events "supplier_tag.linked
// (new)"; AC-EZD-917-1; vault/build/assumptions/EZD-917.md Settled "Linking and status", "supplier_tag.linked").
// PATCH (Add markup; See company costs, as the list, since a link matches the order report's lines): body { boxId,
// lockEpoch }; 200 { tag: { id, status, boxId } }: the tag now holds the box, linked when the codes agree, mismatch
// otherwise. 409 stale_lock_epoch without the lock; 409 box_taken when another tag of the
// file holds the box; 404 for a tag or box that is not there. Each link emits supplier_tag.linked (event log only). Order as the markups route. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { errorType } from '../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { StorageError } from '../../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../../server/storage/source-files';
import { linkSupplierTag } from '../../../../../../server/supplier-tags/supplier-tags';
import { recomputeMismatches } from '../../../../../../server/supplier-tags/mismatch';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags/[tagId]';
const EMIT_FAILED = 'supplier_tag_linked_emit_failed';
const RECOMPUTE_FAILED = 'supplier_mismatch_recompute_failed';

const bodySchema = z
  .object({
    boxId: z.uuid(),
    lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; tagId: string }> };

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, tagId } = await params;
    const p = await requireApiPermission('add_markup');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'add_markup', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(tagId).success) return fail(404, 'tag_not_found', 'error.not_found');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    // Tags read and match the order report's lines, a cost file (Q-0323): See company costs, as the list.
    try {
      await requireSeeCompanyCosts(client, p.session.appUserId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    const r = await linkSupplierTag(client, {
      projectId: id,
      tagId,
      boxId: body.data.boxId,
      lockEpoch: body.data.lockEpoch,
    });
    if (!r.ok) {
      if (r.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
      if (r.code === 'box_taken') return fail(409, 'box_taken', 'office.supplier.box_taken');
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'tag_not_found', 'error.not_found');
    }
    // supplier_tag.linked on each link, after the commit; a failed write is reported and the link stands.
    try {
      await emit(
        'supplier_tag.linked',
        { tagId, boxId: body.data.boxId, sourceFileId: r.sourceFileId },
        { tenantId: r.tenantId, projectId: id, actorId: p.session.appUserId },
      );
    } catch (e) {
      try {
        await reportError(new Error(EMIT_FAILED), {
          source: 'function',
          location: ROUTE,
          tags: { 'ezd.cause': errorType(e) },
        });
      } catch {
        /* reportError never throws; guarded as route-failure.ts does */
      }
    }
    // EZD-919 (Settled "Review pill"): the file's open mismatches are recomputed after each link; a failure is reported
    // and the link stands.
    try {
      await recomputeMismatches(client, id, r.sourceFileId);
    } catch (e) {
      try {
        await reportError(new Error(RECOMPUTE_FAILED), {
          source: 'function',
          location: ROUTE,
          tags: { 'ezd.cause': errorType(e) },
        });
      } catch {
        /* reportError never throws; guarded as route-failure.ts does */
      }
    }
    return Response.json(
      { tag: { id: tagId, status: r.status, boxId: body.data.boxId } },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
