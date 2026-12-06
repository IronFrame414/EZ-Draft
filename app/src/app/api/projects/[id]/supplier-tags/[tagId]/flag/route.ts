// EZD-919 (S12 Controls "Keep plan, flag to supplier | Inspector | Keeps plan; sends a note to the supplier with the plan
// box and field measure | Emailed to the supplier contact on the supplier file, with a Copy link button"; S12
// Permissions "Keep plan, flag to supplier: Flag to supplier"; Decisions 1, 6, 9; S12 Events "supplier_mismatch.flagged
// (new)"; Q-0323; Q-0701 the sender's copy; AC-EZD-919-2; vault/build/assumptions/EZD-919.md Settled "Keep plan, flag to
// supplier", "Copy link", "supplier_mismatch.flagged").
// POST (Flag to supplier; See company costs, as the list, since the note quotes the order line): no body; 200
// { flaggedAt, link, emailSent }: the note is emailed to the supplier contact (the sender gets a copy), logged on the
// tag and the mismatch is kept. `link` (Copy link) is returned only here. 409 no_supplier_email when the file has no
// supplier email; 404 for a tag that is not there. Each flag emits supplier_mismatch.flagged (event log only). Never
// stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { errorType } from '../../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { StorageError } from '../../../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../../../server/storage/source-files';
import { flagToSupplier } from '../../../../../../../server/supplier-tags/mismatch';
import { readSupplierPlan } from '../../../../../../../server/supplier-tags/plan';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags/[tagId]/flag';
const EMIT_FAILED = 'supplier_mismatch_flagged_emit_failed';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; tagId: string }> };

export async function POST(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, tagId } = await params;
    const p = await requireApiPermission('flag_to_supplier');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'flag_to_supplier', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(tagId).success) return fail(404, 'tag_not_found', 'error.not_found');
    const client = createSessionClient();
    try {
      await requireSeeCompanyCosts(client, p.session.appUserId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    const plan = await readSupplierPlan(client, id);
    const r = await flagToSupplier(client, { projectId: id, tagId, plan });
    if (!r.ok) {
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'no_supplier_email') return fail(409, 'no_supplier_email', 'office.supplier.flag_no_email');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'tag_not_found', 'error.not_found');
    }
    // supplier_mismatch.flagged on each flag, after the commit; a failed write is reported and the flag stands.
    try {
      await emit(
        'supplier_mismatch.flagged',
        { tagId, sentPackageId: r.sentPackageId },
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
    return Response.json(
      { flaggedAt: r.flaggedAt, link: r.link, emailSent: r.emailSent },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
