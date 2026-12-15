// EZD-2109 (AC-EZD-2109-1 to -4; 08 Exports "Permit set"; 09h Sheet set rules "Title block: project address, parcel,
// owner, code edition, scope of work, revision block..."; S13 Data shown "Title block", Decision 6; S15b; Q-0765): the
// title block every page of a print carries, shared by the PDF export (handlers/pdf-export.ts) and the client sheet
// images (handlers/client-sheet-images.ts), so the client's image of a page shows the values its PDF page prints.
//
// The values are the Sheets preview's (lib/title-block/sheet-title-block.ts sheetTitleBlockValues) from the same rows
// (server/title-block/print-title-block.ts); what belongs to the print, not the project, is fixed by the print so a run
// made twice prints the same (vault/build/assumptions/EZD-2109.md):
// - the revision printed: an issue's number, else the set's draft revision; its rows are the issued revisions up to
//   it, oldest first (NO, DATE, DESCRIPTION), so a Rev 1 print lists Rev 0 and Rev 1 and a Rev 0 print made again
//   later still lists Rev 0 only. The client set is never issued and lists none (S13 Decision 10).
// - the date: the revision's issue date when the printed revision was issued, else the day the print was asked for,
//   both as the revisions table writes a date (the UTC calendar day, lib/sheets/revisions.ts revisionDate).
// - drawn by: the initials of who issued the printed revision, else of who asked for the print (board S15b "Drawn by
//   uses the issuing user's initials").
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SheetSetKind } from '@ezdraft/geometry';
import type { Database } from '../../db/database.types';
import { revisionDate, type IssuedRevision } from '../../../lib/sheets/revisions';
import type { Sheet } from '../../../lib/sheets/sheet-set';
import { sheetTitleBlockValues } from '../../../lib/title-block/sheet-title-block';
import { loadPrintTitleBlock, type PrintTitleBlock } from '../../title-block/print-title-block';
import type { PdfSheet } from './write-pdf';

type Db = SupabaseClient<Database>;

export type TitleBlockPrint = PrintTitleBlock & {
  kind: SheetSetKind;
  // The printed revision (permit set); null for the client set.
  revNo: number | null;
  revisions: Pick<IssuedRevision, 'revNo' | 'issuedAt' | 'description'>[];
  // MM/DD/YY.
  date: string;
};

export async function loadTitleBlockPrint(
  db: Db,
  input: {
    tenantId: string;
    projectId: string;
    kind: SheetSetKind;
    // The permit set's printed revision; ignored for the client set.
    revNo: number | null;
    // When the print was asked for (ISO) and by whom.
    requestedAt: string;
    requestedBy: string | null;
  },
): Promise<TitleBlockPrint | null> {
  const { tenantId, projectId } = input;
  const revNo = input.kind === 'permit' ? input.revNo : null;
  let revisions: { rev_no: number; issued_at: string; description: string | null; issued_by: string | null }[] = [];
  if (revNo !== null) {
    const { data, error } = await db
      .from('permit_revision')
      .select('rev_no, issued_at, description, issued_by')
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .lte('rev_no', revNo)
      .order('rev_no');
    if (error) throw error;
    revisions = data;
  }
  const printed = revisions.find((r) => r.rev_no === revNo) ?? null;
  const tb = await loadPrintTitleBlock(db, {
    tenantId,
    projectId,
    userId: printed?.issued_by ?? input.requestedBy,
  });
  if (tb === null) return null;
  return {
    ...tb,
    kind: input.kind,
    revNo,
    revisions: revisions.map((r) => ({ revNo: r.rev_no, issuedAt: r.issued_at, description: r.description })),
    date: revisionDate(printed?.issued_at ?? input.requestedAt),
  };
}

// The permit revision a frozen version went out as (Rev 0 included); null when no revision holds it.
export async function revisionNoOfVersion(
  db: Db,
  tenantId: string,
  projectId: string,
  versionId: string,
): Promise<number | null> {
  const { data, error } = await db
    .from('permit_revision')
    .select('rev_no')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .eq('model_version_id', versionId)
    .order('rev_no', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.rev_no ?? null;
}

// Each page with its title block: the set's sheets give "x OF y" (the whole set, whichever sheets a file holds).
export function withTitleBlocks(pages: Map<string, PdfSheet>, sheets: readonly Sheet[], print: TitleBlockPrint): void {
  const set = {
    kind: print.kind,
    sheets: [...sheets],
    lastIssuedVersionId: null,
    revisions: print.revisions.map((r) => ({ ...r, id: '', modelVersionId: '', exportJobId: null })),
  };
  for (const [n, page] of pages) {
    const values = sheetTitleBlockValues(print.titleBlock, set, page, new Date(0), page.scaleLabel);
    pages.set(n, {
      ...page,
      titleBlock: {
        values: {
          ...values,
          date: print.date,
          revision: print.revNo === null ? values.revision : `REV ${print.revNo}`,
        },
        logo: print.logo,
      },
    });
  }
}
