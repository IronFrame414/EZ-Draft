// AC-EZD-2181-4: with rcp-sheet.test.ts and sheet-render-rcp-checks.test.tsx this covers the A6.0 Defaults checks and
// the CATALOG column item (N15). AC-EZD-2181-5: it runs in the gate's unit test step.
// EZD-2181 (AC-EZD-2181-3; audit 2026-12-17 N15 "A6.0 draws the RCP with the default ceiling checks, not the company
// Defaults ... the fixture schedule's catalog column prints 'Linked', not the item"; R7 one drawing for the sheet and
// the PDF): the permit set PDF's A6.0 colours by the company's Defaults and prints the linked catalog item's name.
// Expected values: the EZD-515 worked example (a fan's default 52" span is a 26" radius; its centre 40" off a wall puts
// the blade tip 14" off it, flagged at the company's 18" clearance); the item's name as the catalog row holds it. The
// database is a stub that answers the company, project and catalog reads (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { buildSetPages } from './set-pages';
import type { PdfSheet } from './write-pdf';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F1 = id(1);
const FAN = id(20);
const CAN = id(21);
const CAT = id(30);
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
// One 144" x 120" room; the fan 40" off the south wall (y = 120), a can linked to the catalog item.
const OBJECTS: StoredObject[] = [
  stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
  wall(id(2), { x: 0, y: 0 }, { x: 144, y: 0 }),
  wall(id(3), { x: 144, y: 0 }, { x: 144, y: 120 }),
  wall(id(4), { x: 144, y: 120 }, { x: 0, y: 120 }),
  wall(id(5), { x: 0, y: 120 }, { x: 0, y: 0 }),
  stored(id(6), 'room', {
    geometry: { boundary: [{ x: 0, y: 0 }, { x: 144, y: 0 }, { x: 144, y: 120 }, { x: 0, y: 120 }] },
    status: 'existing',
    level: F1,
    attributes: { name: 'R1', floorLevel: 0, photos: [], roomType: null, floorFinish: '', ceilingType: null, ceiling: null },
    closureOverride: null,
  }),
  stored(FAN, 'device', {
    geometry: { point: { x: 72, y: 80 } },
    status: 'new',
    level: F1,
    attributes: { kind: 'ceiling_fan', typeTag: 'F', lumens: 1200 },
  }),
  stored(CAN, 'device', {
    geometry: { point: { x: 36, y: 30 } },
    status: 'new',
    level: F1,
    attributes: { kind: 'recessed_light', typeTag: 'A', lumens: 650, catalogItemId: CAT },
  }),
];

// A stub that answers each table's read with its rows and records the filters.
function stubDb(rows: Record<string, unknown[]>) {
  const asked: { table: string; filters: [string, unknown][] }[] = [];
  return {
    asked,
    db: {
      from(table: string) {
        const filters: [string, unknown][] = [];
        asked.push({ table, filters });
        const q: Record<string, unknown> = {};
        for (const m of ['select', 'is', 'order', 'limit']) q[m] = () => q;
        q.eq = (c: string, v: unknown) => (filters.push([c, v]), q);
        q.in = (c: string, v: unknown) => (filters.push([c, v]), q);
        q.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows[table] ?? [], error: null });
        return q;
      },
    } as never,
  };
}

const build = (db: never) =>
  buildSetPages(db, { tenantId: TENANT, projectId: PROJECT, objects: OBJECTS, scopeTrades: ['rcp'], kind: 'permit' });

const fanLayers = (page: PdfSheet) =>
  new Set(page.viewports.flatMap((v) => v.list.items.filter((i) => i.objectId.toLowerCase() === FAN).map((i) => i.layer)));
const texts = (page: PdfSheet) =>
  page.viewports.flatMap((v) => v.list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : [])));

describe('EZD-2181 the PDF A6.0 reads the company Defaults and the catalog item', () => {
  it('AC-EZD-2181-3: an 18" company fan clearance prints the fan flagged; the CATALOG cell prints the item', async () => {
    const { db, asked } = stubDb({
      tenant: [{ defaults: { fan_blade_clearance: 18 } }],
      project: [{ settings: {} }],
      catalog_item: [{ id: CAT, name: 'Halo 6in LED' }],
    });
    const set = await build(db);
    const a6 = set.pages.get('A6.0')!;
    expect(fanLayers(a6)).toEqual(new Set(['flagged']));
    expect(texts(a6)).toContain('Halo 6in LED');
    // Every read is the company's own; the catalog read asks only for the linked item.
    const catalog = asked.find((a) => a.table === 'catalog_item')!;
    expect(catalog.filters).toEqual([
      ['tenant_id', TENANT],
      ['id', [CAT]],
    ]);
    expect(asked.find((a) => a.table === 'tenant')!.filters).toEqual([['id', TENANT]]);
  });

  it('with the clearance Not set the fan prints plain, and an item whose name is not read prints Linked', async () => {
    const a6 = (await build(stubDb({ tenant: [{ defaults: {} }], project: [{ settings: {} }] }).db)).pages.get('A6.0')!;
    expect(fanLayers(a6)).toEqual(new Set(['new']));
    expect(texts(a6)).toContain('Linked');
  });
});
