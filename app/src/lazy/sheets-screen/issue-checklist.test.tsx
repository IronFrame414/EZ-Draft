// EZD-716 (AC-EZD-716-1 "An orphan 'Not on a wall' flag blocks Issue"; S13 Controls "Issue checklist row ... Green
// check, amber warning, red gate"; board S13Sheets inspector wording "Issue checklist", "No red / orphan flags",
// "0 open on 10 sheets", "Code check reviewed", "Review"; phase-07 EZD-716 "Title block complete" with "Owner and
// parcel imported" in its detail line): the Sheets inspector's checklist, read from the issue-checklist route.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { issueChecklist, type IssueFacts } from '../../lib/sheets/issue-checklist';
import { createSheetsScreen, liveScaleFacts } from './sheets-screen-store';
import { defaultSheetSet, defaultSheetSetData, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { SheetsInspector } from './SheetsInspector';
import { sheetViewports } from '../../lib/sheets/viewport';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const PROJECT = '00000000-0000-4000-8000-000000000716';
const TEN = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'A-6', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];

const facts: IssueFacts = {
  sheets: TEN,
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-11-26T15:41:00Z', open: 0, accepted: 1 },
  orphans: [{ objectId: '00000000-0000-4000-8000-0000000000d1', kind: 'not_on_wall' }],
  loadCalc: { state: 'done', edition: 'fbc9_nec2023', serviceAmps: 200, pass: true },
  engineerLettersMissing: 0,
  rendersAwaiting: 2,
};

// The route's answer: the facts it reads (all but the load calc) and the rows it works out from them.
const answer = (f: IssueFacts) => {
  const { loadCalc: _drop, ...rest } = f;
  void _drop;
  return { facts: { ...rest, edition: 'fbc9_nec2023' }, checklist: issueChecklist(f) };
};

function stubFetch(body: unknown, status = 200) {
  return vi.fn(async (url: string) =>
    url.endsWith('/code-check?checklist=1')
      ? new Response(JSON.stringify(body), { status })
      : new Response('{}', { status: 404 }),
  );
}

const text = (h: string, id: string) => textOf(elements(h, id)[0]?.inner ?? '');
const status = (h: string, id: string) => attr(elements(h, id)[0]?.attrs ?? '', 'data-status');

describe('EZD-716 issue checklist in the Sheets inspector', () => {
  it('AC-EZD-716-1: an orphan Not on a wall flag shows as a red gate and the checklist says issue is blocked', async () => {
    const f = stubFetch(answer(facts));
    const screen = createSheetsScreen(PROJECT, f);
    await screen.load();
    await screen.reloadChecklist();
    expect(f).toHaveBeenCalledWith(`/api/projects/${PROJECT}/code-check?checklist=1`, { cache: 'no-store' });
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(text(h, 'issue-checklist')).toContain('Issue checklist');
    expect(status(h, 'issue-check-orphan_flags')).toBe('gate');
    expect(text(h, 'issue-check-orphan_flags')).toContain('No red / orphan flags');
    expect(text(h, 'issue-check-orphan_flags')).toContain('1 open on 11 sheets');
    expect(elements(h, 'issue-check-orphan_flags-open')).toHaveLength(1);
    expect(text(h, 'issue-checklist-block')).toBe('Red items block issue until they are fixed.');
  });

  it('every gate clear: green rows, amber warnings, and warnings do not block', async () => {
    const screen = createSheetsScreen(PROJECT, stubFetch(answer({ ...facts, orphans: [] })));
    await screen.reloadChecklist();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(status(h, 'issue-check-title_block')).toBe('pass');
    expect(text(h, 'issue-check-title_block')).toContain('Title block complete');
    expect(text(h, 'issue-check-title_block')).toContain('Owner and parcel imported');
    expect(status(h, 'issue-check-code_check')).toBe('pass');
    expect(text(h, 'issue-check-code_check')).toContain('Code check reviewed');
    expect(elements(h, 'issue-check-code_check-review')).toHaveLength(1);
    expect(text(h, 'issue-check-orphan_flags')).toContain('0 open on 11 sheets');
    expect(text(h, 'issue-check-load_calc')).toContain('E-2 · NEC 2023 · 200 A service OK');
    expect(status(h, 'issue-check-renders')).toBe('warning');
    expect(text(h, 'issue-check-renders')).toContain('2 renders awaiting approval');
    expect(text(h, 'issue-checklist-block')).toBe('Warnings will not block issue.');
  });

  it('a failed read says so', async () => {
    const screen = createSheetsScreen(PROJECT, stubFetch({ error: {} }, 500));
    await screen.reloadChecklist();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(text(h, 'issue-checklist-load')).toBe('The checklist could not load.');
  });

  // phase-07 EZD-716 "Load calc complete only when the set contains E-2": with the model shown, the row comes from
  // the live model's main panel; a model with no panel has no load calc, a red gate.
  it('the load calc row is worked out from the live model: no panel is a red gate', async () => {
    const screen = createSheetsScreen(PROJECT, stubFetch(answer({ ...facts, orphans: [], loadCalc: null })));
    screen.setModel({ getState: () => ({ objects: new Map() }), subscribe: () => () => {} });
    await screen.reloadChecklist();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(status(h, 'issue-check-load_calc')).toBe('gate');
    expect(text(h, 'issue-check-load_calc')).toContain('E-2 · no load calc yet');
    expect(screen.get().checklist?.blocked).toBe(true);
  });
});

// EZD-727 (Q-0771; S15c Minimum scale check, Max file size; assumptions EZD-727 Settled wording "Plan scale" ("{sheet}:
// {scale} is below {profile}'s {minimum}") and "File size" ("{file} is {size} MB; {profile} allows {limit} MB per
// file"); 08 Broward minimum 3/16" = 1'-0").
describe('EZD-727 Plan scale and File size rows in the Sheets inspector', () => {
  it('AC-EZD-727-2: a Broward profile warns on a 1/8" plan viewport, amber, and does not block', async () => {
    const f: IssueFacts = {
      ...facts,
      orphans: [],
      scale: { profile: 'Broward County', minimum: 0.1875, below: [{ sheet: 'A-2', scale: '1/8' }] },
      fileSize: [{ file: '336 Golfview Rd buildingplans A1.0.pdf', mb: 12.3, limitMb: 10, profile: 'Palm Beach County' }],
    };
    const screen = createSheetsScreen(PROJECT, stubFetch(answer(f)));
    await screen.reloadChecklist();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(status(h, 'issue-check-plan_scale')).toBe('warning');
    expect(text(h, 'issue-check-plan_scale')).toContain('Plan scale');
    expect(text(h, 'issue-check-plan_scale')).toContain(
      'A-2: 1/8" = 1\'-0" is below Broward County\'s 3/16" = 1\'-0"',
    );
    expect(status(h, 'issue-check-file_size')).toBe('warning');
    expect(text(h, 'issue-check-file_size')).toContain('File size');
    expect(text(h, 'issue-check-file_size')).toContain(
      '336 Golfview Rd buildingplans A1.0.pdf is 12.3 MB; Palm Beach County allows 10 MB per file',
    );
    expect(text(h, 'issue-checklist-block')).toBe('Warnings will not block issue.');
  });

  it('the Plan scale facts follow the live permit set: a viewport changed to 1/8" warns, back to 1/4" clears', () => {
    const base: SheetSetSummary = {
      id: null,
      kind: 'permit',
      size: '24x36',
      keyPlacement: 'every_sheet',
      lastIssuedVersionId: null,
      sheets: defaultSheetSet([]),
    };
    const saved = { profile: 'Broward County', minimum: 0.1875, below: [] };
    const vp = (scale: '1/8' | '1/4') => ({
      ...base,
      viewports: [
        { id: '00000000-0000-4000-8000-000000000727', sheet: 'A-2', kind: 'plan' as const, level: null, view: 'proposed' as const, scale },
      ],
      viewportSheets: ['A-2'],
    });
    expect(liveScaleFacts(null, saved, vp('1/8'), [])?.below).toEqual([{ sheet: 'A-2', scale: '1/8' }]);
    expect(liveScaleFacts(null, saved, vp('1/4'), [])?.below).toEqual([]);
    // The default plan viewports are 1/4" (S13 "Plans 1/4\""): none below 3/16".
    expect(liveScaleFacts(null, saved, base, [])?.below).toEqual([]);
    expect(liveScaleFacts(null, undefined, vp('1/8'), [])).toBeUndefined();
  });
});

// EZD-2181 (AC-EZD-2181-1; audit 2026-12-17 N8; Q-0763 and vault/build/assumptions/EZD-708c.md "E-2 with one floor,
// E-3 with two"): the load calc row's detail line names the set's real panel sheet; the board's one-floor text stays
// "E-2 · NEC 2023 · 200 A service OK" (the EZD-716 test above).
describe('EZD-2181 the load calc row names the real panel sheet', () => {
  const TWO = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'A-6', 'D-1', 'E-1', 'E-2', 'E-3', 'R-1', 'X-1'];

  it('AC-EZD-2181-1: on a two-floor set the done row reads E-3', async () => {
    const screen = createSheetsScreen(PROJECT, stubFetch(answer({ ...facts, sheets: TWO, orphans: [] })));
    await screen.reloadChecklist();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(text(h, 'issue-check-load_calc')).toContain('E-3 · NEC 2023 · 200 A service OK');
    expect(text(h, 'issue-check-load_calc')).not.toContain('E-2');
  });

  it('AC-EZD-2181-1: on a two-floor set the live model with no panel reads E-3 · no load calc yet', async () => {
    const screen = createSheetsScreen(
      PROJECT,
      stubFetch(answer({ ...facts, sheets: TWO, orphans: [], loadCalc: null })),
    );
    screen.setModel({ getState: () => ({ objects: new Map() }), subscribe: () => () => {} });
    await screen.reloadChecklist();
    const h = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(text(h, 'issue-check-load_calc')).toContain('E-3 · no load calc yet');
  });

  // EZD-2246 (AC-EZD-2246-2): a default plan viewport is checked at the scale the server worked out its sheet prints it
  // at on the live set's paper (ScaleFacts `fitted`), not its 1/4" default; a viewport the user set keeps its own scale.
  it('the live Plan scale row reads a default plan at its fitted scale on the live paper: letter warns, 24x36 does not', () => {
    const base: SheetSetSummary = {
      id: null,
      kind: 'permit',
      size: '8.5x11',
      keyPlacement: 'every_sheet',
      lastIssuedVersionId: null,
      sheets: defaultSheetSet([]),
    };
    const index = sheetViewports({}, 'A-2', []).findIndex((v) => v.kind === 'plan');
    expect(index).toBeGreaterThanOrEqual(0);
    const saved = {
      profile: 'Broward County',
      minimum: 0.1875,
      below: [],
      fitted: [
        { size: '8.5x11' as const, sheet: 'A-2', index, scale: '1/8' as const },
        { size: '24x36' as const, sheet: 'A-2', index, scale: '1/4' as const },
      ],
    };
    expect(liveScaleFacts(null, saved, base, [])?.below).toEqual([{ sheet: 'A-2', scale: '1/8' }]);
    expect(liveScaleFacts(null, saved, { ...base, size: '24x36' }, [])?.below).toEqual([]);
    // The live model's set wins over the summary: its paper changed to 24x36 on this screen.
    const live = new Map([
      [
        '00000000-0000-4000-8000-000000002247',
        { type: 'sheet_set', schemaVersion: CURRENT_SCHEMA_VERSION, data: { ...defaultSheetSetData('permit'), size: '24x36' } },
      ],
    ]);
    expect(liveScaleFacts(live as never, saved, base, [])?.below).toEqual([]);
    // A viewport the user set to 1/4" keeps 1/4" whatever the server fitted the default to.
    const stored: SheetSetSummary = {
      ...base,
      viewports: [
        { id: '00000000-0000-4000-8000-000000002246', sheet: 'A-2', kind: 'plan', level: null, view: 'proposed', scale: '1/4' },
      ],
      viewportSheets: ['A-2'],
    };
    expect(liveScaleFacts(null, saved, stored, [])?.below).toEqual([]);
  });
});
