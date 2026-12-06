// EZD-918 on the local stack (S12 Controls Tool: Read codes; Decisions 3 "they show as dashed suggested tags and each
// needs Confirm"; S12 Permissions "Tag, link, Read codes: Add markup, plus edit lock"; AC-EZD-918-1 "No suggested tag
// becomes a tag without Confirm"; CLAUDE.md rules 4 and 5; vault/build/assumptions/EZD-918.md Settled "Numbers for
// tests": "A recorded stub returns 3 suggestions for the fixture PNG. After the job: 0 markup rows and 3 dashed tags.
// Confirm one: 1 row with its code and order line. Skip one, then reload: 1 row and 1 suggestion left").
// The stub's suggestions (recordings/read-codes.ts): SB36 line 7 at (0.44, 0.52), B21 line 4, W3030 line 11.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  adminDb,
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
import { clearStubRecordings } from '../ai/test-harness/stub';
import { createJobsDbClient } from '../jobs/db';
import { createJobQueue } from '../jobs/queue';
import { runJobs } from '../jobs/runner';
import { setReadCodesImageReader } from '../jobs/ai-purposes/read-codes';
import {
  confirmSuggestion,
  readCodesState,
  readSuggestion,
  skipSuggestion,
  startReadCodes,
} from './supplier-tags';

type Db = Parameters<typeof startReadCodes>[0];
const db = (s: Session) => s.serverDb as unknown as Db;

describe('EZD-918 Read codes', () => {
  let release: () => Promise<void>;
  let queue: ReturnType<typeof createJobQueue>;
  let tA = '';
  let pA = '';
  let a: Member;
  let asA: Session;
  let noMarkup: Session;
  let outsider: Session;
  let image = '';
  let jobId = '';

  const sourceFile = async (kind: string, name: string) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      with n as (select gen_random_uuid() as id)
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at, supplier_name)
      select n.id, ${tA}::uuid, ${pA}::uuid, ${kind}, ${tA} || '/' || ${pA} || '/' || n.id, ${name},
        case when ${kind} = 'image' then 'image/png' else 'application/pdf' end, 100, now(), '2020 Design'
      from n
      returning id`;
    return row!.id;
  };
  const tagRows = async () =>
    harnessSql()<{ id: string; code: string; geometry: unknown; tag_status: string; line_no: number | null }[]>`
      select m.id, m.code, m.geometry, m.tag_status, ol.line_no from public.markup m
      left join public.order_line ol on ol.id = m.order_line_id
      where m.project_id = ${pA}::uuid and m.kind = 'cabinet_tag' order by m.created_at, m.id`;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    queue = createJobQueue(createJobsDbClient());
    clearStubRecordings();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'add_markup', 'see_company_costs']);
    asA = await signIn(a.email);
    const v = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, v.membershipId, ['view_projects', 'see_company_costs']);
    noMarkup = await signIn(v.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'add_markup', 'edit_model', 'see_company_costs']);
    outsider = await signIn(out.email);

    image = await sourceFile('image', '2020_persp_02.png');
    const report = await sourceFile('order_report', '2020_order_report.pdf');
    await harnessSql()`
      insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width)
      values (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 4, 'B21', 21),
             (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 7, 'SB36', 36),
             (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 11, 'W3030', 30)`;
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${a.appUserId}::uuid, 3, now())`;
    const png = await sharp({ create: { width: 2400, height: 2400, channels: 3, background: '#e8e2d6' } })
      .png()
      .toBuffer();
    setReadCodesImageReader(async () => new Uint8Array(png));
  }, 180000);

  afterAll(async () => {
    try {
      setReadCodesImageReader(null);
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

  it('before any read the file has no Read codes state', async () => {
    expect(await readCodesState(db(asA), pA, image)).toEqual({ status: 'none' });
  });

  it('a running read shows as running; after the job: 0 markup rows and 3 suggestions (AC-EZD-918-1)', async () => {
    const started = await startReadCodes(db(asA), pA, image, { kick: () => {} });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    jobId = started.jobId;
    expect(await readCodesState(db(asA), pA, image)).toEqual({ status: 'running', jobId });
    await runJobs({ queue, onlyTenantId: tA });
    const state = await readCodesState(db(asA), pA, image);
    expect(state).toEqual({
      status: 'done',
      jobId,
      found: 3,
      suggestions: [
        { index: 0, x: 0.44, y: 0.52, code: 'SB36', orderLineNo: 7 },
        { index: 1, x: 0.8, y: 0.55, code: 'B21', orderLineNo: 4 },
        { index: 2, x: 0.3, y: 0.24, code: 'W3030', orderLineNo: 11 },
      ],
    });
    expect(await tagRows()).toEqual([]);
  });

  it('only a supplier image of the project can be read', async () => {
    const report = await sourceFile('order_report', 'other.pdf');
    expect(await startReadCodes(db(asA), pA, report, { kick: () => {} })).toEqual({ ok: false, code: 'not_found' });
  });

  it('without the lock, or with a code that is not the suggestion\'s, nothing is written', async () => {
    expect(
      await confirmSuggestion(db(asA), { projectId: pA, jobId, index: 0, code: 'SB36', lockEpoch: 2 }),
    ).toEqual({ ok: false, code: 'stale_lock_epoch' });
    expect(await skipSuggestion(db(asA), { projectId: pA, jobId, index: 1, lockEpoch: null })).toEqual({
      ok: false,
      code: 'stale_lock_epoch',
    });
    expect(
      await confirmSuggestion(db(asA), { projectId: pA, jobId, index: 0, code: 'B21', lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    expect(await tagRows()).toEqual([]);
    expect((await readCodesState(db(asA), pA, image)).status === 'done').toBe(true);
  });

  it('without Add markup, nothing is confirmed or skipped', async () => {
    expect(
      await confirmSuggestion(db(noMarkup), { projectId: pA, jobId, index: 0, code: 'SB36', lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(await skipSuggestion(db(noMarkup), { projectId: pA, jobId, index: 1, lockEpoch: 3 })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await tagRows()).toEqual([]);
  });

  it('Confirm one: 1 row with its code and order line', async () => {
    expect(await readSuggestion(db(asA), pA, jobId, 0)).toEqual({
      index: 0,
      x: 0.44,
      y: 0.52,
      code: 'SB36',
      orderLineNo: 7,
    });
    const r = await confirmSuggestion(db(asA), { projectId: pA, jobId, index: 0, code: 'SB36', lockEpoch: 3 });
    expect(r).toMatchObject({ ok: true, status: 'not_in_plan' });
    const rows = await tagRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: 'SB36', geometry: { x: 0.44, y: 0.52 }, line_no: 7 });
    // A suggestion is confirmed once.
    expect(
      await confirmSuggestion(db(asA), { projectId: pA, jobId, index: 0, code: 'SB36', lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'handled' });
    expect(await tagRows()).toHaveLength(1);
  });

  it('Skip one, then reload: 1 row and 1 suggestion left', async () => {
    expect(await skipSuggestion(db(asA), { projectId: pA, jobId, index: 1, lockEpoch: 3 })).toEqual({ ok: true });
    expect(await tagRows()).toHaveLength(1);
    const state = await readCodesState(db(asA), pA, image);
    expect(state).toEqual({
      status: 'done',
      jobId,
      found: 3,
      suggestions: [{ index: 2, x: 0.3, y: 0.24, code: 'W3030', orderLineNo: 11 }],
    });
    // A skipped suggestion cannot be confirmed afterwards.
    expect(
      await confirmSuggestion(db(asA), { projectId: pA, jobId, index: 1, code: 'B21', lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'handled' });
    expect(await tagRows()).toHaveLength(1);
  });

  it('a suggestion that is not there is not found', async () => {
    expect(await skipSuggestion(db(asA), { projectId: pA, jobId, index: 3, lockEpoch: 3 })).toEqual({
      ok: false,
      code: 'not_found',
    });
  });

  it('members cannot write outcomes directly', async () => {
    const direct = await db(asA)
      .from('supplier_suggestion_outcome')
      .insert({ tenant_id: tA, project_id: pA, job_id: jobId, suggestion_index: 2, outcome: 'skipped' })
      .select('id');
    expect(direct.error).not.toBeNull();
    const state = await readCodesState(db(asA), pA, image);
    expect(state.status === 'done' && state.suggestions.length).toBe(1);
  });

  it('another company can neither read nor confirm nor skip the suggestions (CLAUDE.md rule 4)', async () => {
    const seen = await db(outsider).from('supplier_suggestion_outcome').select('id').eq('project_id', pA);
    expect(seen.error).toBeNull();
    expect(seen.data).toEqual([]);
    expect(await readCodesState(db(outsider), pA, image)).toEqual({ status: 'none' });
    expect(await readSuggestion(db(outsider), pA, jobId, 2)).toBeNull();
    expect(
      await confirmSuggestion(db(outsider), { projectId: pA, jobId, index: 2, code: 'W3030', lockEpoch: 0 }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(await skipSuggestion(db(outsider), { projectId: pA, jobId, index: 2, lockEpoch: 0 })).toEqual({
      ok: false,
      code: 'not_found',
    });
    const changed = await db(outsider)
      .from('supplier_suggestion_outcome')
      .update({ outcome: 'confirmed' })
      .eq('job_id', jobId)
      .select('id');
    expect(changed.data ?? []).toEqual([]);
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.supplier_suggestion_outcome where job_id = ${jobId}::uuid`;
    expect(n).toBe(2);
    expect(await tagRows()).toHaveLength(1);
  });

  // The EZD-006 two-company check on the outcome table itself (CLAUDE.md rule 4).
  describeTenantIsolation('supplier_suggestion_outcome', {
    makeRow: async (t, ctx) => {
      const project = ctx.projectIds[0]!;
      const id = randomUUID();
      const { error } = await adminDb()
        .from('job')
        .insert({
          id,
          tenant_id: t,
          project_id: project,
          kind: 'ai_read',
          payload: { purpose: 'supplier.read_codes', input: {} },
          status: 'done',
          max_attempts: 3,
          result: { purpose: 'supplier.read_codes', output: { suggestions: [] } },
        });
      if (error) throw error;
      return { tenant_id: t, project_id: project, job_id: id, suggestion_index: 0, outcome: 'skipped' };
    },
  });
});
