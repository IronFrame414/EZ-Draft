// EZD-715 (phase-07 EZD-715 "Background job: writes the PDF ..."; 08 Exports Permit set; assumptions EZD-721 "Permit
// set (PDF) ... hidden without Export"): start a PDF export of the project's permit or client set. Body
// { set: 'permit' | 'client', split?: 'set' | 'sheet' }; queues one export job (server/jobs/handlers/pdf-export.ts) and
// answers 202 { jobId }. The job's progress, files and names are read with GET /api/jobs/[id]. Order: 401, 403
// without Export, 404 for a malformed project id, 403 outside the caller's scope, 400 for an unreadable body, 404 for
// a project RLS hides; any other failure is 500 after reportRouteFailure. The Q-0209 responsibility tick before an
// export is EZD-736's; the Export menu entry is EZD-721's.
// EZD-721 (header Export menu; assumptions EZD-721 "Permit set (PDF) ... hidden without Export"): GET ?job=<id> answers
// { files: [{ name, url }] }, a signed link per file of a finished export job of this project, so the menu can
// download them. Order: 401, 403 without Export, 404 for a malformed project or job id, 403 outside the caller's scope,
// 404 for a job RLS hides, of another kind or project, started by another member, not done, or with a file outside
// its own folder (tenant/project/job); any other failure is 500 after reportRouteFailure. Storage opens the folder only
// to the member who started the export (storage_exports_own_job_select).
// EZD-723 (08 Submittal profile settings 2 "Download options: one PDF per set (default) or one page at a time";
// assumptions EZD-723 Settled "Default follows the profile's file split"): GET with no `job` answers { split }, the
// Sheets inspector's Output default: 'sheet' when the project's submittal profile (its own, else the company default)
// splits one PDF per sheet, else 'set' (no profile: the S15c combined default). Same order as above; 404 for a
// project RLS hides.
// EZD-735 (AC-EZD-735-1; Q-0190; vault/build/assumptions/EZD-735.md Settled "Pick the working copy or any sent Version N
// or Rev N"; "A 'Scope PDF' entry in the Export menu ..., needing Export permission"): POST { scope: { versionId } }
// queues the Scope PDF run of the export job (versionId null: the working copy); a versionId that is not a sent
// version or issued revision of the project, as the member's session reads them, is 404 version_not_found. GET
// ?scope=versions answers { versions: [{ id, kind: 'version' | 'revision', no }] }, newest first, for the Scope PDF
// dialog's Version select. Same order as above; 404 for a project RLS hides.
// EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks ... Name and time are saved in the
// project history"; AC-EZD-736-1; assumptions EZD-736 Settled and Open "the exports route"): the app sends
// acknowledged: true once the responsibility box is ticked (the Permit set and Scope PDF dialogs). The flag is not part
// of the job's payload. With it, once the job is queued, the export.responsibility_acknowledged event (which output and
// the job) is emitted; the event log sink writes it with the member, time and IP, and a failed write is reported without
// failing the export. A body without the flag is still taken for now (assumptions EZD-736 Open: refused once the money
// route cases send it); any other value is 400 invalid_input.
// EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; assumptions EZD-913 Settled "Export menu entry,
// permission, tick box, event"): POST { cad: { level } } queues the CAD (DXF) run of the export job, `level` being the
// open floor (null: the lowest). Same order as above. Q-0209 names PDF exports and issue only and 07 lists no DXF event,
// so the tick flag is taken (the menu sends it with every export) but no event is emitted.
// EZD-911 (S11 Export markup "Runs export job; produces file for download or send. Requires Export"; 08 Exports "Markup
// back to architect"; Q-0209; vault/build/assumptions/EZD-911.md Settled "Flow"): POST { markup: { versionId, format } }
// queues the markup run of the export job for one ready version of a reference (the inspector's Current select);
// a version the member's session cannot read, of another project, or not ready is 404 reference_not_found. The PDF
// overlay is a PDF export, so it needs acknowledged: true (400 invalid_input without it) and emits
// export.responsibility_acknowledged (output markup_pdf); the DXF layer takes the flag and emits none. Both emit
// markup.exported (the reference, the version's number, the format and the clouds and comments sent), written by the
// event log sink; a failed write is reported without failing the export. Same order as above.
// EZD-815 (08 Exports "Detail | On sheet A5.0 and as PDF | Print preview at 24×36, 11×17, phone | Export";
// vault/build/assumptions/EZD-815.md Settled "Export entry and job"; Q-0209; AC-EZD-815-1): POST { detail: { detailId,
// page } } queues the detail PDF run of the export job for one detail of the project at 24x36, 11x17 or phone. It is a
// PDF export, so it needs acknowledged: true (400 invalid_input without it) and emits export.responsibility_acknowledged
// (output detail_pdf). A detail the member's session cannot read as a live detail of the project is 404
// detail_not_found. Same order as above.
// EZD-737 (AC-EZD-737-1 "Choosing an approved render puts it in the Scope PDF"; Q-0190; vault/build/assumptions/
// EZD-737.md Settled "Which renders can be picked", "Design option pick"): POST { scope } also takes designOptionId (a
// live design option of the project) and before / after (an approved or client-ready render of the project with a
// preview, made with that option, or with none when no option is picked), each optional or null. An option the
// member's session cannot read is 404 design_option_not_found; a render it cannot read, of another status or of
// another option is 404 render_not_found; nothing is queued. GET ?scope=renders answers { options: [{ id, caption }],
// renders: [{ id, caption, designOptionId }] } (newest render first; no cost) for the dialog's Design option, Before
// image and After image selects. Same order as above; 404 for a project RLS hides.
import { z } from 'zod';
import { SHEET_SET_KINDS } from '@ezdraft/geometry';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { reportError } from '../../../../../server/errors/report';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { MARKUP_FORMATS } from '../../../../../server/jobs/markup-export/formats';
import { PREVIEW_PAGES } from '../../../../../lib/sheets/detail-sheet';
import { EXPORT_SPLITS } from '../../../../../server/jobs/pdf-export/file-name';
import { readScopeVersions } from '../../../../../server/jobs/pdf-export/scope-versions';
import {
  readScopeOptions,
  readScopeRenders,
  rendersForOption,
  scopeOptionCaption,
  scopeRenderCaption,
} from '../../../../../server/jobs/pdf-export/scope-renders';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { signedDownloadUrl } from '../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/exports';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.union([
  z.strictObject({
    acknowledged: z.literal(true).optional(),
    set: z.enum(SHEET_SET_KINDS),
    split: z.enum(EXPORT_SPLITS).optional(),
  }),
  z.strictObject({
    acknowledged: z.literal(true).optional(),
    scope: z.strictObject({
      versionId: z.uuid().nullable(),
      designOptionId: z.uuid().nullable().optional(),
      before: z.uuid().nullable().optional(),
      after: z.uuid().nullable().optional(),
    }),
  }),
  z.strictObject({ acknowledged: z.literal(true).optional(), cad: z.strictObject({ level: z.uuid().nullable() }) }),
  z.strictObject({
    acknowledged: z.literal(true).optional(),
    markup: z.strictObject({ versionId: z.uuid(), format: z.enum(MARKUP_FORMATS) }),
  }),
  z.strictObject({
    acknowledged: z.literal(true).optional(),
    detail: z.strictObject({ detailId: z.uuid(), page: z.enum(PREVIEW_PAGES) }),
  }),
]);
type Body = z.infer<typeof bodySchema>;

// The PDF the tick is for: the permit or client set, the Scope PDF or the markup PDF; null for a DXF (CAD or markup),
// which emits none.
const outputOf = (b: Body) =>
  'detail' in b
    ? ('detail_pdf' as const)
    : 'cad' in b
    ? null
    : 'markup' in b
      ? b.markup.format === 'pdf'
        ? ('markup_pdf' as const)
        : null
      : 'scope' in b
        ? ('scope_pdf' as const)
        : b.set === 'client'
          ? ('client_set' as const)
          : ('permit_set' as const);

type SessionDb = ReturnType<typeof createSessionClient>;

// EZD-911: the version to export (a ready reference_drawing row of the project, as the member's session reads it) and
// the clouds and comments of its reference.
async function markupVersion(
  client: SessionDb,
  projectId: string,
  versionId: string,
): Promise<{ referenceId: string; version: number; counts: { clouds: number; comments: number } } | null> {
  const row = await client
    .from('reference_drawing')
    .select('id, reference_id, version_no, status')
    .eq('project_id', projectId)
    .eq('id', versionId)
    .maybeSingle();
  if (row.error) throw row.error;
  if (row.data === null || row.data.status !== 'ready') return null;
  const referenceId = row.data.reference_id ?? row.data.id;
  const count = async (kind: 'cloud' | 'comment') => {
    const r = await client
      .from('markup')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId)
      .eq('target', 'reference')
      .eq('target_id', referenceId)
      .eq('kind', kind);
    if (r.error) throw r.error;
    return r.count ?? 0;
  };
  const [clouds, comments] = await Promise.all([count('cloud'), count('comment')]);
  return { referenceId, version: row.data.version_no, counts: { clouds, comments } };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('export');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'export', { projectId: id });
    if (denied) return denied;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const project = await client.from('project').select('id, tenant_id').eq('id', id).maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    // EZD-911: the markup PDF is a PDF export (Q-0209): the tick comes first.
    if ('markup' in body.data && body.data.markup.format === 'pdf' && body.data.acknowledged !== true)
      return fail(400, 'invalid_input');
    // EZD-815: the detail PDF is a PDF export (Q-0209): the tick comes first; then the detail must be one the member
    // can read.
    if ('detail' in body.data) {
      if (body.data.acknowledged !== true) return fail(400, 'invalid_input');
      const detailId = body.data.detail.detailId.toLowerCase();
      body.data.detail.detailId = detailId;
      const found = await client
        .from('model_object')
        .select('object_id')
        .eq('project_id', id)
        .eq('object_id', detailId)
        .eq('type', 'detail')
        .eq('deleted', false)
        .maybeSingle();
      if (found.error) throw found.error;
      if (found.data === null) return fail(404, 'detail_not_found', 'error.page_not_found');
    }
    let markup: Awaited<ReturnType<typeof markupVersion>> = null;
    if ('markup' in body.data) {
      markup = await markupVersion(client, id, body.data.markup.versionId.toLowerCase());
      if (markup === null) return fail(404, 'reference_not_found', 'error.file_not_found');
    }
    if ('scope' in body.data && body.data.scope.versionId !== null) {
      const versionId = body.data.scope.versionId.toLowerCase();
      const versions = await readScopeVersions(client, id);
      if (!versions.some((v) => v.id.toLowerCase() === versionId)) return fail(404, 'version_not_found');
    }
    // EZD-737: the option and the renders must be ones the member can read.
    if ('scope' in body.data) {
      const scope = body.data.scope;
      const optionId = scope.designOptionId?.toLowerCase() ?? null;
      const renderIds = [scope.before, scope.after].flatMap((r) => (r == null ? [] : [r.toLowerCase()]));
      const [options, renders] = await Promise.all([
        optionId === null ? Promise.resolve([]) : readScopeOptions(client, id),
        renderIds.length === 0 ? Promise.resolve([]) : readScopeRenders(client, id, { ids: renderIds }),
      ]);
      if (optionId !== null && !options.some((o) => o.id.toLowerCase() === optionId))
        return fail(404, 'design_option_not_found', 'error.page_not_found');
      const usable = new Set(rendersForOption(renders, optionId).map((r) => r.id.toLowerCase()));
      if (renderIds.some((r) => !usable.has(r))) return fail(404, 'render_not_found', 'error.page_not_found');
    }
    // The tick is not part of the job (its payload schema is strict).
    const { acknowledged, ...payload } = body.data;
    const job = await enqueueJob(client, { kind: 'export', projectId: id, payload });
    const meta = { tenantId: project.data.tenant_id, projectId: id, actorId: p.session.appUserId };
    const output = outputOf(body.data);
    if (acknowledged === true && output !== null)
      try {
        await emit('export.responsibility_acknowledged', { action: 'export', output, jobId: job.id }, meta);
      } catch {
        await reportError(new Error('export_acknowledgement_emit_failed'), { source: 'function', location: ROUTE });
      }
    if ('markup' in body.data && markup !== null)
      try {
        await emit(
          'markup.exported',
          {
            referenceId: markup.referenceId,
            version: markup.version,
            format: body.data.markup.format,
            counts: markup.counts,
          },
          meta,
        );
      } catch {
        await reportError(new Error('markup_exported_emit_failed'), { source: 'function', location: ROUTE });
      }
    return Response.json({ jobId: job.id }, { status: 202, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

const fileSchema = z.object({ name: z.string().min(1), bucket: z.literal('exports'), path: z.string().min(1) });
const resultSchema = z.object({ files: z.array(fileSchema) });

// Storage serves a signed link as an attachment with this file name when the link carries `download` (as storage-js's
// own `download` option does), so the browser saves "336 Golfview Rd buildingplans.pdf", not the stored key.
function withDownloadName(url: string, name: string): string {
  const u = new URL(url);
  u.searchParams.set('download', name);
  return u.toString();
}

async function outputDefault(ctx: Parameters<typeof requirePermission>[0], id: string): Promise<Response> {
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  const denied = requirePermission(ctx, 'export', { projectId: id });
  if (denied) return denied;
  const client = createSessionClient();
  const project = await client.from('project').select('submittal_profile_id').eq('id', id).maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return fail(404, 'project_not_found');
  const profileId = project.data.submittal_profile_id;
  let q = client.from('submittal_profile').select('file_split');
  q = profileId === null ? q.eq('is_default', true).is('archived_at', null) : q.eq('id', profileId);
  const profile = await q.order('id').limit(1);
  if (profile.error) throw profile.error;
  const split = profile.data[0]?.file_split === 'per_sheet' ? 'sheet' : 'set';
  return Response.json({ split }, { headers });
}

// EZD-735: the versions a Scope PDF can be made from, newest first.
async function scopeVersions(ctx: Parameters<typeof requirePermission>[0], id: string): Promise<Response> {
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  const denied = requirePermission(ctx, 'export', { projectId: id });
  if (denied) return denied;
  const client = createSessionClient();
  const project = await client.from('project').select('id').eq('id', id).maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return fail(404, 'project_not_found');
  const versions = await readScopeVersions(client, id);
  return Response.json(
    { versions: versions.reverse().map((v) => ({ id: v.id, kind: v.kind, no: v.no })) },
    { headers },
  );
}

// EZD-737: the design options and renders a Scope PDF can use.
async function scopeRenders(ctx: Parameters<typeof requirePermission>[0], id: string): Promise<Response> {
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  const denied = requirePermission(ctx, 'export', { projectId: id });
  if (denied) return denied;
  const client = createSessionClient();
  const project = await client.from('project').select('id').eq('id', id).maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return fail(404, 'project_not_found');
  const [options, renders] = await Promise.all([readScopeOptions(client, id), readScopeRenders(client, id)]);
  return Response.json(
    {
      options: options.map((o) => ({ id: o.id, caption: scopeOptionCaption(o) })),
      renders: renders.map((r) => ({ id: r.id, caption: scopeRenderCaption(r), designOptionId: r.designOptionId })),
    },
    { headers },
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('export');
    if (p instanceof Response) return p;
    const query = new URL(request.url).searchParams;
    if (query.get('scope') === 'versions') return await scopeVersions(p.ctx, id);
    if (query.get('scope') === 'renders') return await scopeRenders(p.ctx, id);
    const jobParam = query.get('job');
    if (jobParam === null) return await outputDefault(p.ctx, id);
    const jobId = jobParam;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    if (!z.uuid().safeParse(jobId).success) return fail(404, 'job_not_found');
    const denied = requirePermission(p.ctx, 'export', { projectId: id });
    if (denied) return denied;
    const client = createSessionClient();
    const job = await client
      .from('job')
      .select('id, tenant_id, project_id, kind, status, result, created_by')
      .eq('id', jobId)
      .maybeSingle();
    if (job.error) throw job.error;
    const row = job.data;
    if (
      row === null ||
      row.kind !== 'export' ||
      row.project_id !== id ||
      row.created_by !== p.session.appUserId ||
      row.status !== 'done'
    )
      return fail(404, 'job_not_found');
    const result = resultSchema.safeParse(row.result);
    const dir = `${row.tenant_id}/${id}/${row.id}/`;
    if (!result.success || result.data.files.some((f) => !f.path.startsWith(dir) || f.path.includes('..')))
      return fail(404, 'job_not_found');
    const files = await Promise.all(
      result.data.files.map(async (f) => ({
        name: f.name,
        url: withDownloadName(await signedDownloadUrl(client, { bucket: 'exports', path: f.path }), f.name),
      })),
    );
    return Response.json({ files }, { headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
