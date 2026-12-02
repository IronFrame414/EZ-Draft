// EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks: 'I understand EZ Draft does not
// guarantee code compliance or acceptance by any building department. All responsibility for these drawings and
// calculations is mine.' Name and time are saved in the project history."; AC-EZD-736-1 "Export and Issue stay
// disabled until the box is ticked."; AC-EZD-736-2 "The project history shows the name and time."; assumptions EZD-736
// Settled "Issue: checkbox and sentence just above the Issue button, disabled until ticked"; "The box starts unticked
// every time"; "shown in that Revision log row as 'Acknowledged by {name} · {date and time}'"):
// - the Sheets inspector draws the box, unticked, with the sentence word for word, just above Issue, which is disabled;
// - Issue is pressable only with the box ticked (and every other condition met);
// - the issue the store sends says acknowledged: true;
// - the Revision log row of an acknowledged revision reads "Acknowledged by {name} · {date and time}".
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { issueChecklist, type IssueFacts } from '../../lib/sheets/issue-checklist';
import sheetsSlice from '../../lib/messages/screens/sheets-screen.messages';
import { issueDisabled } from './IssueButton';
import { acknowledgedDateTime, RevisionLog } from './RevisionLog';
import { createSheetsScreen } from './sheets-screen-store';
import { SheetsInspector } from './SheetsInspector';

const SENTENCE =
  'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const PROJECT = '00000000-0000-4000-8000-000000000736';
const passing: IssueFacts = {
  sheets: ['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0', 'A5.0', 'E1.0', 'E2.0', 'R1.0'],
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-09-29T14:00:00Z', open: 0, accepted: 0 },
  orphans: [],
  loadCalc: null,
  engineerLettersMissing: 0,
  rendersAwaiting: 0,
};
const checklistAnswer = (f: IssueFacts) => {
  const { loadCalc: _drop, ...rest } = f;
  void _drop;
  return { facts: { ...rest, edition: 'fbc9_nec2023' }, checklist: issueChecklist(f) };
};
const REV0 = {
  id: 'r0',
  revNo: 0,
  issuedAt: '2026-09-29T14:05:00Z',
  description: null,
  modelVersionId: '00000000-0000-4000-8000-0000000000a0',
  exportJobId: 'job-0',
  acknowledgedBy: 'Dana Ortiz',
  acknowledgedAt: '2026-09-29T14:05:00Z',
};

function stubApi(issue: { revisions: unknown[]; nextRev: number; canIssue: boolean }) {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/code-check?checklist=1')) return json(checklistAnswer(passing));
    if (url.endsWith('/sheet-sets')) return json({ sets: [] });
    if (url.endsWith('/issue') && init?.method === 'POST')
      return json({ revNo: 0, jobId: null, modelVersionId: REV0.modelVersionId }, 201);
    if (url.endsWith('/issue')) return json(issue);
    return new Response('{}', { status: 404 });
  });
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-736 responsibility box above Issue', () => {
  it('AC-EZD-736-1 the box sits just above Issue, unticked, with the sentence; Issue is disabled', async () => {
    const screen = createSheetsScreen(PROJECT, stubApi({ revisions: [], nextRev: 0, canIssue: true }));
    await screen.load();
    await settle();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    const footer = elements(h, 'issue-footer')[0]!.inner;
    const box = elements(footer, 'issue-acknowledge')[0]!;
    expect(textOf(box.inner)).toBe(SENTENCE);
    expect(box.inner).toMatch(/<input type="checkbox"/);
    expect(box.inner).not.toMatch(/checked=""/);
    // Just above the button: the box comes first in the footer, the button right after it.
    expect(footer.indexOf('data-testid="issue-acknowledge"')).toBeLessThan(footer.indexOf('data-testid="issue-button"'));
    expect(footer.slice(0, footer.indexOf('data-testid="issue-button"'))).not.toContain('data-testid="issue-blocked');
    expect(attr(elements(h, 'issue-button')[0]!.attrs, 'disabled')).toBe('');
  });

  it('AC-EZD-736-1 Issue is pressable only with the box ticked and every other condition met', () => {
    const ok = { blocked: false, working: false, online: true, ticked: true };
    expect(issueDisabled(ok)).toBe(false);
    expect(issueDisabled({ ...ok, ticked: false })).toBe(true);
    expect(issueDisabled({ ...ok, blocked: true })).toBe(true);
    expect(issueDisabled({ ...ok, working: true })).toBe(true);
    expect(issueDisabled({ ...ok, online: false })).toBe(true);
  });

  it('the issue it sends says the box was ticked', async () => {
    const fetchFn = stubApi({ revisions: [], nextRev: 0, canIssue: true });
    const screen = createSheetsScreen(PROJECT, fetchFn);
    await screen.load();
    await settle();
    await screen.issue();
    const posts = fetchFn.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0]![1]!.body))).toEqual({ acknowledged: true });
  });

  it('the sentence comes with the Sheets screen slice', () => {
    expect(sheetsSlice['office.issue.acknowledge']).toBe(SENTENCE);
    expect(sheetsSlice['office.revision_log.acknowledged']).toBe('Acknowledged by {name} · {at}');
  });
});

describe('EZD-736 Revision log shows who ticked the box and when', () => {
  it('AC-EZD-736-2 an acknowledged revision reads "Acknowledged by {name} · {date and time}"', async () => {
    const screen = createSheetsScreen(PROJECT, stubApi({ revisions: [REV0], nextRev: 1, canIssue: true }));
    await screen.load();
    await settle();
    const h = html(<RevisionLog screen={screen} timeZone="America/New_York" />);
    // 14:05 UTC on 09/29/26 is 10:05 AM in New York (EDT, UTC-4).
    expect(textOf(elements(h, 'revision-0-acknowledged')[0]!.inner)).toBe(
      'Acknowledged by Dana Ortiz · 09/29/26 10:05 AM',
    );
  });

  it('a revision with no recorded tick shows no line', async () => {
    const { acknowledgedBy: _a, acknowledgedAt: _b, ...bare } = REV0;
    void _a;
    void _b;
    const screen = createSheetsScreen(PROJECT, stubApi({ revisions: [bare], nextRev: 1, canIssue: true }));
    await screen.load();
    await settle();
    const h = html(<RevisionLog screen={screen} timeZone="UTC" />);
    expect(elements(h, 'revision-0')).toHaveLength(1);
    expect(elements(h, 'revision-0-acknowledged')).toHaveLength(0);
  });

  it('formats the date and time as MM/DD/YY h:mm AM/PM in the given time zone', () => {
    expect(acknowledgedDateTime('2026-12-02T00:30:00Z', 'UTC')).toBe('12/02/26 12:30 AM');
    expect(acknowledgedDateTime('2026-12-02T17:45:00Z', 'UTC')).toBe('12/02/26 5:45 PM');
    expect(acknowledgedDateTime('2026-12-02T17:45:00Z', 'America/New_York')).toBe('12/02/26 12:45 PM');
    expect(acknowledgedDateTime('not a time', 'UTC')).toBe('');
  });
});
