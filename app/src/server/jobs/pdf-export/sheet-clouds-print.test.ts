// EZD-2174 (AC-EZD-2174-1, -2; spec readiness audit 2026-12-17 N1; 09h Revision rules "Changed objects clouded with
// delta tag automatically"; S13 Rail "Revision cloud | Manual cloud"; Q-0200 "clouds can also be added or removed by
// hand"): a sheet with a manual cloud and a changed note prints both clouds, at the place and with the delta the Sheets
// preview shows, in the permit set PDF, the client sheet images and the DXF.
//
// Expected values are worked by hand from the rules in lib/sheets/revision-clouds.ts:
// - a keynote's bounds are a 0.3" square on its point; a cloud stands 0.25" off them (CLOUD_OFFSET_IN), at least 0.75"
//   a side (CLOUD_MIN_SIDE_IN): the keynote at (10, 5) is clouded by the square 9.6..10.4 x 4.6..5.4 (0.8" a side),
//   its delta tag on the top-right corner (10.4, 4.6);
// - a manual cloud keeps its own outline, tag on its top-right corner, and shows the revision it was drawn in;
// - a cloud hidden for the revision does not print; before Rev 1 a manual cloud prints with no delta;
// - in the DXF each scallop is an ARC of chord 3/8" (REVISION_SCALLOP_PAPER_IN), round(side / chord) a side, at least
//   one: the 0.8" square has 2 a side (8 arcs), the 3" x 2" manual cloud 8 and 5 a side (26 arcs).
// - AC-EZD-2174-3 (the gate passes): the gate's test step runs the app Vitest project, which takes this file and
//   sheet-clouds-print.db.test.ts with the rest of the suite; the ticket is done only when that gate is green.
import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { SheetAnnotation, SheetSetData, StoredObject } from '@ezdraft/geometry';
import { defaultSheetSetData } from '../../../lib/sheets/sheet-set';
import { parseReferenceDxf } from '../reference-dxf/convert';
import { cadDxf } from '../dxf-export/run';
import { DXF_LAYERS, sheetBlockName } from '../dxf-export/write-dxf';
import { sheetPageSvg } from '../client-sheet-images/svg-doc';
import { buildSetPages } from './set-pages';
import { withRevisionClouds } from './revision-print';
import { writePdf, type PdfSheet } from './write-pdf';

const KEYNOTE = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const TEXT = 'bbbbbbbb-0000-4000-8000-0000000000b2';
const MANUAL = 'cccccccc-0000-4000-8000-0000000000c3';
const OLD_MANUAL = 'dddddddd-0000-4000-8000-0000000000d4';
const OTHER_SHEET = 'eeeeeeee-0000-4000-8000-0000000000e5';
const FLOOR = '0f000000-0000-4000-8000-000000002174';

const keynote: SheetAnnotation = { id: KEYNOTE, sheet: 'A-1', kind: 'keynote', at: { x: 10, y: 5 }, number: 1, text: 'New 2x10 header' };
const text: SheetAnnotation = { id: TEXT, sheet: 'A-1', kind: 'text', at: { x: 14, y: 8 }, text: 'VERIFY IN FIELD' };
const MANUAL_BOUNDARY = [
  { x: 2, y: 2 },
  { x: 5, y: 2 },
  { x: 5, y: 4 },
  { x: 2, y: 4 },
];
const manual: SheetAnnotation = { id: MANUAL, sheet: 'A-1', kind: 'cloud', boundary: MANUAL_BOUNDARY, rev: 1 };
const elsewhere: SheetAnnotation = {
  id: OTHER_SHEET,
  sheet: 'A-2',
  kind: 'cloud',
  boundary: [
    { x: 20, y: 6 },
    { x: 22, y: 6 },
    { x: 22, y: 8 },
    { x: 20, y: 8 },
  ],
  rev: 1,
};
const KEYNOTE_CLOUD = [
  { x: 9.6, y: 4.6 },
  { x: 10.4, y: 4.6 },
  { x: 10.4, y: 5.4 },
  { x: 9.6, y: 5.4 },
];

// The permit set: the keynote, the text note (its cloud hidden by hand for Rev 1), the Rev 1 manual cloud on A-1 and
// one on A3.0.
const REV1_SET: SheetSetData = {
  ...defaultSheetSetData('permit'), size: '24x36',
  annotations: [keynote, text, manual, elsewhere],
  hiddenClouds: [{ rev: 1, id: TEXT }],
};

const objects = (data: SheetSetData): StoredObject[] => [
  { id: FLOOR, type: 'floor', schema_version: 1, data: { name: 'First floor', order: 1 } },
  { id: randomUUID(), type: 'sheet_set', schema_version: 1, data },
];

// A database that answers every read with no rows (the permit set's pages read only R-1's renders).
const noRows = (() => {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit']) query[m] = () => query;
  query.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return { from: () => query } as never;
})();

const pagesOf = async (data: SheetSetData) =>
  buildSetPages(noRows, { tenantId: randomUUID(), projectId: randomUUID(), objects: objects(data), scopeTrades: [], kind: 'permit' });

const close = (a: readonly { x: number; y: number }[], b: readonly { x: number; y: number }[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((p, i) => {
    expect(p.x).toBeCloseTo(b[i]!.x, 9);
    expect(p.y).toBeCloseTo(b[i]!.y, 9);
  });
};

// The text drawn inside the PDF's revision-clouds marked content, page 1.
async function cloudText(sheet: PdfSheet): Promise<string> {
  const bytes = await writePdf({ size: '24x36', title: 'Clouds', bookmarks: true, sheets: [sheet] });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const content = await (await pdf.getPage(1)).getTextContent({ includeMarkedContent: true });
  const stack: string[] = [];
  let out = '';
  for (const item of content.items as { type?: string; tag?: string; str?: string }[]) {
    if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
    else if (item.type === 'endMarkedContent') stack.pop();
    else if (typeof item.str === 'string' && stack.includes('EZ_revision_clouds')) out += item.str;
  }
  return out;
}

describe('EZD-2174 manual clouds and clouds on changed notes print', () => {
  it('AC-EZD-2174-1 a Rev 1 page carries the changed note cloud and the manual cloud as the preview places them', async () => {
    const { data, pages } = await pagesOf(REV1_SET);
    withRevisionClouds(pages, data, { revNo: 1, delta: [KEYNOTE, TEXT.toUpperCase()] });
    const a1 = pages.get('A-1')!.clouds!;
    expect(a1.map((c) => [c.id, c.source, c.rev])).toEqual([
      [KEYNOTE, 'auto', 1],
      [MANUAL, 'manual', 1],
    ]);
    close(a1[0]!.boundary, KEYNOTE_CLOUD);
    close([a1[0]!.tag], [{ x: 10.4, y: 4.6 }]);
    close(a1[1]!.boundary, MANUAL_BOUNDARY);
    close([a1[1]!.tag], [{ x: 5, y: 2 }]);
    // Each manual cloud prints on its own sheet only.
    expect(pages.get('A-2')!.clouds!.map((c) => c.id)).toEqual([OTHER_SHEET]);
    expect(pages.get('D-1')!.clouds).toBeUndefined();
  });

  it('AC-EZD-2174-2 the permit set PDF prints both clouds with their delta 1', async () => {
    const { data, pages } = await pagesOf(REV1_SET);
    withRevisionClouds(pages, data, { revNo: 1, delta: [KEYNOTE, TEXT] });
    expect(await cloudText(pages.get('A-1')!)).toBe('11');
  });

  it('AC-EZD-2174-2 the client sheet image draws both clouds: two outlines and two delta tags', async () => {
    const { data, pages } = await pagesOf(REV1_SET);
    const bare = pages.get('A-1')!;
    withRevisionClouds(pages, data, { revNo: 1, delta: [KEYNOTE, TEXT] });
    const count = (svg: string, s: string) => svg.split(s).length - 1;
    const without = sheetPageSvg('24x36', bare, 2400);
    const withClouds = sheetPageSvg('24x36', pages.get('A-1')!, 2400);
    // Each cloud is one stroked outline (no fill); each delta a white triangle.
    expect(count(withClouds, 'fill="none"') - count(without, 'fill="none"')).toBe(2);
    expect(count(withClouds, 'fill="#ffffff"') - count(without, 'fill="#ffffff"')).toBe(2);
  });

  it('a Rev 0 print carries no automatic cloud and no delta; a manual cloud drawn before Rev 0 prints bare', async () => {
    const old: SheetAnnotation = { id: OLD_MANUAL, sheet: 'A-1', kind: 'cloud', boundary: MANUAL_BOUNDARY };
    const { data, pages } = await pagesOf({ ...defaultSheetSetData('permit'), size: '24x36', annotations: [keynote, old] });
    withRevisionClouds(pages, data, { revNo: 0, delta: [KEYNOTE] });
    const a1 = pages.get('A-1')!;
    expect(a1.clouds!.map((c) => [c.id, c.source, c.rev])).toEqual([[OLD_MANUAL, 'manual', null]]);
    expect(await cloudText(a1)).toBe('');
  });

  it('a manual cloud drawn before Rev 0 shows the revision printed (the preview\'s rule)', async () => {
    const old: SheetAnnotation = { id: OLD_MANUAL, sheet: 'A-1', kind: 'cloud', boundary: MANUAL_BOUNDARY };
    const { data, pages } = await pagesOf({ ...defaultSheetSetData('permit'), size: '24x36', annotations: [old] });
    withRevisionClouds(pages, data, { revNo: 2, delta: [] });
    expect(pages.get('A-1')!.clouds!.map((c) => c.rev)).toEqual([2]);
  });

  describe('DXF', () => {
    type Ent = {
      type: string;
      layer?: string;
      text?: string;
      center?: { x: number; y: number };
      radius?: number;
      startAngle?: number;
      endAngle?: number;
    };
    const read = (t: string) => parseReferenceDxf(t) as unknown as { blocks?: Record<string, { entities?: Ent[] }> };
    const onRev = (list: Ent[] | undefined, type: string) =>
      (list ?? []).filter((e) => e.type === type && e.layer === DXF_LAYERS.revision);

    it('AC-EZD-2174-2 the sheet block holds both clouds and their deltas on EZ-REV', async () => {
      const { text: dxf } = await cadDxf(noRows, {
        tenantId: randomUUID(),
        projectId: randomUUID(),
        objects: objects(REV1_SET),
        scopeTrades: [],
        level: null,
        draft: { rev: 1, changed: [KEYNOTE, TEXT] },
      });
      const a1 = read(dxf).blocks![sheetBlockName('A-1')]!.entities;
      expect(onRev(a1, 'ARC')).toHaveLength(8 + 26);
      expect(onRev(a1, 'LWPOLYLINE')).toHaveLength(2);
      expect(onRev(a1, 'TEXT').map((e) => e.text)).toEqual(['1', '1']);
      // Every scallop of the manual cloud bulges outward: its middle stands outside the cloud's outline, which in the
      // block (y up on a 24" high sheet) is x 2..5, y 20..22.
      const manualArcs = onRev(a1, 'ARC').filter((e) => e.center!.x <= 5 + 1e-9 && e.center!.y >= 20 - 1e-9);
      expect(manualArcs).toHaveLength(26);
      for (const e of manualArcs) {
        const sweep = (e.endAngle! - e.startAngle! + 4 * Math.PI) % (2 * Math.PI);
        expect(sweep).toBeCloseTo(Math.PI, 9);
        const mid = e.startAngle! + sweep / 2;
        const p = { x: e.center!.x + e.radius! * Math.cos(mid), y: e.center!.y + e.radius! * Math.sin(mid) };
        const inside = p.x > 2 + 1e-9 && p.x < 5 - 1e-9 && p.y > 20 + 1e-9 && p.y < 22 - 1e-9;
        expect(inside).toBe(false);
      }
      expect(onRev(read(dxf).blocks![sheetBlockName('D-1')]!.entities, 'ARC')).toHaveLength(0);
    });

    it('without a revision drafted, a manual cloud is written with no delta and a note is not clouded', async () => {
      const old: SheetAnnotation = { id: OLD_MANUAL, sheet: 'A-1', kind: 'cloud', boundary: MANUAL_BOUNDARY };
      const { text: dxf } = await cadDxf(noRows, {
        tenantId: randomUUID(),
        projectId: randomUUID(),
        objects: objects({ ...defaultSheetSetData('permit'), size: '24x36', annotations: [keynote, old] }),
        scopeTrades: [],
        level: null,
      });
      const a1 = read(dxf).blocks![sheetBlockName('A-1')]!.entities;
      expect(onRev(a1, 'ARC')).toHaveLength(26);
      expect(onRev(a1, 'TEXT')).toHaveLength(0);
    });
  });
});
