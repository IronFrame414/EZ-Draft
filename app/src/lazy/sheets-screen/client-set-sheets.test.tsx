// EZD-720 (AC-EZD-720-1 "Switching to the Client set shows the countertop sheets"; AC-EZD-720-2 "the Permit set never
// contains them"). On the Sheets screen the client set's countertop sheets (A-8 Countertop plan, A-9 Edge details;
// vault/build/assumptions/EZD-720.md Settled) follow the live model: they come with the first countertop piece and go
// with the last, and the permit set never lists them. The pieces are EZD-418's board tops
// (editor/countertops/test-fixture.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { elements } from '../../../test-harness/projects-markup';
import { defaultSheetSet, sheetsForSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { createModelStore } from '../../editor/model/model-store';
import { boardPiecesModel, CT_FLOOR } from '../../editor/countertops/test-fixture';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { SheetRenderer, SheetRenderRequest } from '../sheets';
import { createSheetsScreen } from './sheets-screen-store';
import { SheetsPanel } from './SheetsPanel';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const SETS: SheetSetSummary[] = [
  { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
  { id: null, kind: 'client', size: '11x17', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: sheetsForSet('client', []) },
];
const NINE = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];
const flush = () => new Promise((r) => setTimeout(r, 0));

const floorOnly = (): Map<string, ObjectValue> =>
  new Map([[CT_FLOOR, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } }]]);

function setup() {
  const store = createModelStore({ objects: floorOnly() });
  const asked: SheetRenderRequest[] = [];
  const renderer: SheetRenderer = {
    render: vi.fn(async (req: SheetRenderRequest) => {
      asked.push(req);
      return { markup: '', shown: [] };
    }),
    dispose: vi.fn(),
  };
  const fetchFn = vi.fn(async (url: string) =>
    url.endsWith('/sheet-sets')
      ? new Response(JSON.stringify({ sets: SETS }), { status: 200 })
      : new Response('{}', { status: 404 }),
  );
  const screen = createSheetsScreen(PROJECT, fetchFn, { loadRenderer: async () => renderer });
  return { store, screen, asked, fetchFn };
}

const numbers = (screen: ReturnType<typeof setup>['screen'], kind: 'permit' | 'client') =>
  screen.get().sets.find((s) => s.kind === kind)?.sheets.map((s) => s.number);

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

describe('EZD-720 client set countertop sheets on the Sheets screen', () => {
  it('AC-1: placing tops adds A-8 and A-9 to the client set; switching to it lists them; the permit set never does', async () => {
    const { store, screen } = setup();
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    expect(numbers(screen, 'client')).toEqual(['R-1']);

    const tops = [...boardPiecesModel()].filter(([, v]) => v.type === 'countertop_piece');
    store.applyEdit(tops.map(([id, value]) => ({ id, value })));
    expect(numbers(screen, 'client')).toEqual(['A-8', 'A-9', 'R-1']);
    expect(numbers(screen, 'permit')).toEqual(NINE);

    screen.chooseSet('client');
    const h = html(<SheetsPanel screen={screen} canEdit={false} />);
    expect(elements(h, 'sheet-row-A-8')).toHaveLength(1);
    expect(elements(h, 'sheet-row-A-9')).toHaveLength(1);

    screen.chooseSet('permit');
    const p = html(<SheetsPanel screen={screen} canEdit={false} />);
    expect(elements(p, 'sheet-row-A-8')).toHaveLength(0);
    expect(elements(p, 'sheet-row-A-9')).toHaveLength(0);

    // The last top removed: the countertop sheets leave the client set.
    store.applyEdit(tops.map(([id]) => ({ id, value: null })));
    expect(numbers(screen, 'client')).toEqual(['R-1']);
  });

  it('AC-1: the open A-8 is drawn with the model and the names it prints, read once', async () => {
    const { store, screen, asked, fetchFn } = setup();
    store.applyEdit(
      [...boardPiecesModel()].filter(([, v]) => v.type === 'countertop_piece').map(([id, value]) => ({ id, value })),
    );
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.chooseSet('client');
    screen.open('A-8');
    await flush();
    await flush();
    expect(asked.some((r) => r.sheet === 'A-8' && r.names !== undefined)).toBe(true);
    screen.open('A-9');
    await flush();
    expect(asked.some((r) => r.sheet === 'A-9')).toBe(true);
    const nameReads = fetchFn.mock.calls.filter(([u]) => u === '/api/edge-profiles');
    expect(nameReads).toHaveLength(1);
  });
});
