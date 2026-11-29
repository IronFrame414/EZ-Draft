// EZD-724 (AC-EZD-724-1 "Dismissed warning stays hidden for that set", AC-EZD-724-2 "it is gone after issue"; S13
// Decision 3 "'All dimensions typed' is a warning in the checklist, not a gate. It dismisses with one click and clears
// when the set is issued"; board S13Sheets checklist row "All dimensions typed", "1 drawn-only dimension on A4.0 ·
// warning only", Show, Dismiss; vault/build/assumptions/EZD-724.md Settled "Dismiss needs Edit model and the lock and
// is hidden without them"): the row in the Sheets inspector, Dismiss through the editor's store, and an issue.
import { CURRENT_SCHEMA_VERSION, parseStoredObject } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { issueChecklist, type IssueFacts } from '../../lib/sheets/issue-checklist';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { createSheetsScreen } from './sheets-screen-store';
import { SheetsInspector } from './SheetsInspector';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PROJECT = uid(724);
const FLOOR = uid(900);
const WALL = uid(1);
const DIM_A = uid(11);
const DIM_B = uid(12);
const NEW_SET = uid(500);

const permit: SheetSetSummary = {
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
};

const base: IssueFacts = {
  sheets: permit.sheets.map((s) => s.number).filter((n) => n.startsWith('A')),
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-11-26T15:41:00Z', open: 0, accepted: 0 },
  orphans: [],
  loadCalc: null,
  engineerLettersMissing: 0,
  rendersAwaiting: 0,
};

const dimension = (wallId: string): ObjectValue => ({
  type: 'dimension',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { kind: 'wall_face', wallId, face: 'left' },
    status: 'existing',
    level: FLOOR,
    attributes: { kind: 'linear', offset: 12, override: null, auto: null, room: null },
  },
});

// The server's answer: the saved model's drawn-only dimensions and the saved set's acknowledged ones.
type Api = { drawnOnly: string[]; acknowledged?: string[]; post?: { status: number; body: unknown } };

function stubApi(api: Api) {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/code-check?checklist=1')) {
      const f: IssueFacts = { ...base, dimensions: { drawnOnly: api.drawnOnly, acknowledged: api.acknowledged ?? [] } };
      const { loadCalc: _drop, ...rest } = f;
      void _drop;
      return json({ facts: { ...rest, edition: 'fbc9_nec2023' }, checklist: issueChecklist(f) });
    }
    if (url.endsWith('/sheet-sets')) return json({ sets: [permit] });
    if (url.endsWith('/issue') && init?.method === 'POST') return json(api.post?.body ?? {}, api.post?.status ?? 500);
    if (url.endsWith('/issue')) return json({ revisions: [], nextRev: 0, canIssue: true });
    if (url.includes('/issue?rev=')) return json({ pdf: { status: 'queued', progress: 0, file: null } });
    return new Response('{}', { status: 404 });
  });
}

// A wall an import read off a scan (lengthSource), with the given dimensions on its face.
const wall = (lengthSource?: 'scan'): ObjectValue => ({
  type: 'wall',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
    status: 'existing',
    level: FLOOR,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'left',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [{ material: 'stud', thickness: 4.5 }],
      ...(lengthSource === undefined ? {} : { lengthSource }),
    },
  },
});

function model(dims: string[]) {
  return createModelStore({
    objects: new Map<string, ObjectValue>([
      [FLOOR, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } }],
      [WALL, wall('scan')],
      ...dims.map((id): [string, ObjectValue] => [id, dimension(WALL)]),
    ]),
  });
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const view = (screen: ReturnType<typeof createSheetsScreen>, canEdit = true) =>
  html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} canEdit={canEdit} />);
const text = (h: string, id: string) => textOf(elements(h, id)[0]?.inner ?? '');

async function open(api: Api, dims: string[]) {
  const store = model(dims);
  const fetchFn = stubApi(api);
  const screen = createSheetsScreen(PROJECT, fetchFn, {
    newId: () => NEW_SET,
    wait: async () => {},
    loadRenderer: async () => ({ render: async () => ({ markup: '', shown: [] }), dispose: () => {} }),
  });
  await screen.load();
  screen.setModel(store);
  await screen.reloadChecklist();
  return { store, screen, fetchFn };
}

describe('EZD-724 All dimensions typed', () => {
  it('shows amber under the title block with Show and Dismiss; warnings do not block issue', async () => {
    const { screen } = await open({ drawnOnly: [DIM_A] }, [DIM_A]);
    const h = view(screen);
    const rows = elements(h, 'issue-check-dimensions');
    expect(rows).toHaveLength(1);
    expect(attr(rows[0]!.attrs, 'data-status')).toBe('warning');
    expect(text(h, 'issue-check-dimensions')).toContain('All dimensions typed');
    expect(text(h, 'issue-check-dimensions')).toContain('1 drawn-only dimension · warning only');
    expect(text(h, 'issue-check-dimensions-show')).toBe('Show');
    expect(attr(elements(h, 'issue-check-dimensions-show')[0]!.attrs, 'href')).toBe(`/projects/${PROJECT}`);
    expect(text(h, 'issue-check-dimensions-dismiss')).toBe('Dismiss');
    expect(text(h, 'issue-checklist-block')).toBe('Warnings will not block issue.');
    const order = [...h.matchAll(/data-testid="issue-check-([a-z_]+)"/g)].map((m) => m[1]);
    expect(order.slice(0, 2)).toEqual(['title_block', 'dimensions']);
  });

  it('Dismiss is hidden without Edit model and the lock', async () => {
    const { screen } = await open({ drawnOnly: [DIM_A] }, [DIM_A]);
    const h = view(screen, false);
    expect(elements(h, 'issue-check-dimensions')).toHaveLength(1);
    expect(elements(h, 'issue-check-dimensions-dismiss')).toHaveLength(0);
  });

  it('AC-EZD-724-1: Dismiss writes the shown dimensions to the permit set and the row stays hidden for that set', async () => {
    const { store, screen } = await open({ drawnOnly: [DIM_A, DIM_B] }, [DIM_A, DIM_B]);
    expect(screen.dismissDimensions()).toBe(true);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
    // One sheet_set object, the permit set, holding both.
    const sets = [...store.getState().objects].filter(([, v]) => v.type === 'sheet_set');
    expect(sets.map(([id]) => id)).toEqual([NEW_SET]);
    const [id, v] = sets[0]!;
    const parsed = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    expect(parsed.ok && parsed.object.type === 'sheet_set' && parsed.object.data.kind).toBe('permit');
    expect(parsed.ok && parsed.object.type === 'sheet_set' && parsed.object.data.acknowledgedDimensions).toEqual([
      DIM_A,
      DIM_B,
    ]);
    // Read again (the server not yet saved: its set has none acknowledged): still hidden, from the live set.
    await screen.reloadChecklist();
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
    // Nothing left to dismiss.
    expect(screen.dismissDimensions()).toBe(false);
  });

  it('a dismissal saved on the set keeps the row hidden on a fresh screen', async () => {
    const { screen } = await open({ drawnOnly: [DIM_A], acknowledged: [DIM_A] }, [DIM_A]);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
  });

  it('a new drawn-only dimension after a dismissal brings the row back, for that one only', async () => {
    const { screen } = await open({ drawnOnly: [DIM_A, DIM_B], acknowledged: [DIM_A] }, [DIM_A, DIM_B]);
    const h = view(screen);
    expect(text(h, 'issue-check-dimensions')).toContain('1 drawn-only dimension · warning only');
  });

  it('a drawn-only dimension removed from the model is no longer counted', async () => {
    const { screen } = await open({ drawnOnly: [DIM_A, DIM_B] }, [DIM_A]);
    expect(text(view(screen), 'issue-check-dimensions')).toContain('1 drawn-only dimension · warning only');
  });

  it('typing the wall length (the wall loses its scan source) clears the row at once', async () => {
    const { store, screen } = await open({ drawnOnly: [DIM_A] }, [DIM_A]);
    screen.setShown(true);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(1);
    store.applyEdit([{ id: WALL, value: wall() }]);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
  });

  it('a dimension drawn on the scanned wall shows the row without a new read', async () => {
    const { store, screen } = await open({ drawnOnly: [] }, []);
    screen.setShown(true);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
    store.applyEdit([{ id: DIM_A, value: dimension(WALL) }]);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(1);
  });

  const postOf = (fetchFn: ReturnType<typeof stubApi>) =>
    fetchFn.mock.calls.filter(([url, init]) => url.endsWith('/issue') && init?.method === 'POST');

  it('AC-EZD-724-2: an issue by a member who may edit writes the list to the permit set before it posts', async () => {
    const { store, screen, fetchFn } = await open(
      { drawnOnly: [DIM_A], post: { status: 201, body: { revNo: 0, jobId: null, dimensionsAcknowledged: [] } } },
      [DIM_A],
    );
    screen.setCanEdit(true);
    let atPost: unknown = 'not posted';
    const real = fetchFn.getMockImplementation()!;
    fetchFn.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/issue') && init?.method === 'POST') {
        const set = [...store.getState().objects.values()].find((v) => v.type === 'sheet_set');
        atPost = (set?.data as { acknowledgedDimensions?: string[] } | undefined)?.acknowledgedDimensions;
      }
      return real(url, init);
    });
    await screen.issue();
    await settle();
    expect(postOf(fetchFn)).toHaveLength(1);
    expect(atPost).toEqual([DIM_A]);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
  });

  it('AC-EZD-724-2: an issue by a member who may not edit clears the row from the answer; the model is not edited', async () => {
    const { store, screen, fetchFn } = await open(
      {
        drawnOnly: [DIM_A],
        post: { status: 201, body: { revNo: 0, jobId: null, dimensionsAcknowledged: [DIM_A] } },
      },
      [DIM_A],
    );
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(1);
    await screen.issue();
    await settle();
    expect(postOf(fetchFn)).toHaveLength(1);
    expect([...store.getState().objects.values()].some((v) => v.type === 'sheet_set')).toBe(false);
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(0);
  });

  it('a blocked issue does not clear it', async () => {
    const { screen } = await open(
      { drawnOnly: [DIM_A], post: { status: 409, body: { gates: ['code_check'] } } },
      [DIM_A],
    );
    await screen.issue();
    await settle();
    expect(elements(view(screen), 'issue-check-dimensions')).toHaveLength(1);
  });
});
