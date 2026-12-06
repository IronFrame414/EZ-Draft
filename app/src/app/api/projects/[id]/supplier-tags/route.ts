// EZD-917 (S12 Controls Tool: Tag "Click a cabinet in the rendering, type its code or size; tag created"; Rendering
// canvas; S12 Validation "Tag code must match a cabinet code in the library or a typed size (W x H x D)"; S12
// Permissions "View: View projects", "Tag, link, Read codes: Add markup, plus edit lock"; Q-0323 supplier files are cost
// files; vault/build/assumptions/EZD-917.md Settled "Where tags live", "Tag code validation", "Who may tag and link").
// GET ?file=<source file id> (View projects; See company costs, as the Supplier files panel): 200 { file, tags, canTag,
// lockEpoch }: the file the rendering card opens (a short-lived image link), its tags oldest first, whether the viewer
// holds Add markup, and the edit lock epoch when the viewer may write under it (null when someone else holds it).
// POST (Add markup; See company costs, as the list, since the code is checked against the order lines): body
// { sourceFileId, view, x, y, code, lockEpoch }; 201 { tag }. 400 invalid_code when the code is not a cabinet code,
// catalog model, order line code or typed size; 409 stale_lock_epoch without the lock.
// EZD-919 (S12 Comparison table; vault/build/assumptions/EZD-919.md Settled "Comparison rows", "Review pill"): GET also
// answers `compare` (the project's order lines, each tag's line, the flagged tags and whether the file has a supplier
// email) and, for a viewer with Add markup, recomputes the file's open mismatches into the review pill; POST
// recomputes them after the tag. A failed recompute is reported and the answer stands.
// Order as the markups route: 401, 403, 404 for a malformed id, 403 outside the scope, 400, then the definer function
// under the member's session (it checks the switch, scope and lock again). Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { readCompareData, recomputeMismatches } from '../../../../../server/supplier-tags/mismatch';
import { readSupplierPlan } from '../../../../../server/supplier-tags/plan';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { StorageError } from '../../../../../server/storage';
import { openSupplierFile, requireSeeCompanyCosts } from '../../../../../server/storage/source-files';
import {
  acceptedTagCode,
  addSupplierTag,
  listSupplierTags,
  writableLockEpoch,
} from '../../../../../server/supplier-tags/supplier-tags';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/supplier-tags';
const RECOMPUTE_FAILED = 'supplier_mismatch_recompute_failed';

// Best effort: the review pill's recompute never fails the answer (Settled "Review pill").
async function recompute(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (e) {
    try {
      await reportError(new Error(RECOMPUTE_FAILED), {
        source: 'function',
        location: ROUTE,
        tags: { 'ezd.cause': errorType(e) },
      });
    } catch {
      /* reportError never throws; guarded as route-failure.ts does */
    }
  }
}

const fraction = z.number().finite().min(0).max(1);
const bodySchema = z
  .object({
    sourceFileId: z.uuid(),
    view: z.number().int().min(1).max(1000),
    x: fraction,
    y: fraction,
    code: z.string().trim().min(1).max(64),
    lockEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const fileId = new URL(request.url).searchParams.get('file') ?? '';
    const client = createSessionClient();
    let file: Awaited<ReturnType<typeof openSupplierFile>>;
    try {
      file = await openSupplierFile(client, p.session.appUserId, id, fileId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    if (file === null) return fail(404, 'source_file_not_found', 'error.file_not_found');
    const [tags, lockEpoch, compare] = await Promise.all([
      listSupplierTags(client, id, file.id),
      writableLockEpoch(client, id, p.session.appUserId),
      readCompareData(client, id, file.id),
    ]);
    const canTag = can(p.ctx, 'add_markup', { projectId: id });
    if (canTag) {
      await recompute(async () =>
        recomputeMismatches(client, id, file.id, { tags, data: compare, plan: await readSupplierPlan(client, id) }),
      );
    }
    return Response.json(
      {
        file,
        tags,
        canTag,
        lockEpoch,
        compare,
        canUpdatePlan: can(p.ctx, 'edit_model', { projectId: id }),
        canFlag: can(p.ctx, 'flag_to_supplier', { projectId: id }),
      },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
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
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const b = body.data;
    const client = createSessionClient();
    // The code is checked against the order report's lines, a cost file (Q-0323): See company costs, as the list.
    try {
      await requireSeeCompanyCosts(client, p.session.appUserId);
    } catch (e) {
      if (e instanceof StorageError && e.code === 'permission_denied') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
    const code = await acceptedTagCode(client, id, b.code);
    if (code === null) return fail(400, 'invalid_code', 'office.supplier.tag_code_refused');
    const r = await addSupplierTag(client, {
      projectId: id,
      sourceFileId: b.sourceFileId,
      view: b.view,
      x: b.x,
      y: b.y,
      code,
      lockEpoch: b.lockEpoch,
    });
    if (!r.ok) {
      if (r.code === 'stale_lock_epoch') return fail(409, 'stale_lock_epoch');
      if (r.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      return fail(404, 'source_file_not_found', 'error.file_not_found');
    }
    await recompute(() => recomputeMismatches(client, id, b.sourceFileId));
    return Response.json(
      {
        tag: { id: r.id, view: b.view, x: b.x, y: b.y, code, status: r.status, boxId: null },
      },
      { status: 201, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
