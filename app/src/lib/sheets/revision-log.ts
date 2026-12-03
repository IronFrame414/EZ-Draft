// EZD-718 (S13 Controls "Revision log row | Inspector | Rev (or Version), date, description or sheets, status
// (Issued/Draft). | Note line under draft rev."; board S13Sheets "Rev 0 | 09/29/26 | Permit set | Issued", "Rev 1 |
// A3.0, A4.0 | Draft"; vault/build/assumptions/EZD-718.md Settled "Revision log rows"): the revision log rows. Its own
// module so pages that read revisions.ts (the Settings title block preview) do not load it (CLAUDE.md rule 11).
import {
  nextRevision,
  revisionDate,
  revisionDescription,
  type ClientVersion,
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
