// EZD-3087 AC-EZD-3087-4 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export" "PDF with vector linework and
// searchable text"; "Every sheet carries" "Legend on discipline sheets: each symbol used on the sheet, its name and
// count"): the E-1 page's legend prints each symbol's name and count as text pdf.js reads back, the counts taken from
// the page's own printed drawing (lazy/electrical-sheet). AC-EZD-3087-1's fixture: 5 duplex receptacles, 2 GFCI
// receptacles, 3 switches and 4 recessed lights; the labels are the system library's (drawing/symbol-key.ts).
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { electricalViewportDrawingList } from '../../../lazy/electrical-sheet';
import { defaultSheetSetData, type Sheet } from '../../../lib/sheets/sheet-set';
import { withCoverSheet } from './cover-print';
import { writePdf, type PdfSheet } from './write-pdf';

const F1 = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

function kitchen(): StoredObject[] {
  const out: StoredObject[] = [
    { id: F1, type: 'floor', schema_version: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } as never },
  ];
  let n = 1;
  const add = (kind: string, count: number) => {
    for (let i = 0; i < count; i++, n++)
      out.push({
        id: id(n),
        type: 'device',
        schema_version: CURRENT_SCHEMA_VERSION,
        data: { geometry: { point: { x: n * 24, y: 0 } }, status: 'new', level: F1, attributes: { kind } } as never,
      });
  };
  add('receptacle_duplex', 5);
  add('receptacle_gfci', 2);
  add('switch_single', 3);
  add('recessed_light', 4);
  return out;
}

const SHEETS: Sheet[] = [{ number: 'E-1', title: 'Electrical and lighting plan', group: 'electrical', viewports: [] }];
const AREA = { x: 1, y: 1, width: 20, height: 14 };

type TextItem = { type?: string; tag?: string; str?: string; transform?: number[] };

// Each marked-content tag's strings with their left edge and baseline height, in page order.
type Text = { str: string; x: number; y: number };
async function texts(objects: StoredObject[]): Promise<Map<string, Text[]>> {
  const page: PdfSheet = {
    number: 'E-1',
    title: 'Electrical and lighting plan',
    scaleLabel: 'AS NOTED',
    stampAreas: true,
    viewports: [{ list: electricalViewportDrawingList(objects, F1, 'proposed'), scale: 0.25 / 12, area: AREA }],
  };
  const pages = new Map<string, PdfSheet>([['E-1', page]]);
  await withCoverSheet(pages, {
    data: { ...defaultSheetSetData('permit'), keyPlacement: 'every_sheet' },
    sheets: SHEETS,
    objects,
    titleBlock: null,
    notes: null,
  });
  const bytes = await writePdf({ size: '24x36', title: 'set', bookmarks: true, sheets: [pages.get('E-1')!] });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const content = await (await pdf.getPage(1)).getTextContent({ includeMarkedContent: true });
  const stack: string[] = [];
  const out = new Map<string, Text[]>();
  for (const item of content.items as TextItem[]) {
    if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
    else if (item.type === 'endMarkedContent') stack.pop();
    else if (typeof item.str === 'string' && item.str.trim() !== '') {
      const tag = stack[stack.length - 1] ?? '';
      const [, , , , x = 0, y = 0] = item.transform ?? [];
      out.set(tag, [...(out.get(tag) ?? []), { str: item.str, x, y: Math.round(y) }]);
    }
  }
  return out;
}

describe('EZD-3087 the legend in the PDF', () => {
  it('AC-EZD-3087-4: each symbol name and its count are searchable text on E-1, the count on the row of its name', async () => {
    const t = await texts(kitchen());
    const rows = t.get('EZ_symbol_key_row') ?? [];
    const counts = t.get('EZ_symbol_key_count') ?? [];
    // pdf.js splits a string at its spaces: join each row's words by their baseline. Every label starts at one x; the
    // letters inside a mark (the switch's S) sit left of it and are left out.
    const lineStart = new Map<number, number>();
    for (const r of rows) lineStart.set(r.y, Math.min(lineStart.get(r.y) ?? Infinity, r.x));
    const labelX = Math.max(...lineStart.values());
    const byLine = new Map<number, string>();
    for (const r of rows.filter((w) => w.x >= labelX - 0.5))
      byLine.set(r.y, byLine.has(r.y) ? `${byLine.get(r.y)} ${r.str}` : r.str);
    const legend = Object.fromEntries(counts.map((c) => [byLine.get(c.y), c.str]));
    expect(legend).toEqual({
      'Duplex receptacle': '5',
      'GFCI receptacle': '2',
      Switch: '3',
      'Recessed light': '4',
    });
  });

  it('AC-EZD-3087-2: with one receptacle deleted the PDF prints its count as 4', async () => {
    const t = await texts(kitchen().filter((o) => o.id !== id(1)));
    expect((t.get('EZ_symbol_key_count') ?? []).map((c) => c.str)).toContain('4');
    expect((t.get('EZ_symbol_key_count') ?? []).map((c) => c.str)).not.toContain('5');
  });
});
