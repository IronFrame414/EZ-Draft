// EZD-1604 (S09 Controls "Mode toggle: Screenshot: Shows upload / paste-image target; AI reads name, size, price from
// the image", "Chip: Upload screenshot"; Decision 2; Permissions "Add product ... Edit catalog";
// vault/build/assumptions/EZD-1604.md Settled "Pasted text and screenshots as job input"; 05-screens.md#Q-0637: the
// browser shrinks the image to a JPEG, the server takes at most 4,000,000 bytes of JPEG by its first bytes and
// re-encodes it). POST a form with `projectId`, an optional `sourceUrl` and a `screenshot` file: 401, 403 without
// Edit catalog, 400 invalid_input (unreadable form, no file, empty or over 4,000,000 bytes), 403 without View
// projects / 404 project_not_found (out of scope), 400 invalid_url (a kept link that is not an http or https page
// link), 400 screenshot_unreadable (not a JPEG, or the re-encode failed), then 202 `{ jobId }`, followed and read
// exactly like the link read.
import { z } from 'zod';
import { SCREENSHOT_UPLOAD_MAX_BYTES } from '../../../../lib/catalog/catalog-read';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { startCatalogScreenshotRead } from '../../../../server/catalog/read-input';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { PAGE_URL_MAX } from '../../../../server/net/page-reader';
import { requireApiPermission, requirePermission } from '../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/read-screenshot';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Parsed = { projectId: string; sourceUrl: string | null; bytes: Uint8Array };

async function parseForm(request: Request): Promise<Parsed | null> {
  if (!(request.headers.get('content-type') ?? '').startsWith('multipart/form-data')) return null;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return null;
  }
  const projectId = form.get('projectId');
  if (typeof projectId !== 'string' || !z.uuid().safeParse(projectId).success) return null;
  const rawSource = form.get('sourceUrl');
  if (rawSource !== null && (typeof rawSource !== 'string' || rawSource.length > PAGE_URL_MAX)) return null;
  const file = form.get('screenshot');
  if (!(file instanceof Blob)) return null;
  if (file.size === 0 || file.size > SCREENSHOT_UPLOAD_MAX_BYTES) return null;
  const sourceUrl = rawSource === null || rawSource.trim() === '' ? null : rawSource.trim();
  return { projectId, sourceUrl, bytes: new Uint8Array(await file.arrayBuffer()) };
}

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const parsed = await parseForm(request);
    if (parsed === null) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: parsed.projectId });
    if (denied) return denied;
    const started = await startCatalogScreenshotRead(
      createSessionClient(),
      parsed.projectId,
      parsed.bytes,
      parsed.sourceUrl,
    );
    if ('refused' in started) {
      return fail(400, started.refused === 'invalid_url' ? 'invalid_url' : 'screenshot_unreadable');
    }
    return Response.json({ jobId: started.jobId }, { status: 202, headers });
  } catch (e) {
    if (e !== null && typeof e === 'object' && (e as { code?: unknown }).code === '42501') {
      const ended = await endedSessionResponse(e);
      return ended ?? fail(403, 'permission_denied', 'error.not_authorized');
    }
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
