// EZD-1110 (S08 States "Render failed: row shows error and Retry; not counted against the allowance", "Permission-
// denied: tiers and actions the user lacks are hidden", "Locked / view-only: renders run normally; no edit lock
// needed"; vault/build/assumptions/EZD-1101.md Settled "Status flow": Retry puts a failed row back to pending with a new
// job). POST (any Run <tier> renders; public.retry_render checks the render's own tier switch, company and scope):
// 202 { renderId, jobId }; 403 without the tier's switch; 404 for a render not in this project; 409 when the render is
// not failed. No body.
// EZD-1714 (AC-EZD-1714-2, -4): Retry queues the render again, so its credits are decided again: 403 render_trial for
// a company in its trial; 409 render_extra_confirm when the render would now be an extra (no credits left, or the $3
// cap reached). An extra needs its confirm every time and Retry has none, so it is started again from Render setup.
// EZD-3149 (AC-EZD-3149-1; server/renders/ai-switch.ts): with AI client renders off, Retry of a non-bundle render
// answers 409 ai_renders_off and the render stays failed; a bundle render's Retry is not gated.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { aiRendersOffResponse, aiRendersOn, isBundleInputs } from '../../../../../../../server/renders/ai-switch';
import { retryRender } from '../../../../../../../server/renders/renders';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/retry';
const RENDER_KEYS = ['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'] as const;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; renderId: string }> };

export async function POST(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission(RENDER_KEYS);
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(renderId).success)
      return fail(404, 'render_not_found', 'error.invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    // The render must be this project's (retry_render checks company and scope only).
    const { data, error } = await client
      .from('render')
      .select('id, inputs')
      .eq('project_id', id)
      .eq('id', renderId)
      .maybeSingle();
    if (error) throw error;
    if (data === null) return fail(404, 'render_not_found', 'error.invalid_input');
    if (!isBundleInputs(data.inputs) && !aiRendersOn()) return aiRendersOffResponse();
    const r = await retryRender(client, renderId);
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'render_trial') return fail(403, 'render_trial', 'office.render_setup.trial');
      if (r.code === 'render_extra_confirm')
        return fail(409, 'render_extra_confirm', 'office.render_setup.extra.refused');
      if (r.code === 'render_not_failed')
        return fail(409, 'render_not_failed', 'error.invalid_input');
      return fail(404, 'render_not_found', 'error.invalid_input');
    }
    return Response.json({ renderId: r.renderId, jobId: r.jobId }, { status: 202, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
