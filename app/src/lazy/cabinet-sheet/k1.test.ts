// EZD-3080 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row K1 "Cabinet plan: walls,
// openings, all cabinets; printed dark: cabinets, with codes"; "Generated views > Working plan" "Wall cabinets draw
// dashed over base cabinets. Tall cabinets and appliance spaces draw with an X."; EZD-3074 layer table cabinet row;
// AC-EZD-3080-1 to -3): K-1 Cabinet plan on the sample kitchen (geometry fixtures/sample-kitchen.ts: north base row
// B18 RNG30 B18 DW24 SB36 B18, north upper row W1830 W1830 W2430 W1830, REF36 with W3615 over it and T2484 on the
// east wall, an island run B24 DB24 B24; a door, a window, receptacles, switches and recessed lights).
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  cabinetPlanFootprint,
  parseStoredObject,
  sampleKitchenModel,
  sheetInk,
  SHEET_GRAY_INK,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { SHEET_LABEL_PT, runSheetJob, sheetJob } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { writePdf } from '../../server/jobs/pdf-export/write-pdf';
import { defaultViewports } from '../../lib/sheets/viewport';
import { defaultSheetSet } from '../../lib/sheets/sheet-set';
import { tradeFacts, withTradeSheets } from '../../lib/sheets/trade-sheets';
import { cabinetSheetJob, cabinetViewportDrawingList } from './index';

const K1 = 'K-1';
const MODEL = sampleKitchenModel();
const LEVEL = MODEL.find((o) => o.type === 'floor')!.id;
const lower = (s: string) => s.toLowerCase();
type Data = { status?: string; attributes: Record<string, unknown> };
const attrs = (o: StoredObject) => (o.data as Data).attributes;
const itemsOf = (list: DrawingList, id: string) => list.items.filter((i) => lower(i.objectId) === lower(id));
const textsOf = (items: readonly DrawingItem[]) => items.flatMap((i) => (i.kind === 'text' ? [i] : []));

const BOXES = MODEL.filter((o) => o.type === 'cabinet_box');
const boxes = (code: string) => BOXES.filter((b) => attrs(b).code === code);
const box = (code: string) => boxes(code)[0]!;
const WALLS = MODEL.filter((o) => o.type === 'wall');
const KEPT_WALLS = WALLS.filter((w) => (w.data as Data).status !== 'demo');
const OPENINGS = MODEL.filter((o) => o.type === 'opening');
const DEVICES = MODEL.filter((o) => o.type === 'device');

// AC-EZD-3080-1: the sample kitchen's codes and how many times each prints.
const EXPECTED_CODES: Readonly<Record<string, number>> = {
  B18: 3,
  RNG30: 1,
  DW24: 1,
  SB36: 1,
  W1830: 3,
  W2430: 1,
  REF36: 1,
  W3615: 1,
  T2484: 1,
  B24: 2,
  DB24: 1,
};
const codeCounts = (texts: readonly string[]) => {
  const out: Record<string, number> = {};
  for (const t of texts) out[t] = (out[t] ?? 0) + 1;
  return out;
};

const k1 = (objects: readonly StoredObject[] = MODEL) => cabinetViewportDrawingList(objects, LEVEL, 'proposed');
const parsed = MODEL.map((o) => {
  const r = parseStoredObject(o);
  if (!r.ok) throw new Error(`sample kitchen object ${o.id} does not parse`);
  return r.object;
}) as ModelObject[];

// Inside the (convex) footprint, or on its edge.
function inside(p: Point, quad: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < quad.length; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % quad.length]!;
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) < 1e-9) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

describe('EZD-3080 AC-EZD-3080-1: every cabinet prints its catalog code at the cabinet', () => {
  const list = k1();

  it('prints B18 three times, RNG30, DW24, SB36, W1830 three times, W2430, REF36, W3615, T2484, B24 twice and DB24', () => {
    expect(codeCounts(textsOf(list.items).map((t) => t.text))).toEqual(EXPECTED_CODES);
  });

  it('each code is its own cabinet text, inside that cabinet footprint', () => {
    for (const b of BOXES) {
      const texts = textsOf(itemsOf(list, b.id));
      expect(texts.map((t) => t.text), String(attrs(b).code)).toEqual([attrs(b).code]);
      const footprint = cabinetPlanFootprint(parsed.find((o) => o.id === b.id) as never, parsed)!;
      expect(footprint, String(attrs(b).code)).not.toBeNull();
      expect(inside(texts[0]!.at, footprint), String(attrs(b).code)).toBe(true);
    }
  });

  it('a wall cabinet code and the code of the cabinet under it do not print at the same place', () => {
    // W1830 stands over the first B18 at the north wall's west end (both at offset 0).
    const w = textsOf(itemsOf(list, box('W1830').id))[0]!;
    const b = textsOf(itemsOf(list, box('B18').id))[0]!;
    expect(Math.hypot(w.at.x - b.at.x, w.at.y - b.at.y)).toBeGreaterThan(SHEET_LABEL_PT / 72 / (0.25 / 12));
  });

  it('the codes print at the sheet label size, the same paper size at any scale', () => {
    for (const t of textsOf(list.items)) expect(t.sizePt).toBe(SHEET_LABEL_PT);
    const at = (scale: '1/4' | '1/2') => {
      const [input] = sheetJobInputs({ ...request(), viewports: [{ ...request().viewports[0]!, scale }] });
      const { markup } = cabinetSheetJob(input);
      return [...markup.matchAll(/font-size="([^"]+)"[^>]*>B24</g)].map((m) => m[1]);
    };
    expect(at('1/4')).toHaveLength(2);
    expect(at('1/2')).toEqual(at('1/4'));
  });

  it('the sheet SVG prints each code as text', () => {
    const { markup } = cabinetSheetJob(jobInput());
    const printed = [...markup.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]!);
    expect(codeCounts(printed.filter((t) => t in EXPECTED_CODES))).toEqual(EXPECTED_CODES);
  });
});

describe('EZD-3080 AC-EZD-3080-2: cabinets dark, walls and openings gray, the working plan convention', () => {
  const list = k1();

  it('every cabinet outline and its code are in the dark pen', () => {
    for (const b of BOXES) {
      const items = itemsOf(list, b.id);
      expect(items.filter((i) => i.kind === 'line').length, String(attrs(b).code)).toBeGreaterThanOrEqual(4);
      for (const i of items) {
        expect(i.pen, String(attrs(b).code)).toBeUndefined();
        expect(sheetInk(i)).toBe('#000000');
      }
    }
  });

  it('the walls, the door and the window are in the gray pen; the demo wall is not drawn', () => {
    expect(KEPT_WALLS).toHaveLength(4);
    expect(OPENINGS.map((o) => attrs(o).kind).sort()).toEqual(['door', 'window']);
    for (const o of [...KEPT_WALLS, ...OPENINGS]) {
      const items = itemsOf(list, o.id);
      expect(items.length, o.type).toBeGreaterThan(0);
      for (const i of items) {
        expect(i.pen).toBe('gray');
        expect(sheetInk(i)).toBe(SHEET_GRAY_INK);
      }
    }
    for (const w of WALLS.filter((x) => !KEPT_WALLS.includes(x))) expect(itemsOf(list, w.id)).toEqual([]);
  });

  it('wall cabinets draw dashed: every outline edge is a hidden line', () => {
    const walls = BOXES.filter((b) => attrs(b).boxType === 'wall');
    expect(walls.map((b) => attrs(b).code).sort()).toEqual(['W1830', 'W1830', 'W1830', 'W2430', 'W3615']);
    for (const b of walls) {
      const lines = itemsOf(list, b.id).filter((i) => i.kind === 'line');
      expect(lines).toHaveLength(4);
      for (const l of lines) expect(l).toMatchObject({ role: 'hidden', dash: true });
    }
  });

  it('T2484 and REF36 draw with an X: their outline and both diagonals', () => {
    for (const code of ['T2484', 'REF36']) {
      const lines = itemsOf(list, box(code).id).filter(
        (i): i is Extract<DrawingItem, { kind: 'line' }> => i.kind === 'line',
      );
      expect(lines, code).toHaveLength(6);
      for (const l of lines) expect(l.role).toBe('beyond');
      const footprint = cabinetPlanFootprint(parsed.find((o) => o.id === box(code).id) as never, parsed)!;
      const diagonal = (a: Point, b: Point) =>
        lines.some(
          (l) =>
            (near(l.from, a) && near(l.to, b)) || (near(l.from, b) && near(l.to, a)),
        );
      expect(diagonal(footprint[0], footprint[2]), code).toBe(true);
      expect(diagonal(footprint[1], footprint[3]), code).toBe(true);
    }
  });

  it('a base cabinet draws a solid outline with no X', () => {
    for (const b of boxes('B18')) {
      const lines = itemsOf(list, b.id).filter((i) => i.kind === 'line');
      expect(lines).toHaveLength(4);
      for (const l of lines) expect(l).toMatchObject({ role: 'beyond' });
      for (const l of lines) expect(l.dash).toBeUndefined();
    }
  });

  it('the sheet SVG strokes the wall cabinets dashed', () => {
    const { markup } = cabinetSheetJob(jobInput());
    const w = lower(box('W2430').id);
    const strokes = [...markup.matchAll(new RegExp(`<[^>]*${w}[^>]*>`, 'gi'))].map((m) => m[0]);
    expect(strokes.length).toBeGreaterThan(0);
    expect(strokes.some((s) => s.includes('stroke-dasharray'))).toBe(true);
  });

  it('no electrical, lighting or plumbing symbol: receptacles, switches and recessed lights draw nothing', () => {
    expect(DEVICES.length).toBeGreaterThan(0);
    for (const d of DEVICES) expect(itemsOf(list, d.id), String(attrs(d).kind)).toEqual([]);
    const ids = new Set([...KEPT_WALLS, ...OPENINGS, ...BOXES].map((o) => lower(o.id)));
    for (const i of list.items) expect(ids.has(lower(i.objectId)), i.objectId).toBe(true);
  });
});

function near(a: Point, b: Point) {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
}

function request(objects: readonly StoredObject[] = MODEL): SheetRenderRequest {
  return {
    objects: new Map(objects.map((x) => [x.id, { type: x.type, schemaVersion: x.schema_version, data: x.data }])) as never,
    size: '24x36',
    viewports: defaultViewports(K1).map(({ kind, level, view, scale }) => ({ kind, level, view, scale })),
    sheet: K1,
  };
}

function jobInput(objects: readonly StoredObject[] = MODEL) {
  const [input] = sheetJobInputs(request(objects));
  return input!;
}

const TENANT = '30800000-0000-4000-8000-0000000000f0';
const PROJECT = '30800000-0000-4000-8000-0000000000f1';

describe('EZD-3080 AC-EZD-3080-3: K-1 with a cabinet; preview and PDF from one drawing list, codes as text', () => {
  const floors = [{ id: LEVEL, name: 'Floor 1' }];

  it('K-1 Cabinet plan is in the set only when the model has a cabinet', () => {
    const sheets = (objects: readonly StoredObject[]) =>
      withTradeSheets(defaultSheetSet([]), 'permit', tradeFacts(objects), floors as never).map((s) => s.number);
    expect(sheets(MODEL)).toContain(K1);
    const noCabinets = MODEL.filter((o) => o.type !== 'cabinet_box');
    expect(sheets(noCabinets)).not.toContain(K1);
  });

  it('K-1 has one proposed plan viewport, which the Sheets screen sends as a cabinet job', async () => {
    expect(defaultViewports(K1).map((v) => [v.kind, v.view])).toEqual([['plan', 'proposed']]);
    const input = jobInput();
    expect(input.cabinet).toBe(true);
    expect(() => sheetJob(input)).toThrow('sheet_cabinet_lazy');
    expect(await runSheetJob(input)).toEqual(cabinetSheetJob(input));
  });

  it('the PDF page draws the list the preview draws, and prints every code as searchable text', async () => {
    const input = jobInput();
    const set = await buildSetPages(stubDb(), {
      tenantId: TENANT,
      projectId: PROJECT,
      objects: [...MODEL],
      scopeTrades: [],
      kind: 'permit',
    });
    const page = set.pages.get(K1)!;
    expect(page).toBeDefined();
    expect(page.viewports).toHaveLength(1);
    const preview = cabinetViewportDrawingList(input.objects, input.level, input.view);
    expect(page.viewports[0]!.list).toEqual(preview);
    expect(preview).toEqual(k1());
    const shown = [...new Set(preview.items.map((i) => lower(i.objectId)))].sort();
    expect(cabinetSheetJob(input).shown.map(lower).sort()).toEqual(shown);

    const bytes = await writePdf({
      size: '24x36',
      title: 'K-1',
      bookmarks: false,
      sheets: [{ ...page, stampAreas: false }],
    } as never);
    const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
    const content = await (await pdf.getPage(1)).getTextContent();
    const strings = (content.items as { str?: string }[]).flatMap((i) =>
      typeof i.str === 'string' ? [i.str.trim()] : [],
    );
    expect(codeCounts(strings.filter((s) => s in EXPECTED_CODES))).toEqual(EXPECTED_CODES);
  });
});

// A stub that answers every read with no rows (no company Defaults, no catalog), as plumbing-sheet/p1.test.ts.
function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
  } as never;
}
