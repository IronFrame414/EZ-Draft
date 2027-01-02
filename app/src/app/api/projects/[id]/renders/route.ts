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
// EZD-3144 (AC-EZD-3144-3; 20261231120000_render_bundle_wait.sql): workerWaiting: true when the project has a Queued
// bundle render and the company has no worker online (it waits for one); the key is absent otherwise.
// POST (the tier's Run <tier> renders, project scope; no lock):
// - { step: 'start', tier, count 1–4, cameraViewId, sitePhotoId, designOptionId, style, instructions, inputs, guide,
//   mask, previousRenderId? } → 201 { renders: [{ id, renderNo, guideUpload?, maskUpload? }] }: `count` renders made pending with no job
//   (public.request_render p_queue false), each with signed uploads for its guide image and mask when asked for.
// - { step: 'queue', renderIds, mask, count } → 202 { renders: [{ id, jobId }] }: each render's mask is set when one was
//   uploaded, then it is queued (public.queue_render) and render.requested is written (EZD-1118: with the render's
//   design option, so Render A/B/C writes one per option). A failed emit is reported and does not fail the request.
// EZD-1714 (Q-0372; AC-EZD-1714-1..5; server/renders/credits.ts): for a company on credits GET also sends `credits`
// (the month's credit lines, never a provider cost), each card's `credits` per render, and no tier price or allowance
// (credits replace dollars for it; the provider cost is shown only to the operator); a trialing company gets
// { credits: { mode: 'trial' } }. Worth Properties and a company with no billing account get no `credits` key.
// - { step: 'quote', tier, count 1–12 } → 200 { quote }: what the press would use (Render A/B/C quotes all options).
// - start and queue take confirmExtra: start refuses 403 render_trial, or 409 render_extra_confirm { extraUsd } when
//   any of the renders would be extra and confirmExtra is not true (nothing is made); queue decides each render
//   (public.render_credit_assign) before it is queued, with the same refusals.
// EZD-3137 (2.5D build spec "Flow of one render" step 2; AC-EZD-3137-2; 20261225210000_render_bundle.sql): start with
//   bundle: true also answers each render's bundleUpload { gltf, materials }, signed uploads for
//   bundle/model.glb and bundle/materials.json in its own folder; queue with bundle: true records each render's bundle
//   (public.set_render_bundle, refused 409 render_bundle_missing until both files are in) before it is queued.
// EZD-3138 (AC-EZD-3138-3; 20261226120000_render_bundle_scene.sql): bundleUpload also signs bundle/scene.json (the
//   lights, camera and output size, lib/renders/scene.ts), and set_render_bundle needs all three files. Before any
//   render of the step is decided or queued, each one's scene.json is read and checked against its schema
//   (lib/renders/scene-schema.ts); one missing or not valid refuses the step 400 render_scene_invalid, nothing queued.
// EZD-3145 (2.5D build spec "Image rules"; AC-EZD-3145-1, -3; 20261231200000_render_quality.sql): queue with bundle: true
//   also takes quality ('preview' or 'final', lib/renders/quality.ts); without one the step is refused 400
//   render_quality_missing, and quality without bundle 400 invalid_input. Each scene.json's output must be that level's
//   width and sample count (else 400 render_scene_invalid), and set_render_bundle records the level on the render.
// - { step: 'redo', renderId, confirmExtra } → 202 { renders: [{ id, jobId, renderNo }] }: Redo, a new render with the
//   source's input and settings (server/renders/regenerate.ts), free once after an extra render, else as any render.
// EZD-3149 (AC-EZD-3149-1, -2; server/renders/ai-switch.ts): with AI client renders off, start and queue without
//   bundle: true and redo of a non-bundle render answer 409 ai_renders_off before any credit is quoted or row is made;
//   GET sends no tier price, no credits per card and no dollar allowance (the tier cards stay, so the bundle press
//   keeps its tier's permission). quote and the company's credits answer stay: the bundle press reads them.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import {
  can,
  requireApiPermission,
  requirePermission,
  type Permitted,
} from '../../../../../server/permissions';
import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { RENDER_QUALITIES } from '../../../../../lib/renders/quality';
import { bundleFiles, renderFiles } from '../../../../../server/renders/paths';
import {
  MAX_RENDER_COUNT,
  queueRender,
  RENDER_TIERS,
  requestRenders,
  renderSceneValid,
  setRenderBundle,
  setRenderMask,
  type RenderTier,
} from '../../../../../server/renders/renders';
import { loadAllowanceLeft } from '../../../../../server/renders/allowance';
import {
  aiRendersOffResponse,
  aiRendersOn,
  isBundleInputs,
} from '../../../../../server/renders/ai-switch';
import {
  assignRenderCredits,
  creditRefusal,
  loadRenderCredits,
  quoteRenderCredits,
  type AssignResult,
} from '../../../../../server/renders/credits';
import { regenerate } from '../../../../../server/renders/regenerate';
import { TIER_CREDITS } from '../../../../../lib/render-settings/credits';
import { loadWorkerOffline, loadWorkerWaiting } from '../../../../../server/renders/worker';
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

// Render A/B/C: three options of up to four images each.
const MAX_QUOTE_COUNT = 12;

const extraConfirm = (extraUsd: number) =>
  Response.json(
    {
      error: { code: 'render_extra_confirm', message_key: 'office.render_setup.extra.refused' },
      extraUsd,
    },
    { status: 409, headers },
  );

function assignRefusal(a: Exclude<AssignResult, { ok: true }>): Response {
  if (a.code === 'render_trial') return fail(403, 'render_trial', 'office.render_setup.trial');
  if (a.code === 'render_extra_confirm') return extraConfirm(a.extraUsd);
  if (a.code === 'render_already_queued') return fail(409, a.code, 'error.invalid_input');
  return fail(404, a.code, 'error.invalid_input');
}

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
    // EZD-1714: the member confirmed "This render is extra: $N on your next bill" for this press.
    confirmExtra: z.boolean().optional(),
    // EZD-3137: a bundle render (its glTF and materials file are uploaded to its folder's bundle/).
    bundle: z.boolean().optional(),
  }),
  z.strictObject({
    step: z.literal('queue'),
    renderIds: z.array(z.uuid()).min(1).max(MAX_RENDER_COUNT),
    mask: z.boolean(),
    confirmExtra: z.boolean().optional(),
    // EZD-3137: each render's bundle is recorded before it is queued.
    bundle: z.boolean().optional(),
    // EZD-3145: a bundle render's quality level, recorded with its bundle.
    quality: z.enum(RENDER_QUALITIES).optional(),
  }),
  z.strictObject({
    step: z.literal('quote'),
    tier: z.enum(RENDER_TIERS),
    count: z.number().int().min(1).max(MAX_QUOTE_COUNT),
  }),
  z.strictObject({
    step: z.literal('redo'),
    renderId: z.uuid(),
    confirmExtra: z.boolean().optional(),
  }),
]);

type Ctx = { params: Promise<{ id: string }> };

async function failure(e: unknown): Promise<Response> {
  if (e instanceof StorageError) {
    if (e.code === 'upload_refused' || e.code === 'permission_denied')
      return fail(403, 'permission_denied', 'error.not_authorized');
    if (e.code === 'invalid_input') return fail(400, 'invalid_input');
  }
  // EZD-1714: the database's refusal when a render is queued (the credits it was decided against are gone, or the
  // trial): the same answers as the decision's.
  const credit = typeof e === 'object' && e !== null ? creditRefusal(e as { code?: string }) : null;
  if (credit !== null) return assignRefusal(credit);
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
    // EZD-3149: the dollar and credit lines serve only the AI path.
    const ai = aiRendersOn();
    const costs = ai && can(p.ctx, 'see_company_costs');
    const [cards, allowanceLeft, workerOffline, workerWaiting, credits] = await Promise.all([
      loadTierCards(client, {
        canRun: (tier) => can(p.ctx, RUN_KEY[tier], { projectId: id }),
        costs,
      }),
      costs ? loadAllowanceLeft(client) : Promise.resolve(undefined),
      loadWorkerOffline(client),
      loadWorkerWaiting(client, id),
      loadRenderCredits(client),
    ]);
    // EZD-1714: a company on credits sees credits, never the tier's provider price or the dollar allowance.
    const onCredits = credits.mode !== 'none';
    const tiers = onCredits
      ? cards.map((card) => {
          const c = ai ? { ...card, credits: TIER_CREDITS[card.tier] } : { ...card };
          delete c.costUsd;
          return c;
        })
      : cards;
    const allowanceLeftUsd = onCredits ? undefined : allowanceLeft;
    return Response.json(
      {
        tiers,
        ...(allowanceLeftUsd === undefined ? {} : { allowanceLeftUsd }),
        ...(workerOffline ? { workerOffline: true } : {}),
        ...(workerWaiting ? { workerWaiting: true } : {}),
        // EZD-2240 (AC-EZD-2240-3): the waiting note links to Settings > Render worker for a member who may open it.
        ...(workerWaiting && can(p.ctx, 'settings_render_models') ? { workerSetupLink: true } : {}),
        ...(onCredits ? { credits } : {}),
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
    // EZD-3149: only a bundle render is made or queued while AI client renders are off.
    if ((b.step === 'start' || b.step === 'queue') && b.bundle !== true && !aiRendersOn())
      return aiRendersOffResponse();

    if (b.step === 'start') {
      if (!can(p.ctx, RUN_KEY[b.tier], { projectId: id })) {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      // A render has one source (render_one_source); a site photo's own guide is its display copy (the job falls back
      // to it), so a photo render uploads no guide.
      if (b.cameraViewId !== null && b.sitePhotoId !== null) return fail(400, 'invalid_input');
      // EZD-3137: a bundle render is of the model; a site photo has no model to export.
      if (b.bundle === true && b.sitePhotoId !== null) return fail(400, 'invalid_input');
      // Only public.set_render_bundle writes the bundle keys (after both files are uploaded); the database refuses them too.
      if ('renderKind' in b.inputs || 'bundle' in b.inputs) return fail(400, 'invalid_input');
      // EZD-1714: a trialing company cannot render; an extra needs the confirm (nothing is made without it).
      const quote = await quoteRenderCredits(client, { tier: b.tier, count: b.count });
      if (quote.mode === 'trial') return fail(403, 'render_trial', 'office.render_setup.trial');
      if (quote.mode === 'credits' && quote.extraCount > 0 && b.confirmExtra !== true)
        return extraConfirm(quote.extraUsd);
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
          ...(b.bundle === true ? { bundleUpload: await bundleUploads(client, tenantId, id, r.renderId) } : {}),
        });
      }
      return Response.json({ renders }, { status: 201, headers });
    }

    if (b.step === 'quote') {
      if (!can(p.ctx, RUN_KEY[b.tier], { projectId: id })) {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      const quote = await quoteRenderCredits(client, { tier: b.tier, count: b.count });
      return Response.json({ quote }, { status: 200, headers });
    }

    if (b.step === 'redo') return redo(client, p, id, b.renderId, b.confirmExtra === true);

    // Every render must be one of this project's (queue_render checks company and scope only), read before any write.
    const rows = await renderRows(client, b.renderIds, id);
    if (b.renderIds.some((r) => !rows.has(r))) {
      return fail(404, 'render_not_found', 'error.invalid_input');
    }
    // EZD-3145: a bundle render has a quality level; no other has one.
    if (b.bundle === true && b.quality === undefined)
      return fail(400, 'render_quality_missing', 'error.invalid_input');
    if (b.bundle !== true && b.quality !== undefined) return fail(400, 'invalid_input');
    // EZD-3138: every render's scene.json is checked before any is decided or queued. EZD-3145: at its level's size.
    if (b.bundle === true) {
      const quality = b.quality;
      const valid = await Promise.all(
        b.renderIds.map((renderId) =>
          renderSceneValid(
            client,
            { tenantId: rows.get(renderId)!.tenantId, projectId: id, renderId },
            quality,
          ),
        ),
      );
      if (valid.includes(false)) return fail(400, 'render_scene_invalid', 'error.invalid_input');
    }
    // EZD-1714: what each render uses, decided before any is queued.
    const assigned = await assignRenderCredits(client, {
      renderIds: b.renderIds,
      confirmExtra: b.confirmExtra === true,
    });
    if (!assigned.ok) return assignRefusal(assigned);
    const queued: { id: string; jobId: string }[] = [];
    for (const renderId of b.renderIds) {
      if (b.mask) {
        const m = await setRenderMask(client, renderId);
        if (!m.ok) return queueRefusal(m.code);
      }
      if (b.bundle === true) {
        const set = await setRenderBundle(client, renderId, b.quality ?? null);
        if (!set.ok) return queueRefusal(set.code);
      }
      const q = await queueRender(client, renderId);
      if (!q.ok) return queueRefusal(q.code);
      queued.push({ id: q.renderId, jobId: q.jobId });
    }
    for (const r of queued) {
      const row = rows.get(r.id);
      if (row === undefined) continue;
      await emitRequested(
        {
          renderId: r.id,
          designOptionId: row.designOptionId,
          tier: row.tier,
          count: b.renderIds.length,
        },
        { tenantId: row.tenantId, projectId: id, actorId: p.session.appUserId },
      );
    }
    return Response.json({ renders: queued }, { status: 202, headers });
  } catch (e) {
    return failure(e);
  }
}

async function emitRequested(
  payload: { renderId: string; designOptionId: string | null; tier: RenderTier; count: number },
  ctx: { tenantId: string; projectId: string; actorId: string },
): Promise<void> {
  try {
    await emit('render.requested', payload, ctx);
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

// EZD-1714 (Q-0372 "an extra (paid) render gets one free redo with the same input and settings; a redo of an included
// render uses credits"): the source's settings, guide image and mask as they are (Regenerate's copy), decided before it
// is queued with the source as redo_of. A render the member cannot see answers 404; a tier they may not run 403.
async function redo(
  client: ReturnType<typeof createSessionClient>,
  p: Permitted,
  projectId: string,
  sourceId: string,
  confirmExtra: boolean,
): Promise<Response> {
  const { data: src, error } = await client
    .from('render')
    .select('id, tier, inputs')
    .eq('project_id', projectId)
    .eq('id', sourceId)
    .maybeSingle();
  if (error) throw error;
  if (src === null) return fail(404, 'render_not_found', 'error.invalid_input');
  if (!isBundleInputs(src.inputs) && !aiRendersOn()) return aiRendersOffResponse();
  const tier = src.tier as RenderTier;
  if (!can(p.ctx, RUN_KEY[tier], { projectId })) {
    return fail(403, 'permission_denied', 'error.not_authorized');
  }
  const quote = await quoteRenderCredits(client, { tier, count: 1, redoOf: sourceId });
  if (quote.mode === 'trial') return fail(403, 'render_trial', 'office.render_setup.trial');
  if (quote.mode === 'credits' && quote.extraCount > 0 && !confirmExtra)
    return extraConfirm(quote.extraUsd);
  let refused: Response | null = null;
  const r = await regenerate(client, {
    projectId,
    sourceId,
    beforeQueue: async (renderId) => {
      const a = await assignRenderCredits(client, {
        renderIds: [renderId],
        confirmExtra,
        redoOf: sourceId,
      });
      if (a.ok) return true;
      refused = assignRefusal(a);
      return false;
    },
  });
  if (refused !== null) return refused;
  if (!r.ok) {
    if (r.code === 'permission_denied')
      return fail(403, 'permission_denied', 'error.not_authorized');
    if (r.code === 'render_not_finished') return fail(409, r.code, 'error.invalid_input');
    if (r.code === 'invalid_input') return fail(400, 'invalid_input');
    return fail(404, 'render_not_found', 'error.invalid_input');
  }
  await emitRequested(
    { renderId: r.renderId, designOptionId: r.designOptionId, tier: r.tier, count: 1 },
    { tenantId: r.tenantId, projectId, actorId: p.session.appUserId },
  );
  return Response.json(
    { renders: [{ id: r.renderId, jobId: r.jobId, renderNo: r.renderNo }] },
    { status: 202, headers },
  );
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

// EZD-3137: a bundle render's two signed uploads, in its own folder's bundle/.
async function bundleUploads(
  client: ReturnType<typeof createSessionClient>,
  tenantId: string,
  projectId: string,
  renderId: string,
) {
  const files = bundleFiles({ tenantId, projectId, renderId });
  return {
    gltf: await createSignedUpload(client, { bucket: 'renders', path: files.gltf }),
    materials: await createSignedUpload(client, { bucket: 'renders', path: files.materials }),
    scene: await createSignedUpload(client, { bucket: 'renders', path: files.scene }),
  };
}

function queueRefusal(
  code:
    | 'permission_denied'
    | 'render_not_found'
    | 'render_already_queued'
    | 'render_mask_missing'
    | 'render_bundle_missing'
    | 'render_quality_missing'
    | 'invalid_input',
): Response {
  if (code === 'invalid_input') return fail(400, 'invalid_input');
  if (code === 'render_quality_missing') return fail(400, code, 'error.invalid_input');
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'render_already_queued') return fail(409, code, 'error.invalid_input');
  if (code === 'render_mask_missing') return fail(409, code, 'error.invalid_input');
  if (code === 'render_bundle_missing') return fail(409, code, 'error.invalid_input');
  return fail(404, code, 'error.invalid_input');
}
