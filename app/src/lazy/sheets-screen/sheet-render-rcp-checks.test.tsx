// AC-EZD-2181-4: the Sheets preview part of the A6.0 item's tests.
// EZD-2181 (AC-EZD-2181-3; audit 2026-12-17 N15 "A6.0 draws the RCP with the default ceiling checks, not the company
// Defaults ... the fixture schedule's catalog column prints 'Linked', not the item"; R7 the preview draws what the PDF
// prints): the open A6.0 is drawn with the ceiling checks the page hands over (from the project's Defaults) and with
// the linked catalog items' names (the company catalog list the countertop sheets already read), and drawn again when
// the checks change.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { rcpChecksOf } from '../../lib/sheets/rcp-checks';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import type { SheetRenderRequest } from '../sheets';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const CAN = '71111111-1111-4111-8111-111111111111';
const CAT = '91111111-1111-4111-8111-111111111111';
const SETS: SheetSetSummary[] = [
  {
    id: null,
    kind: 'permit',
    size: '24x36',
    keyPlacement: 'every_sheet',
    lastIssuedVersionId: null,
    sheets: defaultSheetSet(['rcp']),
  },
];
const value = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('EZD-2181 the A6.0 preview reads the Defaults and the catalog names', () => {
  it('AC-EZD-2181-3: the render request carries the checks and the item names, and a new clearance draws again', async () => {
    const store = createModelStore({
      objects: new Map([
        [FLOOR, value('floor', { name: 'Floor 1', order: 1 })],
        [
          CAN,
          value('device', {
            geometry: { point: { x: 36, y: 30 } },
            status: 'new',
            level: FLOOR,
            attributes: { kind: 'recessed_light', typeTag: 'A', lumens: 650, catalogItemId: CAT },
          }),
        ],
      ]),
    });
    const requests: SheetRenderRequest[] = [];
    const fetchFn = async (url: string) =>
      url.startsWith('/api/catalog?')
        ? new Response(JSON.stringify({ items: [{ id: CAT, name: 'Halo 6in LED' }] }), { status: 200 })
        : new Response(JSON.stringify({ sets: SETS }), { status: 200 });
    const screen = createSheetsScreen(PROJECT, fetchFn, {
      loadRenderer: async () => ({
        render: async (r) => {
          requests.push(r);
          return { markup: '<g/>', shown: [] };
        },
        dispose: () => {},
      }),
    });
    await screen.load();
    screen.setRcpChecks(rcpChecksOf({ fan_blade_clearance: 18 }));
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A6.0');
    await settle();
    const last = requests.at(-1)!;
    expect(last.sheet).toBe('A6.0');
    expect(last.rcpChecks).toEqual({ fanClearance: 18, actMinShare: 1 / 2 });
    expect(last.catalog).toEqual({ [CAT]: 'Halo 6in LED' });

    const before = requests.length;
    screen.setRcpChecks(rcpChecksOf({ fan_blade_clearance: 18 }));
    await settle();
    expect(requests).toHaveLength(before);
    screen.setRcpChecks(rcpChecksOf({ fan_blade_clearance: 24 }));
    await settle();
    expect(requests.at(-1)!.rcpChecks).toEqual({ fanClearance: 24, actMinShare: 1 / 2 });
  });
});
