// EZD-718 (AC-EZD-718-1; 09h Revision rules "Changed objects clouded with delta tag automatically; revision block and
// log update on each sheet"; S13 Controls "Revision log row | Rev (or Version), date, description or sheets, status
// (Issued/Draft). | Note line under draft rev.", "Rail: Revision cloud | Manual cloud. | Clouds on changed objects are
// automatic."; Q-0200; board S13Sheets "Revision log | Rev 0 | 09/29/26 | Permit set | Issued", "Rev 1 | A3.0, A4.0 |
// Draft", "Δ1", "Clouded in Rev 1", "Clouds {n}"; vault/build/assumptions/EZD-718.md Settled rows): the Sheets screen
// driven by its store against a stubbed API and a model store: the log, the sheet rows' Δ tags, the canvas clouds and
// the Clouds tool.
import { CURRENT_SCHEMA_VERSION, sheetSvg, type SheetSetData } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import {
  defaultSheetSet,
  sheetDrawingArea,
  type SheetSetSummary,
} from '../../lib/sheets/sheet-set';
import { catalogFor } from '../../server/messages/catalog';
import { elements, textOf } from '../../../test-harness/projects-markup';
import type { SheetRenderer } from '../sheets';
import { createSheetsScreen } from './sheets-screen-store';
import { RevisionLog } from './RevisionLog';
import { SheetsCanvas } from './SheetsCanvas';
import { SheetsPanel } from './SheetsPanel';

const PROJECT = '00000000-0000-4000-8000-000000000718';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const NEW_WALL = '22222222-2222-4222-8222-222222222222';
const OLD_WALL = '33333333-3333-4333-8333-333333333333';
const floor: ObjectValue = {
  type: 'floor',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { name: 'Floor 1', order: 1 },
};
const wall = (status: string): ObjectValue => ({
  type: 'wall',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { level: FLOOR, status },
});
const summary = (): SheetSetSummary => ({
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
});
const REV0 = {
  id: 'r0',
  revNo: 0,
  issuedAt: '2026-09-29T14:00:00Z',
  description: null,
  modelVersionId: 'v0',
  exportJobId: null,
  sentTo: 'department',
  deltaObjectIds: [],
};
// The open sheet's drawing: both walls, as the sheet worker draws them (sheet-svg markup with data-object-id).
const markup = sheetSvg(
  {
    level: FLOOR,
    omitted: [],
    items: [
      {
        kind: 'line',
        layer: 'new',
        objectId: NEW_WALL,
        role: 'cut',
        from: { x: 0, y: 0 },
        to: { x: 120, y: 0 },
      },
      {
        kind: 'line',
        layer: 'existing',
        objectId: OLD_WALL,
        role: 'cut',
        from: { x: 0, y: 60 },
        to: { x: 120, y: 60 },
      },
    ],
  },
  { scale: 1 / 48, area: sheetDrawingArea('24x36') },
).markup;

// EZD-2186: each step waits for the thing it checks next (vi.waitFor tries the check again until it holds), never for
// a count of turns of the loop: how many turns a read and a draw take depends on how busy the machine is.
const until = (check: () => void) => vi.waitFor(check, { interval: 5 });
// The issued revisions are read and the open sheet is drawn.
const settled = (screen: ReturnType<typeof createSheetsScreen>) =>
  until(() => {
    expect(screen.get().issue.load).toBe('ready');
    expect(screen.get().drawing?.sheet).toBe('A3.0');
  });
let ids = 0;
const newId = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++ids).padStart(12, '0')}`;

async function ready(issueAnswer: unknown, extra: [string, ObjectValue][] = []) {
  const store = createModelStore({
    objects: new Map<string, ObjectValue>([
      [FLOOR, floor],
      [NEW_WALL, wall('new')],
      [OLD_WALL, wall('existing')],
      ...extra,
    ]),
  });
  const renderer: SheetRenderer = {
    render: vi.fn(async () => ({ markup, shown: [] })),
    dispose: vi.fn(),
  };
  const fetchFn = vi.fn(async (url: string) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (url.endsWith('/sheet-sets')) return json({ sets: [summary()] });
    if (url.endsWith('/issue')) return json(issueAnswer);
    return new Response('{}', { status: 404 });
  });
  const screen = createSheetsScreen(PROJECT, fetchFn, {
    loadRenderer: async () => renderer,
    newId,
  });
  await screen.load();
  screen.setModel(store);
  screen.setShown(true);
  screen.open('A3.0');
  await settled(screen);
  return { screen, store };
}

const html = (node: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );
const text = (h: string, id: string) => textOf(elements(h, id)[0]?.inner ?? '');

const afterRev1 = {
  revisions: [
    REV0,
    {
      ...REV0,
      id: 'r1',
      revNo: 1,
      issuedAt: '2026-10-05T10:00:00Z',
      modelVersionId: 'v1',
      sentTo: 'client',
      deltaObjectIds: [OLD_WALL],
    },
  ],
  nextRev: 2,
  canIssue: true,
  draft: [NEW_WALL],
  versions: [
    { versionNo: 1, sentAt: '2026-09-10T10:00:00Z' },
    { versionNo: 2, sentAt: '2026-10-05T10:00:00Z' },
  ],
};

describe('EZD-718 revision log', () => {
  it('shows Version N sends before Rev 0, Rev 0 Issued, Rev 1 Sent with its sheets, then the draft row', async () => {
    const { screen } = await ready(afterRev1);
    const h = html(<RevisionLog screen={screen} canEdit />);
    expect(text(h, 'version-1')).toBe('Version 109/10/26Sent');
    expect(elements(h, 'version-2')).toHaveLength(0);
    expect(text(h, 'revision-0')).toBe('Rev 009/29/26Permit setIssued');
    // Rev 1 changed the existing wall, drawn on A1.0, A2.0, A3.0 (and A4.0's elevations, A6.0's RCP, E1.0 ...).
    expect(text(h, 'revision-1')).toMatch(/^Rev 110\/05\/26A1\.0, A2\.0, A3\.0, A4\.0.*Sent$/);
    // The draft: the new wall shows only where Proposed is drawn.
    expect(text(h, 'revision-draft-sheets')).toMatch(/^A3\.0, A4\.0/);
    expect(text(h, 'revision-draft-sheets')).not.toContain('A1.0');
    expect(text(h, 'revision-draft')).toContain('Draft');
    expect(h).toContain('placeholder="Describe this revision"');
  });

  it('the draft row note is stored on the permit set for the draft number', async () => {
    const { screen, store } = await ready(afterRev1);
    expect(screen.setRevisionNote('Moved the sink wall')).toBe(true);
    const set = [...store.getState().objects.values()].find((v) => v.type === 'sheet_set');
    expect((set!.data as SheetSetData).revisionNote).toEqual({
      rev: 2,
      text: 'Moved the sink wall',
    });
    expect(screen.get().revision.note).toBe('Moved the sink wall');
  });

  it('before Rev 0 there is no draft row and no cloud', async () => {
    const { screen } = await ready({
      revisions: [],
      nextRev: 0,
      canIssue: true,
      draft: [],
      versions: [],
    });
    const h = html(<RevisionLog screen={screen} canEdit />);
    expect(text(h, 'revision-log')).toContain('No revisions yet.');
    expect(screen.get().revision.clouds).toEqual([]);
    expect(html(<SheetsCanvas screen={screen} canEdit />)).not.toContain(
      'data-testid="sheet-clouds-tool"',
    );
  });
});

describe('EZD-718 clouds on the sheet (AC-EZD-718-1: clouds on exactly the changed objects)', () => {
  it('clouds the changed object only, with the draft number, and lists it under Clouds', async () => {
    const { screen } = await ready(afterRev1);
    const clouds = screen.get().revision.clouds;
    expect(clouds.map((c) => [c.id, c.source, c.rev])).toEqual([[NEW_WALL, 'auto', 2]]);
    const h = html(<SheetsCanvas screen={screen} canEdit />);
    const drawn = elements(h, 'sheet-revision-cloud');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.attrs).toContain(`data-object-id="${NEW_WALL}"`);
    expect(text(h, 'sheet-delta-number')).toBe('2');
    expect(text(h, 'sheet-clouds-tool')).toBe('Clouds 1');
  });

  it('marks the sheets carrying a cloud with Δ and the legend', async () => {
    const { screen } = await ready(afterRev1);
    const h = html(<SheetsPanel screen={screen} canEdit={false} />);
    expect(text(h, 'sheet-row-A3.0')).toContain('Δ2');
    expect(text(h, 'sheet-row-A1.0')).not.toContain('Δ');
    expect(h).toContain('Clouded in Rev 2');
  });

  it('Remove cloud hides an automatic cloud for the draft revision', async () => {
    const { screen, store } = await ready(afterRev1);
    expect(screen.removeCloud(NEW_WALL)).toBe(true);
    expect(screen.get().revision.clouds).toEqual([]);
    expect(screen.get().revision.sheets).toEqual([]);
    const set = [...store.getState().objects.values()].find((v) => v.type === 'sheet_set');
    expect((set!.data as SheetSetData).hiddenClouds).toEqual([{ rev: 2, id: NEW_WALL }]);
  });

  it('a manual cloud drawn now carries the draft number', async () => {
    const { screen } = await ready(afterRev1);
    const boundary = [
      { x: 2, y: 2 },
      { x: 4, y: 2 },
      { x: 4, y: 4 },
      { x: 2, y: 4 },
    ];
    expect(screen.placeAnnotation({ kind: 'cloud', boundary })).toBe(true);
    const manual = screen.get().revision.clouds.find((c) => c.source === 'manual');
    expect(manual?.rev).toBe(2);
  });
});

describe('EZD-718 the draft follows saved edits (09h "Changed objects get clouds and a delta tag automatically")', () => {
  it('after Rev 0, a saved edit while Sheets is shown, and an edit made while it was hidden, get their clouds', async () => {
    // The server's draft: empty after Rev 0 until a save; the stubbed answer reads it at each GET.
    let draft: string[] = [];
    const answer = () => ({ revisions: [REV0], nextRev: 1, canIssue: true, draft, versions: [], removed: [] });
    const store = createModelStore({
      objects: new Map<string, ObjectValue>([
        [FLOOR, floor],
        [NEW_WALL, wall('new')],
        [OLD_WALL, wall('existing')],
      ]),
    });
    const fetchFn = vi.fn(async (url: string) => {
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.endsWith('/sheet-sets')) return json({ sets: [summary()] });
      if (url.endsWith('/issue')) return json(answer());
      return new Response('{}', { status: 404 });
    });
    const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup, shown: [] })), dispose: vi.fn() };
    const screen = createSheetsScreen(PROJECT, fetchFn, { loadRenderer: async () => renderer, newId });
    // The outbox: a save landing moves its status from saving to saved.
    type S = { status: string };
    const listeners = new Set<(now: S, before: S) => void>();
    let status: S = { status: 'idle' };
    const setStatus = (next: string) => {
      const before = status;
      status = { status: next };
      for (const l of listeners) l(status, before);
    };
    screen.setSync({
      flush: async () => {},
      getState: () => status,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A3.0');
    await settled(screen);
    expect(screen.get().revision.clouds).toEqual([]);

    // The new wall edited on the plan and saved: the server's draft now holds it.
    draft = [NEW_WALL];
    setStatus('saving');
    setStatus('saved');
    await until(() => expect(screen.get().revision.clouds.map((c) => [c.id, c.rev])).toEqual([[NEW_WALL, 1]]));
    expect(screen.get().revision.sheets[0]).toBe('A3.0');

    // Sheets hidden, the existing wall edited and saved meanwhile, Sheets shown again: its cloud is there too.
    screen.setShown(false);
    draft = [NEW_WALL, OLD_WALL];
    setStatus('saving');
    setStatus('saved');
    screen.setShown(true);
    await until(() =>
      expect(screen.get().revision.clouds.map((c) => c.id).sort()).toEqual([NEW_WALL, OLD_WALL].sort()),
    );
  });
});


// EZD-725 (AC-EZD-725-1 "A warning accepted with a note appears with that note in the issued set's issue log"; Q-0772
// "the issue log shows under each issued revision in the Revision log"; assumptions EZD-725 Settled wording "Issue
// log", "Accepted with note by {name} {date}", "Issued with this warning", "Dismissed by {name} {date}", "No warnings
// at issue.").
describe('EZD-725 issue log under each issued revision', () => {
  const NOTE = 'Owner chose this fan; inspector agreed on site.';
  const logged = {
    revisions: [
      {
        ...REV0,
        issueLog: [
          {
            kind: 'code_warning',
            ruleId: 'NEC-210-52C',
            objectId: NEW_WALL,
            code: 'NEC',
            section: '210.52(C)',
            note: NOTE,
            byName: 'Dana Ortiz',
            at: '2026-09-28T15:00:00Z',
          },
          { kind: 'checklist', row: 'engineer_letter' },
          { kind: 'dimensions_dismissed', count: 2, byName: 'Luis Vega', at: '2026-09-27T12:00:00Z' },
        ],
      },
      {
        ...REV0,
        id: 'r1',
        revNo: 1,
        issuedAt: '2026-10-05T10:00:00Z',
        modelVersionId: 'v1',
        deltaObjectIds: [OLD_WALL],
        issueLog: [],
      },
      {
        ...REV0,
        id: 'r2',
        revNo: 2,
        issuedAt: '2026-10-09T10:00:00Z',
        modelVersionId: 'v2',
        sentTo: 'client',
        deltaObjectIds: [],
        issueLog: null,
      },
    ],
    nextRev: 3,
    canIssue: true,
    draft: [],
    versions: [],
  };

  it('AC-EZD-725-1 shows the accepted note, who and when under the issued revision', async () => {
    const { screen } = await ready(logged);
    const h = html(<RevisionLog screen={screen} />);
    const entries = elements(h, 'revision-0-issue-log-entry').map((e) => textOf(e.inner));
    expect(text(h, 'revision-0-issue-log')).toMatch(/^Issue log/);
    expect(entries).toEqual([
      `NEC 210.52(C) · ${NOTE}Accepted with note by Dana Ortiz 09/28/26`,
      'Engineer letter on fileIssued with this warning',
      'All dimensions typedDismissed by Luis Vega 09/27/26',
    ]);
  });

  it('an issue with no warnings says so; a client send or an unrecorded log shows none', async () => {
    const { screen } = await ready(logged);
    const h = html(<RevisionLog screen={screen} />);
    expect(text(h, 'revision-1-issue-log')).toBe('Issue logNo warnings at issue.');
    expect(elements(h, 'revision-2-issue-log')).toHaveLength(0);
    // An answer without the log (a revision issued before it) shows no log either.
    const { screen: old } = await ready(afterRev1);
    expect(html(<RevisionLog screen={old} />)).not.toContain('Issue log');
  });
});
