// EZD-111 (vault/plans/EZD-111.md P111 RT2, D-Route order, D-Note, D-Recipient; Q-0700; AC-EZD-111-2 to -6):
// send the project to its client. Order: 401, 403 (no Send to client), 404 (a malformed id or a project out of
// scope), 400 (body), then sendToClient under the member's session (send_to_client checks the switch and scope
// again). The body has `note`, (EZD-719) the optional `set` and (EZD-1215) the composer's ticked `renders`, `sheets`
// (numbers) and `offers` (in order), (EZD-1206) `optionGroups`, which the server freezes; an id not in its list is 400. Any other key, a recipient included, is ignored. 201 `{ send }`, whose link
// is the Copy link and is in no log.
// EZD-1609 (assumptions EZD-1609 Settled "Optional allowance summary"): `allowanceSummary: true` (the composer's box,
// See sell prices only; 403 without it) marks the new send so its selections PDF ends with the Allowance summary page
// (mark_send_allowance_summary). A failed mark is reported and does not fail the send.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { reportError } from '../../../../../server/errors/report';
import { errorType } from '../../../../../server/errors/fingerprint';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { sendToClient } from '../../../../../server/sends/sends';
import { SEND_NOTE_MAX } from '../../../../../lib/sends/sends';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/sends';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

// EZD-719: `set` is the Sheets screen's chosen set (kind, and the sheet_set object id or null for the default).
const bodySchema = z.object({
  note: z.string().max(SEND_NOTE_MAX).nullable().optional(),
  set: z.object({ kind: z.enum(['permit', 'client']), id: z.uuid().nullable() }).nullable().optional(),
  // EZD-1215: the composer's ticks; the server freezes them (server/sends/composer.ts). Offers in the contractor's order.
  renders: z.array(z.uuid()).max(50).optional(),
  sheets: z.array(z.string().min(1).max(20)).max(100).optional(),
  offers: z.array(z.uuid()).max(50).optional(),
  // EZD-1206: the ticked option groups with the upload of their snapshots and each option's spec line by letter;
  // send_to_client freezes the options from the checkpoint and refuses a group or upload it cannot find.
  optionGroups: z
    .array(
      z.object({
        groupId: z.uuid(),
        uploadId: z.uuid(),
        specs: z.partialRecord(z.enum(['A', 'B', 'C']), z.string().min(1).max(200)).optional(),
      }),
    )
    .max(10)
    .optional(),
  allowanceSummary: z.boolean().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('send_to_client');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'send_to_client', { projectId: id });
    if (denied) return denied;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) return fail(400, 'invalid_input');
    const allowanceSummary = parsed.data.allowanceSummary === true;
    if (allowanceSummary && !can(p.ctx, 'see_sell_prices')) {
      return fail(403, 'permission_denied', 'error.not_authorized');
    }

    const client = createSessionClient();
    const result = await sendToClient(client, {
      projectId: id,
      note: parsed.data.note ?? null,
      set: parsed.data.set ?? null,
      ticks:
        parsed.data.renders || parsed.data.sheets || parsed.data.offers || parsed.data.optionGroups
          ? {
              renders: parsed.data.renders ?? [],
              sheets: parsed.data.sheets ?? [],
              offers: parsed.data.offers ?? [],
              optionGroups: (parsed.data.optionGroups ?? []).map((g) => ({
                groupId: g.groupId,
                uploadId: g.uploadId.toLowerCase(),
                specs: { ...(g.specs ?? {}) },
              })),
            }
          : null,
    });
    if (!result.ok) {
      if (result.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (result.code === 'no_client') return fail(400, 'no_client', 'error.send_no_client');
      if (result.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'project_not_found');
    }
    if (allowanceSummary) {
      const { error } = await client.rpc('mark_send_allowance_summary', { p_sent_package: result.send.id });
      if (error) {
        try {
          await reportError(new Error('send_allowance_summary_failed'), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(error) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }
    return Response.json({ send: result.send }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
