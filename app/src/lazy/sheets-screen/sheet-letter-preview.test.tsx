// EZD-3088b AC-EZD-3088b-2 (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit spec Q1: letter
// 8 1/2 x 11, landscape 11" x 8 1/2"; board S13Sheets frame: border h/48 in, title block column w/8 wide): on a letter
// set the Sheets preview is an 11 x 8.5 page and every title block field prints inside the title block column, so
// inside the page and right of the drawing area, even when the project's values are long.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { titleBlockTextWidth } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { defaultSheetSet, sheetDrawingArea, sheetNotesColumn, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import { titleBlockColumn } from '../../components/sheets/SheetTitleBlock';
import { createSheetsScreen } from './sheets-screen-store';
import { SheetsCanvas } from './SheetsCanvas';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const ALL = defaultSheetSet([]);
const set = (kind: 'permit' | 'client'): SheetSetSummary => ({
  id: null,
  kind,
  size: '8.5x11',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: ALL,
});
const LONG: ProjectTitleBlock = {
  company: {
    name: 'Worth Properties and Remodeling Contractors of the Palm Beaches Incorporated',
    licenseNo: 'CGC1541042 CBC1259999 EC13000000',
    contact: { phone: '561-806-8987 extension 1234', email: 'office@worthproperties-remodeling.example.com' },
    logoUrl: null,
  },
  companyName: 'Worth Properties and Remodeling Contractors of the Palm Beaches Incorporated',
  licenseNo: 'CGC1541042 CBC1259999 EC13000000',
  projectName: 'Whole house remodel with kitchen, three baths & the laundry room',
  address: '12345 North Golfview Road Extension, Unit 1402, North Palm Beach, Florida 33408-1234',
  codeEdition: 'FBC 9th ed. (2026) Existing Building, Residential · NEC 2023',
  scopeOfWork: 'Kitchen remodel: new cabinets and counters, relocate the sink to the island, new lighting circuits',
  owner: 'Margaret Elizabeth Hendricks-Worthington and Jonathan Hendricks-Worthington',
  parcel: '00-43-44-21-01-000-0010-0020-0030-0040',
  drawn: 'Jonathan Bishop of Worth Properties',
};

const html = (screen: ReturnType<typeof createSheetsScreen>) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <SheetsCanvas screen={screen} />
    </MessagesProvider>,
  );

async function loaded(kind: 'permit' | 'client') {
  const screen = createSheetsScreen(
    PROJECT,
    vi.fn(async () => new Response(JSON.stringify({ sets: [set('permit'), set('client')], titleBlock: LONG }), { status: 200 })),
  );
  await screen.load();
  if (kind === 'client') screen.chooseSet('client');
  return screen;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const attr = (tag: string, name: string): string => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? '';

// Each <text> of the title block group with its extent in paper inches (its own font's widths, from its anchor).
function titleBlockTexts(h: string) {
  const start = h.indexOf('data-testid="title-block"');
  expect(start).toBeGreaterThan(-1);
  const group = h.slice(start, h.indexOf('</g>', start));
  return [...group.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)].map((m) => {
    const tag = m[1]!;
    const text = decode(m[2]!);
    const x = Number(attr(tag, 'x'));
    const y = Number(attr(tag, 'y'));
    const size = Number(attr(tag, 'font-size'));
    const family = attr(tag, 'font-family').includes('Instrument Sans') ? 'sans' : 'mono';
    const anchor = attr(tag, 'text-anchor');
    const w = titleBlockTextWidth(text, size, family);
    const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    return { field: attr(tag, 'data-field'), text, left, right: left + w, top: y - size, bottom: y };
  });
}

describe('EZD-3088b letter sheets in the Sheets preview', () => {
  it('the page is 11 x 8.5 and the title block column is 11/8 wide inside the 8.5/48 border', async () => {
    const h = html(await loaded('permit'));
    expect(h).toContain('viewBox="0 0 11 8.5"');
    const col = titleBlockColumn('8.5x11');
    expect(col.width).toBeCloseTo(11 / 8, 9);
    expect(col.y).toBeCloseTo(8.5 / 48, 9);
    expect(col.x + col.width).toBeCloseTo(11 - 8.5 / 48, 9);
    expect(col.height).toBeCloseTo(8.5 - 17 / 48, 9);
    // The drawing area and the notes column end left of the title block column.
    const area = sheetDrawingArea('8.5x11');
    const notes = sheetNotesColumn('8.5x11');
    expect(area.x + area.width).toBeLessThanOrEqual(notes.x);
    expect(notes.x + notes.width).toBeLessThan(col.x);
  });

  for (const kind of ['permit', 'client'] as const) {
    it(`AC-EZD-3088b-2 (${kind}) every title block field prints inside the column on every sheet, long values cut`, async () => {
      const screen = await loaded(kind);
      const col = titleBlockColumn('8.5x11');
      const area = sheetDrawingArea('8.5x11');
      for (const sheet of ALL) {
        screen.open(sheet.number);
        const texts = titleBlockTexts(html(screen));
        const fields = new Set(texts.map((t) => t.field).filter((f) => f !== ''));
        for (const f of ['company', 'license', 'project', 'address', 'code_edition', 'scope_of_work', 'owner', 'parcel'])
          expect(fields.has(f), f).toBe(true);
        for (const f of ['drawn', 'date', 'scale', 'sheet_title', 'sheet_number', 'revision', 'sheet_of'])
          expect(fields.has(f), f).toBe(true);
        for (const t of texts) {
          const where = `${sheet.number} ${t.field || 'label'} "${t.text}"`;
          expect(t.left, where).toBeGreaterThanOrEqual(col.x - 1e-4);
          expect(t.left, where).toBeGreaterThan(area.x + area.width);
          expect(t.right, where).toBeLessThanOrEqual(col.x + col.width + 1e-4);
          expect(t.top, where).toBeGreaterThanOrEqual(col.y - 1e-4);
          expect(t.bottom, where).toBeLessThanOrEqual(col.y + col.height + 1e-4);
        }
        const owner = texts.find((t) => t.field === 'owner')!.text;
        expect(owner.endsWith('…')).toBe(true);
      }
    });
  }
});
