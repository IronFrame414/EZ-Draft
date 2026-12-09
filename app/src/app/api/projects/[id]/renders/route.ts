// EZD-1109 (S08 Controls "Quality: Fast / Standard / Photoreal", "Generate · [$ estimate] | Queues the render job with
// angle, model version, option, style, direction inputs, tier. One image per run unless the instruction asks for
// more. | Disabled until an angle is chosen. Hidden without the tier's permission. No spending block."; S08
// Permissions; Decision 10 "Running renders does not need the edit lock"; AC-EZD-1109-1, -2; vault/build/assumptions/
// EZD-1109.md; EZD-1101 Settled "Storage"; EZD-1103 Settled "Image count 1–4"). Never stored (no-store).
// GET (View projects, project scope): 200 { tiers: TierCard[] }, only the tiers the viewer may run; each tier's price
// only with See company costs (server/renders/tier-estimate.ts). EZD-1117: with See company costs also
// allowanceLeftUsd, the company's render allowance balance (null: no allowance set); the key is absent without it.
// EZD-1104a (vault/build/assumptions/EZD-1104a.md Settled "a note shows on the Render screen"): workerOffline: true
// when Use local worker first is on and the company's connected worker is offline; the key is absent otherwise.
// POST (the tier's Run <tier> renders, project scope; no lock):
// - { step: 'start', tier, count 1–4, cameraViewId, sitePhotoId, designOptionId, style, instructions, inputs, guide,
//   mask, previousRenderId? } → 201 { renders: [{ id, renderNo, guideUpload?, maskUpload? }] }: `count` renders made pending with no job
//   (public.request_render p_queue false), each with signed uploads for its guide image and mask when asked for.
// - { step: 'queue', renderIds, mask, count } → 202 { renders: [{ id, jobId }] }: each render's mask is set when one was
//   uploaded, then it is queued (public.queue_render) and render.requested is written (EZD-1118: with the render's
//   design option, so Render A/B/C writes one per option). A failed emit is reported and does not fail the request.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { renderFiles } from '../../../../../server/renders/paths';
import {
  MAX_RENDER_COUNT,
  queueRender,
  RENDER_TIERS,
  requestRenders,
  setRenderMask,
  type RenderTier,
} from '../../../../../server/renders/renders';
import { loadAllowanceLeft } from '../../../../../server/renders/allowance';
import { loadWorkerOffline } from '../../../../../server/renders/worker';
import { loadTierCards } from '../../../../../server/renders/tier-estimate';
import { createSignedUpload, StorageError } from '../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders';
const EMIT_FAILED = 'render_requested_event_failed';

const RUN_KEY: Record<RenderTier, PermissionKey> = {
  fast: 'run_fast_renders',
  standard: 'run_standard_renders',
  photoreal: 'run_photoreal_renders',
};
const RENDER_KEYS = [RUN_KEY.fast, RUN_KEY.standard, RUN_KEY.photoreal] as const;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.discriminatedUnion('step', [
  z.strictObject({
    step: z.literal('start'),
    tier: z.enum(RENDER_TIERS),
    count: z.number().int().min(1).max(MAX_RENDER_COUNT),
    cameraViewId: z.uuid().nullable(),
    sitePhotoId: z.uuid().nullable(),
    designOptionId: z.uuid().nullable(),
    style: z.string().min(1).max(40).nullable(),
    instructions: z.string().min(1).max(4000).nullable(),
    inputs: z.record(z.string(), z.unknown()),
    guide: z.boolean(),
    mask: z.boolean(),
    // EZD-1113 (S08 Controls "Rerun with tweak"): the render the setup's settings were copied from.
    previousRenderId: z.uuid().optional(),
    // EZD-1115 (Settled "visible_object_ids at request"): the objects the angle shows; the database keeps the
    // project's own (render.visible_object_ids holds at most 20,000).
    visibleObjectIds: z.array(z.uuid()).max(20000).optional(),
  }),
  z.strictObject({
    step: z.literal('queue'),
    renderIds: z.array(z.uuid()).min(1).max(MAX_RENDER_COUNT),
    mask: z.boolean(),
  }),
]);

type Ctx = { params: Promise<{ id: string }> };

async function failure(e: unknown): Promise<Response> {
  if (e instanceof StorageError) {
    if (e.code === 'upload_refused' || e.code === 'permission_denied')
      return fail(403, 'permission_denied', 'error.not_authorized');
    if (e.code === 'invalid_input') return fail(400, 'invalid_input');
  }
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const costs = can(p.ctx, 'see_company_costs');
    const [tiers, allowanceLeftUsd, workerOffline] = await Promise.all([
      loadTierCards(client, {
        canRun: (tier) => can(p.ctx, RUN_KEY[tier], { projectId: id }),
        costs,
      }),
      costs ? loadAllowanceLeft(client) : Promise.resolve(undefined),
      loadWorkerOffline(client),
    ]);
    return Response.json(
      {
        tiers,
        ...(allowanceLeftUsd === undefined ? {} : { allowanceLeftUsd }),
        ...(workerOffline ? { workerOffline: true } : {}),
      },
      { status: 200, headers },
    );
  } catch (e) {
    return failure(e);
  }
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission(RENDER_KEYS);
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const b = body.data;

    if (b.step === 'start') {
      if (!can(p.ctx, RUN_KEY[b.tier], { projectId: id })) {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      // A render has one source (render_one_source); a site photo's own guide is its display copy (the job falls back
      // to it), so a photo render uploads no guide.
      if (b.cameraViewId !== null && b.sitePhotoId !== null) return fail(400, 'invalid_input');
      const made = await requestRenders(
        client,
        {
          projectId: id,
          tier: b.tier,
          cameraViewId: b.cameraViewId,
          sitePhotoId: b.sitePhotoId,
          designOptionId: b.designOptionId,
          style: b.style,
          instructions: b.instructions,
          inputs: b.inputs,
          ...(b.previousRenderId === undefined ? {} : { previousRenderId: b.previousRenderId }),
          ...(b.visibleObjectIds === undefined ? {} : { visibleObjectIds: b.visibleObjectIds }),
          queue: false,
        },
        b.count,
      );
      if (!made.ok) {
        if (made.code === 'permission_denied')
          return fail(403, 'permission_denied', 'error.not_authorized');
        if (made.code === 'invalid_input') return fail(400, 'invalid_input');
        return fail(404, made.code, 'error.invalid_input');
      }
      const rows = await renderRows(
        client,
        made.renders.map((r) => r.renderId),
        id,
      );
      const renders = [];
      for (const r of made.renders) {
        const tenantId = rows.get(r.renderId)?.tenantId;
        if (tenantId === undefined) return fail(404, 'render_not_found', 'error.invalid_input');
        const files = renderFiles({ tenantId, projectId: id, renderId: r.renderId }, 'image/png');
        renders.push({
          id: r.renderId,
          renderNo: r.renderNo,
          ...(b.guide
            ? {
                guideUpload: await createSignedUpload(client, {
                  bucket: 'renders',
                  path: files.guide,
                }),
              }
            : {}),
          ...(b.mask
            ? {
                maskUpload: await createSignedUpload(client, {
                  bucket: 'renders',
                  path: files.mask,
                }),
              }
            : {}),
        });
      }
      return Response.json({ renders }, { status: 201, headers });
    }

    // Every render must be one of this project's (queue_render checks company and scope only), read before any write.
    const rows = await renderRows(client, b.renderIds, id);
    if (b.renderIds.some((r) => !rows.has(r))) {
      return fail(404, 'render_not_found', 'error.invalid_input');
    }
    const queued: { id: string; jobId: string }[] = [];
    for (const renderId of b.renderIds) {
      if (b.mask) {
        const m = await setRenderMask(client, renderId);
        if (!m.ok) return queueRefusal(m.code);
      }
      const q = await queueRender(client, renderId);
      if (!q.ok) return queueRefusal(q.code);
      queued.push({ id: q.renderId, jobId: q.jobId });
    }
    for (const r of queued) {
      const row = rows.get(r.id);
      if (row === undefined) continue;
      try {
        await emit(
          'render.requested',
          {
            renderId: r.id,
            designOptionId: row.designOptionId,
            tier: row.tier,
            count: b.renderIds.length,
          },
          { tenantId: row.tenantId, projectId: id, actorId: p.session.appUserId },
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
    return Response.json({ renders: queued }, { status: 202, headers });
  } catch (e) {
    return failure(e);
  }
}

// The project's renders among `ids`, with their company, tier and design option (EZD-1118: render.requested names the
// option), read under the member's session (render RLS).
async function renderRows(
  client: ReturnType<typeof createSessionClient>,
  ids: readonly string[],
  projectId: string,
): Promise<Map<string, { tenantId: string; tier: RenderTier; designOptionId: string | null }>> {
  const { data, error } = await client
    .from('render')
    .select('id, tenant_id, tier, design_option_id')
    .eq('project_id', projectId)
    .in('id', ids);
  if (error) throw error;
  return new Map(
    (data ?? []).map((r) => [
      r.id,
      {
        tenantId: r.tenant_id,
        tier: r.tier as RenderTier,
        designOptionId: r.design_option_id ?? null,
      },
    ]),
  );
}

function queueRefusal(
  code: 'permission_denied' | 'render_not_found' | 'render_already_queued' | 'render_mask_missing',
): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'render_already_queued') return fail(409, code, 'error.invalid_input');
  if (code === 'render_mask_missing') return fail(409, code, 'error.invalid_input');
  return fail(404, code, 'error.invalid_input');
}
