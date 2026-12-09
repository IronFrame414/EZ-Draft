// EZD-1105 (AC-EZD-1105-1 "... makes no request to a render provider and saves a render record at cost 0"; 13b R30;
// vault/build/assumptions/EZD-1105.md Settled "Saving the result": "POST /api/projects/[id]/renders/device (needs Run
// photoreal renders) creates the render row server side: tier photoreal, cost_usd 0.00, status running,
// inputs.source 'device', and EZD-1115's visible_object_ids. It returns a signed upload link for full.png. A second
// call marks it done and runs EZD-1101's completion ... The server sets tier and cost; the browser never sends them.
// No allowance charge. Security review"; server/renders/device.ts). Never stored (no-store). No edit lock (S08
// Decision 10). No provider is called on any step.
// POST (Run photoreal renders, project scope):
// - { step: 'start', cameraViewId, designOptionId, style, inputs, visibleObjectIds } → 201 { render: { id, renderNo,
//   upload } }: the running device render and the signed upload for its full.png; render.requested is written.
// - { step: 'complete', renderId } → 200 { render: { id, renderNo, status: 'needs_review' } }: the caller's own running
//   device render whose full.png is uploaded is completed (copies, Needs review, $0.00). 422 render_image_unreadable
//   when the file is not a usable PNG (the render is failed).
// - { step: 'fail', renderId } → 200 { render: { id, status: 'failed' } }: the upload could not be made.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { errorType } from '../../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { emit } from '../../../../../../server/events';
import { can, requireApiPermission } from '../../../../../../server/permissions';
import {
  completeDeviceRender,
  deviceRenderUploaded,
  failDeviceRender,
  startDeviceRender,
  type DeviceRefusal,
} from '../../../../../../server/renders/device';
import { renderFiles } from '../../../../../../server/renders/paths';
import { createSignedUpload, StorageError } from '../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/device';
const EMIT_FAILED = 'render_requested_event_failed';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.discriminatedUnion('step', [
  z.strictObject({
    step: z.literal('start'),
    cameraViewId: z.uuid().nullable(),
    designOptionId: z.uuid().nullable(),
    style: z.string().min(1).max(40).nullable(),
    inputs: z.record(z.string(), z.unknown()),
    visibleObjectIds: z.array(z.uuid()).max(20000),
  }),
  z.strictObject({ step: z.literal('complete'), renderId: z.uuid() }),
  z.strictObject({ step: z.literal('fail'), renderId: z.uuid() }),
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

function refused(code: DeviceRefusal): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'render_not_running' || code === 'render_file_missing')
    return fail(409, code, 'error.invalid_input');
  return fail(404, code, 'error.invalid_input');
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('run_photoreal_renders');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!can(p.ctx, 'run_photoreal_renders', { projectId: id }))
      return fail(403, 'permission_denied', 'error.not_authorized');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const b = body.data;

    if (b.step === 'start') {
      const made = await startDeviceRender(client, {
        projectId: id,
        cameraViewId: b.cameraViewId,
        designOptionId: b.designOptionId,
        style: b.style,
        inputs: b.inputs,
        visibleObjectIds: b.visibleObjectIds,
      });
      if (!made.ok) {
        if (made.code === 'permission_denied')
          return fail(403, 'permission_denied', 'error.not_authorized');
        if (made.code === 'invalid_input') return fail(400, 'invalid_input');
        return fail(404, made.code, 'error.invalid_input');
      }
      const files = renderFiles(
        { tenantId: made.tenantId, projectId: id, renderId: made.renderId },
        'image/png',
      );
      const upload = await createSignedUpload(client, { bucket: 'renders', path: files.full });
      try {
        await emit(
          'render.requested',
          {
            renderId: made.renderId,
            designOptionId: b.designOptionId,
            tier: 'photoreal',
            count: 1,
          },
          { tenantId: made.tenantId, projectId: id, actorId: p.session.appUserId },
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
        { render: { id: made.renderId, renderNo: made.renderNo, upload } },
        { status: 201, headers },
      );
    }

    if (b.step === 'fail') {
      const r = await failDeviceRender(client, b.renderId);
      if (!r.ok) return refused(r.code);
      return Response.json(
        { render: { id: b.renderId, status: 'failed' } },
        { status: 200, headers },
      );
    }

    const up = await deviceRenderUploaded(client, b.renderId);
    if (!up.ok) return refused(up.code);
    if (up.ref.projectId !== id) return fail(404, 'render_not_found', 'error.invalid_input');
    const done = await completeDeviceRender(up.ref);
    if (!done.ok) {
      if (done.code === 'render_not_running') return fail(409, done.code, 'error.invalid_input');
      return fail(422, done.code, 'error.invalid_input');
    }
    return Response.json(
      { render: { id: up.ref.renderId, renderNo: up.ref.renderNo, status: 'needs_review' } },
      { status: 200, headers },
    );
  } catch (e) {
    return failure(e);
  }
}
