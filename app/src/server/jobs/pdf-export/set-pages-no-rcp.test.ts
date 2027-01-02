// EZD-3090a (AC-EZD-3090a-1; spec "Out of scope": the reflected ceiling plan; audit decision 2 "Sheet set: no
// reflected ceiling plan"): the permit PDF has no reflected ceiling plan page, even for a project that still stores the
// Reflected ceiling plan box ticked and a set saved with viewports and notes on A-6, A-6.1 and the old A6.0. The other
// sheets' viewports and notes print as saved. The database is a stub that answers every read with no rows (CLAUDE.md
// rule 5). Expected values: the ten default permit sheets (lib/sheets/sheet-set.ts, S13 Decision 1 as renumbered by
// EZD-3075a) and the ticket: no A-6 page, A-2's viewport and note kept.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { buildSetPages } from './set-pages';
import { writePdf, type PdfSheet } from './write-pdf';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F1 = id(1);
const SET = id(50);
const TENANT = id(90);
const PROJECT = id(91);
const stored = (sid: string, type: string, data: unknown): StoredObject => ({
  id: sid,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});
const wall = (sid: string, start: { x: number; y: number }, end: { x: number; y: number }) =>
  stored(sid, 'wall', {
    geometry: { start, end },
    status: 'existing',
    level: F1,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  });

const vp = (n: number, sheet: string) => ({
  id: id(100 + n),
  sheet,
  kind: 'plan' as const,
  level: null,
  view: 'proposed' as const,
  scale: '1/4' as const,
});
const note = (n: number, sheet: string, text: string) => ({
  id: id(200 + n),
  sheet,
  kind: 'text' as const,
  at: { x: 3, y: 3 },
  text,
});
const KEPT_NOTE = 'Verify existing header';
const RCP_NOTE = 'Ceiling note on the old sheet';

const OBJECTS: StoredObject[] = [
  stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
  wall(id(2), { x: 0, y: 0 }, { x: 144, y: 0 }),
  wall(id(3), { x: 144, y: 0 }, { x: 144, y: 120 }),
  wall(id(4), { x: 144, y: 120 }, { x: 0, y: 120 }),
  wall(id(5), { x: 0, y: 120 }, { x: 0, y: 0 }),
  stored(SET, 'sheet_set', {
    kind: 'permit',
    sheetIds: [],
    size: '24x36',
    keyPlacement: 'every_sheet',
    submittalProfileId: null,
    lastIssuedVersionId: null,
    viewports: [vp(1, 'A-6'), vp(2, 'A-2'), vp(3, 'A-6.1'), vp(4, 'A6.0')],
    viewportSheets: ['A-6', 'A-2', 'A-6.1'],
    annotations: [note(1, 'A-6', RCP_NOTE), note(2, 'A-2', KEPT_NOTE), note(3, 'A6.0', RCP_NOTE)],
  }),
];

function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in', 'neq', 'not', 'gte', 'lte', 'or', 'maybeSingle'])
        q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: 'none' } }) }) },
  } as never;
}

async function pdfPages(size: Parameters<typeof writePdf>[0]['size'], sheets: PdfSheet[]) {
  const bytes = await writePdf({ size, title: 'set', bookmarks: true, sheets });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const text: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    for (const item of content.items as { str?: string }[]) if (typeof item.str === 'string') text.push(item.str);
  }
  return { count: pdf.numPages, text: text.join(' ') };
}

describe('EZD-3090a AC-EZD-3090a-1 the permit PDF has no reflected ceiling plan page', () => {
  it('a project with the box ticked and a saved A-6 prints the ten default sheets and no A-6', async () => {
    const set = await buildSetPages(stubDb(), {
      tenantId: TENANT,
      projectId: PROJECT,
      objects: OBJECTS,
      scopeTrades: ['rcp'],
      kind: 'permit',
    });
    const numbers = set.sheets.map((s) => s.number);
    expect(numbers).toEqual(['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1']);
    expect(set.sheets.map((s) => s.title)).not.toContain('RCP');
    expect([...set.pages.keys()].filter((n) => n.startsWith('A-6') || n.startsWith('A6'))).toEqual([]);

    // The saved set prints without the RCP sheet's viewports and notes; A-2 keeps its own.
    expect(set.data.viewports?.map((v) => [v.id, v.sheet])).toEqual([[id(102), 'A-2']]);
    expect(set.data.viewportSheets).toEqual(['A-2']);
    expect(set.data.annotations?.map((a) => [a.id, a.sheet])).toEqual([[id(202), 'A-2']]);

    // A-2's note is on its page; no page carries the RCP sheet's notes.
    expect(JSON.stringify(set.pages.get('A-2')?.notes)).toContain(KEPT_NOTE);
    for (const [n, page] of set.pages) expect(JSON.stringify(page), n).not.toContain(RCP_NOTE);

    const pages = numbers.map((n) => set.pages.get(n)).filter((p): p is PdfSheet => p !== undefined);
    const pdf = await pdfPages(set.data.size, pages);
    expect(pdf.count).toBe(10);
    expect(pdf.text).not.toMatch(/\bA-6\b|\bRCP\b/);
  });
});
