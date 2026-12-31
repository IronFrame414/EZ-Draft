// EZD-3083 (spec "Flattened plan sheets" "Each catalog item draws the symbol defined for that sheet"; AC-EZD-3083-1):
// the Sheets screen reads the plan symbols of the catalog items the model's appliances link (GET /api/catalog/[id],
// the item detail's planSymbols) and hands them to the renderer with the open sheet, so E-1 draws the dishwasher's
// own symbol, as the PDF does. A model that links no item reads none.
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { SheetRenderer, SheetRenderRequest } from '../sheets';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '30830000-0000-4000-8000-0000000000a1';
const FLOOR = '30830000-0000-4000-8000-0000000000a2';
const DW = '30830000-0000-4000-8000-0000000000a3';
const ITEM = '30830000-0000-4000-8000-0000000000a4';
const SYMBOLS = {
  floor_plan: 'cabinet_box',
  electrical: 'dedicated_circuit',
  plumbing: 'supply_drain_tag',
};
const SETS: SheetSetSummary[] = [
  {
    id: null,
    kind: 'permit',
    size: '24x36',
    keyPlacement: 'every_sheet',
    lastIssuedVersionId: null,
    sheets: defaultSheetSet([]),
  },
];
const flush = () => new Promise((r) => setTimeout(r, 0));

const model = (linked: boolean): Map<string, ObjectValue> =>
  new Map<string, ObjectValue>([
    [
      FLOOR,
      { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } },
    ],
    [
      DW,
      {
        type: 'fixture',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          geometry: { center: { x: 30, y: 12 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: FLOOR,
          attributes: {
            kind: 'dishwasher',
            width: 24,
            depth: 24,
            ...(linked ? { catalogItemId: ITEM } : {}),
          },
        },
      },
    ],
  ]);

function setup(linked: boolean) {
  const store = createModelStore({ objects: model(linked) });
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
      : url === `/api/catalog/${ITEM}`
        ? new Response(JSON.stringify({ item: { id: ITEM, planSymbols: SYMBOLS } }), {
            status: 200,
          })
        : new Response('{}', { status: 404 }),
  );
  const screen = createSheetsScreen(PROJECT, fetchFn, { loadRenderer: async () => renderer });
  return { store, screen, asked, fetchFn };
}

describe("EZD-3083 the Sheets screen reads the linked catalog items' plan symbols", () => {
  it("E-1 is drawn with the dishwasher item's plan symbols, read once", async () => {
    const { store, screen, asked, fetchFn } = setup(true);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('E-1');
    for (let i = 0; i < 5; i++) await flush();
    expect(
      asked.some(
        (r) => r.sheet === 'E-1' && r.planSymbols?.[ITEM]?.electrical === 'dedicated_circuit',
      ),
    ).toBe(true);
    screen.open('P-1');
    for (let i = 0; i < 3; i++) await flush();
    expect(fetchFn.mock.calls.filter(([u]) => u === `/api/catalog/${ITEM}`)).toHaveLength(1);
  });

  it('a model that links no catalog item reads none and sends none', async () => {
    const { store, screen, asked, fetchFn } = setup(false);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('E-1');
    for (let i = 0; i < 5; i++) await flush();
    expect(asked.some((r) => r.sheet === 'E-1')).toBe(true);
    expect(asked.every((r) => r.planSymbols === undefined)).toBe(true);
    expect(fetchFn.mock.calls.some(([u]) => String(u).startsWith('/api/catalog/'))).toBe(false);
  });
});
