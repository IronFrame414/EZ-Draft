// EZD-919 (S12 Controls "Update plan to match | Inspector (primary) | Replaces plan box(es) with the supplier code and
// size | Requires edit lock. Recompute run total vs wall length"; S12 Permissions "Update plan to match: Edit model, plus
// edit lock"; Q-0323 order reports are cost files; AC-EZD-919-1; vault/build/assumptions/EZD-919.md Settled "Update plan
// to match", "takeoff.updated").
// POST (Edit model; See company costs, as the list, since the box takes the order line): body { lockEpoch }; 200
// { tag: { id, status }, plan }: the tag's linked box now matches its order line (and filler line), saved through
// save_objects under the lock; the tag is linked when its code agrees with the box; `plan` is the plan card's runs
// with their fit chips. 409 stale_lock_epoch without the lock, 409 save_conflict when the box or run changed since it
// was read, 409 no_order_line for a tag with no order line, 400 invalid_line for a line the box cannot take, 404 for a
// tag or box that is not there. No takeoff.updated (it fires only on a send). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { errorType } from '../../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { StorageError } from '../../../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../../../server/storage/source-files';
import { recomputeMismatches, updatePlanToMatch } from '../../../../../../../server/supplier-tags/mismatch';
import { readFitTolerance, readSupplierPlan } from '../../../../../../../server/supplier-tags/plan';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags/[tagId]/update-plan';
const RECOMPUTE_FAILED = 'supplier_mismatch_recompute_failed';

const bodySchema = z
  .object({ lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) })
  .strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; tagId: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, tagId } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(tagId).success) return fail(404, 'tag_not_found', 'error.not_found');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    try {
      await requireSeeCompanyCosts(client, p.session.appUserId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    const r = await updatePlanToMatch(client, {
      projectId: id,
      tagId,
      lockEpoch: body.data.lockEpoch,
      appUserId: p.session.appUserId,
    });
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch', 'error.stale_lock_epoch');
      if (r.code === 'save_conflict') return fail(409, 'save_conflict', 'error.save_conflict');
      if (r.code === 'no_order_line') return fail(409, 'no_order_line', 'office.supplier.update_failed');
      if (r.code === 'invalid_line') return fail(400, 'invalid_line', 'office.supplier.update_failed');
      return fail(404, 'tag_not_found', 'error.not_found');
    }
    const [plan, tag] = await Promise.all([
      readFitTolerance(client).then((tolerance) => readSupplierPlan(client, id, tolerance)),
      client.from('markup').select('source_file_id').eq('id', tagId).maybeSingle(),
    ]);
    if (tag.data?.source_file_id) {
      const fileId = tag.data.source_file_id;
      try {
        await recomputeMismatches(client, id, fileId);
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
    }
    return Response.json({ tag: { id: tagId, status: r.status }, plan }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
