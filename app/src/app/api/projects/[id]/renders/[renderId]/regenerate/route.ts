// EZD-1113 (S08b Permissions "Mark area to fix, Fix marked area, Regenerate: the render permission for the tier used";
// S08b Controls "Fix marked area", "Regenerate"; S08b Validation "Fix marked area requires a mask"; S08b Events
// "render.requested (new) on Fix marked area or Regenerate"; S08 Controls "Rerun with tweak"; AC-EZD-1113-1, -2;
// vault/build/assumptions/EZD-1113.md). A new render from this one (server/renders/regenerate.ts). Never stored.
// GET (View projects, project scope): 200 the render's settings for Rerun with tweak (a new Render setup).
// POST (a Run <tier> renders switch; public.request_render checks the source tier's own switch, company and scope; no
// edit lock):
// - { mode: 'regenerate' } → 202 { renderId, renderNo, jobId }: the same settings, queued.
// - { mode: 'fix', step: 'start', instructions } → 201 { renderId, renderNo, maskUpload, frame }: made pending with the
//   source's output as its guide; the browser uploads the mask (white where painted) at `frame`'s size.
// - { mode: 'fix', step: 'queue', renderId } → 202 { renderId, renderNo, jobId }: its mask set and queued; 409
//   render_mask_missing with no mask uploaded.
// render.requested is written for each queued render; a failed emit is reported and does not fail the request.
// 403 without the tier's switch; 404 for a render not in this project; 409 render_not_finished for a render with no
// image yet.
// EZD-3149 (AC-EZD-3149-1; server/renders/ai-switch.ts): with AI client renders off, Fix marked area and Regenerate of a
// non-bundle render answer 409 ai_renders_off (no render is made), and GET answers 404 for a non-bundle render.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { errorType } from '../../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { aiRendersOffResponse } from '../../../../../../../server/renders/ai-switch';
import { creditRefusal } from '../../../../../../../server/renders/credits';
import {
  FIX_INSTRUCTION_MAX,
  queueFix,
  regenerate,
  renderSettings,
  startFix,
  type RegenerateResult,
} from '../../../../../../../server/renders/regenerate';
import { StorageError } from '../../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/regenerate';
const EMIT_FAILED = 'render_requested_event_failed';
const RENDER_KEYS = ['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'] as const;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.union([
  z.strictObject({ mode: z.literal('regenerate') }),
  z.strictObject({
    mode: z.literal('fix'),
    step: z.literal('start'),
    instructions: z.string().max(FIX_INSTRUCTION_MAX).nullable(),
  }),
  z.strictObject({ mode: z.literal('fix'), step: z.literal('queue'), renderId: z.uuid() }),
]);

type Ctx = { params: Promise<{ id: string; renderId: string }> };

const ids = (id: string, renderId: string): boolean =>
  z.uuid().safeParse(id).success && z.uuid().safeParse(renderId).success;

function refusal(code: Extract<RegenerateResult, { ok: false }>['code']): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'invalid_input') return fail(400, 'invalid_input');
  if (code === 'ai_renders_off') return aiRendersOffResponse();
  if (code === 'render_not_finished' || code === 'render_already_queued' || code === 'render_mask_missing')
    return fail(409, code, 'error.invalid_input');
  return fail(404, 'render_not_found', 'error.invalid_input');
}

async function failure(e: unknown): Promise<Response> {
  // EZD-1714: the database's credit backstop (a trialing company; an extra, which only Generate and Redo confirm).
  const credit = typeof e === 'object' && e !== null ? creditRefusal(e as { code?: string }) : null;
  if (credit?.code === 'render_trial') return fail(403, 'render_trial', 'office.render_setup.trial');
  if (credit?.code === 'render_extra_confirm') return fail(409, 'render_extra_confirm', 'office.render_setup.extra.refused');
  if (e instanceof StorageError && (e.code === 'upload_refused' || e.code === 'permission_denied'))
    return fail(403, 'permission_denied', 'error.not_authorized');
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

async function requested(
  r: Extract<RegenerateResult, { ok: true }>,
  projectId: string,
  actorId: string,
): Promise<void> {
  try {
    await emit(
      'render.requested',
      { renderId: r.renderId, designOptionId: r.designOptionId, tier: r.tier, count: 1 },
      { tenantId: r.tenantId, projectId, actorId },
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
}

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!ids(id, renderId)) return fail(404, 'render_not_found', 'error.invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const settings = await renderSettings(createSessionClient(), { projectId: id, sourceId: renderId });
    if (settings === null) return fail(404, 'render_not_found', 'error.invalid_input');
    return Response.json(settings, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission(RENDER_KEYS);
    if (p instanceof Response) return p;
    if (!ids(id, renderId)) return fail(404, 'render_not_found', 'error.invalid_input');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const b = body.data;
    const o = { projectId: id, sourceId: renderId };

    if (b.mode === 'fix' && b.step === 'start') {
      const r = await startFix(client, { ...o, instructions: b.instructions });
      if (!r.ok) return refusal(r.code);
      return Response.json(
        { renderId: r.renderId, renderNo: r.renderNo, maskUpload: r.maskUpload, frame: r.frame },
        { status: 201, headers },
      );
    }
    const r =
      b.mode === 'regenerate'
        ? await regenerate(client, o)
        : await queueFix(client, { ...o, renderId: b.renderId });
    if (!r.ok) return refusal(r.code);
    await requested(r, id, p.session.appUserId);
    return Response.json(
      { renderId: r.renderId, renderNo: r.renderNo, jobId: r.jobId },
      { status: 202, headers },
    );
  } catch (e) {
    return failure(e);
  }
}
