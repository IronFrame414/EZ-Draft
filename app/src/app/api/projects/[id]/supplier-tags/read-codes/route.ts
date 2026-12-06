// EZD-918 (S12 Controls Tool: Read codes "AI reads codes and positions; results shown as suggested tags to confirm. AI
// never edits silently"; Decisions 3; S12 Permissions "View: View projects", "Tag, link, Read codes: Add markup, plus
// edit lock"; Q-0323 supplier files are cost files; AC-EZD-918-1; vault/build/assumptions/EZD-918.md Settled rows).
// GET ?file=<source file id> (View projects; See company costs, as the tag list): 200 { read }, the file's Read codes
// state (lib/supplier/tags ReadCodesState): none, running, failed, or done with the suggestions still to decide.
// POST (Add markup; See company costs, since the order lines go to the read): body { sourceFileId }; 202 { jobId }
// (follow it on the project channel, then GET again). 409 stale_lock_epoch when someone else holds the edit lock; 404
// when the file is not a finished supplier image of the project.
// PATCH (Add markup; See company costs): body { jobId, index, decision: 'confirm' | 'skip', lockEpoch }. Confirm writes
// one tag from the job's suggestion (201 { tag }); Skip writes only that the suggestion was skipped (200 {}). 409
// handled when the suggestion was already decided, 409 stale_lock_epoch without the lock, 400 invalid_code when the
// suggested code is not a cabinet code, catalog model, order line code or typed size, 404 when there is no such
// suggestion.
// Order as the tags route: 401, 403, 404 for a malformed id, 403 outside the scope, 400, then the definer function under
// the member's session (it checks the switch, scope and lock again). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { StorageError } from '../../../../../../server/storage';
import { requireSeeCompanyCosts } from '../../../../../../server/storage/source-files';
import {
  acceptedTagCode,
  confirmSuggestion,
  readCodesState,
  readSuggestion,
  skipSuggestion,
  startReadCodes,
  writableLockEpoch,
} from '../../../../../../server/supplier-tags/supplier-tags';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags/read-codes';

const startSchema = z.object({ sourceFileId: z.uuid() }).strict();
const decideSchema = z
  .object({
    jobId: z.uuid(),
    index: z.number().int().min(0).max(999),
    decision: z.enum(['confirm', 'skip']),
    lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };
type Client = ReturnType<typeof createSessionClient>;

// Supplier files and order lines are cost files (Q-0323): See company costs, as the tag list. A Response when refused.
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
    const read = await readCodesState(client, id, fileId);
    return Response.json({ read }, { status: 200, headers });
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
    // S12 Permissions: Read codes needs the edit lock, as Tag and Link.
    if ((await writableLockEpoch(client, id, p.session.appUserId)) === null) return fail(409, 'stale_lock_epoch');
    const started = await startReadCodes(client, id, body.data.sourceFileId);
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

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('add_markup');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'add_markup', { projectId: id });
    if (denied) return denied;
    const body = decideSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const b = body.data;
    const client = createSessionClient();
    const refused = await costsRefused(client, p.session.appUserId);
    if (refused) return refused;
    const decided = (code: string) => {
      if (code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
      if (code === 'handled') return fail(409, 'suggestion_handled', 'office.supplier.suggestion_handled');
      if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'suggestion_not_found', 'error.not_found');
    };
    if (b.decision === 'skip') {
      const r = await skipSuggestion(client, { projectId: id, jobId: b.jobId, index: b.index, lockEpoch: b.lockEpoch });
      return r.ok ? Response.json({}, { status: 200, headers }) : decided(r.code);
    }
    const s = await readSuggestion(client, id, b.jobId, b.index);
    if (s === null) return fail(404, 'suggestion_not_found', 'error.not_found');
    // A suggested code is checked as a typed one is (Settled EZD-917 "Tag code validation").
    const code = await acceptedTagCode(client, id, s.code);
    if (code === null) return fail(400, 'invalid_code', 'office.supplier.tag_code_refused');
    const r = await confirmSuggestion(client, {
      projectId: id,
      jobId: b.jobId,
      index: b.index,
      code,
      lockEpoch: b.lockEpoch,
    });
    if (!r.ok) return decided(r.code);
    return Response.json(
      { tag: { id: r.id, view: 1, x: s.x, y: s.y, code, status: r.status, boxId: null } },
      { status: 201, headers },
    );
  } catch (e) {
    return failed(e);
  }
}
