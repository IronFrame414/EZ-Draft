// EZD-1206 (S07 Controls "Send options to client ... 3D layout snapshot per option"; assumptions EZD-1206 Settled "The
// 3D layout snapshot per option"): the browser's option snapshots before a send. Order: 401, 403 (no Send to client),
// 404 (a malformed id or a project out of scope), 400 (body), then the uploads under the member's session (the media
// policy checks Send to client and scope again). The body is a form with `<L>-1600` and `<L>-400` JPEG files for each
// option letter L (A to C), both for every letter sent; nothing else. Each goes to
// media/<tenant>/<project>/option-snapshots/<upload id>/<L>-1600.jpg and -400.jpg. 201 `{ uploadId }`, which the send
// names. No cost data is read or written.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { StorageError, uploadObject } from '../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/option-snapshots';

// The media bucket's file size limit (20261103172302_logo_writes_server_only.sql).
const OPTION_SNAPSHOT_MAX_BYTES = 4_000_000;
const FIELD = /^([ABC])-(1600|400)$/;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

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

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return fail(400, 'invalid_input');
    }
    const files = new Map<string, Uint8Array>();
    for (const [name, value] of form.entries()) {
      if (!FIELD.test(name) || typeof value === 'string' || files.has(name)) return fail(400, 'invalid_input');
      if (value.size === 0 || value.size > OPTION_SNAPSHOT_MAX_BYTES) return fail(400, 'invalid_input');
      const bytes = new Uint8Array(await value.arrayBuffer());
      if (!isJpeg(bytes)) return fail(400, 'invalid_input');
      files.set(name, bytes);
    }
    const labels = new Set([...files.keys()].map((n) => n[0]!));
    if (labels.size === 0 || files.size !== labels.size * 2) return fail(400, 'invalid_input');

    const db = createSessionClient();
    const project = await db.from('project').select('tenant_id').eq('id', id).maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    const uploadId = randomUUID();
    const dir = `${project.data.tenant_id}/${id.toLowerCase()}/option-snapshots/${uploadId}`;
    try {
      await Promise.all(
        [...files].map(([name, bytes]) =>
          uploadObject(db, { bucket: 'media', path: `${dir}/${name}.jpg` }, bytes, 'image/jpeg'),
        ),
      );
    } catch (e) {
      if (e instanceof StorageError && e.code === 'upload_refused') return fail(403, 'permission_denied', 'error.not_authorized');
      throw e;
    }
    return Response.json({ uploadId }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
