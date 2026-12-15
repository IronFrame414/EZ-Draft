// EZD-2118 (AC-EZD-2118-2, -3; Q-0765): the Sheets preview's title block re-reads its code edition without a reload.
// When the project's edition changes (a permit date moved across 12/31/2026; features/sheets.tsx calls this when the
// re-read defaults carry a new edition), reloadTitleBlock() reads GET /sheet-sets again and replaces only the title
// block: the screen stays ready on the same sets and open sheet. A failed read keeps the title block shown. Expected
// text: the sheet words of the title block (EZD-2109; board S15gCode labels) "FBC 9th ed. · NEC 2023" and
// "FBC 8th ed. · NEC 2020".
import { describe, expect, it, vi } from 'vitest';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';

const tb = (codeEdition: string): ProjectTitleBlock => ({
  company: null,
  companyName: 'Worth Properties',
  licenseNo: 'CGC1541042',
  projectName: 'Hendricks kitchen',
  address: '336 Golfview Rd',
  codeEdition,
  scopeOfWork: null,
  owner: null,
  parcel: null,
  drawn: 'JB',
});

const SETS: SheetSetSummary[] = [
  { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
];

function project(answer: { edition: string; status: number }) {
  return vi.fn(async (url: string) =>
    url.endsWith('/sheet-sets')
      ? answer.status === 200
        ? new Response(JSON.stringify({ sets: SETS, titleBlock: tb(answer.edition) }), { status: 200 })
        : new Response('{}', { status: answer.status })
      : new Response('{}', { status: 404 }),
  );
}

describe('EZD-2118 the Sheets title block follows the project code edition', () => {
  it('AC-EZD-2118-3: reloadTitleBlock shows the new edition and leaves the rest of the screen as it was', async () => {
    const answer = { edition: 'FBC 9th ed. · NEC 2023', status: 200 };
    const fetchFn = project(answer);
    const screen = createSheetsScreen(PROJECT, fetchFn as unknown as typeof fetch);
    await screen.load();
    expect(screen.get().titleBlock?.codeEdition).toBe('FBC 9th ed. · NEC 2023');
    const before = screen.get();

    answer.edition = 'FBC 8th ed. · NEC 2020';
    const seen = vi.fn();
    screen.subscribe(seen);
    await screen.reloadTitleBlock();
    const after = screen.get();
    expect(after.titleBlock?.codeEdition).toBe('FBC 8th ed. · NEC 2020');
    expect(after.load).toBe('ready');
    expect(after.sets).toBe(before.sets);
    expect(after.open).toBe(before.open);
    expect(seen).toHaveBeenCalled();
    expect(fetchFn.mock.calls.filter(([u]) => String(u).endsWith('/sheet-sets'))).toHaveLength(2);
  });

  it('a failed read keeps the title block shown', async () => {
    const answer = { edition: 'FBC 8th ed. · NEC 2020', status: 200 };
    const screen = createSheetsScreen(PROJECT, project(answer) as unknown as typeof fetch);
    await screen.load();
    answer.status = 500;
    await screen.reloadTitleBlock();
    expect(screen.get().titleBlock?.codeEdition).toBe('FBC 8th ed. · NEC 2020');
    expect(screen.get().load).toBe('ready');
  });
});
