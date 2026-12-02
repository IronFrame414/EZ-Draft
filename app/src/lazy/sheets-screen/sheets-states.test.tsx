// EZD-722 (S13 States: "Blocked: gate open; Issue disabled with reason", "Offline: Issue disabled with a 'Needs
// connection' note", "Empty: default set listed with blank viewports and a note to draw or import first", "Permission
// denied: controls the user lacks are hidden (no Issue permit sets / Issue revisions hides Issue)"; AC-EZD-722-2..5):
// the Sheets screen's states, driven by the screen store against a stubbed API. AC-EZD-722-1 (progress during export)
// is the browser test app/e2e/sheets-states.spec.ts.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { issueChecklist, type IssueFacts } from '../../lib/sheets/issue-checklist';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { createSheetsScreen } from './sheets-screen-store';
import { IssueFooter } from './IssueButton';
import { SheetsCanvas } from './SheetsCanvas';
import { SheetsInspector } from './SheetsInspector';
import { SheetsPanel } from './SheetsPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const PROJECT = '00000000-0000-4000-8000-000000000722';
const FLOOR = '11111111-1111-4111-8111-111111111722';
const WALL = '22222222-2222-4222-8222-222222222722';
const SET: SheetSetSummary = {
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
};
const passing: IssueFacts = {
  sheets: ['A0.0', 'A1.0', 'A2.0', 'A3.0'],
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-09-29T14:00:00Z', open: 0, accepted: 0 },
  orphans: [],
  loadCalc: null,
  engineerLettersMissing: 0,
  rendersAwaiting: 0,
};
// Two gates: the title block lacks the parcel number, and one object is not on a wall.
const blocked: IssueFacts = {
  ...passing,
  titleBlockMissing: ['parcel_number'],
  orphans: [{ objectId: '00000000-0000-4000-8000-0000000000d1', kind: 'not_on_wall' }],
};

function stubApi(facts: IssueFacts, canIssue = true) {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/code-check?checklist=1')) {
      const { loadCalc: _drop, ...rest } = facts;
      void _drop;
      return json({
        facts: { ...rest, edition: 'fbc9_nec2023' },
        checklist: issueChecklist(facts),
      });
    }
    if (url.endsWith('/sheet-sets')) return json({ sets: [SET] });
    if (url.endsWith('/issue') && init?.method === 'POST') return json({}, 500);
    if (url.endsWith('/issue')) return json({ revisions: [], nextRev: 0, canIssue });
    return new Response('{}', { status: 404 });
  });
}

const settle = () => new Promise((r) => setTimeout(r, 0));
async function loaded(facts: IssueFacts, canIssue = true) {
  const fetchFn = stubApi(facts, canIssue);
  const screen = createSheetsScreen(PROJECT, fetchFn);
  await screen.load();
  await settle();
  return { screen, fetchFn };
}

const footer = (screen: ReturnType<typeof createSheetsScreen>, online: boolean) =>
  html(<IssueFooter screen={screen} online={online} />);
const text = (h: string, id: string) => textOf(elements(h, id)[0]?.inner ?? '');
const disabled = (h: string) => attr(elements(h, 'issue-button')[0]!.attrs, 'disabled');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EZD-722 Sheets states', () => {
  it("AC-EZD-722-2: a blocked issue shows its reason, the open gates by name, as the disabled button's description", async () => {
    const { screen } = await loaded(blocked);
    const h = footer(screen, true);
    expect(disabled(h)).not.toBeNull();
    expect(text(h, 'issue-blocked-reason')).toBe(
      'Blocked until done: Title block complete, No red / orphan flags',
    );
    const reasonId = attr(elements(h, 'issue-blocked-reason')[0]!.attrs, 'id');
    expect(reasonId).not.toBeNull();
    expect(attr(elements(h, 'issue-button')[0]!.attrs, 'aria-describedby')).toBe(reasonId);
  });

  it('AC-EZD-722-2: a gate the server names on Issue shows as the reason too', async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) =>
      url.endsWith('/issue') && init?.method === 'POST'
        ? new Response(
            JSON.stringify({ error: { code: 'issue_blocked' }, gates: ['code_check'] }),
            { status: 409 },
          )
        : stubApi(passing)(url, init),
    );
    const screen = createSheetsScreen(PROJECT, fetchFn);
    await screen.load();
    await settle();
    await screen.issue();
    const h = footer(screen, true);
    expect(text(h, 'issue-blocked-reason')).toBe('Blocked until done: Code check reviewed');
    expect(text(h, 'issue-blocked')).toBe('Red items block issue until they are fixed.');
  });

  it('a set that passes every gate shows no reason, and the button waits only on the responsibility box', async () => {
    const { screen } = await loaded(passing);
    const h = footer(screen, true);
    // EZD-736: the box starts unticked, so the button is disabled until it is ticked.
    expect(disabled(h)).toBe('');
    expect(elements(h, 'issue-blocked-reason')).toHaveLength(0);
    expect(elements(h, 'issue-offline')).toHaveLength(0);
  });

  it('AC-EZD-722-3: offline shows "Needs connection" with Issue disabled', async () => {
    const { screen } = await loaded(passing);
    const h = footer(screen, false);
    expect(text(h, 'issue-offline')).toBe('Needs connection');
    expect(disabled(h)).not.toBeNull();
    const noteId = attr(elements(h, 'issue-offline')[0]!.attrs, 'id');
    expect(attr(elements(h, 'issue-button')[0]!.attrs, 'aria-describedby')).toBe(noteId);
  });

  it('offline, the store does not issue', async () => {
    const { screen, fetchFn } = await loaded(passing);
    vi.stubGlobal('navigator', { onLine: false });
    await screen.issue();
    expect(fetchFn.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    expect(screen.get().issue.run).toEqual({ kind: 'idle' });
  });

  it('AC-EZD-722-4: an empty set shows its note, with the default set still listed; the note leaves with the first wall', async () => {
    const store = createModelStore({
      objects: new Map<string, ObjectValue>([
        [
          FLOOR,
          {
            type: 'floor',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: { name: 'Floor 1', order: 1 },
          },
        ],
      ]),
    });
    const screen = createSheetsScreen(PROJECT, stubApi(passing), {
      loadRenderer: async () => ({
        render: async () => ({ markup: '', shown: [] }),
        dispose: () => {},
      }),
    });
    await screen.load();
    await settle();
    // No model yet (still loading): no note.
    expect(elements(html(<SheetsCanvas screen={screen} />), 'sheets-empty')).toHaveLength(0);

    screen.setModel(store);
    screen.setShown(true);
    await settle();
    expect(screen.get().empty).toBe(true);
    const canvas = html(<SheetsCanvas screen={screen} />);
    expect(text(canvas, 'sheets-empty')).toBe(
      'Nothing drawn yet. Draw or import the plan first; the sheets fill in from it.',
    );
    // The default set is still listed and its first sheet open.
    expect(attr(elements(canvas, 'sheet-preview')[0]!.attrs, 'data-sheet')).toBe('A0.0');
    const panel = html(<SheetsPanel screen={screen} canEdit={false} />);
    for (const s of SET.sheets) expect(elements(panel, `sheet-row-${s.number}`)).toHaveLength(1);

    const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level: FLOOR });
    if (!made.ok) throw new Error(made.reason);
    store.applyEdit([
      { id: WALL, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } },
    ]);
    await settle();
    expect(screen.get().empty).toBe(false);
    expect(elements(html(<SheetsCanvas screen={screen} />), 'sheets-empty')).toHaveLength(0);
    screen.dispose();
  });

  it('AC-EZD-722-5: a user without the permission sees no Issue button, nor its blocked or offline notes', async () => {
    const { screen } = await loaded(blocked, false);
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(elements(h, 'issue-checklist')).toHaveLength(1);
    expect(elements(h, 'issue-footer')).toHaveLength(0);
    expect(elements(h, 'issue-button')).toHaveLength(0);
    const offline = footer(screen, false);
    expect(elements(offline, 'issue-button')).toHaveLength(0);
    expect(elements(offline, 'issue-blocked-reason')).toHaveLength(0);
    expect(elements(offline, 'issue-offline')).toHaveLength(0);
  });
});
