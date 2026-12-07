// EZD-1106 (S08 Controls "Site photo drop zone / browse", "Uploaded photo row"; S08 Permissions "View setup ...: View
// projects", "Upload a site photo: any of the three render permissions"; S08 Decision 12; vault/build/assumptions/
// EZD-1106.md Settled "HEIC display copy", "Which photos are listed"). Never stored (no-store).
// GET (View projects, project scope): 200 { photos: [{ id, name, createdAt, usedAsBefore, displayUrl }], canUpload },
// newest first; displayUrl is a 900 s signed link to the JPEG display copy (or the browser's JPEG until the job has
// written it), null without one; canUpload says whether the viewer holds a render permission (the drop zone shows).
// POST (Run fast, standard or photoreal renders, project scope; no lock, S08 Decision 10):
// - { step: 'start', originalName, contentType: image/jpeg | image/heic, size } → 201 { sourceFile, upload,
//   displayUpload }: the original's source_file (kind photo) and its signed upload, and the signed upload of the
//   browser's JPEG.
// - { step: 'complete', sourceFileId } → 202 { photo: { id, name, createdAt }, jobId }: the original is stamped
//   uploaded and the site_photo_display job queued; 409 display_missing until the browser's JPEG is there.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import {
  completeSitePhoto,
  listSitePhotos,
  startSitePhoto,
  startSitePhotoSchema,
} from '../../../../../server/site-photos/site-photos';
import { StorageError } from '../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/site-photos';

const RENDER_KEYS = ['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'] as const;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.discriminatedUnion('step', [
  startSitePhotoSchema.extend({ step: z.literal('start') }),
  z.strictObject({ step: z.literal('complete'), sourceFileId: z.uuid() }),
]);

type Ctx = { params: Promise<{ id: string }> };

// A refusal the storage helpers name; null for anything else.
function storageRefusal(e: unknown): Response | null {
  if (!(e instanceof StorageError)) return null;
  if (e.code === 'invalid_input') return fail(400, 'invalid_input');
  if (e.code === 'project_not_found') return fail(404, 'project_not_found');
  if (e.code === 'source_file_not_found')
    return fail(404, 'source_file_not_found', 'error.invalid_input');
  if (e.code === 'upload_refused' || e.code === 'permission_denied')
    return fail(403, 'permission_denied', 'error.not_authorized');
  return null;
}

async function failure(e: unknown): Promise<Response> {
  const refused = storageRefusal(e);
  if (refused) return refused;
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
    const r = await listSitePhotos(createSessionClient(), id);
    if (!r.ok) return fail(404, 'project_not_found');
    const canUpload = RENDER_KEYS.some((k) => can(p.ctx, k, { projectId: id }));
    return Response.json({ photos: r.value, canUpload }, { status: 200, headers });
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
    if (!RENDER_KEYS.some((k) => can(p.ctx, k, { projectId: id }))) {
      return fail(404, 'project_not_found');
    }
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    if (body.data.step === 'start') {
      const r = await startSitePhoto(client, {
        projectId: id,
        originalName: body.data.originalName,
        contentType: body.data.contentType,
        size: body.data.size,
        uploadedBy: p.session.appUserId,
      });
      return Response.json(
        {
          sourceFile: { id: r.sourceFile.id, name: r.sourceFile.originalName },
          upload: r.upload,
          displayUpload: r.displayUpload,
        },
        { status: 201, headers },
      );
    }
    const r = await completeSitePhoto(client, id, body.data.sourceFileId);
    if (!r.ok) {
      if (r.code === 'display_missing') return fail(409, 'display_missing', 'error.invalid_input');
      return fail(404, r.code, 'error.invalid_input');
    }
    const f = r.value.sourceFile;
    return Response.json(
      { photo: { id: f.id, name: f.originalName, createdAt: f.createdAt }, jobId: r.value.jobId },
      { status: 202, headers },
    );
  } catch (e) {
    return failure(e);
  }
}
