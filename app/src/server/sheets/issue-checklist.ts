// EZD-716 (S13 Issue checklist, Validation; AC-EZD-716-1): a project's issue checklist, read under the member's
// session so RLS applies. The model is the saved working copy (loadModel), as the code check reads it; the permit
// set's sheets, the title block (EZD-710), the latest code check run with its acceptances (EZD-612) and the renders
// awaiting approval (renders in needs review, EZD-1119) fill the rest. The load calc (editor/electrical, which the server
// may not import) is worked out by the Sheets screen from the live model; the server's block leaves it out. The rows and the block come from the pure
// issueChecklist, so the Issue step (EZD-717) refuses with the same answer. A project the member cannot see is null.
// EZD-724: the drawn-only dimensions of the saved model (dimensions with no typed value on a wall an import read off
// a scan or scaled PDF) and the saved permit set's acknowledged ones.
// EZD-727 (S15c Minimum scale check, Max file size; vault/build/assumptions/EZD-727.md): the project's submittal
// profile (its own, else the company default) and the saved permit set's plan viewports below its minimum scale; and
// the files of the project's latest finished permit set export that were over the profile's max file size (the export
// job's result warnings; they show until the next export).
// EZD-2246 (AC-EZD-2246-2, -3): each plan viewport's scale is the one its sheet prints it at, from the PDF export's own
// sheetPlans (server/jobs/pdf-export/set-pages.ts): a default plan viewport at the largest standard scale that fits its
// column on the set's paper, clear of the profile's stamp box, so a plan fitted to 1/8" on letter is below Broward's
// 3/16". The fitted scales, on each paper size, go in the answer too, so the Sheets screen's live row reads them
// (sheets-screen-store.ts).
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseStoredObject, SHEET_SIZES, type ModelObject, type SheetSize, type ViewportScale } from '@ezdraft/geometry';
import { projectEdition } from '../../lib/code-edition/editions';
import {
  drawnOnlyDimensions,
  engineerLettersMissing,
  issueChecklist,
  livePermitSet,
  orphanFlags,
  type CodeCheckFacts,
  type IssueChecklist,
  type ProjectIssueFacts,
} from '../../lib/sheets/issue-checklist';
import { projectTitleBlockMissing } from '../../lib/title-block/sheet-title-block';
import type { Session } from '../auth/session';
import {
  latestCodeCheckRun,
  modelChangedSince,
  openWarningCount,
} from '../code-check/check-run';
import type { Database } from '../db/database.types';
import { loadModel } from '../model/model';
import type { PermissionContext } from '../permissions';
import { loadProjectTitleBlock } from '../title-block/sheet-title-block';
import { loadProjectSheetSets } from './sheets';
import { profileOf } from '../../lib/submittal-profiles/profiles';
import { setShownScales, type ShownScale } from '../jobs/pdf-export/set-pages';
import { belowMinimumScale, type FileSizeWarning } from '../../lib/submittal-profiles/enforcement';
import type { ScaleFacts } from '../../lib/sheets/issue-checklist';

type Client = SupabaseClient<Database>;

export async function loadIssueChecklist(
  client: Client,
  projectId: string,
  ctx: PermissionContext,
  session: Pick<Session, 'appUserId' | 'email'>,
): Promise<{ facts: ProjectIssueFacts; checklist: IssueChecklist } | null> {
  const project = await client
    .from('project')
    .select('tenant_id, code_edition, permit_application_date, created_at, submittal_profile_id')
    .eq('id', projectId)
    .maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return null;

  const profileQuery = client
    .from('submittal_profile')
    .select('department, min_scale_in_per_ft, stamp_box_width_in, stamp_box_height_in, stamp_box_position');
  const [loaded, sets, titleBlock, run, tenant, renders, profile, lastExport] = await Promise.all([
    loadModel(client, projectId, ctx),
    loadProjectSheetSets(client, projectId),
    loadProjectTitleBlock(client, projectId, session),
    latestCodeCheckRun(client, projectId),
    client.from('tenant').select('code_edition').maybeSingle(),
    // EZD-1119 (assumptions EZD-1119 Settled "The renders awaiting approval count"): the renders in needs review.
    client
      .from('render')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId)
      .eq('status', 'needs_review'),
    (project.data.submittal_profile_id === null
      ? profileQuery.eq('is_default', true).is('archived_at', null)
      : profileQuery.eq('id', project.data.submittal_profile_id)
    )
      .order('id')
      .limit(1),
    client
      .from('job')
      .select('result')
      .eq('project_id', projectId)
      .eq('kind', 'export')
      .eq('status', 'done')
      .eq('payload->>set', 'permit')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1),
  ]);
  if (loaded === null || sets === null || titleBlock === null) return null;
  if (tenant.error) throw tenant.error;
  if (renders.error) throw renders.error;
  if (profile.error) throw profile.error;
  if (lastExport.error) throw lastExport.error;

  const objects: ModelObject[] = [];
  for (const o of loaded.objects) {
    const parsed = parseStoredObject({ id: o.id, type: o.type, schema_version: o.schemaVersion, data: o.data });
    if (parsed.ok) objects.push(parsed.object);
  }

  let codeCheck: CodeCheckFacts = { state: 'not_run' };
  if (run !== null) {
    codeCheck = (await modelChangedSince(client, projectId, run.createdAt))
      ? { state: 'stale', at: run.createdAt }
      : {
          state: 'run',
          at: run.createdAt,
          open: openWarningCount(run.results, run.accepted),
          accepted: run.accepted.length,
        };
  }

  const edition = projectEdition(project.data.code_edition, tenant.data?.code_edition ?? null, {
    permitDate: project.data.permit_application_date,
    createdAt: project.data.created_at,
  });
  const permit = sets.find((s) => s.kind === 'permit');
  const sheets = permit === undefined ? [] : permit.sheets.map((s) => s.number);

  const permitSet = livePermitSet(objects);
  const p = profile.data[0];
  const minimum = p?.min_scale_in_per_ft == null ? null : Number(p.min_scale_in_per_ft);
  let scale: ScaleFacts | undefined;
  if (p !== undefined && minimum !== null && Number.isFinite(minimum)) {
    const shown =
      permit === undefined
        ? null
        : await setShownScales(client, {
            tenantId: project.data.tenant_id,
            objects: loaded.objects.map((o) => ({ id: o.id, type: o.type, schema_version: o.schemaVersion, data: o.data })),
            kind: 'permit',
            sheets,
            stamp: profileOf(p),
          });
    scale = {
      profile: p.department,
      minimum,
      below: shown === null ? [] : belowMinimumScale(minimum, shown.bySize[shown.size]),
      fitted: shown === null ? [] : fittedScales(shown.bySize),
    };
  }
  const fileSize = exportWarnings(lastExport.data[0]?.result);
  const facts: ProjectIssueFacts = {
    sheets,
    titleBlockMissing: projectTitleBlockMissing(titleBlock),
    codeCheck,
    orphans: orphanFlags(objects),
    engineerLettersMissing: engineerLettersMissing(objects),
    rendersAwaiting: renders.count ?? 0,
    edition,
    dimensions: {
      drawnOnly: drawnOnlyDimensions(objects),
      acknowledged: permitSet?.data.acknowledgedDimensions ?? [],
    },
    ...(scale === undefined ? {} : { scale }),
    ...(fileSize.length === 0 ? {} : { fileSize }),
  };
  // The load calc is not read here (see ProjectIssueFacts); the Sheets screen adds it from the live model.
  return { facts, checklist: issueChecklist({ ...facts, loadCalc: null }) };
}

// EZD-2246: each default plan viewport's fitted scale on each paper size, by sheet and its place among the sheet's
// viewports.
function fittedScales(bySize: Record<SheetSize, readonly ShownScale[]>): NonNullable<ScaleFacts['fitted']> {
  const out: { size: SheetSize; sheet: string; index: number; scale: ViewportScale }[] = [];
  for (const size of SHEET_SIZES) {
    let sheet: string | null = null;
    let index = 0;
    for (const v of bySize[size]) {
      index = v.sheet === sheet ? index + 1 : 0;
      sheet = v.sheet;
      if (v.fitted) out.push({ size, sheet: v.sheet, index, scale: v.scale });
    }
  }
  return out;
}

// EZD-727: the file size warnings of an export job's result.
function exportWarnings(result: unknown): FileSizeWarning[] {
  const list = (result as { warnings?: unknown } | null | undefined)?.warnings;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (w): w is FileSizeWarning =>
      typeof w === 'object' &&
      w !== null &&
      typeof (w as FileSizeWarning).file === 'string' &&
      typeof (w as FileSizeWarning).mb === 'number' &&
      typeof (w as FileSizeWarning).limitMb === 'number' &&
      typeof (w as FileSizeWarning).profile === 'string',
  );
}
