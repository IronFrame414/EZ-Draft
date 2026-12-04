// EZD-1604 (S09 Controls "Mode toggle: Paste text: Shows a text area for pasted page text; AI reads fields from it",
// "Chip: Paste text: Switches to Paste text mode, keeps the URL as source"; Permissions "Add product ... Edit catalog";
// vault/build/assumptions/EZD-1604.md Settled "Pasted text and screenshots as job input", "Keep the URL as source"):
// the Add product pasted-text read. POST JSON `{ projectId, text, sourceUrl? }`: 401, 403 without Edit catalog, 400
// invalid_input (unreadable body, empty text or over 100,000 characters), 403 without View projects / 404
// project_not_found (out of scope), 400 invalid_url (a kept link that is not an http or https page link), then 202
// `{ jobId }`, followed and read exactly like the link read (/api/jobs/[id], GET /api/catalog/read-link).
import { z } from 'zod';
import { PASTED_TEXT_MAX_CHARS } from '../../../../lib/catalog/catalog-read';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { startCatalogTextRead } from '../../../../server/catalog/read-input';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { PAGE_URL_MAX } from '../../../../server/net/page-reader';
import { requireApiPermission, requirePermission } from '../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/read-text';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.strictObject({
  projectId: z.uuid(),
  text: z
    .string()
    .max(PASTED_TEXT_MAX_CHARS)
    .refine((t) => t.trim() !== ''),
  sourceUrl: z.string().trim().max(PAGE_URL_MAX).nullable().optional(),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: body.data.projectId });
    if (denied) return denied;
    const started = await startCatalogTextRead(
      createSessionClient(),
      body.data.projectId,
      body.data.text,
      body.data.sourceUrl ?? null,
    );
    if ('refused' in started) return fail(400, started.refused === 'invalid_url' ? 'invalid_url' : 'invalid_input');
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
