// EZD-2179 on the local stack (AC-EZD-2179-1, -2; 09i Floor tile "Boxes = SF / the catalog item's coverage per box ...
// 10 SF per box when the item has none"; vault/build/assumptions/EZD-2179.md): the takeoff_snapshot job stored with a
// sent version divides a tile line by the coverage per box of its finish item (install_specs.boxCoverage), from the
// company's catalog or this project's own items, and never by another company's item. The model is the EZD-1611a
// fixture kitchen and bath (packages/geometry/src/takeoff/fixtures/kitchen-bath.md), tile waste 10%, herringbone +5%:
// - Kitchen floor 118.8 SF, finish a company item at 15 SF per box: 118.8 / 15 = 7.92 -> 8 boxes (default 12).
// - Bath wainscot 8.8 SF, face finish a project item at 2 SF per box: 8.8 / 2 = 4.4 -> 5 boxes (default 1).
// - Bath floor 40.97 SF, finish another company's item at 4 SF per box: not read, 40.97 / 10 -> 5 boxes.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { createFakeClock } from '../../../../test-harness/jobs/fake-clock';
import {
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../test-harness/rls/fixtures';
import { takeoffSnapshotHandler, type StoredTakeoffLine } from './takeoff-snapshot';

const fixtures = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../packages/geometry/src/takeoff/fixtures',
);
type Obj = {
  id: string;
  type: string;
  schema_version: number;
  data: { attributes: Record<string, unknown> } & Record<string, unknown>;
};
const model = JSON.parse(readFileSync(path.join(fixtures, 'kitchen-bath.model.json'), 'utf8')) as {
  objects: Obj[];
};
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const KITCHEN = uid(0x31);
const BATH = uid(0x32);
const WAINSCOT = uid(0x63);
const SHOWER = uid(0x71);

describe('EZD-2179 takeoff snapshot uses the catalog item coverage per box', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let other = '';
  let project = '';
  let versionId = '';

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    [project] = await createProjects(tenant, 1);
    const sql = harnessSql();
    await sql`update public.tenant set defaults = defaults || ${sql.json({
      waste_tile: 10,
      pattern_straight: 0,
      pattern_diagonal: 2,
      pattern_herringbone: 5,
    })} where id = ${tenant}::uuid`;
    const item = async (
      t: string,
      name: string,
      coverage: number,
      projectId: string | null = null,
    ) =>
      (
        await sql<{ id: string }[]>`
          insert into public.catalog_item (tenant_id, project_id, category, name, install_specs)
          values (${t}::uuid, ${projectId}, 'tile', ${name}, ${sql.json({ boxCoverage: coverage })})
          returning id`
      )[0]!.id;
    const kitchenTile = await item(tenant, 'Porcelain 12 x 24', 15);
    const wainscotTile = await item(tenant, 'Subway 3 x 6', 2, project!);
    const foreignTile = await item(other, 'Other company tile', 4);
    const wainscot = model.objects.find((o) => o.id === WAINSCOT)!;
    const host = (
      wainscot.data as unknown as { geometry: { host: { wallId: string; side: 'left' | 'right' } } }
    ).geometry.host;
    const objects = model.objects.map((o) => {
      const attrs = (a: Record<string, unknown>) => ({
        ...o,
        data: { ...o.data, attributes: { ...o.data.attributes, ...a } },
      });
      if (o.id === KITCHEN) return attrs({ floorFinishItemId: kitchenTile });
      if (o.id === BATH) return attrs({ floorFinishItemId: foreignTile });
      if (o.id === host.wallId)
        return attrs({ finishItemId: { left: null, right: null, [host.side]: wainscotTile } });
      return o;
    });
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project!}::uuid, ${tenant}::uuid, ${sql.json({ objects } as never)}, ${objects[0]!.schema_version},
        true, 1, now())
      returning id`;
    versionId = v!.id;
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  }, 180000);

  it('AC-EZD-2179-1: stored box counts divide by the finish item coverage, never another company item', async () => {
    const clock = createFakeClock();
    await takeoffSnapshotHandler.run({
      job: {
        id: crypto.randomUUID(),
        tenant_id: tenant,
        project_id: project,
        kind: 'takeoff_snapshot',
        attempts: 1,
      } as never,
      payload: takeoffSnapshotHandler.payload.parse({ modelVersionId: versionId }),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: clock.sleep,
      signal: new AbortController().signal,
    });
    const [row] = await harnessSql()<{ lines: StoredTakeoffLine[] }[]>`
      select lines from public.takeoff where model_version_id = ${versionId}::uuid`;
    const order = (room: string, item: string, source?: string) =>
      row!.lines
        .filter(
          (l) =>
            l.roomId === room &&
            l.item === item &&
            (source === undefined || l.sourceIds.includes(source)),
        )
        .map((l) => l.order);
    expect(order(KITCHEN, 'floor_tile')).toEqual([{ unit: 'boxes', value: 8 }]);
    expect(order(BATH, 'wall_tile', WAINSCOT)).toEqual([{ unit: 'boxes', value: 5 }]);
    expect(order(BATH, 'floor_tile')).toEqual([{ unit: 'boxes', value: 5 }]);
    // The shower has no finish item: 104.3 / 10 -> 11.
    expect(order(BATH, 'wall_tile', SHOWER)).toEqual([{ unit: 'boxes', value: 11 }]);
  });
});

// EZD-3134 on the local stack (AC-EZD-3134-2, -4; vault/build/assumptions/EZD-3134.md): the job reads the project's
// selections' names and kinds, so the stored takeoff has the Selections lines, named by their labels, with no cost or
// price, and never reads another company's selection. The kitchen (uid 0x31) wears a color on its floor; the bath
// (0x32) wears another company's selection id on its floor, which reads as no selection. The kitchen's flooring
// (fixtures/kitchen-bath.md): 12' x 10' = 120 SF less its two 36" x 24" base boxes (2 x 6 SF) = 108.0 SF.
describe('EZD-3134 takeoff snapshot stores the Selections lines', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let other = '';
  let project = '';
  let versionId = '';
  let colorId = '';

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    const [p] = await createProjects(tenant, 1);
    const [q] = await createProjects(other, 1);
    project = p!;
    const sql = harnessSql();
    const color = { brand: null, code: null, hex: '#D6D1C4', sheen: null };
    const sel = async (t: string, proj: string, name: string) =>
      (
        await sql<{ id: string }[]>`
          insert into public.material_selection (tenant_id, project_id, kind, name, data)
          values (${t}::uuid, ${proj}::uuid, 'color', ${name}, ${sql.json(color)}) returning id`
      )[0]!.id;
    colorId = await sel(tenant, project, 'Agreeable Gray');
    const foreign = await sel(other, q!, 'Other company color');
    const objects = model.objects.map((o) =>
      o.id === KITCHEN || o.id === BATH
        ? {
            ...o,
            data: {
              ...o.data,
              attributes: {
                ...o.data.attributes,
                materials: { floor: { selectionId: o.id === KITCHEN ? colorId : foreign } },
              },
            },
          }
        : o,
    );
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tenant}::uuid, ${sql.json({ objects } as never)}, ${objects[0]!.schema_version},
        true, 1, now())
      returning id`;
    versionId = v!.id;
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  }, 180000);

  it('stores one material line for the kitchen floor color, named, with no price', async () => {
    const clock = createFakeClock();
    await takeoffSnapshotHandler.run({
      job: {
        id: crypto.randomUUID(),
        tenant_id: tenant,
        project_id: project,
        kind: 'takeoff_snapshot',
        attempts: 1,
      } as never,
      payload: takeoffSnapshotHandler.payload.parse({ modelVersionId: versionId }),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: clock.sleep,
      signal: new AbortController().signal,
    });
    const [row] = await harnessSql()<{ lines: StoredTakeoffLine[] }[]>`
      select lines from public.takeoff where model_version_id = ${versionId}::uuid`;
    const selections = row!.lines.filter((l) => l.trade === 'selections');
    expect(selections).toEqual([
      {
        roomId: null,
        roomName: null,
        trade: 'selections',
        item: 'selection_material',
        key: `${colorId}:sf`,
        label: 'Agreeable Gray',
        unit: 'SF',
        qty: 108,
        waste: null,
        total: 108,
        order: null,
        catalogItemId: null,
        sourceIds: [KITCHEN],
      },
    ]);
    expect(JSON.stringify(selections)).not.toMatch(/cost|price|supplier|Other company/i);
  });
});
