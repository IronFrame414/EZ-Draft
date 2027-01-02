// EZD-2242 (2.5D build spec "Model data > Catalog item": "Takeoff items it adds"; "Takeoff > Building materials":
// "Electrical boxes: one per device by box type"; spec readiness audit 2027-01-02 R3; AC-EZD-2242-1, -2, -4;
// vault/build/assumptions/EZD-2242.md): a catalog item's takeoff items reach the takeoff job, as the live takeoff and
// the snapshot job send them (catalogTakeoffSettings), and only the rows the model links are read. Expected counts are
// the ACs': { "Trim kit", EA, 1 } placed twice is one 2 EA line; a device whose item names "Fan-rated box" is one
// fan-rated box, not a ceiling box.
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  catalogTakeoffSettings,
  modelCatalogItemIds,
  type CatalogTakeoffRow,
} from '../lib/catalog/creates-takeoff';
import { keyLabel, lineItemId } from '../lib/takeoff/takeoff-lines';
import { viewLinesOf } from '../lib/takeoff/takeoff-view-lines';
import { createCatalogTakeoffItems } from '../lazy/takeoff-screen/live-takeoff';
import { lineLabel } from '../lazy/takeoff-screen/labels';
import { loadCatalogTakeoffItems } from '../server/catalog/takeoff-items';
import type { Database } from '../server/db/database.types';
import { readSettings, runTakeoff, takeoffSettingsFrom } from './takeoff-job';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(1);
const CAN = uid(0x2242_a1);
const FAN_LIGHT = uid(0x2242_a2);

const light = (n: number, item: string | null, status: 'new' | 'demo' = 'new') => ({
  id: uid(n),
  type: 'device',
  schema_version: 1,
  data: {
    geometry: { point: { x: 10 * n, y: 60 }, host: { kind: 'ceiling' } },
    status,
    level: LEVEL,
    attributes: { kind: 'recessed_light', ...(item === null ? {} : { catalogItemId: item }) },
  },
});

const ROWS: CatalogTakeoffRow[] = [
  { id: CAN, takeoffItems: [{ name: 'Trim kit', unit: 'EA', quantity: 1 }] },
  { id: FAN_LIGHT, takeoffItems: [{ name: 'Fan-rated box', unit: 'EA', quantity: 1 }] },
];

const OBJECTS = [
  light(0x10, CAN),
  light(0x11, CAN),
  light(0x12, CAN, 'demo'),
  light(0x13, FAN_LIGHT),
  light(0x14, null),
];

const run = (rows: readonly CatalogTakeoffRow[]) =>
  viewLinesOf(
    runTakeoff(
      JSON.parse(
        JSON.stringify({
          objects: OBJECTS,
          settings: {
            ...takeoffSettingsFrom(() => undefined),
            tileBoxSqFtByItem: {},
            ...catalogTakeoffSettings(rows),
          },
          scope: 'all',
        }),
      ),
    ),
  );

describe('EZD-2242 catalog takeoff items reach the takeoff job', () => {
  it('AC-EZD-2242-1: { "Trim kit", EA, 1 } placed twice gives one 2 EA line; Demo is left out', () => {
    const lines = run(ROWS).filter((l) => l.item === 'catalog_takeoff_item');
    expect(lines.map((l) => [l.name, l.unit, l.qty, l.sourceIds])).toEqual([
      ['Trim kit', 'EA', 2, [uid(0x10), uid(0x11)]],
    ]);
    const t = (k: string) =>
      k === 'office.takeoff.item.catalog_takeoff_item' ? 'Takeoff item' : k;
    expect(lineLabel(lines[0]!, t as never)).toBe('Trim kit');
    expect(keyLabel(lines[0]!)).toEqual({ text: 'Trim kit' });
    // The line lists the lights, whose catalog item is the can, not the trim kit: no item and no cost.
    const byId = new Map(OBJECTS.map((o) => [o.id, o]));
    expect(lineItemId(lines[0]!, (id) => byId.get(id))).toBeNull();
  });

  it('AC-EZD-2242-2: a device whose item names a fan-rated box counts under that box type', () => {
    const boxes = (rows: readonly CatalogTakeoffRow[]) =>
      Object.fromEntries(
        run(rows)
          .filter((l) => l.item === 'box')
          .map((l) => [l.key, l.qty]),
      );
    // Four lights counted (the Demo one is not): 2 cans and the unlinked light in ceiling boxes, 1 fan-rated.
    expect(boxes(ROWS)).toEqual({ ceiling: 3, fan_rated: 1 });
    // Without the rows every light follows its host.
    expect(boxes([])).toEqual({ ceiling: 4 });
    // The "Fan-rated box" takeoff item adds no line of its own.
    expect(run(ROWS).filter((l) => l.name === 'Fan-rated box')).toEqual([]);
  });

  it('readSettings keeps the takeoff items and leaves out entries outside the shape', () => {
    const base = { ...takeoffSettingsFrom(() => undefined), tileBoxSqFtByItem: {} };
    const read = readSettings({
      ...base,
      takeoffItemsByItem: {
        [CAN.toUpperCase()]: [
          { name: 'Trim kit', unit: 'EA', quantity: 1 },
          { name: 'Bad unit', unit: 'GAL', quantity: 1 },
          { name: 'Zero', unit: 'EA', quantity: 0 },
        ],
        [FAN_LIGHT]: 'not a list',
      },
    });
    expect(read.takeoffItemsByItem).toEqual({
      [CAN]: [{ name: 'Trim kit', unit: 'EA', quantity: 1 }],
    });
    expect('takeoffItemsByItem' in readSettings(base)).toBe(false);
  });
});

describe('EZD-2242 AC-EZD-2242-4: only the catalog rows the model links are read', () => {
  it('modelCatalogItemIds gives each linked uuid once, lower case, and nothing else', () => {
    const objects = [
      ...OBJECTS,
      { data: { attributes: { catalogItemId: CAN.toUpperCase() } } },
      { data: { attributes: { catalogItemId: 'can-4' } } },
      { data: { attributes: { catalogItemId: `${CAN},x` } } },
      { data: null },
    ];
    expect(modelCatalogItemIds(objects)).toEqual([CAN, FAN_LIGHT]);
  });

  type Call = [string, ...unknown[]];
  const fakeClient = (rows: unknown[]) => {
    const calls: Call[] = [];
    const q: Record<string, unknown> = {};
    for (const m of ['from', 'select', 'in', 'or', 'not', 'eq'])
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    q.then = (ok: (v: unknown) => unknown) => ok({ data: rows, error: null });
    return { client: q as unknown as SupabaseClient<Database>, calls };
  };

  it('the loader asks for the given ids only, in the library or the project, with the job tenant', async () => {
    const { client, calls } = fakeClient([
      { id: FAN_LIGHT, takeoff_items: [{ name: 'Fan-rated box', unit: 'EA', quantity: 1 }] },
      { id: CAN, takeoff_items: [{ name: 'Trim kit', unit: 'EA', quantity: 1 }] },
    ]);
    const rows = await loadCatalogTakeoffItems(client, [CAN, FAN_LIGHT], {
      projectId: uid(0x77),
      tenantId: uid(0x88),
    });
    expect(calls).toEqual([
      ['from', 'catalog_item'],
      ['select', 'id, takeoff_items'],
      ['in', 'id', [CAN, FAN_LIGHT]],
      ['or', `project_id.is.null,project_id.eq.${uid(0x77)}`],
      ['not', 'takeoff_items', 'is', null],
      ['eq', 'tenant_id', uid(0x88)],
    ]);
    expect(rows).toEqual(ROWS);
  });

  it('no linked ids read nothing', async () => {
    const { client, calls } = fakeClient([]);
    expect(await loadCatalogTakeoffItems(client, [], { projectId: uid(0x77) })).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('the live source reads /api/catalog?view=takeoff for the ids it is given', async () => {
    const fetcher = vi.fn<(url: string) => Promise<Response>>(async () =>
      Response.json({ items: { [CAN.toUpperCase()]: ROWS[0]!.takeoffItems } }),
    );
    const source = createCatalogTakeoffItems(fetcher, uid(0x77));
    const heard = vi.fn();
    source.subscribe(heard);
    await source.load([CAN]);
    const url = new URL(fetcher.mock.calls[0]![0], 'http://x');
    expect(url.pathname).toBe('/api/catalog');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      view: 'takeoff',
      project: uid(0x77),
      ids: CAN,
    });
    expect(source.get()).toEqual([ROWS[0]]);
    expect(heard).toHaveBeenCalledTimes(1);
    // No ids: no read, and the rows empty.
    await source.load([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(source.get()).toEqual([]);
  });
});
