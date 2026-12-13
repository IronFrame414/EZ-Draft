// EZD-726 (S13 Set selector; 03d sheet_set; AC-EZD-726-1): the set selector query. Order as the submittal-profile
// route: 401, 403, 404 (a malformed id or a project out of scope), then the session client.
// GET (View projects): 200 { sets }: the project's permit set then its client set, each with its kind, size, symbol
// key placement, last issued version (null until issued) and sheets in set order. id is the set's model object id,
// null while the set is the unchanged default.
// EZD-710 (AC-EZD-710-1): the answer also carries the project's title block (company, project, address, owner,
// parcel, code edition, scope of work, drawn by), the same on every sheet; each sheet adds its own part in the browser.
// EZD-734 (AC-EZD-734-1, -2): and the tile layout's client sign-off (who and when, or changed since), null before any.
// The three reads start together (CLAUDE.md rule 11).
// EZD-2146 (S13 Rail: Title block "Opens title block fields"; S13 Permissions "Title block company fields"; AC-EZD-2146-1):
// and whether the member holds Settings > Title block, so the sheet rail's Title block button is on or shown disabled.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { loadProjectSheetSets } from '../../../../../server/sheets/sheets';
import { loadProjectTitleBlock } from '../../../../../server/title-block/sheet-title-block';
import type { SheetSetSummary } from '../../../../../lib/sheets/sheet-set';
import type { ProjectTitleBlock } from '../../../../../lib/title-block/sheet-title-block';
import { loadTileSignoff } from '../../../../../server/sheets/tile-signoff';
import type { TileSignoff } from '../../../../../lib/sheets/tile-signoff';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/sheet-sets';

export type SheetSetsAnswer = {
  sets: SheetSetSummary[];
  titleBlock: ProjectTitleBlock;
  tileSignoff: TileSignoff | null;
  canEditTitleBlock: boolean;
};

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const [sets, titleBlock, tileSignoff] = await Promise.all([
      loadProjectSheetSets(client, id),
      loadProjectTitleBlock(client, id, p.session),
      loadTileSignoff(client, id),
    ]);
    if (sets === null) return fail(404, 'project_not_found');
    if (titleBlock === null) return fail(404, 'project_not_found');
    const answer: SheetSetsAnswer = {
      sets,
      titleBlock,
      tileSignoff: tileSignoff === 'not_found' ? null : tileSignoff,
      canEditTitleBlock: can(p.ctx, 'settings_title_block'),
    };
    return Response.json(answer, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
