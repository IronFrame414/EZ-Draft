// EZD-920 on the local stack (S12 Decisions 5 "each with Confirm or Skip"; Q-0785 "Confirm saves it for the supplier
// file only; Confirm and apply also sets it on the cabinets linked to that rendering (needs Edit model and the edit
// lock)"; AC-EZD-920-1 "Skipped suggestions are not saved"; CLAUDE.md rules 4 and 5; vault/build/assumptions/EZD-920.md
// Settled "AC added" ("A confirmed suggestion is saved for that supplier file and shows as Confirmed after reload; a
// skipped one is not saved") and "Numbers for tests" ("Stub recording with 2 door-style and 1 counter suggestion
// against seeded test items. Confirm 1 and Skip 2 gives 1 supplier_finish row")).
// The stub (recordings/suggest-finishes.ts) answers door style k1 and k2 and counter t1: the first two cabinet
// candidates (line and finish pairs in catalog order: "Avalon" White, then "Shaker" Dove) and the first countertop
// (by finish: "Honed" quartz before "Polished" granite).
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { boardModel, cabId } from '../../editor/cabinets/test-utils/board-run';
import { clearStubRecordings } from '../ai/test-harness/stub';
import { setSuggestFinishesImageReader } from '../jobs/ai-purposes/suggest-finishes';
import { createJobsDbClient } from '../jobs/db';
import { createJobQueue } from '../jobs/queue';
import { runJobs } from '../jobs/runner';
import { addSupplierTag, linkSupplierTag } from '../supplier-tags/supplier-tags';
import { applyFinish, confirmFinish, finishesState, startFinishSuggestions } from './finish-suggestions';

type Db = Parameters<typeof startFinishSuggestions>[0];
const db = (s: Session) => s.serverDb as unknown as Db;

// board-run.ts run order: 1 F3, 2 B15, 3 DW24, 4 SB36, 5 B18, 6 B21.
const SB36 = cabId(4);
const B18 = cabId(5);

describe('EZD-920 Suggested finishes', () => {
  let release: () => Promise<void>;
  let queue: ReturnType<typeof createJobQueue>;
  let tA = '';
  let pA = '';
  let a: Member;
  let asA: Session;
  let noModel: Session;
  let noModelMember: Member;
  let viewer: Session;
  let outsider: Session;
  let image = '';
  let jobId = '';
  const item = { avalon: '', avalonB: '', shaker: '', quartz: '', granite: '', pull: '', deleted: '' };

  const sourceFile = async (kind: string, name: string) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      with n as (select gen_random_uuid() as id)
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at, supplier_name)
      select n.id, ${tA}::uuid, ${pA}::uuid, ${kind}, ${tA} || '/' || ${pA} || '/' || n.id, ${name},
        'image/png', 100, now(), '2020 Design'
      from n
      returning id`;
    return row!.id;
  };
  const catalogItem = async (
    category: string,
    name: string,
    line: string | null,
    finish: string | null,
    deleted = false,
  ) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, line, finish, brand, unit_cost, deleted_at)
      values (${tA}::uuid, ${category}, ${name}, ${line}, ${finish}, 'Test Brand', 99.5,
        case when ${deleted} then now() end)
      returning id`;
    return row!.id;
  };
  const finishRows = async () =>
    harnessSql()<{ kind: string; catalog_item_id: string; applied: boolean; source_file_id: string }[]>`
      select kind, catalog_item_id, applied_at is not null as applied, source_file_id from public.supplier_finish
      where project_id = ${pA}::uuid order by confirmed_at, id`;
  const holdLock = async (who: Member, epoch: number) => {
    await harnessSql()`
      update public.edit_lock set holder_app_user_id = ${who.appUserId}::uuid, lock_epoch = ${epoch}, since = now()
      where project_id = ${pA}::uuid`;
  };
  const boxItem = async (id: string) => {
    const [row] = await harnessSql()<{ item: string | null }[]>`
      select data -> 'attributes' ->> 'catalogItemId' as item from public.model_object
      where project_id = ${pA}::uuid and object_id = ${id}::uuid`;
    return row?.item ?? null;
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    queue = createJobQueue(createJobsDbClient());
    clearStubRecordings();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'add_markup', 'see_company_costs', 'edit_model']);
    asA = await signIn(a.email);
    noModelMember = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, noModelMember.membershipId, ['view_projects', 'add_markup', 'see_company_costs']);
    noModel = await signIn(noModelMember.email);
    const v = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, v.membershipId, ['view_projects', 'see_company_costs']);
    viewer = await signIn(v.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'add_markup', 'edit_model', 'see_company_costs']);
    outsider = await signIn(out.email);

    // Cabinets: two items of one line and finish (one candidate), a second line; countertops; hardware; a deleted one.
    item.avalon = await catalogItem('cabinets', 'B15 Avalon base', 'Avalon', 'White');
    item.avalonB = await catalogItem('cabinets', 'B18 Avalon base', 'Avalon', 'White');
    item.shaker = await catalogItem('cabinets', 'B15 Shaker base', 'Shaker', 'Dove');
    item.granite = await catalogItem('countertops', 'Granite Black Pearl', null, 'Polished');
    item.quartz = await catalogItem('countertops', 'Quartz Calacatta', null, 'Honed');
    item.pull = await catalogItem('hardware', 'Bar pull 5"', null, 'Brushed nickel');
    item.deleted = await catalogItem('hardware', 'Old knob', null, null, true);

    for (const [id, val] of boardModel()) {
      await harnessSql()`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
          updated_by, deleted)
        values (${pA}::uuid, ${id}::uuid, ${tA}::uuid, ${val.type}, ${harnessSql().json(val.data as never)},
          ${val.schemaVersion}, 1, ${a.appUserId}::uuid, false)`;
    }
    image = await sourceFile('image', '2020_persp_02.png');
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${a.appUserId}::uuid, 3, now())`;
    const png = await sharp({ create: { width: 2400, height: 2400, channels: 3, background: '#e8e2d6' } })
      .png()
      .toBuffer();
    setSuggestFinishesImageReader(async () => new Uint8Array(png));
  }, 180000);

  afterAll(async () => {
    try {
      setSuggestFinishesImageReader(null);
      if (tA) {
        await harnessSql()`delete from public.markup where tenant_id = ${tA}::uuid`;
        await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      }
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('before any read the file has no suggestions', async () => {
    const s = await finishesState(db(asA), pA, image);
    expect(s.status).toBe('none');
    expect(s.kinds).toEqual({ door_style: [], color: [], counter: [], hardware: [] });
  });

  it('the read sends each cabinet line and finish once, countertops and hardware, no deleted item and no price', async () => {
    const started = await startFinishSuggestions(db(asA), pA, image, { kick: () => {} });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    jobId = started.jobId;
    const [job] = await harnessSql()<{ payload: { purpose: string; input: { items: Record<string, unknown>[] } } }[]>`
      select payload from public.job where id = ${jobId}::uuid`;
    expect(job!.payload.purpose).toBe('supplier.suggest_finishes');
    const ids = job!.payload.input.items.map((i) => i.id);
    expect(ids).toEqual([item.avalon, item.shaker, item.quartz, item.granite, item.pull]);
    expect(JSON.stringify(job!.payload)).not.toContain('99.5');
    expect((await finishesState(db(asA), pA, image)).status).toBe('running');
  });

  it('after the job: 2 door-style and 1 counter suggestion, no color or hardware, nothing saved', async () => {
    await runJobs({ queue, onlyTenantId: tA });
    const s = await finishesState(db(asA), pA, image);
    expect(s.status).toBe('done');
    const ids = (k: keyof typeof s.kinds) => s.kinds[k].map((r) => [r.item.id, r.confirmed]);
    expect(ids('door_style')).toEqual([
      [item.avalon, false],
      [item.shaker, false],
    ]);
    expect(ids('counter')).toEqual([[item.quartz, false]]);
    expect(s.kinds.color).toEqual([]);
    expect(s.kinds.hardware).toEqual([]);
    expect(await finishRows()).toEqual([]);
  });

  it('Confirm 1 and Skip 2 gives 1 supplier_finish row, Confirmed after reload (AC-EZD-920-1)', async () => {
    const r = await confirmFinish(db(asA), { projectId: pA, jobId, kind: 'door_style', itemId: item.avalon, lockEpoch: 3 });
    expect(r).toEqual({ ok: true, appliedAt: null });
    // Skip has no server call: the other door style and the counter are skipped by not saving them.
    expect(await finishRows()).toEqual([
      { kind: 'door_style', catalog_item_id: item.avalon, applied: false, source_file_id: image },
    ]);
    const reload = await finishesState(db(asA), pA, image);
    expect(reload.kinds.door_style.map((r) => [r.item.id, r.confirmed])).toEqual([
      [item.avalon, true],
      [item.shaker, false],
    ]);
    // Confirm changes no model object.
    expect(await boxItem(B18)).toBeNull();
  });

  it('a repeated Confirm keeps the one row', async () => {
    await confirmFinish(db(asA), { projectId: pA, jobId, kind: 'door_style', itemId: item.avalon, lockEpoch: 3 });
    expect(await finishRows()).toHaveLength(1);
  });

  it('an item the read did not suggest for that kind is refused', async () => {
    const notSuggested = await confirmFinish(db(asA), {
      projectId: pA,
      jobId,
      kind: 'door_style',
      itemId: item.avalonB,
      lockEpoch: 3,
    });
    expect(notSuggested).toEqual({ ok: false, code: 'not_found' });
    const wrongKind = await confirmFinish(db(asA), { projectId: pA, jobId, kind: 'color', itemId: item.avalon, lockEpoch: 3 });
    expect(wrongKind).toEqual({ ok: false, code: 'not_found' });
    expect(await finishRows()).toHaveLength(1);
  });

  it('without the lock, without Add markup, or from another company nothing is saved', async () => {
    const input = { projectId: pA, jobId, kind: 'counter' as const, itemId: item.quartz, lockEpoch: 2 };
    expect(await confirmFinish(db(asA), input)).toEqual({ ok: false, code: 'stale_lock_epoch' });
    expect(await confirmFinish(db(viewer), { ...input, lockEpoch: 3 })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    const other = await confirmFinish(db(outsider), { ...input, lockEpoch: 3 });
    expect(other.ok).toBe(false);
    expect(await finishRows()).toHaveLength(1);
  });

  it('Confirm and apply without Edit model is refused (with the lock held) and saves nothing', async () => {
    // Link a tag of the rendering to two boxes first (EZD-917).
    for (const [code, box] of [
      ['SB36', SB36],
      ['B18', B18],
    ] as const) {
      const t = await addSupplierTag(db(asA), {
        projectId: pA,
        sourceFileId: image,
        view: 1,
        x: 0.5,
        y: 0.5,
        code,
        lockEpoch: 3,
      });
      if (!t.ok) throw new Error(`tag ${code} failed`);
      const l = await linkSupplierTag(db(asA), { projectId: pA, tagId: t.id, boxId: box, lockEpoch: 3 });
      if (!l.ok) throw new Error(`link ${code} failed`);
    }
    // The member without Edit model holds the lock, so only Edit model refuses.
    await holdLock(noModelMember, 4);
    try {
      const r = await applyFinish(db(noModel), {
        projectId: pA,
        jobId,
        kind: 'door_style',
        itemId: item.shaker,
        lockEpoch: 4,
        appUserId: noModelMember.appUserId,
      });
      expect(r).toEqual({ ok: false, code: 'permission_denied' });
      expect(await boxItem(SB36)).toBeNull();
      expect(await finishRows()).toHaveLength(1);
    } finally {
      await holdLock(a, 3);
    }
  });

  it('Confirm and apply of an item the read did not suggest saves nothing', async () => {
    const r = await applyFinish(db(asA), {
      projectId: pA,
      jobId,
      kind: 'door_style',
      itemId: item.avalonB,
      lockEpoch: 3,
      appUserId: a.appUserId,
    });
    expect(r).toEqual({ ok: false, code: 'not_found' });
    expect(await boxItem(SB36)).toBeNull();
    expect(await finishRows()).toHaveLength(1);
  });

  it('Confirm and apply sets the item on the 2 linked cabinets only and stamps applied_at (Q-0785)', async () => {
    const r = await applyFinish(db(asA), {
      projectId: pA,
      jobId,
      kind: 'door_style',
      itemId: item.shaker,
      lockEpoch: 3,
      appUserId: a.appUserId,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cabinets).toBe(2);
    expect(await boxItem(SB36)).toBe(item.shaker);
    expect(await boxItem(B18)).toBe(item.shaker);
    expect(await boxItem(cabId(2))).toBeNull();
    const rows = await finishRows();
    expect(rows.find((x) => x.catalog_item_id === item.shaker)).toEqual({
      kind: 'door_style',
      catalog_item_id: item.shaker,
      applied: true,
      source_file_id: image,
    });
    expect(rows).toHaveLength(2);
  });

  it('a file of another project or a malformed id reads as none', async () => {
    expect((await finishesState(db(asA), pA, randomUUID())).status).toBe('none');
    expect((await finishesState(db(asA), pA, 'nope')).status).toBe('none');
  });

  describeTenantIsolation('supplier_finish', {
    makeRow: async (tenantId, ctx) => {
      const [file] = await harnessSql()<{ id: string }[]>`
        with n as (select gen_random_uuid() as id)
        insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
          size_bytes, uploaded_at, supplier_name)
        select n.id, ${tenantId}::uuid, ${ctx.projectIds[0]!}::uuid, 'image',
          ${tenantId} || '/' || ${ctx.projectIds[0]!} || '/' || n.id, 'r.png',
          'image/png', 100, now(), '2020 Design'
        from n
        returning id`;
      const [ci] = await harnessSql()<{ id: string }[]>`
        insert into public.catalog_item (tenant_id, category, name) values (${tenantId}::uuid, 'hardware', 'Knob')
        returning id`;
      return {
        tenant_id: tenantId,
        project_id: ctx.projectIds[0],
        source_file_id: file!.id,
        kind: 'hardware',
        catalog_item_id: ci!.id,
      };
    },
    update: { kind: 'color' },
  });
});
