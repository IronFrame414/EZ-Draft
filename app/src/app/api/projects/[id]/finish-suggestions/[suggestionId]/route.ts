// EZD-920 (Decisions 5 "each with Confirm or Skip"; Q-0785 "Confirm saves it for the supplier file only; Confirm and
// apply also sets it on the cabinets linked to that rendering (needs Edit model and the edit lock)"; AC-EZD-920-1;
// vault/build/assumptions/EZD-920.md Settled "What Confirm saves", "Confirm and apply"). [suggestionId] is the job id
// of the Suggested finishes read.
// POST (Add markup and the edit lock; See company costs, as the list; with apply also Edit model): body { kind, itemId,
// apply, lockEpoch }. Confirm: 200 { confirmed: { kind, itemId, appliedAt: null } }, one supplier_finish row for the
// job's supplier file (no model change; a repeat keeps the one row). Confirm and apply: the item is set on the model in
// one save (door style and colour: catalogItemId of the cabinets linked to the rendering's tags; counter:
// materialItemId of the tops over them) and 200 { confirmed: { kind, itemId, appliedAt }, cabinets }. 400 invalid_input
// (also hardware with apply: it has no model field), 404 when the job did not suggest that item for that kind, 409
// stale_lock_epoch without the lock, 409 save_conflict when the model changed since it was read, 409 nothing_to_apply
// when no cabinet is linked to apply it to. Skip has no route: nothing is saved. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { applyFinish, confirmFinish } from '../../../../../../server/finish-suggestions/finish-suggestions';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { StorageError } from '../../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../../server/storage/source-files';
import { FINISH_KINDS } from '../../../../../../lib/supplier/finishes';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/finish-suggestions/[suggestionId]';

const bodySchema = z
  .object({
    kind: z.enum(FINISH_KINDS),
    itemId: z.uuid(),
    apply: z.boolean(),
    lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict()
  .refine((b) => !(b.apply && b.kind === 'hardware'));

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; suggestionId: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, suggestionId } = await params;
    const p = await requireApiPermission('add_markup');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'add_markup', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(suggestionId).success) return fail(404, 'suggestion_not_found', 'error.not_found');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const b = body.data;
    if (b.apply) {
      const noModel = requirePermission(p.ctx, 'edit_model', { projectId: id });
      if (noModel) return noModel;
    }
    const client = createSessionClient();
    try {
      await requireSeeCompanyCosts(client, p.session.appUserId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    const input = { projectId: id, jobId: suggestionId, kind: b.kind, itemId: b.itemId, lockEpoch: b.lockEpoch };
    const r = b.apply
      ? await applyFinish(client, { ...input, appUserId: p.session.appUserId })
      : await confirmFinish(client, input);
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch', 'error.stale_lock_epoch');
      if (r.code === 'save_conflict') return fail(409, 'save_conflict', 'error.save_conflict');
      if (r.code === 'nothing_to_apply') return fail(409, 'nothing_to_apply', 'office.supplier.finish_nothing_to_apply');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'suggestion_not_found', 'error.not_found');
    }
    const confirmed = { kind: b.kind, itemId: b.itemId, appliedAt: r.appliedAt };
    return Response.json(
      'cabinets' in r ? { confirmed, cabinets: r.cabinets } : { confirmed },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
