// EZD-718 (S13 Controls "Revision log row | Inspector | Rev (or Version), date, description or sheets, status
// (Issued/Draft). | Note line under draft rev."; board S13Sheets "Rev 0 | 09/29/26 | Permit set | Issued", "Rev 1 |
// A3.0, A4.0 | Draft"; vault/build/assumptions/EZD-718.md Settled "Revision log rows"): the revision log rows. Its own
// module so pages that read revisions.ts (the Settings title block preview) do not load it (CLAUDE.md rule 11).
import {
  nextRevision,
  revisionDate,
  revisionDescription,
  type ClientVersion,
  type IssueLogChecklistRow,
  type IssueLogEntry,
  type IssuedRevision,
  type RevisionLogRow,
} from './revisions';

export function revisionLogRows(input: {
  revisions: readonly Pick<IssuedRevision, 'revNo' | 'issuedAt' | 'description' | 'sentTo'>[];
  versions: readonly ClientVersion[];
  // The sheets the draft's clouds are on (lib/sheets/revision-clouds.ts cloudedSheets).
  draftSheets: readonly string[];
}): RevisionLogRow[] {
  const revs = [...input.revisions].sort((a, b) => a.revNo - b.revNo);
  const first = revs[0]?.issuedAt ?? null;
  const rows: RevisionLogRow[] = [...input.versions]
    .filter((v) => first === null || v.sentAt < first)
    .sort((a, b) => a.versionNo - b.versionNo)
    .map((v) => ({
      kind: 'version',
      no: v.versionNo,
      date: revisionDate(v.sentAt),
      status: 'sent',
    }));
  for (const r of revs) {
    const typed = (r.description ?? '').trim();
    rows.push({
      kind: 'rev',
      no: r.revNo,
      date: revisionDate(r.issuedAt),
      description: typed !== '' ? typed : r.revNo === 0 ? revisionDescription(r) : null,
      status: r.sentTo === 'client' ? 'sent' : 'issued',
    });
  }
  if (revs.length > 0)
    rows.push({ kind: 'draft', no: nextRevision(revs), sheets: [...input.draftSheets] });
  return rows;
}

// EZD-725: the issue log rows of a stored permit_revision.issue_log; null when it is not an array (not recorded).
// Entries of an unknown shape are left out.
const LOG_ROWS: readonly IssueLogChecklistRow[] = ['dimensions', 'engineer_letter', 'renders', 'plan_scale', 'file_size'];
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function issueLogOf(raw: unknown): IssueLogEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: IssueLogEntry[] = [];
  for (const e of raw as unknown[]) {
    if (typeof e !== 'object' || e === null) continue;
    const o = e as Record<string, unknown>;
    if (o.kind === 'code_warning' && typeof o.ruleId === 'string' && typeof o.note === 'string')
      out.push({
        kind: 'code_warning',
        ruleId: o.ruleId,
        objectId: str(o.objectId) ?? '',
        code: str(o.code),
        section: str(o.section),
        note: o.note,
        byName: str(o.byName),
        at: str(o.at),
      });
    else if (o.kind === 'checklist' && LOG_ROWS.includes(o.row as IssueLogChecklistRow))
      out.push({ kind: 'checklist', row: o.row as IssueLogChecklistRow });
    else if (o.kind === 'dimensions_dismissed' && typeof o.count === 'number')
      out.push({ kind: 'dimensions_dismissed', count: o.count, byName: str(o.byName), at: str(o.at) });
  }
  return out;
}

// EZD-725: what the issue route adds to the log from the checklist it read: each warning row still open (the code
// check row is a gate at issue, never a warning; the dimension row is issued with when the issue itself clears it),
// then the dimensions dismissed before the issue, when any drawn-only dimension was.
export function checklistIssueLog(input: {
  rows: readonly { id: string; status: string }[];
  // The drawn-only dimensions the permit set had acknowledged before the issue.
  dismissedDimensions: number;
}): ({ kind: 'checklist'; row: IssueLogChecklistRow } | { kind: 'dimensions_dismissed'; count: number })[] {
  const out: ({ kind: 'checklist'; row: IssueLogChecklistRow } | { kind: 'dimensions_dismissed'; count: number })[] =
    [];
  for (const r of input.rows)
    if (r.status === 'warning' && LOG_ROWS.includes(r.id as IssueLogChecklistRow))
      out.push({ kind: 'checklist', row: r.id as IssueLogChecklistRow });
  if (input.dismissedDimensions > 0)
    out.push({ kind: 'dimensions_dismissed', count: Math.min(input.dismissedDimensions, 5000) });
  return out;
}
