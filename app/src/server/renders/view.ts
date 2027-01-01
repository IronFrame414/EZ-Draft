// EZD-1111 (S08b Data shown "Render image (render.output_path), pixel size, render code and name, version (3 of 3),
// tier", "Render record: model_version_id, option, style preset, instruction text, created by and at, cost in dollars",
// "Before photo (source_file) and model view from the same camera_view", "Selections", "Filmstrip: other renders in the
// project grouped by code"; S08b Decisions 1, 3, 5; phase-11 EZD-1111 "the 1600 px preview shows first and the full
// file loads only above 100% zoom or on Download"; AC-EZD-1111-1, -2; vault/build/assumptions/EZD-1111.md). One render
// as the Render view shows it, read with the member's session (RLS keeps it to the caller's company and project
// scope). Opening signs only the 1600 px preview, never the full file; renderFullUrl signs the full file on its own
// call. The cost is read only for a viewer with See company costs (13b R2: a money field never leaves the server
// otherwise).
// EZD-3143 (2.5D build spec "Flow of one render" steps 3 to 6): bundle is true on a bundle render (inputs renderKind
// 'bundle'), which reads Queued, Rendering, Done or Failed with the message for its error code.
// EZD-3145 (AC-EZD-3145-2): a bundle render also carries its quality level (render.quality).
// EZD-3146 (2.5D build spec "Image rules"; AC-EZD-3146-1 to -3): outOfDate is true when an object of the project's
// model was saved after the render was requested, worked out in the render's own select (public.render_out_of_date).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import type { Objects } from '../../editor/model/patches';
import { isRenderQuality, type RenderQuality } from '../../lib/renders/quality';
import { selectionsFromSends, selectionsOf, type Selection } from '../../lib/renders/selections';
import { listProjectSelectionOffers } from '../sends/selections';
import { listEdgeProfiles } from '../countertops/edge-profiles';
import { MEDIA_BUCKET, sitePhotoDisplayPath, sitePhotoUploadPath } from '../site-photos/paths';
import { SIGNED_DOWNLOAD_SECONDS, StorageError } from '../storage/objects';
import type { RenderApproval } from './approval';
import { readRenderComments, type RenderComment } from './comments';
import { RENDERS_BUCKET } from './paths';
import type { RenderStatus, RenderTier } from './renders';

type Client = SupabaseClient<Database>;

/** One filmstrip tile: a render of the project, its code and its version within the code. */
export type FilmstripTile = {
  id: string;
  code: string | null;
  version: number;
  status: RenderStatus;
  /** A 900 s link to the 400 px thumbnail; null before the render finished. */
  thumbUrl: string | null;
};

export type RenderView = {
  id: string;
  projectId: string;
  /** Stored without its hyphen (K01); shown as K-01. */
  code: string | null;
  name: string | null;
  renderNo: number;
  /** The render's place among the renders of its code (oldest is 1), and how many there are. */
  version: number;
  versionCount: number;
  tier: RenderTier;
  status: RenderStatus;
  modelChanged: boolean;
  /** EZD-3146: an object of the project's model was saved after the render was requested ("Out of date"). */
  outOfDate?: boolean;
  errorText: string | null;
  style: string | null;
  instructions: string | null;
  /** The model version's label; null for an unlabeled checkpoint (the working copy). */
  modelLabel: string | null;
  option: { label: string; name: string } | null;
  createdAt: string;
  createdBy: string | null;
  /** Dollars, only with See company costs (absent otherwise); null before the render was charged. */
  costUsd?: number | null;
  /** The 1600 px preview (never the full file). */
  previewUrl: string | null;
  hasFull: boolean;
  hasSitePhoto: boolean;
  /** The site photo's display copy (Before, Split). */
  beforeUrl: string | null;
  /** The model from the same camera: the render's guide image (Model). */
  modelUrl: string | null;
  filmstrip: FilmstripTile[];
  selections: Selection[];
  /** EZD-1112: the render's comment pins, numbered in creation order (server/renders/comments.ts forViewer decides
   * who may resolve or delete each before they leave the server). */
  comments: RenderComment[];
  /** EZD-1113 (S08b Compare to previous): the render this one was made from (Fix, Regenerate, Rerun), with a link to its
   * 1600 px preview; null when it has none or the previous one has no image. */
  previous?: { id: string; previewUrl: string } | null;
  /** EZD-1114 (S08b Data shown "Approval status (approved by, client-ready by)"): who moved it through each step. */
  approval?: RenderApproval;
  /** EZD-3143: a bundle render (rendered by the worker in Blender; absent: no). */
  bundle?: boolean;
  /** EZD-3145: a bundle render's quality level (absent: not a bundle render). */
  quality?: RenderQuality;
};

/** The renders shown on the filmstrip. */
export const FILMSTRIP_LIMIT = 60;

const CABINET_MEMBERS = [
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
];

type RenderRow = {
  id: string;
  project_id: string;
  tenant_id: string;
  code: string | null;
  name: string | null;
  render_no: number;
  tier: RenderTier;
  status: RenderStatus;
  model_changed: boolean;
  out_of_date: boolean;
  error_text: string | null;
  style: string | null;
  instructions: string | null;
  model_version_id: string;
  design_option_id: string | null;
  site_photo_id: string | null;
  created_at: string;
  created_by: string | null;
  preview_path: string | null;
  output_path: string | null;
  previous: { id: string; preview_path: string | null } | null;
  approved_at: string | null;
  client_ready_at: string | null;
  approver: { name: string | null } | null;
  readier: { name: string | null } | null;
  render_kind: string | null;
  quality: string | null;
};

// EZD-1113: the previous render (previous_render_id) comes embedded, read under the same RLS.
const COLUMNS =
  'id, project_id, tenant_id, code, name, render_no, tier, status, model_changed, error_text, style, instructions, ' +
  'model_version_id, design_option_id, site_photo_id, created_at, created_by, preview_path, output_path, ' +
  'previous:previous_render_id(id, preview_path), ' +
  // EZD-1114: the two approval steps' people, read under the same RLS.
  'approved_at, client_ready_at, approver:approved_by(name), readier:client_ready_by(name), ' +
  // EZD-3143: whether it is a bundle render.
  'render_kind:inputs->>renderKind, quality, ' +
  // EZD-3146: Out of date, worked out in this select.
  'out_of_date:render_out_of_date';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signAll(
  client: Client,
  bucket: string,
  paths: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const signed = await client.storage.from(bucket).createSignedUrls(paths, SIGNED_DOWNLOAD_SECONDS);
  if (signed.error) throw new StorageError('storage_unavailable', { cause: signed.error });
  for (const s of signed.data ?? []) if (s.path && s.signedUrl && !s.error) out.set(s.path, s.signedUrl);
  return out;
}

/**
 * The selection rows: the client sends' offers with the client's choice or open once the project has a client send
 * (EZD-1211), else the current model's rows (EZD-1108 Settled "Selections not in render").
 */
async function readSelections(client: Client, projectId: string): Promise<Selection[]> {
  const sent = await listProjectSelectionOffers(client, projectId);
  if (sent !== null && sent.sent) return selectionsFromSends(sent.offers);
  const objects = await client
    .from('model_object')
    .select('object_id, type, data, schema_version')
    .eq('project_id', projectId)
    .eq('deleted', false)
    .in('type', ['countertop_piece', ...CABINET_MEMBERS]);
  if (objects.error) throw objects.error;
  const map = new Map(
    (objects.data ?? []).map((o) => [
      o.object_id,
      { type: o.type, data: o.data as Record<string, unknown>, schemaVersion: o.schema_version },
    ]),
  ) as unknown as Objects;
  const hasEdge = (objects.data ?? []).some((o) => o.type === 'countertop_piece');
  const profiles = hasEdge ? await listEdgeProfiles(client) : [];
  const names = new Map(profiles.map((p) => [p.id, p.name]));
  return selectionsOf(map, (id) => names.get(id) ?? null);
}

/** The render as the Render view shows it, or null when it is not one of the project's (or out of scope). */
export async function readRenderView(
  client: Client,
  projectId: string,
  renderId: string,
  o: { canSeeCosts: boolean },
): Promise<RenderView | null> {
  if (!UUID.test(projectId) || !UUID.test(renderId)) return null;
  const cols = o.canSeeCosts ? `${COLUMNS}, cost_usd` : COLUMNS;
  // The render, the filmstrip, the selections and the comments do not depend on each other: they start together.
  const [one, strip, selections, comments] = await Promise.all([
    client.from('render').select(cols).eq('project_id', projectId).eq('id', renderId).maybeSingle(),
    client
      .from('render')
      .select('id, code, render_no, status, thumb_path')
      .eq('project_id', projectId)
      .order('render_no', { ascending: false })
      .limit(FILMSTRIP_LIMIT),
    readSelections(client, projectId),
    readRenderComments(client, renderId),
  ]);
  if (one.error) throw one.error;
  if (strip.error) throw strip.error;
  if (one.data === null) return null;
  const r = one.data as unknown as RenderRow & { cost_usd?: number | string | null };

  const dir = `${r.tenant_id}/${r.project_id}/${r.id}`;
  const guidePath = `${dir}/guide.png`;
  const previousPath = r.previous?.preview_path ?? null;
  const renderPaths = [
    ...(r.preview_path === null ? [] : [r.preview_path]),
    ...(previousPath === null ? [] : [previousPath]),
    guidePath,
    ...(strip.data ?? []).flatMap((t) => (t.thumb_path === null ? [] : [t.thumb_path])),
  ];
  const photoPaths =
    r.site_photo_id === null
      ? []
      : [
          sitePhotoDisplayPath(r.tenant_id, r.project_id, r.site_photo_id),
          sitePhotoUploadPath(r.tenant_id, r.project_id, r.site_photo_id),
        ];
  const [renderUrls, photoUrls, version, author, option, codeRows] = await Promise.all([
    signAll(client, RENDERS_BUCKET, renderPaths),
    signAll(client, MEDIA_BUCKET, photoPaths),
    client.from('model_version').select('label').eq('id', r.model_version_id).maybeSingle(),
    r.created_by === null
      ? Promise.resolve({ data: null, error: null })
      : client.from('app_user').select('name').eq('id', r.created_by).maybeSingle(),
    r.design_option_id === null
      ? Promise.resolve({ data: null, error: null })
      : client
          .from('model_object')
          .select('data')
          .eq('project_id', projectId)
          .eq('object_id', r.design_option_id)
          .maybeSingle(),
    r.code === null
      ? Promise.resolve({ data: [{ id: r.id, render_no: r.render_no }], error: null })
      : client
          .from('render')
          .select('id, render_no')
          .eq('project_id', projectId)
          .eq('code', r.code)
          .order('render_no', { ascending: true }),
  ]);
  if (codeRows.error) throw codeRows.error;
  const group = codeRows.data ?? [];
  const optionData = (option.data?.data ?? null) as { label?: unknown; name?: unknown } | null;

  // The filmstrip: each code's renders together, newest code first, newest version first.
  const tiles = (strip.data ?? []).map((t) => ({ ...t }));
  const versions = new Map<string, number>();
  const byCode = new Map<string, typeof tiles>();
  for (const t of [...tiles].sort((a, b) => a.render_no - b.render_no)) {
    const key = t.code ?? `#${t.id}`;
    versions.set(t.id, (byCode.get(key)?.length ?? 0) + 1);
    byCode.set(key, [...(byCode.get(key) ?? []), t]);
  }
  const order: string[] = [];
  for (const t of tiles) {
    const key = t.code ?? `#${t.id}`;
    if (!order.includes(key)) order.push(key);
  }
  const filmstrip: FilmstripTile[] = order.flatMap((key) =>
    [...(byCode.get(key) ?? [])]
      .sort((a, b) => b.render_no - a.render_no)
      .map((t) => ({
        id: t.id,
        code: t.code,
        version: versions.get(t.id) ?? 1,
        status: t.status as RenderStatus,
        thumbUrl: t.thumb_path === null ? null : (renderUrls.get(t.thumb_path) ?? null),
      })),
  );

  const photo =
    photoPaths.length === 0 ? null : (photoUrls.get(photoPaths[0]!) ?? photoUrls.get(photoPaths[1]!) ?? null);
  const at = group.findIndex((g) => g.id === r.id);
  const view: RenderView = {
    id: r.id,
    projectId: r.project_id,
    code: r.code,
    name: r.name,
    renderNo: r.render_no,
    version: at < 0 ? 1 : at + 1,
    versionCount: Math.max(group.length, 1),
    tier: r.tier,
    status: r.status,
    modelChanged: r.model_changed,
    outOfDate: r.out_of_date === true,
    errorText: r.status === 'failed' ? r.error_text : null,
    style: r.style,
    instructions: r.instructions,
    modelLabel: version.error ? null : (version.data?.label ?? null),
    option:
      optionData !== null && typeof optionData.label === 'string' && typeof optionData.name === 'string'
        ? { label: optionData.label, name: optionData.name }
        : null,
    createdAt: r.created_at,
    createdBy: author.error ? null : (author.data?.name ?? null),
    previewUrl: r.preview_path === null ? null : (renderUrls.get(r.preview_path) ?? null),
    hasFull: r.output_path !== null,
    hasSitePhoto: r.site_photo_id !== null,
    beforeUrl: photo,
    modelUrl: renderUrls.get(guidePath) ?? null,
    filmstrip,
    selections,
    comments,
    previous: null,
    approval: {
      approvedAt: r.approved_at,
      approvedBy: r.approver?.name ?? null,
      clientReadyAt: r.client_ready_at,
      clientReadyBy: r.readier?.name ?? null,
    },
  };
  const previousUrl = previousPath === null ? null : (renderUrls.get(previousPath) ?? null);
  if (r.previous != null && previousUrl !== null) view.previous = { id: r.previous.id, previewUrl: previousUrl };
  if (o.canSeeCosts) view.costUsd = r.cost_usd == null ? null : Number(r.cost_usd);
  if (r.render_kind === 'bundle') view.bundle = true;
  // EZD-3145: and its quality level, shown in place of the tier.
  if (r.render_kind === 'bundle' && isRenderQuality(r.quality)) view.quality = r.quality;
  return view;
}

/** A 900 s link to the render's full file (zoom above 100%, Download), or null when it has none or is not found. */
export async function renderFullUrl(
  client: Client,
  projectId: string,
  renderId: string,
): Promise<string | null> {
  if (!UUID.test(projectId) || !UUID.test(renderId)) return null;
  const row = await client
    .from('render')
    .select('output_path')
    .eq('project_id', projectId)
    .eq('id', renderId)
    .maybeSingle();
  if (row.error) throw row.error;
  if (row.data?.output_path == null) return null;
  const urls = await signAll(client, RENDERS_BUCKET, [row.data.output_path]);
  return urls.get(row.data.output_path) ?? null;
}

export type UpdateRenderLabelResult =
  | { ok: true; code: string | null; name: string | null }
  | {
      ok: false;
      code: 'permission_denied' | 'render_not_found' | 'invalid_input' | 'render_code_taken';
    };

/** Set the render's code (its angle's) and name (20261208190000_render_code.sql public.update_render_label). */
export async function updateRenderLabel(
  client: Client,
  renderId: string,
  change: { code?: string; name?: string },
): Promise<UpdateRenderLabelResult> {
  const { data, error } = await client.rpc('update_render_label', {
    p_render: renderId,
    ...(change.code === undefined ? {} : { p_code: change.code }),
    ...(change.name === undefined ? {} : { p_name: change.name }),
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '23505') return { ok: false, code: 'render_code_taken' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    if (error.code === 'P0002' || error.code === '22P02') return { ok: false, code: 'render_not_found' };
    throw error;
  }
  const row = (data ?? {}) as { code?: string | null; name?: string | null };
  return { ok: true, code: row.code ?? null, name: row.name ?? null };
}
