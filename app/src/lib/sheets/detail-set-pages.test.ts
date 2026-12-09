// EZD-810 (AC-EZD-810-1; R7 one drawing for the sheet and the PDF): the permit set PDF prints each detail placed on
// A5.0 as the Sheets screen draws it, and A5.1 joins the set when a detail is placed there. The countertop names read
// read is never made for a model without tops; EZD-1119: R1.0's client-ready render read is answered by an empty stub
// (`noRows`), as for a project with no renders.
// Expected: the 12" × 6" profile at 3" fills a 3" × 1 1/2" area at the stored spot (0.5, 0.5); the bubble reads "3"
// over the sheet.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, newDetailData, type StoredObject } from '@ezdraft/geometry';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';

// EZD-1119: a database that answers every read with no rows.
const noRows = (() => {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit'])
    query[m] = () => query;
  query.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return { from: () => query } as never;
})();

const L = '00000000-0000-4000-8000-0000000000aa';
const S = '00000000-0000-4000-8000-0000000000bb';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const detail = (n: number, sheet: string): StoredObject => ({
  id: id(n),
  type: 'detail',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    ...newDetailData({ number: n, title: 'Shelf', scale: '3', start: 'blank', layerId: L, layerName: 'Layer 1' }),
    shapes: [{ id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 12, y: 6 } }],
    sheet,
    placement: { sheet, position: { x: 0.5, y: 0.5 } },
  },
});

const texts = (list: { items: { kind: string; text?: string }[] }) =>
  list.items.filter((i) => i.kind === 'text').map((i) => i.text);

describe('EZD-810 placed details in the set PDF', () => {
  it('A5.0 prints the detail and its bubble; A5.1 joins the permit set and prints its own', async () => {
    const set = await buildSetPages(noRows, {
      tenantId: id(90),
      projectId: id(91),
      objects: [detail(3, 'A5.0'), detail(4, 'A5.1')],
      scopeTrades: [],
      kind: 'permit',
    });
    const numbers = set.sheets.map((s) => s.number);
    expect(numbers.slice(numbers.indexOf('A5.0'), numbers.indexOf('A5.0') + 2)).toEqual(['A5.0', 'A5.1']);
    const a50 = set.pages.get('A5.0')!.viewports;
    expect(a50).toHaveLength(2);
    expect(a50[0]).toMatchObject({ scale: 0.25, area: { x: 0.5, y: 0.5, width: 3, height: 1.5 }, marks: false });
    expect(texts(a50[1]!.list)).toEqual(expect.arrayContaining(['3', 'A5.0', 'SHELF']));
    expect(texts(set.pages.get('A5.1')!.viewports[1]!.list)).toEqual(expect.arrayContaining(['4', 'A5.1']));
  });

  it('the client set prints no detail', async () => {
    const set = await buildSetPages(noRows, {
      tenantId: id(90),
      projectId: id(91),
      objects: [detail(3, 'A5.0')],
      scopeTrades: [],
      kind: 'client',
    });
    for (const page of set.pages.values()) expect(page.viewports.every((v) => texts(v.list).indexOf('SHELF') < 0)).toBe(true);
  });
});
