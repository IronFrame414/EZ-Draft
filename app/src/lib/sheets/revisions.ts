// EZD-717 (S13 Controls "Issue Rev n", Data shown "permit_revision: rev_no, issued_at, description" and "Title block:
// ... revisions table (no, date, description)"; 09h Revision rules "Rev 0 = first issued permit set, locked; later
// issues are Rev 1, 2... with no cap"; S13 Permissions "Issue Rev 0 permit set: Issue permit sets. Issue Rev 1+: Issue
// revisions"; board S13Sheets): the permit set's issued revisions, as the Sheets screen and the title block read
// them. Pure: browser and server.
import type { PermissionKey } from '../permissions/catalog';

// One issued revision (a permit_revision row) as the sheet-sets and issue answers carry it.
export type IssuedRevision = {
  id: string;
  revNo: number;
  // ISO time.
  issuedAt: string;
  description: string | null;
  modelVersionId: string;
  // The issue's PDF export job; null until it was recorded.
  exportJobId: string | null;
  // EZD-736 (Q-0209): the name of who ticked the responsibility box at issue and when (ISO); null when not recorded
  // (a send to the client, or a revision issued before the box). Absent where a reader does not carry them.
  acknowledgedBy?: string | null;
  acknowledgedAt?: string | null;
  // EZD-718 (03c permit_revision sent_to, delta_object_ids): who it went to (a department issue or a client send
  // after Rev 0) and the objects it changed (empty for Rev 0). Absent from an older answer: a department issue with
  // none.
  sentTo?: RevisionSentTo;
  deltaObjectIds?: string[];
  // EZD-725 (09b "Accepted notes print in the issue log"; Q-0772): the warnings the set was issued with, frozen with the
  // revision. Null when not recorded (a client send, or a revision issued before the log); absent where a reader does
  // not carry it.
  issueLog?: IssueLogEntry[] | null;
};

// EZD-725 (vault/build/assumptions/EZD-725.md Settled "Where the issue log is kept"): one issue log entry
// (permit_revision.issue_log, written by public.issue_permit_set).
// - code_warning: a code warning accepted with a note (rule, object, note, who and when as accepted).
// - checklist: a non-blocking issue checklist warning still open at issue, accepted by the issuer.
// - dimensions_dismissed: the drawn-only dimension warning dismissed before the issue (who and when).
export type IssueLogChecklistRow = 'dimensions' | 'engineer_letter' | 'renders' | 'plan_scale' | 'file_size';
export type IssueLogEntry =
  | {
      kind: 'code_warning';
      ruleId: string;
      objectId: string;
      code: string | null;
      section: string | null;
      note: string;
      byName: string | null;
      at: string | null;
    }
  | { kind: 'checklist'; row: IssueLogChecklistRow }
  | { kind: 'dimensions_dismissed'; count: number; byName: string | null; at: string | null };

export type RevisionSentTo = 'client' | 'department';

// EZD-718 (S13 Validation "Numbering: pre-permit client sends are \"Version N\""): a client send before Rev 0.
export type ClientVersion = { versionNo: number; sentAt: string };

// EZD-718 (S13 Controls "Revision log row | Inspector | Rev (or Version), date, description or sheets, status
// (Issued/Draft). | Note line under draft rev."; board S13Sheets "Rev 0 | 09/29/26 | Permit set | Issued", "Rev 1 |
// A3.0, A4.0 | Draft"; vault/build/assumptions/EZD-718.md Settled "Revision log rows"): one row per Version N client
// send before Rev 0 and per Rev N after, oldest first, then the draft row when Rev 0 is issued (the next number and
// the sheets its clouds are on). Built by revision-log.ts revisionLogRows, kept apart so the title block in
// Settings does not load it.
export type RevisionLogRow =
  | { kind: 'version'; no: number; date: string; status: 'sent' }
  | { kind: 'rev'; no: number; date: string; description: string | null; status: 'issued' | 'sent' }
  | { kind: 'draft'; no: number; sheets: string[] };

// The revision the next issue gives: 0 when none was issued, else one more than the highest (no cap).
export function nextRevision(revisions: readonly Pick<IssuedRevision, 'revNo'>[]): number {
  let max = -1;
  for (const r of revisions) if (r.revNo > max) max = r.revNo;
  return max + 1;
}

// The permission the next issue needs (S13 Permissions; the database function checks the same under its lock).
export function issuePermission(rev: number): PermissionKey {
  return rev === 0 ? 'issue_permit_sets' : 'issue_revisions';
}

// The newest issued revision, or null before Rev 0.
export function latestRevision<T extends Pick<IssuedRevision, 'revNo'>>(revisions: readonly T[]): T | null {
  let best: T | null = null;
  for (const r of revisions) if (best === null || r.revNo > best.revNo) best = r;
  return best;
}

// A revision's description as the title block and revision log print it. Rev 0 with none typed reads "Permit set"
// (board S13Sheets revision log and title block); a later one reads "Revision N" (vault/build/assumptions/EZD-717.md).
export function revisionDescription(r: Pick<IssuedRevision, 'revNo' | 'description'>): string {
  const typed = (r.description ?? '').trim();
  if (typed !== '') return typed;
  return r.revNo === 0 ? 'Permit set' : `Revision ${r.revNo}`;
}

// MM/DD/YY in the company's time zone is not known here; the date is the issue's UTC calendar day, as the PDF file
// name's date (server/jobs/pdf-export/file-name.ts) takes it.
export function revisionDate(issuedAt: string): string {
  const d = issuedAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  return `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(2, 4)}`;
}

// The title block's revisions table: oldest first (board S13Sheets: 0, then 1).
export function titleBlockRevisionRows(
  revisions: readonly Pick<IssuedRevision, 'revNo' | 'issuedAt' | 'description'>[],
): { no: string; date: string; description: string }[] {
  return [...revisions]
    .sort((a, b) => a.revNo - b.revNo)
    .map((r) => ({ no: String(r.revNo), date: revisionDate(r.issuedAt), description: revisionDescription(r) }));
}
