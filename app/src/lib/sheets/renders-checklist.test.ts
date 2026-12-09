// EZD-1119 (AC-EZD-1119-2 "an unapproved one does not [appear on R1.0] and raises the warning"; S13 Validation
// "Non-blocking warnings: ... renders awaiting approval"; vault/build/assumptions/EZD-1119.md Settled "The renders
// awaiting approval count": "The row shows only when the set being issued contains R1.0 and the count is above 0 ...
// Review (opens the Render tab's renders list). Non-blocking").
import { describe, expect, it } from 'vitest';
import { issueChecklist, type IssueFacts } from './issue-checklist';

const base: IssueFacts = {
  sheets: ['A0.0', 'A3.0', 'R1.0'],
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-12-08T15:00:00Z', open: 0, accepted: 0 },
  orphans: [],
  loadCalc: null,
  engineerLettersMissing: 0,
  rendersAwaiting: 0,
};

describe('EZD-1119 renders awaiting approval row', () => {
  it('one render in needs review raises an amber warning that never blocks, with Review to the renders list', () => {
    const out = issueChecklist({ ...base, rendersAwaiting: 1 });
    const row = out.rows.find((r) => r.id === 'renders');
    expect(row).toEqual({ id: 'renders', status: 'warning', detail: { count: 1 }, link: 'renders' });
    expect(out.blocked).toBe(false);
  });

  it('no row at a count of 0', () => {
    expect(issueChecklist(base).rows.some((r) => r.id === 'renders')).toBe(false);
  });

  it('no row when the set does not hold R1.0', () => {
    const out = issueChecklist({ ...base, sheets: ['A0.0', 'A3.0'], rendersAwaiting: 3 });
    expect(out.rows.some((r) => r.id === 'renders')).toBe(false);
  });
});
