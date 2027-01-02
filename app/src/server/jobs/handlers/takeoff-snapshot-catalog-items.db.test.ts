// EZD-2242 on the local stack (AC-EZD-2242-1 to -4; spec readiness audit 2027-01-02 R3; 2.5D build spec "Model data >
// Catalog item": "Takeoff items it adds"; "Takeoff > Building materials": "Electrical boxes: one per device by box
// type"; vault/build/assumptions/EZD-2242.md). The EZD-1611a fixture kitchen and bath
// (packages/geometry/src/takeoff/fixtures/kitchen-bath.md) with six recessed lights in the kitchen:
// - two linked to a company item with takeoff items { "Trim kit", EA, 1 }, and a third, Demo, linked to it too;
// - one linked to a company item whose takeoff items name "Fan-rated box";
// - one linked to this project's own item with { "Mud ring", EA, 2 };
// - one linked to another company's item with { "Other company kit", EA, 1 }.
// Expected, from the ACs: one "Trim kit" line of 2 EA (the Demo light left out), one "Mud ring" line of 2 EA, nothing
// from the other company's item, and of the five counted lights one fan-rated box and four ceiling boxes. The sent
// version's stored takeoff (the takeoff_snapshot job) and the live takeoff of the same model (the member's session read
// and the Takeoff panel's input) give the same lines.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { createFakeClock } from '../../../../test-harness/jobs/fake-clock';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import type { FeatureReady } from '../../../editor/features/types';
import { liveTakeoffInput } from '../../../lazy/takeoff-screen/live-takeoff';
import { modelCatalogItemIds } from '../../../lib/catalog/creates-takeoff';
import { effectiveDefaults } from '../../../lib/defaults/values';
import { viewLinesOf } from '../../../lib/takeoff/takeoff-view-lines';
import * as job from '../../../workers/takeoff-job';
import { loadCatalogTakeoffItems } from '../../catalog/takeoff-items';
import type { Database } from '../../db/database.types';
import { projectCopyOf } from '../../defaults/defaults';
import { takeoffSnapshotHandler, type StoredTakeoffLine } from './takeoff-snapshot';

const fixtures = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../packages/geometry/src/takeoff/fixtures',
);
type Obj = { id: string; type: string; schema_version: number; data: Record<string, unknown> };
const model = JSON.parse(readFileSync(path.join(fixtures, 'kitchen-bath.model.json'), 'utf8')) as {
  objects: Obj[];
};
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(1);

const light = (n: number, x: number, item: string, status: 'new' | 'demo' = 'new'): Obj => ({
  id: uid(0x2242_00 + n),
  type: 'device',
  schema_version: model.objects[0]!.schema_version,
  data: {
    geometry: { point: { x, y: 60 }, host: { kind: 'ceiling' } },
    status,
    level: LEVEL,
    attributes: { kind: 'recessed_light', catalogItemId: item },
  },
});

describe('EZD-2242 catalog takeoff items in the live takeoff and the sent-version snapshot', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let other = '';
  let project = '';
  let versionId = '';
  let member: Session;
  const ids: Record<'trim' | 'fan' | 'own' | 'foreign' | 'unused', string> = {
    trim: '',
    fan: '',
    own: '',
    foreign: '',
    unused: '',
  };
  let objects: Obj[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    [project] = await createProjects(tenant, 1);
    member = await signIn((await createMember({ tenantId: tenant, scope: 'all' })).email);
    const sql = harnessSql();
    const item = async (
      t: string,
      name: string,
      takeoff: { name: string; unit: string; quantity: number }[],
      projectId: string | null = null,
    ) =>
      (
        await sql<{ id: string }[]>`
          insert into public.catalog_item (tenant_id, project_id, category, name, takeoff_items)
          values (${t}::uuid, ${projectId}, 'lighting', ${name}, ${sql.json(takeoff)})
          returning id`
      )[0]!.id;
    ids.trim = await item(tenant, '6" recessed can', [
      { name: 'Trim kit', unit: 'EA', quantity: 1 },
    ]);
    ids.fan = await item(tenant, 'Light and fan', [
      { name: 'Fan-rated box', unit: 'EA', quantity: 1 },
    ]);
    ids.own = await item(
      tenant,
      'Project can',
      [{ name: 'Mud ring', unit: 'EA', quantity: 2 }],
      project!,
    );
    ids.foreign = await item(other, 'Other can', [
      { name: 'Other company kit', unit: 'EA', quantity: 1 },
    ]);
    ids.unused = await item(tenant, 'Unused can', [
      { name: 'Unused kit', unit: 'EA', quantity: 1 },
    ]);
    objects = [
      ...model.objects,
      light(1, 20, ids.trim),
      light(2, 40, ids.trim),
      light(3, 60, ids.trim, 'demo'),
      light(4, 80, ids.fan),
      light(5, 100, ids.own),
      light(6, 120, ids.foreign),
    ];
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

  const snapshotLines = async () => {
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
    return viewLinesOf(row!.lines);
  };

  const liveLines = async () => {
    const sql = harnessSql();
    const [t] = await sql<{ defaults: Record<string, unknown> }[]>`
      select defaults from public.tenant where id = ${tenant}::uuid`;
    const [p] = await sql<{ settings: unknown }[]>`
      select settings from public.project where id = ${project}::uuid`;
    const eff = effectiveDefaults(t!.defaults ?? {}, projectCopyOf(p!.settings));
    const ready = {
      session: {
        store: {
          getState: () => ({
            objects: new Map(
              objects.map((o) => [
                o.id,
                { type: o.type, schemaVersion: o.schema_version, data: o.data },
              ]),
            ),
          }),
        },
        defaults: { get: () => eff },
      },
    } as unknown as FeatureReady;
    const client = member.serverDb as unknown as SupabaseClient<Database>;
    const rows = await loadCatalogTakeoffItems(client, modelCatalogItemIds(objects), {
      projectId: project,
    });
    const input = liveTakeoffInput(job, ready, 'all', {}, rows);
    return viewLinesOf(job.runTakeoff(JSON.parse(JSON.stringify(input))));
  };

  it('AC-EZD-2242-1, -2: the stored takeoff has the takeoff item lines and the fan-rated box', async () => {
    const lines = await snapshotLines();
    const items = lines.filter((l) => l.item === 'catalog_takeoff_item');
    expect(items.map((l) => [l.name, l.unit, l.qty, l.total, l.roomId])).toEqual([
      ['Trim kit', 'EA', 2, 2, null],
      ['Mud ring', 'EA', 2, 2, null],
    ]);
    expect(items[0]!.sourceIds).toEqual([uid(0x2242_01), uid(0x2242_02)]);
    const boxes = lines.filter((l) => l.item === 'box');
    const byType = (k: string) => boxes.filter((l) => l.key === k).reduce((s, l) => s + l.qty, 0);
    expect(byType('fan_rated')).toBe(1);
    expect(byType('ceiling')).toBe(4);
  });

  it('AC-EZD-2242-3: the live takeoff and the sent-version snapshot of the same model give the same lines', async () => {
    const [stored, live] = [await snapshotLines(), await liveLines()];
    expect(live.some((l) => l.item === 'catalog_takeoff_item')).toBe(true);
    expect(live).toEqual(stored);
  });

  it('AC-EZD-2242-4: only the rows the model links are read, for the own company; another company item adds nothing', async () => {
    const linked = modelCatalogItemIds(objects);
    expect(new Set(linked)).toEqual(new Set([ids.trim, ids.fan, ids.own, ids.foreign]));
    const sorted = (xs: string[]) => [...xs].sort();
    // The member's session read (RLS) and the job's read (tenant filter) hold the same own rows, never the unused one.
    const member_ = await loadCatalogTakeoffItems(
      member.serverDb as unknown as SupabaseClient<Database>,
      linked,
      { projectId: project },
    );
    const jobs = await loadCatalogTakeoffItems(
      adminDb() as unknown as SupabaseClient<Database>,
      linked,
      { projectId: project, tenantId: tenant },
    );
    const own = sorted([ids.trim, ids.fan, ids.own]);
    expect(sorted(member_.map((r) => r.id))).toEqual(own);
    expect(sorted(jobs.map((r) => r.id))).toEqual(own);
    const lines = await snapshotLines();
    expect(lines.some((l) => l.name === 'Other company kit' || l.name === 'Unused kit')).toBe(
      false,
    );
  });
});
