// EZD-718 (S13 Controls "Revision log row | Rev (or Version), date, description or sheets, status (Issued/Draft). |
// Note line under draft rev."; S13 Validation "Numbering: pre-permit client sends are \"Version N\"; Rev 0 at permit
// issue"; board S13Sheets "Rev 0 | 09/29/26 | Permit set | Issued", "Rev 1 | A3.0, A4.0 | Draft";
// vault/build/assumptions/EZD-718.md Settled "Revision log rows").
import { describe, expect, it } from 'vitest';
import { checklistIssueLog, issueLogOf, revisionLogRows } from './revision-log';

const rev = (
  revNo: number,
  issuedAt = '2026-09-29T14:00:00Z',
  description: string | null = null,
) => ({
  id: `r${revNo}`,
  revNo,
  issuedAt,
  description,
  modelVersionId: `v${revNo}`,
  exportJobId: null,
});

describe('EZD-718 revision log rows', () => {
  it('lists Version N sends before Rev 0, then each Rev with its status, then the draft with its sheets', () => {
    const rows = revisionLogRows({
      versions: [
        { versionNo: 2, sentAt: '2026-09-20T10:00:00Z' },
        { versionNo: 1, sentAt: '2026-09-10T10:00:00Z' },
        // The send that became Rev 1 is a Rev row, not a Version row.
        { versionNo: 3, sentAt: '2026-10-05T10:00:00Z' },
      ],
      revisions: [
        { ...rev(1, '2026-10-05T10:00:00Z'), sentTo: 'client' },
        { ...rev(0, '2026-09-29T14:00:00Z'), sentTo: 'department' },
      ],
      draftSheets: ['A3.0', 'A4.0'],
    });
    expect(rows).toEqual([
      { kind: 'version', no: 1, date: '09/10/26', status: 'sent' },
      { kind: 'version', no: 2, date: '09/20/26', status: 'sent' },
      { kind: 'rev', no: 0, date: '09/29/26', description: 'Permit set', status: 'issued' },
      { kind: 'rev', no: 1, date: '10/05/26', description: null, status: 'sent' },
      { kind: 'draft', no: 2, sheets: ['A3.0', 'A4.0'] },
    ]);
  });

  it('a typed description is shown; before Rev 0 there is no draft row', () => {
    expect(
      revisionLogRows({
        versions: [],
        revisions: [rev(0, '2026-09-29T14:00:00Z', 'Kitchen permit')],
        draftSheets: [],
      }),
    ).toEqual([
      { kind: 'rev', no: 0, date: '09/29/26', description: 'Kitchen permit', status: 'issued' },
      { kind: 'draft', no: 1, sheets: [] },
    ]);
    expect(
      revisionLogRows({
        versions: [{ versionNo: 1, sentAt: '2026-09-10T10:00:00Z' }],
        revisions: [],
        draftSheets: [],
      }),
    ).toEqual([{ kind: 'version', no: 1, date: '09/10/26', status: 'sent' }]);
  });
});

// EZD-725 (assumptions EZD-725 Settled "Where the issue log is kept": accepted code warnings, each non-blocking
// checklist warning still open at issue, and the dismissed dimension warning).
describe('EZD-725 issue log entries', () => {
  it('the route logs each warning row still open, never a gate or the code check row, then the dismissed dimensions', () => {
    expect(
      checklistIssueLog({
        rows: [
          { id: 'title_block', status: 'pass' },
          { id: 'dimensions', status: 'warning' },
          { id: 'code_check', status: 'warning' },
          { id: 'orphan_flags', status: 'gate' },
          { id: 'engineer_letter', status: 'warning' },
          { id: 'renders', status: 'warning' },
          { id: 'plan_scale', status: 'warning' },
          { id: 'file_size', status: 'pass' },
        ],
        dismissedDimensions: 3,
      }),
    ).toEqual([
      { kind: 'checklist', row: 'dimensions' },
      { kind: 'checklist', row: 'engineer_letter' },
      { kind: 'checklist', row: 'renders' },
      { kind: 'checklist', row: 'plan_scale' },
      { kind: 'dimensions_dismissed', count: 3 },
    ]);
    expect(checklistIssueLog({ rows: [{ id: 'title_block', status: 'pass' }], dismissedDimensions: 0 })).toEqual([]);
  });

  it('reads a stored log: null when not recorded, unknown entries left out', () => {
    expect(issueLogOf(null)).toBeNull();
    expect(issueLogOf({})).toBeNull();
    expect(issueLogOf([])).toEqual([]);
    expect(
      issueLogOf([
        { kind: 'code_warning', ruleId: 'R', objectId: 'o', code: 'NEC', section: null, note: 'n', byName: 'A', at: 't' },
        { kind: 'checklist', row: 'title_block' },
        { kind: 'dimensions_dismissed', count: 1, byName: null, at: null },
        'x',
      ]),
    ).toEqual([
      { kind: 'code_warning', ruleId: 'R', objectId: 'o', code: 'NEC', section: null, note: 'n', byName: 'A', at: 't' },
      { kind: 'dimensions_dismissed', count: 1, byName: null, at: null },
    ]);
  });
});
