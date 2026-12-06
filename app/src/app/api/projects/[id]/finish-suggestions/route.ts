// EZD-920 (S12 Controls "Suggested catalog matches ... AI suggests catalog items from the rendering (door style, color,
// counter, hardware) to confirm"; Decisions 5; S12 Permissions "View: View projects", "Tag, link, Read codes: Add
// markup, plus edit lock"; Q-0323 supplier files are cost files; vault/build/assumptions/EZD-920.md Settled rows).
// GET ?file=<source file id> (View projects; See company costs, as the tag list): 200 { finishes }, the file's
// Suggested finishes (lib/supplier/finishes FinishesState): its latest read and the finishes confirmed for it.
// POST (Add markup and the edit lock, as Read codes; See company costs): body { sourceFileId }; 202 { jobId } (follow
// it on the project channel, then GET again). 409 stale_lock_epoch when someone else holds the edit lock; 404 when the
// file is not a finished supplier image of the project.
// Confirm is POST [suggestionId] (the read's job id). Skip has no route: a skipped suggestion is not saved
// (AC-EZD-920-1). Order as the Read codes route: 401, 403, 404 for a malformed id, 403 outside the scope, 400, then the
// reads under the member's session. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { finishesState, startFinishSuggestions } from '../../../../../server/finish-suggestions/finish-suggestions';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { StorageError } from '../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../server/storage/source-files';
import { writableLockEpoch } from '../../../../../server/supplier-tags/supplier-tags';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/finish-suggestions';

const startSchema = z.object({ sourceFileId: z.uuid() }).strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };
type Client = ReturnType<typeof createSessionClient>;

// Supplier files are cost files (Q-0323): See company costs, as the tag list. A Response when refused.
async function costsRefused(client: Client, appUserId: string): Promise<Response | null> {
  try {
    await requireSeeCompanyCosts(client, appUserId);
    return null;
  } catch (e) {
    if (e instanceof StorageError && e.code === 'permission_denied') {
      return fail(403, 'permission_denied', 'error.not_authorized');
    }
    throw e;
  }
}

async function failed(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const refused = await costsRefused(client, p.session.appUserId);
    if (refused) return refused;
    const fileId = new URL(request.url).searchParams.get('file') ?? '';
    const finishes = await finishesState(client, id, fileId);
    return Response.json({ finishes }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('add_markup');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'add_markup', { projectId: id });
    if (denied) return denied;
    const body = startSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const refused = await costsRefused(client, p.session.appUserId);
    if (refused) return refused;
    if ((await writableLockEpoch(client, id, p.session.appUserId)) === null) return fail(409, 'stale_lock_epoch');
    const started = await startFinishSuggestions(client, id, body.data.sourceFileId);
    if (!started.ok) return fail(404, 'source_file_not_found', 'error.file_not_found');
    return Response.json({ jobId: started.jobId }, { status: 202, headers });
  } catch (e) {
    if (e !== null && typeof e === 'object' && (e as { code?: unknown }).code === '42501') {
      const ended = await endedSessionResponse(e);
      return ended ?? fail(403, 'permission_denied', 'error.not_authorized');
    }
    return failed(e);
  }
}
