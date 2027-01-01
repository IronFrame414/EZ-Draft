// EZD-3136 (2.5D build spec "Selections and materials > Rules": "Sheets never print who supplies a material, only the
// material and spec"; "Generated views > Flattened plan sheets": "No text states who supplies a material. Sheets list
// only the material or spec."; AC-EZD-3136-1 to -3): the exported set's R-1 prints each filled slot's material and spec,
// and no page of the client or permit set, nor R-1's SVG, carries a selection's link, a catalog item's supplier, a lead
// time or a price. The database is a stub that answers every read with its rows, whatever columns are asked for, so a
// read that printed more than it should would show here (CLAUDE.md rule 5). Expected texts: the ticket's list for each
// kind (finish-schedule.test.ts), the room's name.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { islandModel, mid, TOP } from '../../../editor/cabinets/test-utils/island-run';
import { finishTableLines } from '../../../lib/sheets/renders-sheet';
import { sheetJob } from '../../../workers/sheet-job';
import { buildSetPages } from './set-pages';
import { writePdf, type PdfSheet } from './write-pdf';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F1 = id(1);
const ROOM = id(6);
const CAN = id(21);
const CAT = id(30);
const COLOR = id(40);
const PRODUCT = id(41);
const TILE = id(42);
const SLAB = id(43);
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

// One 144" x 120" Kitchen: floor tiled, ceiling empty (no row), base trim a slab (a test value, not advice), a can
// light linked to a catalog item whose supplier is set and whose body is painted, and a fixture-less product image on
// the casing.
const OBJECTS: StoredObject[] = [
  stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
  wall(id(2), { x: 0, y: 0 }, { x: 144, y: 0 }),
  wall(id(3), { x: 144, y: 0 }, { x: 144, y: 120 }),
  wall(id(4), { x: 144, y: 120 }, { x: 0, y: 120 }),
  wall(id(5), { x: 0, y: 120 }, { x: 0, y: 0 }),
  stored(ROOM, 'room', {
    geometry: { boundary: [{ x: 0, y: 0 }, { x: 144, y: 0 }, { x: 144, y: 120 }, { x: 0, y: 120 }] },
    status: 'existing',
    level: F1,
    attributes: {
      name: 'Kitchen',
      floorLevel: 0,
      photos: [],
      roomType: null,
      floorFinish: '',
      ceilingType: null,
      ceiling: null,
      materials: { floor: { selectionId: TILE }, trim_base: { selectionId: SLAB }, trim_casing: { selectionId: PRODUCT } },
    },
    closureOverride: null,
  }),
  stored(CAN, 'device', {
    geometry: { point: { x: 36, y: 30 } },
    status: 'new',
    level: F1,
    attributes: {
      kind: 'recessed_light',
      typeTag: 'A',
      lumens: 650,
      catalogItemId: CAT,
      materials: { body: { selectionId: COLOR } },
    },
  }),
];

// The project's selections as stored, each kind's link a supplier's address.
const SELECTIONS = [
  {
    id: COLOR,
    tenant_id: TENANT,
    project_id: PROJECT,
    kind: 'color',
    name: 'Alabaster',
    data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'eggshell' },
  },
  {
    id: PRODUCT,
    tenant_id: TENANT,
    project_id: PROJECT,
    kind: 'product_image',
    name: 'Casing',
    data: { imagePath: `${TENANT}/p/c.jpg`, width: 3.5, height: 0.75, productName: 'Colonial casing', link: 'https://shop.acmesupplyhouse.example/c' },
  },
  {
    id: TILE,
    tenant_id: TENANT,
    project_id: PROJECT,
    kind: 'tile_plank',
    name: 'Subway White',
    data: {
      imagePath: null,
      width: 3,
      length: 12,
      pattern: 'offset',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
      link: 'https://tiles.acmesupplyhouse.example/s',
    },
  },
  {
    id: SLAB,
    tenant_id: TENANT,
    project_id: PROJECT,
    kind: 'stone_slab',
    name: 'Calacatta',
    data: { imagePath: null, width: 126, height: 63, vein: 'horizontal', link: 'https://stone.acmesupplyhouse.example/c' },
  },
];
// The catalog item the can links, with every field a stub can hand back: its supplier, lead time and prices.
const CATALOG = [
  {
    id: CAT,
    name: 'Halo 6in LED',
    brand: 'Halo',
    model: 'RL6',
    finish: 'White',
    category: 'lighting',
    supplier: 'Bayside Lighting Supply',
    lead_time_text: '3 weeks',
    lead_time_days: 21,
    unit_cost: 41.25,
    sell_price: 89.5,
    plan_symbols: null,
  },
];

const SUPPLIER_WORDS = /acmesupplyhouse|Bayside|Lighting Supply|https?:|3 weeks|41\.25|89\.5|\$/i;
// The SVG names its own namespace by address, so its check leaves "http" out (the host is still checked).
const SVG_SUPPLIER_WORDS = /acmesupplyhouse|Bayside|Lighting Supply|3 weeks|41\.25|89\.5|\$/i;

function stubDb() {
  const asked: { table: string; columns: string }[] = [];
  return {
    asked,
    db: {
      from(table: string) {
        const q: Record<string, unknown> = {};
        q.select = (columns: string) => (asked.push({ table, columns }), q);
        for (const m of ['is', 'order', 'limit', 'eq', 'in', 'neq', 'not', 'gte', 'lte', 'or']) q[m] = () => q;
        q.maybeSingle = () => q;
        q.then = (resolve: (v: unknown) => unknown) =>
          resolve({
            data:
              table === 'material_selection'
                ? SELECTIONS
                : table === 'catalog_item'
                  ? CATALOG
                  : table === 'tenant'
                    ? [{ defaults: {} }]
                    : table === 'project'
                      ? [{ settings: {} }]
                      : [],
            error: null,
          });
        return q;
      },
      storage: { from: () => ({ download: async () => ({ data: null, error: { message: 'none' } }) }) },
    } as never,
  };
}

const pageTexts = (page: PdfSheet): string[] =>
  page.viewports.flatMap((v) => v.list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : [])));

async function pdfText(size: Parameters<typeof writePdf>[0]['size'], sheets: PdfSheet[]): Promise<string[]> {
  const bytes = await writePdf({ size, title: 'set', bookmarks: true, sheets });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    for (const item of content.items as { str?: string }[]) if (typeof item.str === 'string') out.push(item.str);
  }
  return out;
}

const COLOR_TEXT = 'Alabaster, Sherwin-Williams SW 7008, Eggshell';
const PRODUCT_TEXT = 'Colonial casing, 3 1/2" x 3/4"';
const TILE_TEXT = 'Subway White, 3" x 12", Offset, 1/8" grout #FFFFFF';
const SLAB_TEXT = 'Calacatta, 126" x 63"';

describe('EZD-3136 the exported set prints the material and spec only', () => {
  it('AC-EZD-3136-1: R-1 lists each filled slot of the Kitchen with its material and spec, in surface order', async () => {
    const { db, asked } = stubDb();
    const set = await buildSetPages(db, { tenantId: TENANT, projectId: PROJECT, objects: OBJECTS, scopeTrades: [], kind: 'client' });
    // The schedule reads the selections, never the catalog's supplier, lead time or price columns.
    expect(asked.find((a) => a.table === 'material_selection')?.columns).toBe('id, kind, name, data');
    for (const a of asked.filter((x) => x.table === 'catalog_item'))
      expect(a.columns).not.toMatch(/supplier|lead_time|cost|price/);
    const r1 = set.pages.get('R-1')!;
    const lines = finishTableLines(
      [
        { room: 'Kitchen', surface: 'Floor', material: TILE_TEXT },
        { room: 'Kitchen', surface: 'Base trim', material: SLAB_TEXT },
        { room: 'Kitchen', surface: 'Casing', material: PRODUCT_TEXT },
        { room: 'Kitchen', surface: 'Light', material: COLOR_TEXT },
      ],
      set.data.size,
    );
    const t = pageTexts(r1);
    // The rows' cells, in order after the headings: Floor, Base trim, Casing, Light (the ceiling slot is empty).
    const body = t.slice(t.indexOf('Material and spec') + 1);
    expect(body).toEqual(expect.arrayContaining(lines.flatMap((l) => [l.room, l.surface, l.material].filter((x) => x !== ''))));
    expect(t.filter((x) => ['Floor', 'Base trim', 'Casing', 'Light', 'Ceiling'].includes(x))).toEqual([
      'Floor',
      'Base trim',
      'Casing',
      'Light',
    ]);
  });

  it('AC-EZD-3136-2, -3: no page of either set, nor R-1 drawn by the sheet worker, prints a supplier, a link or a price', async () => {
    for (const kind of ['client', 'permit'] as const) {
      const { db } = stubDb();
      const set = await buildSetPages(db, { tenantId: TENANT, projectId: PROJECT, objects: OBJECTS, scopeTrades: ['rcp'], kind });
      const sheets = set.sheets.map((s) => set.pages.get(s.number)!).filter((p) => p !== undefined);
      // The client set of this model is R-1 alone; the permit set prints the plans, the RCP and the rest.
      expect(sheets.length).toBeGreaterThan(kind === 'client' ? 0 : 1);
      for (const p of sheets) for (const text of pageTexts(p)) expect(text, `${kind} ${p.number}`).not.toMatch(SUPPLIER_WORDS);
      const pdf = await pdfText(set.data.size, sheets);
      expect(pdf.join(' ')).not.toMatch(SUPPLIER_WORDS);
      if (kind === 'client') {
        // The exported R-1 reads back its rows' text.
        expect(pdf.join(' ')).toContain('Kitchen');
        expect(pdf.join(' ')).toContain('Calacatta');
      }
    }
    // R-1 as the Sheets screen draws it (the sheet worker), from the same rows.
    const { db } = stubDb();
    const set = await buildSetPages(db, { tenantId: TENANT, projectId: PROJECT, objects: OBJECTS, scopeTrades: [], kind: 'client' });
    const { finishScheduleRefs, finishScheduleRows, finishSelectionOf, parsedObjects } = await import(
      '../../../lib/sheets/finish-schedule'
    );
    const rows = finishScheduleRows(
      finishScheduleRefs(parsedObjects(OBJECTS)),
      SELECTIONS.map((s) => finishSelectionOf(s)!),
    );
    expect(rows).toHaveLength(4);
    const svg = await sheetJob({ finishRenders: { sheet: 'R-1', size: set.data.size, rows, renders: [] } });
    expect(svg.markup).toContain('>Kitchen<');
    expect(svg.markup).not.toMatch(SVG_SUPPLIER_WORDS);
  });

  // The cabinet schedule (A-3), the K sheets, the countertop sheets (A-8, A-9) and the plan symbols read catalog items
  // too: an island run whose box and countertop link the item with a supplier, a lead time and prices.
  it('AC-EZD-3136-2, -3: the cabinet and countertop sheets print no supplier, link or price either', async () => {
    const island: StoredObject[] = [...islandModel(true)].map(([sid, v]) => {
      const data = structuredClone(v.data) as { attributes?: Record<string, unknown> };
      if (sid === mid(2)) data.attributes = { ...data.attributes, catalogItemId: CAT };
      if (sid === TOP) data.attributes = { ...data.attributes, materialItemId: CAT, materials: { counter: { selectionId: SLAB } } };
      return { id: sid, type: v.type, schema_version: v.schemaVersion ?? CURRENT_SCHEMA_VERSION, data };
    });
    const printed: string[] = [];
    for (const kind of ['client', 'permit'] as const) {
      const { db } = stubDb();
      const set = await buildSetPages(db, { tenantId: TENANT, projectId: PROJECT, objects: island, scopeTrades: [], kind });
      printed.push(...set.sheets.map((s) => s.number));
      const sheets = set.sheets.map((s) => set.pages.get(s.number)!).filter((p) => p !== undefined);
      for (const p of sheets) for (const text of pageTexts(p)) expect(text, `${kind} ${p.number}`).not.toMatch(SUPPLIER_WORDS);
      expect((await pdfText(set.data.size, sheets)).join(' ')).not.toMatch(SUPPLIER_WORDS);
    }
    // The sheets that read catalog items are in the sets checked.
    expect(printed).toEqual(expect.arrayContaining(['A-3', 'K-1', 'A-8', 'A-9', 'R-1']));
  });
});
