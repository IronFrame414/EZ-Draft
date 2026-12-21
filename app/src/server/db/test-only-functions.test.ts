// EZD-323 T1, T4-T8 (vault/plans/EZD-323.md sections 3 and 4; AC-EZD-323-1..3): the test-only database
// function rules. Local stack. T1 signs a member in and calls the function as a signed-in user would; T4-T7
// read the catalog and run the audit inside rolled-back transactions; T8 reads the source tree.
// The file inserts no job itself, but a refused call must create none, so it holds the shared job-queue lock.
// Expected values: the plan's Tests table (M1, D1, D6, D8, D9) and queue.db.test.ts 356-360 (42501).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { auditRls, type RlsProblem } from '../../../test-harness/rls/audit';
import { adminSql, withRollback, type Sql } from '../../../test-harness/rls/db';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';
import { isTestOnlyName, TEST_ONLY_FUNCTIONS } from '../../../test-harness/rls/test-only-functions';

const appSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const repoRoot = path.resolve(appSrc, '..', '..');
const FN = 'public.send_test_notification(uuid, text, uuid, jsonb)';
const FOUR = [
  'anon_executes_test_only_function',
  'authenticated_executes_test_only_function',
  'test_only_function_unlisted',
  'test_only_function_stale',
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}
const isTestFile = (file: string) =>
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) ||
  file.split(path.sep).some((part) => part === 'test-harness' || part === 'test-utils');
const rel = (file: string) => path.relative(repoRoot, file).split(path.sep).join('/');

const codes = (problems: RlsProblem[], fn: string) =>
  problems
    .filter((p) => p.table === fn)
    .map((p) => p.code)
    .sort();

describe('EZD-323 test-only database functions', () => {
  let release: () => Promise<void>;
  let sql: Sql;
  const tenants: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    sql = adminSql();
  }, 180000);

  afterAll(async () => {
    try {
      for (const t of tenants)
        await harnessSql()`delete from public.job where tenant_id = ${t}::uuid`;
      await sql.end({ timeout: 5 });
      await cleanup();
      await closeHarness();
    } finally {
      await release();
    }
  }, 180000);

  it('EZD-323 T1 a signed-in user is refused the test sender and nothing is created', async () => {
    const tenant = await createTenant();
    tenants.push(tenant);
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    const s = await signIn(m.email);
    const args = {
      p_membership_id: m.membershipId,
      p_kind: 'render_finished',
      p_project_id: null,
      p_payload: {},
    };
    const a = await s.serverDb.rpc('send_test_notification', args);
    expect(a.error?.code).toBe('42501');
    const b = await s.browserDb.rpc('send_test_notification', args);
    expect(b.error?.code).toBe('42501');
    const c = await s.serverDb.rpc('send_test_notification', {
      p_kind: 'render_finished',
      p_project_id: null,
      p_payload: {},
    });
    expect(c.error).not.toBeNull();

    const counts = await harnessSql()<{ n: number; j: number }[]>`
      select (select count(*)::int from public.notification where user_id = ${m.appUserId}::uuid) as n,
        (select count(*)::int from public.job where tenant_id = ${tenant}::uuid) as j`;
    expect(counts[0].n).toBe(0);
    expect(counts[0].j).toBe(0);
  }, 120000);

  it('EZD-323 T4 the named test-only function is the one listed, closed to signed-in users @smoke', async () => {
    const rows = await sql<
      {
        fn: string;
        proname: string;
        anon: boolean;
        authenticated: boolean;
        service_role: boolean;
      }[]
    >`
      select format('%I.%I(%s)', n.nspname, p.proname, oidvectortypes(p.proargtypes)) as fn,
        p.proname::text as proname,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
        has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
      order by 1`;
    const named = rows.filter((r) => isTestOnlyName(r.proname));
    expect(TEST_ONLY_FUNCTIONS.map((e) => e.fn)).toEqual([FN]);
    expect(named.map((r) => r.fn)).toEqual([FN]);
    expect(named[0].anon).toBe(false);
    expect(named[0].authenticated).toBe(false);
    expect(named[0].service_role).toBe(true);
    const problems = await auditRls(sql, { repoRoot });
    expect(problems.filter((p) => FOUR.includes(p.code))).toEqual([]);
  });

  it('EZD-323 T5 the name marker is a whole word test or dev', () => {
    for (const n of [
      'send_test_notification',
      'test',
      'test_reset',
      'dev_make_conflict',
      'make_conflict_dev',
      'Send_TEST_x',
      'send-test-x',
      'a dev b',
    ])
      expect(isTestOnlyName(n), n).toBe(true);
    for (const n of [
      'latest',
      'contest_x',
      'device_list',
      'list_notifications',
      'testing_run',
      'dev2_x',
      'attest',
    ])
      expect(isTestOnlyName(n), n).toBe(false);
  });

  it('EZD-323 T6 the audit flags open test-only functions', async () => {
    const make = (tx: Sql, name: string) =>
      tx.unsafe(`create function ${name}() returns integer language sql as 'select 1'`);
    const THREE = [
      'anon_executes_test_only_function',
      'authenticated_executes_test_only_function',
      'test_only_function_unlisted',
    ];
    await withRollback(sql, async (tx) => {
      await make(tx as unknown as Sql, 'public.ezd323_test_probe');
      // EZD-1932: a new public function is closed by default, so the probe is opened by hand.
      await tx.unsafe('grant execute on function public.ezd323_test_probe() to anon, authenticated');
      expect(codes(await auditRls(tx, { repoRoot }), 'public.ezd323_test_probe()')).toEqual(THREE);
      await tx.unsafe(
        'revoke all on function public.ezd323_test_probe() from public, anon, authenticated',
      );
      expect(codes(await auditRls(tx, { repoRoot }), 'public.ezd323_test_probe()')).toEqual([
        'test_only_function_unlisted',
      ]);
    });
    await withRollback(sql, async (tx) => {
      await make(tx as unknown as Sql, 'private.ezd323_dev_probe');
      expect(codes(await auditRls(tx, { repoRoot }), 'private.ezd323_dev_probe()')).toEqual([
        'anon_executes_private_function',
        'anon_executes_test_only_function',
        'authenticated_executes_private_function',
        'authenticated_executes_test_only_function',
        'public_executes_private_function',
        'service_role_executes_private_function',
        'test_only_function_unlisted',
      ]);
    });
    await withRollback(sql, async (tx) => {
      await make(tx as unknown as Sql, 'public."EZD323_Test_Probe"');
      await tx.unsafe('grant execute on function public."EZD323_Test_Probe"() to anon, authenticated');
      expect(codes(await auditRls(tx, { repoRoot }), 'public."EZD323_Test_Probe"()')).toEqual(
        THREE,
      );
    });
  });

  it('EZD-323 T7 the audit flags an opened or a stale entry', async () => {
    await withRollback(sql, async (tx) => {
      await tx.unsafe(`grant execute on function ${FN} to authenticated`);
      expect(codes(await auditRls(tx, { repoRoot }), FN)).toEqual([
        'authenticated_executes_test_only_function',
      ]);
    });
    await withRollback(sql, async (tx) => {
      await tx.unsafe(`drop function ${FN}`);
      expect(codes(await auditRls(tx, { repoRoot }), FN)).toEqual(['test_only_function_stale']);
    });
  });

  it('EZD-323 T8 only the job runner files and the dev route use the secret-key client (EZD-370)', () => {
    const users = walk(appSrc)
      .filter((f) => /\.tsx?$/.test(f) && !isTestFile(f))
      .filter((f) => readFileSync(f, 'utf8').includes('createJobsDbClient'))
      .map(rel)
      .sort();
    expect(users).toEqual([
      // EZD-1711: the Stripe webhook runs billing_apply_subscription, granted to service_role only (it has no member session).
      'app/src/app/api/billing/stripe-webhook/route.ts',
      'app/src/app/api/dev/notifications/route.ts',
      // EZD-906: the convert route writes a selection too large for the job payload to the jobs bucket (no member policy; Settled "How a conversion starts"), after the member's own client has read the reference_drawing row.
      'app/src/app/api/projects/[id]/references/[refId]/convert/route.ts',
      // EZD-901b: the reference files route reads the manifest and signs the layer files in the jobs bucket (no member policy; docs/architecture.md Architect references), after the member's own client has read the reference_drawing row.
      'app/src/app/api/projects/[id]/references/[refId]/files/route.ts',
      // EZD-370: the sweep's AI key rewrap (ai-key-rewrap.ts line 26, called from api/jobs/sweep/route.ts line 35) reads every tenant's user_ai_key rows, granted to service_role only (EZD-5601; Q-0638).
      'app/src/server/jobs/ai-key-rewrap.ts',
      // EZD-1603: the Add product reads write catalog_read rows and the found image to the media bucket inside the job (no member write policy; S09 Product page URL).
      'app/src/server/jobs/ai-purposes/catalog-read.ts',
      // EZD-606: the panel label and directory reads read the panel_photo from the sources bucket inside the job (S06 Existing panel).
      'app/src/server/jobs/ai-purposes/panel-read.ts',
      // EZD-711: the property appraiser screenshot read stores and reads its image in the jobs bucket (no member policy; S01 "Paste screenshot").
      'app/src/server/jobs/ai-purposes/property-appraiser-screenshot.ts',
      // EZD-918: Read codes reads the supplier rendering from the sources bucket inside the job (S12 Tool: Read codes).
      'app/src/server/jobs/ai-purposes/read-codes.ts',
      // EZD-3150: the sketch read reads the plan image from the sources bucket inside the job, as the panel reads do.
      'app/src/server/jobs/ai-purposes/sketch-read.ts',
      // EZD-920: Suggested finishes reads the rendering from the sources bucket, as Read codes does.
      'app/src/server/jobs/ai-purposes/suggest-finishes.ts',
      // EZD-1712: the seat sync job reads a company's office user count and writes its billed seats (billing_seat_sync_read, billing_set_office_seats, service_role only; billing_account has no member policy).
      'app/src/server/jobs/billing-seat-sync.ts',
      'app/src/server/jobs/db.ts',
      'app/src/server/jobs/default-hooks.ts',
      // EZD-123: the daily version cleanup job runs run_version_cleanup, granted to service_role only (Q-0700 decisions 03).
      'app/src/server/jobs/handlers/cleanup.ts',
      // EZD-2032: the client sheet images job reads the sent package and its frozen version and writes the sheet images to the exports bucket (sent_package has no member policy; no member write policy on exports).
      'app/src/server/jobs/handlers/client-sheet-images.ts',
      // EZD-1408: the field task draft job reads the project's rooms and the company's templates and writes draft field_task rows (no member write policy on field_task; S22).
      'app/src/server/jobs/handlers/field-task-draft.ts',
      // EZD-302: the import job reads the project's source files and writes import_session rows (service_role writes only).
      'app/src/server/jobs/handlers/import.ts',
      'app/src/server/jobs/handlers/notification-email.ts',
      // EZD-715: the PDF export reads the project's model and submittal profile and writes the set PDFs to the exports bucket (no member write policy; 08 Exports).
      'app/src/server/jobs/handlers/pdf-export.ts',
      // EZD-124: the project purge lists a deleted project's files (list_project_purge_files, service_role only) and removes them, sent files included (Q-0700 decisions 03).
      'app/src/server/jobs/handlers/project-purge.ts',
      // EZD-901a: the reference conversion reads the project's DXF from the sources bucket, writes its layer buffers to the jobs bucket and writes reference_drawing rows (no member write policy; S11).
      'app/src/server/jobs/handlers/reference-convert.ts',
      // EZD-909a: the reference diff job re-reads two versions' DXF files from the sources bucket, reads the reference's markups and the project's model objects and writes reference_diff rows (no member write policy; S11).
      'app/src/server/jobs/handlers/reference-diff.ts',
      // EZD-1115: the Model changed check job runs run_render_check, granted to service_role only (20261209010000_render_model_change.sql).
      'app/src/server/jobs/handlers/render-check.ts',
      // EZD-1101: the render job reads and writes the render row and writes the render files to the renders bucket (no member write policy on render or renders; 20261206220000_render.sql).
      'app/src/server/jobs/handlers/render.ts',
      // EZD-1106: the site photo display job reads the browser's JPEG and writes the display copy to the media bucket and removes the upload (no member update or delete policy on media; 20261207160000_site_photo_display.sql).
      'app/src/server/jobs/handlers/site-photo-display.ts',
      // EZD-1611c: the takeoff snapshot job reads the sent version, the company and project Defaults and writes the takeoff row through save_takeoff_snapshot (service_role only; no member write policy on takeoff).
      'app/src/server/jobs/handlers/takeoff-snapshot.ts',
      // EZD-1502: the Spanish drafting job stores each draft through save_translation_draft.
      'app/src/server/jobs/handlers/translation-draft.ts',
      'app/src/server/jobs/queue.ts',
      'app/src/server/jobs/runner.ts',
      // EZD-2020: the sweep's tunnel alert digest (called from api/jobs/sweep/route.ts) runs claim_tunnel_alert_digest and release_tunnel_alert_digest, granted to service_role only (audit 2026-11-27 X3).
      'app/src/server/jobs/tunnel-alert-digest.ts',
      // EZD-125: the sweep's edit lock pass (called from api/jobs/sweep/route.ts) runs sweep_edit_locks, granted to service_role only (Q-0697 decisions 03).
      'app/src/server/lock/sweep.ts',
      // EZD-1115: the sweep's Model changed pass (called from api/jobs/sweep/route.ts) runs sweep_render_checks, granted to service_role only (07 model.saved).
      'app/src/server/renders/check-sweep.ts',
      // EZD-1105: Render on this device's completion reads the uploaded full.png, writes the copies and moves the render to Needs review (no member write on render), after public.device_render_uploaded checked the member's own running device render.
      'app/src/server/renders/device.ts',
      // EZD-1714: the render_extra_usage job reads an extra render's dollars and the company's Stripe customer through render_extra_usage_read, granted to service_role only (render_credit and billing_account have no member read).
      'app/src/server/renders/extra-usage.ts',
      // EZD-1104a: the local render worker's claim signs the claimed render's guide, mask and one result upload, and its complete reads that upload, writes the copies and finishes the job (no member or anon policy on renders; job_complete is service_role only), after render_worker_claim / render_worker_complete checked the worker's key and claim as anon (docs/architecture.md exception).
      'app/src/server/renders/worker.ts',
      // EZD-1211: the client's Approve writes (or, on a refused approve step, removes) the one signature file exports/<tenant>/<project>/approvals/<selection_set id>.png (no member or anon policy on it), only after approve_selection_set passed its check-only call as anon (docs/architecture.md exception).
      'app/src/server/sends/approve.ts',
      // EZD-1212: the client's Download selections PDF signs (900 s) the one file exports/<tenant>/<project>/selections/<send>.pdf (no anon policy on exports), only after client_selections_pdf answered that send as approved behind a live link as anon (docs/architecture.md exception).
      'app/src/server/sends/selections-pdf-file.ts',
      // EZD-1201: the sweep's share link reminder pass (called from api/jobs/sweep/route.ts) runs sweep_share_link_reminders, granted to service_role only (07 share_link.expiring).
      'app/src/server/share-links/sweep.ts',
      // EZD-123: the sweep's daily cleanup enqueue (called from api/jobs/sweep/route.ts) runs enqueue_version_cleanup, granted to service_role only (Q-0700 decisions 03).
      'app/src/server/versions/cleanup-sweep.ts',
    ]);
  });
});
