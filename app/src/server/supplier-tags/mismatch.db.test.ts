// EZD-919 on the local stack (S12 Controls Comparison table, Update plan to match, Keep plan, flag to supplier; S12
// Permissions; Decisions 1, 6, 9; CLAUDE.md rule 4; AC-EZD-919-1, AC-EZD-919-2; vault/build/assumptions/EZD-919.md
// Settled "Update plan to match", "Keep plan, flag to supplier", "Copy link", "Review pill", "Numbers for tests").
// Expected values come from EZD-404's board run (test-utils/board-run.ts: F3 (1/2" scribe) + B15 + DW24 + SB36 + B18 +
// B21 = 117" on the 117 1/2" back wall) and the Settled rows:
// - Order lines #8 B18, #9 B18 and #10 F3. Tag B18 on the B18 box takes #8 and agrees; tag B18 on the B21 box takes #9
//   (its filler line #10 follows) and is a mismatch; tag B24 on the DW24 box has no line and is a mismatch.
// - AC-919-1 (a): Update plan to match on the B21 tag: the box becomes B18 (18"), an F3 filler follows it, the run
//   stays 117" and fits the 117 1/2" wall; the tag is linked and its review item resolved.
// - AC-919-2: Keep plan, flag on the B24 tag: one stub email to the supplier address plus the sender's copy, one
//   supplier_flag row, one sent_package of kind supplier (not a numbered or sent version); the review item resolved.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  adminDb,
  anonDb,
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
import { boardModel, cabId, CAB_RUN } from '../../editor/cabinets/test-utils/board-run';
import type { Database } from '../db/database.types';
import { clearStubOutbox, readStubOutbox } from '../email/test-harness/stub-transport';
import { createJobsDbClient } from '../jobs/db';
import { loadSupplierNote } from '../sends/supplier-note';
import { runVersionCleanupWith } from '../versions/cleanup';
import { flagToSupplier, readCompareData, recomputeMismatches, syncMismatches, updatePlanToMatch } from './mismatch';
import { readSupplierPlan } from './plan';
import { addSupplierTag, linkSupplierTag, listSupplierTags } from './supplier-tags';

type Db = SupabaseClient<Database>;
const db = (s: Session) => s.serverDb as unknown as Db;
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const SUPPLIER_EMAIL = 'orders@supplier.example.test';

// board-run.ts run order: 1 F3, 2 B15, 3 DW24, 4 SB36, 5 B18, 6 B21; uppers 7 W1530, 8 W3030.
const DW24 = cabId(3);
const B18 = cabId(5);
const B21 = cabId(6);

describe('EZD-919 compare and resolve mismatches', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let a: Member;
  let asA: Session;
  let noFlag: Session;
  let outsider: Session;
  let image = '';
  let bare = '';
  let tagB18 = '';
  let tagB21 = '';
  let tagB24 = '';

  const holdLock = async (who: Member, epoch: number) => {
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${who.appUserId}::uuid, ${epoch}, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;
  };
  const sourceFile = async (kind: string, name: string, email: string | null) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      with n as (select gen_random_uuid() as id)
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at, supplier_name, supplier_contact_email)
      select n.id, ${tA}::uuid, ${pA}::uuid, ${kind}, ${tA} || '/' || ${pA} || '/' || n.id, ${name},
        case when ${kind} = 'image' then 'image/png' else 'application/pdf' end, 100, now(), '2020 Design', ${email}
      from n
      returning id`;
    return row.id;
  };
  const tagAndLink = async (code: string, boxId: string) => {
    const r = await addSupplierTag(db(asA), {
      projectId: pA,
      sourceFileId: image,
      view: 1,
      x: 0.5,
      y: 0.5,
      code,
      lockEpoch: 3,
    });
    if (!r.ok) throw new Error(`add ${code} failed`);
    const l = await linkSupplierTag(db(asA), { projectId: pA, tagId: r.id, boxId, lockEpoch: 3 });
    if (!l.ok) throw new Error(`link ${code} failed`);
    return r.id;
  };
  const openItems = async () =>
    harnessSql()<{ source_ref: string }[]>`
      select source_ref from public.review_item
      where project_id = ${pA}::uuid and source = 'supplier_mismatch' and resolved_at is null
      order by source_ref`;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, [
      'view_projects',
      'add_markup',
      'see_company_costs',
      'edit_model',
      'flag_to_supplier',
    ]);
    asA = await signIn(a.email);
    const v = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, v.membershipId, ['view_projects', 'add_markup', 'see_company_costs', 'edit_model']);
    noFlag = await signIn(v.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, [
      'view_projects',
      'add_markup',
      'edit_model',
      'see_company_costs',
      'flag_to_supplier',
    ]);
    outsider = await signIn(out.email);

    for (const [id, val] of boardModel()) {
      await harnessSql()`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
          updated_by, deleted)
        values (${pA}::uuid, ${id}::uuid, ${tA}::uuid, ${val.type}, ${harnessSql().json(val.data as never)},
          ${val.schemaVersion}, 1, ${a.appUserId}::uuid, false)`;
    }
    image = await sourceFile('image', '2020_persp_02.png', SUPPLIER_EMAIL);
    bare = await sourceFile('image', '2020_persp_03.png', null);
    const report = await sourceFile('order_report', '2020_order_report.pdf', null);
    await harnessSql()`
      insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width, face)
      values (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 8, 'B18', 18, null),
             (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 9, 'B18', 18, '2 doors'),
             (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 10, 'F3', 3, null)`;
    await holdLock(a, 3);
    tagB18 = await tagAndLink('B18', B18);
    tagB21 = await tagAndLink('B18', B21);
    tagB24 = await tagAndLink('B24', DW24);
    clearStubOutbox();
  }, 180000);

  afterAll(async () => {
    try {
      if (pA) await harnessSql()`delete from public.markup where project_id = ${pA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('the compare data: each tag its order line in line order, the supplier email known', async () => {
    const data = await readCompareData(db(asA), pA, image);
    const lineNo = (tag: string) => data.lines.find((l) => l.id === data.tagLines[tag])?.lineNo;
    expect(lineNo(tagB18)).toBe(8);
    expect(lineNo(tagB21)).toBe(9);
    expect(data.tagLines[tagB24]).toBeUndefined();
    expect(data.supplierEmail).toBe(true);
    expect(data.flags).toEqual({});
  });

  it('the recompute opens one review item per open mismatch (B21 and DW24 tags), none for the agreeing B18 tag', async () => {
    expect(await recomputeMismatches(db(asA), pA, image)).toBe(2);
    expect((await openItems()).map((r) => r.source_ref).sort()).toEqual([tagB21, tagB24].sort());
    const [{ open_items_count }] = await harnessSql()<{ open_items_count: number }[]>`
      select open_items_count from public.project where id = ${pA}::uuid`;
    expect(open_items_count).toBe(2);
  });

  it('Update plan to match without the lock changes nothing', async () => {
    const r = await updatePlanToMatch(db(asA), { projectId: pA, tagId: tagB21, lockEpoch: 2, appUserId: a.appUserId });
    expect(r).toEqual({ ok: false, code: 'stale_lock_epoch' });
    const [box] = await harnessSql()<{ code: string }[]>`
      select data -> 'attributes' ->> 'code' as code from public.model_object
      where project_id = ${pA}::uuid and object_id = ${B21}::uuid`;
    expect(box!.code).toBe('B21');
  });

  it('AC-EZD-919-1 Update plan to match swaps B21 for B18 + F3: run 117" fits the 117 1/2" wall, tag linked', async () => {
    const r = await updatePlanToMatch(db(asA), { projectId: pA, tagId: tagB21, lockEpoch: 3, appUserId: a.appUserId });
    expect(r).toEqual({ ok: true, status: 'linked' });
    const plan = await readSupplierPlan(db(asA), pA);
    const run = plan.runs[0]!;
    expect(run.boxes.filter((b) => b.row === 'base').map((b) => b.code)).toEqual([
      'F3',
      'B15',
      'DW24',
      'SB36',
      'B18',
      'B18',
      'F3',
    ]);
    expect(run.boxes.find((b) => b.id === B21)).toMatchObject({ code: 'B18', width: 18, faceLayout: 'doors_2' });
    expect(run.fit).toMatchObject({ fits: true, total: 117, wallLength: 117.5 });
    const [runRow] = await harnessSql()<{ n: number }[]>`
      select jsonb_array_length(data -> 'attributes' -> 'base')::int as n from public.model_object
      where project_id = ${pA}::uuid and object_id = ${CAB_RUN}::uuid`;
    expect(runRow!.n).toBe(7);
    const tags = await listSupplierTags(db(asA), pA, image);
    expect(tags.find((t) => t.id === tagB21)).toMatchObject({ status: 'linked', boxId: B21 });
    expect((await openItems()).map((x) => x.source_ref)).toEqual([tagB24]);
  });

  it('AC-EZD-919-1 a second Update plan to match on the B18 + F3 pair keeps one F3: 7 members, run 117"', async () => {
    const r = await updatePlanToMatch(db(asA), { projectId: pA, tagId: tagB21, lockEpoch: 3, appUserId: a.appUserId });
    expect(r).toEqual({ ok: true, status: 'linked' });
    const run = (await readSupplierPlan(db(asA), pA)).runs[0]!;
    expect(run.boxes.filter((b) => b.row === 'base').map((b) => b.code)).toEqual([
      'F3',
      'B15',
      'DW24',
      'SB36',
      'B18',
      'B18',
      'F3',
    ]);
    expect(run.fit).toMatchObject({ fits: true, total: 117, wallLength: 117.5 });
    const [fillers] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.model_object
      where project_id = ${pA}::uuid and type = 'cabinet_filler' and not deleted`;
    // The board run's own F3 and the one filler the first update added.
    expect(fillers!.n).toBe(2);
  });

  it('Keep plan, flag needs Flag to supplier: nothing is sent or written without it', async () => {
    const plan = await readSupplierPlan(db(noFlag), pA);
    const r = await flagToSupplier(db(noFlag), { projectId: pA, tagId: tagB24, plan }, { env: ENV });
    expect(r).toEqual({ ok: false, code: 'permission_denied' });
    expect(readStubOutbox()).toHaveLength(0);
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.supplier_flag where project_id = ${pA}::uuid`;
    expect(n).toBe(0);
  });

  it('another company cannot flag the tag', async () => {
    const r = await flagToSupplier(db(outsider), { projectId: pA, tagId: tagB24, plan: { runs: [] } }, { env: ENV });
    expect(r.ok).toBe(false);
    expect(readStubOutbox()).toHaveLength(0);
  });

  it('a file with no supplier email cannot be flagged', async () => {
    const r = await addSupplierTag(db(asA), {
      projectId: pA,
      sourceFileId: bare,
      view: 1,
      x: 0.2,
      y: 0.2,
      code: 'B15',
      lockEpoch: 3,
    });
    if (!r.ok) throw new Error('add failed');
    const out = await flagToSupplier(db(asA), { projectId: pA, tagId: r.id, plan: { runs: [] } }, { env: ENV });
    expect(out).toEqual({ ok: false, code: 'no_supplier_email' });
    expect(readStubOutbox()).toHaveLength(0);
  });

  it('AC-EZD-919-2 Keep plan, flag sends one stub email to the supplier plus the sender copy and logs one flag', async () => {
    const plan = await readSupplierPlan(db(asA), pA);
    const r = await flagToSupplier(db(asA), { projectId: pA, tagId: tagB24, plan }, { env: ENV });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.emailSent).toBe(true);
    const mail = readStubOutbox();
    expect(mail.map((m) => m.to).sort()).toEqual([SUPPLIER_EMAIL, a.email].sort());
    const toSupplier = mail.find((m) => m.to === SUPPLIER_EMAIL)!;
    expect(toSupplier.text).toContain(r.link);
    expect(toSupplier.text).toContain('Wall measured 117 1/2"');
    expect(toSupplier.text).toContain('DW24');

    const flags = await harnessSql()<{ markup_id: string; sent_package_id: string; note: string; sent_by: string }[]>`
      select markup_id, sent_package_id, note, sent_by from public.supplier_flag where project_id = ${pA}::uuid`;
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ markup_id: tagB24, sent_by: a.appUserId });
    const [pkg] = await harnessSql()<
      { kind: string; recipients: unknown; email_sent_at: string | null; reminder_sent_at: string | null; note: string }[]
    >`select kind, recipients, email_sent_at, reminder_sent_at, note from public.sent_package
      where id = ${flags[0]!.sent_package_id}::uuid`;
    expect(pkg).toMatchObject({ kind: 'supplier', recipients: [{ name: '2020 Design', email: SUPPLIER_EMAIL }] });
    expect(pkg!.email_sent_at).not.toBeNull();
    expect(pkg!.reminder_sent_at).not.toBeNull();
    expect(pkg!.note).toBe(flags[0]!.note);
    const sent = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.model_version where project_id = ${pA}::uuid and is_sent`;
    expect(sent[0]!.n).toBe(0);
    expect(await openItems()).toEqual([]);

    // Copy link: the same note, read signed out.
    const token = r.link.split('/').pop()!;
    const note = await loadSupplierNote(token, anonDb({ gate: true }) as unknown as Db);
    expect(note).toMatchObject({ note: flags[0]!.note });

    // The kept tag stays resolved: a recompute does not reopen it, and listing it as open is refused.
    expect(await recomputeMismatches(db(asA), pA, image)).toBe(0);
    expect(await syncMismatches(db(asA), pA, image, [tagB24])).toBeNull();
    const data = await readCompareData(db(asA), pA, image);
    expect(Object.keys(data.flags)).toEqual([tagB24]);
  });

  it('a supplier link is not a client page link', async () => {
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.sent_package where project_id = ${pA}::uuid and kind = 'client'`;
    expect(n).toBe(0);
    expect(await loadSupplierNote(randomBytes(32).toString('base64url'), anonDb({ gate: true }) as unknown as Db)).toBe(
      null,
    );
  });

  // EZD-123's cleanup deletes working versions (neither sent nor named); a flag's sent_package points at one and has
  // no delete action, so the cleanup must leave that version alone and still clear the others
  // (20261206010000_version_cleanup_skips_flagged.sql). Defaults: age 30 days, grace 7 (S15d).
  it('the daily version cleanup keeps the version a flag points at and still deletes the other old checkpoints', async () => {
    // A saved version cannot be backdated (model_version_immutable), so the flag's package is pointed at an old
    // checkpoint: the state of a flag sent more than age + grace days ago.
    const old = async (shownAt: string | null) => {
      const [r] = await harnessSql()<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version, created_at,
          cleanup_shown_at)
        values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1, '2020-01-02T00:00:00Z',
          ${shownAt}::timestamptz)
        returning id`;
      return r!.id;
    };
    const flagged = await old('2020-02-01T08:00:00Z');
    await harnessSql()`
      update public.sent_package set model_version_id = ${flagged}::uuid
      where project_id = ${pA}::uuid and kind = 'supplier'`;
    const shown = await old('2020-02-01T08:00:00Z');
    const fresh = await old(null);

    const out = await runVersionCleanupWith(createJobsDbClient(), tA, new Date().toISOString(), false);
    expect(out).toEqual({ deleted: [shown], due: [fresh] });
    const left = await harnessSql()<{ id: string }[]>`
      select id from public.model_version where id in (${flagged}::uuid, ${shown}::uuid, ${fresh}::uuid)`;
    expect(left.map((r) => r.id).sort()).toEqual([flagged, fresh].sort());
    const [still] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.sent_package where model_version_id = ${flagged}::uuid`;
    expect(still!.n).toBe(1);
  });

  // The EZD-006 two-company check on the flag table itself (CLAUDE.md rule 4).
  describeTenantIsolation('supplier_flag', {
    makeRow: async (t, ctx) => {
      const project = ctx.projectIds[0]!;
      const markup = randomUUID();
      const m = await adminDb()
        .from('markup')
        .insert({
          id: markup,
          tenant_id: t,
          project_id: project,
          target: 'reference',
          target_id: randomUUID(),
          kind: 'text',
          geometry: { x: 0, y: 0 },
          text: 'note',
        });
      if (m.error) throw m.error;
      const version = randomUUID();
      const v = await adminDb()
        .from('model_version')
        .insert({ id: version, tenant_id: t, project_id: project, model_json: { objects: [] }, schema_version: 1 });
      if (v.error) throw v.error;
      const pkg = randomUUID();
      const s = await adminDb()
        .from('sent_package')
        .insert({
          id: pkg,
          tenant_id: t,
          project_id: project,
          model_version_id: version,
          kind: 'supplier',
          recipients: [{ name: 'Supplier', email: SUPPLIER_EMAIL }],
          note: 'Plan: B21',
          token_hash: randomBytes(32).toString('hex'),
          expires_at: new Date(Date.now() + 86400000).toISOString(),
        });
      if (s.error) throw s.error;
      return { tenant_id: t, project_id: project, markup_id: markup, sent_package_id: pkg, note: 'Plan: B21' };
    },
  });
});
