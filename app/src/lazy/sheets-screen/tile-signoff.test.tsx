// EZD-734 (AC-EZD-734-1 "A signed-off layout shows who signed and when", AC-EZD-734-2 "A changed layout needs a new
// sign-off"; vault/build/assumptions/EZD-734.md Settled "Where who signed and when shows": "On the A7.0 row of the
// Sheets list ... Text: "Tile layout signed off by {name} · {Mon D, YYYY}", or "Tile layout changed since sign-off",
// or nothing before any sign-off. Tested on the Sheets list"). The sign-off arrives with the sheet-sets answer.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { defaultSheetSet, sheetsForSet, type Sheet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import type { TileSignoff } from '../../lib/sheets/tile-signoff';
import { createSheetsScreen } from './sheets-screen-store';
import { SheetsPanel } from './SheetsPanel';

const PROJECT = '00000000-0000-4000-8000-000000000001';

function permitWithTile(): Sheet[] {
  const base = defaultSheetSet([]);
  const a4 = base.find((s) => s.number === 'A4.0')!;
  return [...base, { ...a4, number: 'A7.0', title: 'Tile layout' }];
}

const SETS: SheetSetSummary[] = [
  {
    id: null,
    kind: 'permit',
    size: '24x36',
    keyPlacement: 'every_sheet',
    lastIssuedVersionId: null,
    sheets: permitWithTile(),
  },
  {
    id: null,
    kind: 'client',
    size: '11x17',
    keyPlacement: 'every_sheet',
    lastIssuedVersionId: null,
    sheets: sheetsForSet('client', []),
  },
];

async function panel(tileSignoff: TileSignoff | null | undefined): Promise<string> {
  const fetchFn = vi.fn(async (url: string) =>
    url.endsWith('/sheet-sets')
      ? new Response(JSON.stringify(tileSignoff === undefined ? { sets: SETS } : { sets: SETS, tileSignoff }), {
          status: 200,
        })
      : new Response('{}', { status: 404 }),
  );
  const screen = createSheetsScreen(PROJECT, fetchFn);
  await screen.load();
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <SheetsPanel screen={screen} canEdit={false} />
    </MessagesProvider>,
  );
}

const rowOf = (h: string, number: string): string => elements(h, `sheet-row-${number}`)[0]?.inner ?? '';

describe('EZD-734 tile layout sign-off on the Sheets list', () => {
  it('AC-EZD-734-1 the A7.0 row shows who signed off and when', async () => {
    const h = await panel({
      printedName: 'Jo Hendricks',
      approvedAt: '2026-12-09T15:00:00.000Z',
      timeZone: 'America/Chicago',
      changed: false,
    });
    const row = rowOf(h, 'A7.0');
    expect(textOf(row)).toContain('Tile layout signed off by Jo Hendricks · Dec 9, 2026');
    expect(elements(row, 'sheet-row-tile-signoff')).toHaveLength(1);
    // Only the tile sheet's row carries it.
    expect(elements(h, 'sheet-row-tile-signoff')).toHaveLength(1);
    expect(rowOf(h, 'A4.0')).not.toContain('signed off');
  });

  it('AC-EZD-734-2 a changed layout shows it needs a new sign-off', async () => {
    const h = await panel({
      printedName: 'Jo Hendricks',
      approvedAt: '2026-12-09T15:00:00.000Z',
      timeZone: 'America/Chicago',
      changed: true,
    });
    const row = rowOf(h, 'A7.0');
    expect(textOf(row)).toContain('Tile layout changed since sign-off');
    expect(row).not.toContain('signed off by');
  });

  it('shows nothing before any sign-off', async () => {
    for (const none of [null, undefined]) {
      const h = await panel(none);
      expect(elements(h, 'sheet-row-A7.0')).toHaveLength(1);
      expect(elements(h, 'sheet-row-tile-signoff')).toHaveLength(0);
    }
  });
});
