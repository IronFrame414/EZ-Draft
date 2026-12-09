// EZD-1212 (W10 step 4; 08 Exports "Selections PDF"; AC-EZD-1212-1; vault/build/assumptions/EZD-1212.md Settled
// "How and when the PDF is made"): the Selections PDF run of the export job (kind `export`, payload
// `{ selections: { sentPackageId } }`, queued by the selection_set insert trigger at approval; handlers/pdf-export.ts
// hands it here).
//
// With the secret key, every query filtered by the job's tenant and project:
// 1. The approved client send, its approval (selection_set), the company (name, logo, license number), the project
//    name and the send's version label ("Version N", or "Rev N" for a send numbered after Rev 0).
// 2. The renders shared in the send, in send order, that are still client-ready (the EZD-1114 rule), each labelled
//    with its name (else its code, else "Render {n}", as the Scope PDF's caption) and printed from its 1600 px preview.
// 3. The product list from the approval's items (each offer of the send with the choice or null): a finish item's
//    name, brand, finish and catalog thumbnail; an edge profile's name and the company's section drawing. Open
//    offers are listed as open. The frozen offer's price difference is never read into the PDF; no cost, sell or
//    allowance field is read at all.
// 4. The signature page: printed name, the signature image, the approval date and time in the client's time zone.
//    No IP and no email.
// One file at <tenant>/<project>/selections/<send>.pdf in the exports bucket. Safe to run twice: the path is fixed by
// the send and written with upsert; every value printed is stored, so a second run writes the same pages.
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import type { Database } from '../../db/database.types';
import { RENDERS_BUCKET } from '../../renders/paths';
import { JobError } from '../errors';
import { scopeRenderCaption } from '../pdf-export/scope-renders';
import { writeSelectionsPdf, type SelectionsProduct } from '../pdf-export/selections-pdf';

type Db = SupabaseClient<Database>;

export type SelectionsPdfPayload = { sentPackageId: string };

export const SELECTIONS_FILE_KEY = 'selections';

const idKey = (id: string) => id.toLowerCase();

/** exports/<tenant>/<project>/selections/<send>.pdf: the one file of an approved send. */
export function selectionsPdfPath(tenantId: string, projectId: string, sentPackageId: string): string {
  return `${idKey(tenantId)}/${idKey(projectId)}/selections/${idKey(sentPackageId)}.pdf`;
}

/** "Kitchen Remodel Selections Version 2.pdf". A slash or backslash would read as a folder, so it becomes a dash. */
export function selectionsFileName(projectName: string, versionLabel: string): string {
  return `${projectName.trim().replace(/[\\/]/g, '-')} Selections ${versionLabel}.pdf`;
}

/** "Oct 11, 2026" and "3:42 PM", in the time zone the client approved in. */
export function approvalDateTime(iso: string, timeZone: string): { date: string; time: string } {
  const at = new Date(iso);
  const tz = (() => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      return timeZone;
    } catch {
      return 'America/New_York';
    }
  })();
  return {
    date: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz }).format(at),
    time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(at),
  };
}

type FrozenChoice = { key?: unknown; label?: unknown; catalogItemId?: unknown; brand?: unknown; finish?: unknown };
type FrozenOffer = { offerId?: unknown; kind?: unknown; label?: unknown; choices?: unknown };
type ApprovalItem = { offerId?: unknown; kind?: unknown; label?: unknown; choiceKey?: unknown; choice?: unknown };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function download(db: Db, bucket: string, path: string): Promise<Uint8Array | null> {
  const { data, error } = await db.storage.from(bucket).download(path);
  if (error || data === null) return null;
  return new Uint8Array(await data.arrayBuffer());
}

// Any image the library reads (PNG, JPEG, WebP, SVG) as PNG, at most `side` px; null when it cannot be read.
async function asPng(bytes: Uint8Array | null, side: number): Promise<Uint8Array | null> {
  if (bytes === null) return null;
  try {
    const out = await sharp(bytes, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
}

async function asJpeg(bytes: Uint8Array | null): Promise<Uint8Array | null> {
  if (bytes === null) return null;
  try {
    const out = await sharp(bytes, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
}

// A path is used only inside the company's own folder.
const inside = (path: string | null, prefix: string): path is string =>
  path !== null && path.toLowerCase().startsWith(prefix.toLowerCase()) && !path.includes('..');

export async function writeSelectionsFile(
  db: Db,
  input: { tenantId: string; projectId: string; sentPackageId: string },
): Promise<{ name: string; key: string; sheets: string[]; bucket: 'exports'; path: string }> {
  const { tenantId, projectId, sentPackageId } = input;
  const [send, approval, company, project] = await Promise.all([
    db
      .from('sent_package')
      .select('id, model_version_id, shared, kind')
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .eq('id', sentPackageId)
      .maybeSingle(),
    db
      .from('selection_set')
      .select('items, printed_name, signature_path, approved_tz, approved_at')
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .eq('sent_package_id', sentPackageId)
      .maybeSingle(),
    db.from('tenant').select('name, logo_path, license_no').eq('id', tenantId).maybeSingle(),
    db.from('project').select('name').eq('tenant_id', tenantId).eq('id', projectId).maybeSingle(),
  ]);
  for (const r of [send, approval, company, project]) if (r.error) throw r.error;
  if (project.data === null || company.data === null) throw new JobError('project_not_found', { retry: false });
  if (send.data === null || send.data.kind !== 'client' || approval.data === null) {
    throw new JobError('send_not_approved', { retry: false });
  }

  const shared = (send.data.shared ?? {}) as { offers?: unknown; renders?: unknown };
  const frozenOffers = Array.isArray(shared.offers) ? (shared.offers as FrozenOffer[]) : [];
  const renderIds = (Array.isArray(shared.renders) ? (shared.renders as { renderId?: unknown }[]) : [])
    .map((r) => r.renderId)
    .filter((id): id is string => typeof id === 'string' && UUID.test(id));
  const items = Array.isArray(approval.data.items) ? (approval.data.items as ApprovalItem[]) : [];

  // The chosen catalog items and edge profiles.
  const chosenChoice = (item: ApprovalItem): FrozenChoice | null => {
    const offer = frozenOffers.find((o) => typeof o.offerId === 'string' && o.offerId === item.offerId);
    const choices = Array.isArray(offer?.choices) ? (offer.choices as FrozenChoice[]) : [];
    return choices.find((c) => c.key === item.choiceKey) ?? null;
  };
  const itemIds = items
    .filter((i) => i.kind === 'finish' && str(i.choiceKey) !== null)
    .map((i) => str(chosenChoice(i)?.catalogItemId) ?? str(i.choiceKey))
    .filter((id): id is string => id !== null && UUID.test(id));
  const profileKeys = items
    .filter((i) => i.kind === 'edge_profile' && str(i.choiceKey) !== null)
    .map((i) => i.choiceKey as string);

  const [version, rev, renders, catalog, profiles] = await Promise.all([
    db
      .from('model_version')
      .select('version_no')
      .eq('tenant_id', tenantId)
      .eq('id', send.data.model_version_id)
      .maybeSingle(),
    db
      .from('permit_revision')
      .select('rev_no')
      .eq('project_id', projectId)
      .eq('model_version_id', send.data.model_version_id)
      .eq('sent_to', 'client')
      .order('rev_no', { ascending: false })
      .limit(1),
    renderIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db
          .from('render')
          .select('id, code, name, render_no, preview_path')
          .eq('tenant_id', tenantId)
          .eq('project_id', projectId)
          .eq('status', 'client_ready')
          .in('id', renderIds),
    itemIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db.from('catalog_item').select('id, thumb_path').eq('tenant_id', tenantId).in('id', itemIds),
    profileKeys.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db.from('edge_profile').select('key, section_svg').eq('tenant_id', tenantId).in('key', profileKeys),
  ]);
  for (const r of [version, rev, renders, catalog, profiles]) if (r.error) throw r.error;

  const revNo = rev.data?.[0]?.rev_no;
  const versionLabel = typeof revNo === 'number' ? `Rev ${revNo}` : `Version ${version.data?.version_no ?? 0}`;

  const tenantPrefix = `${tenantId}/`;
  const projectPrefix = `${tenantId}/${projectId}/`;
  const renderRows = new Map((renders.data ?? []).map((r) => [idKey(r.id), r]));
  const orderedRenders = renderIds.flatMap((id) => {
    const r = renderRows.get(idKey(id));
    return r === undefined ? [] : [r];
  });
  const thumbs = new Map((catalog.data ?? []).map((c) => [idKey(c.id), c.thumb_path]));
  const sections = new Map((profiles.data ?? []).map((p) => [p.key, p.section_svg]));

  const [logo, signature, renderImages, productImages] = await Promise.all([
    inside(company.data.logo_path, `${tenantPrefix}tenant/logo/`)
      ? download(db, 'media', company.data.logo_path).then((b) => asPng(b, 1200))
      : Promise.resolve(null),
    inside(approval.data.signature_path, `${projectPrefix}approvals/`)
      ? download(db, 'exports', approval.data.signature_path).then((b) => asPng(b, 2000))
      : Promise.resolve(null),
    Promise.all(
      orderedRenders.map((r) =>
        inside(r.preview_path, `${projectPrefix}${r.id}/`)
          ? download(db, RENDERS_BUCKET, r.preview_path).then(asJpeg)
          : Promise.resolve(null),
      ),
    ),
    Promise.all(
      items.map((i) => {
        if (i.kind === 'edge_profile') {
          const svg = typeof i.choiceKey === 'string' ? sections.get(i.choiceKey) : undefined;
          return svg === undefined ? Promise.resolve(null) : asPng(new Uint8Array(Buffer.from(svg)), 600);
        }
        const id = str(chosenChoice(i)?.catalogItemId) ?? str(i.choiceKey);
        const path = id === null ? null : (thumbs.get(idKey(id)) ?? null);
        return inside(path, tenantPrefix)
          ? download(db, 'media', path).then((b) => asPng(b, 600))
          : Promise.resolve(null);
      }),
    ),
  ]);
  if (signature === null) throw new JobError('storage_unavailable', { retry: true });

  const products: SelectionsProduct[] = [];
  const open: string[] = [];
  items.forEach((i, at) => {
    const label = str(i.label);
    if (label === null) return;
    const name = str(i.choice);
    if (name === null) {
      open.push(label);
      return;
    }
    const c = i.kind === 'finish' ? chosenChoice(i) : null;
    const detail = [str(c?.brand), str(c?.finish)].filter((s): s is string => s !== null).join(' · ');
    products.push({ label, name, detail: detail === '' ? null : detail, image: productImages[at] ?? null });
  });

  const { date, time } = approvalDateTime(approval.data.approved_at, approval.data.approved_tz);
  const name = selectionsFileName(project.data.name, versionLabel);
  const bytes = await writeSelectionsPdf({
    title: name.replace(/\.pdf$/, ''),
    company: { name: company.data.name, licenseNo: company.data.license_no, logo },
    projectName: project.data.name,
    versionLabel,
    renders: orderedRenders.flatMap((r, at) => {
      const image = renderImages[at];
      if (image === null || image === undefined) return [];
      const label = str(r.name)?.trim() ?? scopeRenderCaption({ code: r.code, name: null, renderNo: r.render_no });
      return [{ label, image }];
    }),
    products,
    open,
    signature: { printedName: approval.data.printed_name, image: signature, date, time },
  });
  const path = selectionsPdfPath(tenantId, projectId, sentPackageId);
  const { error } = await db.storage
    .from('exports')
    .upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new JobError('storage_unavailable', { retry: true });
  return { name, key: SELECTIONS_FILE_KEY, sheets: [], bucket: 'exports', path };
}
