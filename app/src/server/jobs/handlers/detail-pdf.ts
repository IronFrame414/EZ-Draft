// EZD-815 (08 Exports "Detail | On sheet A5.0 and as PDF | Print preview at 24×36, 11×17, phone | Export";
// vault/build/assumptions/EZD-815.md Settled "Export entry and job": "The EZD-715 job writes it from the same drawing
// list as the preview"; AC-EZD-815-1): the detail PDF run of the export job, `{ detail: { detailId, page } }`.
//
// With the secret key, so every query is filtered by the job's tenant and project. The run:
// 1. The project's address and its live model objects (the detail as saved; the menu drains the outbox first).
// 2. Every detail of the project, so the page places the detail where the print preview does: on the sheet chosen in
//    its inspector, at the spot placing it there would give on that paper (lib/sheets/detail-sheet.ts
//    detailPreviewParts); the phone page fits it to the width.
// 3. One file, "{address} Detail {n} {page}.pdf" (wording for Josh, vault/build/assumptions/EZD-815.md), written by
//    pdf-export/detail-pdf.ts to the exports bucket at <tenant>/<project>/<job>/detail.pdf.
// A detail that is not a live detail of the project fails the job without retry (detail_not_found).
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseStoredObject, type DetailData, type StoredObject } from '@ezdraft/geometry';
import {
  detailPreviewParts,
  type PlacedDetail,
  type PreviewPage,
} from '../../../lib/sheets/detail-sheet';
import type { Database } from '../../db/database.types';
import { JobError } from '../errors';
import { writeDetailPdf } from '../pdf-export/detail-pdf';

type Db = SupabaseClient<Database>;

export type DetailPdfPayload = { detailId: string; page: PreviewPage };

export const DETAIL_FILE_KEY = 'detail';

// The page's word in the file name.
const PAGE_WORD: Readonly<Record<PreviewPage, string>> = {
  '24x36': '24x36',
  '11x17': '11x17',
  phone: 'Phone',
};

/** "336 Golfview Rd Detail 3 11x17.pdf". A slash or backslash in the address would make a folder, so it becomes "-". */
export function detailFileName(address: string, number: number, page: PreviewPage): string {
  return `${address.trim().replace(/[\\/]/g, '-')} Detail ${number} ${PAGE_WORD[page]}.pdf`;
}

/** Every live detail of the objects, parsed. */
export function detailsOfObjects(objects: readonly StoredObject[]): PlacedDetail[] {
  const out: PlacedDetail[] = [];
  for (const o of objects) {
    if (o.type !== 'detail') continue;
    const parsed = parseStoredObject(o);
    if (parsed.ok && parsed.object.type === 'detail')
      out.push({ id: o.id.toLowerCase(), data: parsed.object.data as DetailData });
  }
  return out;
}

export type DetailPdfDeps = {
  readObjects: (db: Db, tenantId: string, projectId: string) => Promise<StoredObject[]>;
};

export async function writeDetailFile(
  db: Db,
  input: { tenantId: string; projectId: string; dir: string; detailId: string; page: PreviewPage },
  deps: DetailPdfDeps,
): Promise<{ name: string; key: string; sheets: string[]; bucket: 'exports'; path: string }> {
  const { tenantId, projectId } = input;
  const [project, objects] = await Promise.all([
    db
      .from('project')
      .select('address')
      .eq('tenant_id', tenantId)
      .eq('id', projectId)
      .maybeSingle(),
    deps.readObjects(db, tenantId, projectId),
  ]);
  if (project.error) throw project.error;
  if (project.data === null) throw new JobError('project_not_found', { retry: false });
  const details = detailsOfObjects(objects);
  const id = input.detailId.toLowerCase();
  const detail = details.find((d) => d.id === id);
  if (detail === undefined) throw new JobError('detail_not_found', { retry: false });
  const parts = detailPreviewParts(id, detail.data, details, detail.data.sheet, input.page);
  const name = detailFileName(project.data.address, detail.data.number, input.page);
  const bytes = await writeDetailPdf({ title: name.replace(/\.pdf$/, ''), parts });
  const path = `${input.dir}/${DETAIL_FILE_KEY}.pdf`;
  const { error } = await db.storage
    .from('exports')
    .upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new JobError('storage_unavailable', { retry: true });
  return { name, key: DETAIL_FILE_KEY, sheets: [detail.data.sheet], bucket: 'exports', path };
}
