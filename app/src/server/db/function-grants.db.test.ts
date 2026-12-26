// EZD-1932 (audit 2026-11-23 S3; AC-EZD-1932-1, AC-EZD-1932-2): functions in public fail closed.
// F1: a function postgres creates in public after 20261123200000 is not executable by anon or authenticated
// until granted by name. F2: the security definer functions in public that anon can execute are exactly the
// signed-out set the ticket names. Expected values: the acceptance criteria. Local database (EZD-006 harness).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminSql, withRollback, type Sql } from '../../../test-harness/rls/db';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

// AC-EZD-1932-2: the intended signed-out set, sorted.
const SIGNED_OUT_DEFINERS = [
  // EZD-1204: the client's comment or reply through the link (S18 Comment; 03b rule 11 limit inside).
  'add_client_comment',
  // EZD-1211: the client's Approve (S18 Approve; the email is checked again inside).
  'approve_selection_set',
  // EZD-3135a: the client's approval of one frozen surface of a send.
  'approve_surface',
  // EZD-1208: the client's selection choice (S18 Selections rows; S18b Choose).
  'choose_selection',
  // EZD-1204: the client pins and their replies a live client link shows (S18 Comment list item).
  'client_comments',
  // EZD-2101: the client link routes' per-address count (apart from the error tunnel's).
  'client_link_take',
  // EZD-1206: the signed-out client page's option groups, and the storage policy check for their snapshots.
  'client_option_groups',
  'client_option_snapshot_readable',
  // EZD-1202: the signed-out client page's fields (S18; Q-0700).
  'client_page',
  // EZD-1203: the storage policy check for a live client link's gallery renders and before photos.
  'client_render_object_readable',
  // EZD-1203: the signed-out client page's render gallery (S18 Render gallery).
  'client_renders',
  // EZD-1212: the approved send's Selections PDF file behind a live client link (S18 States "Approved").
  'client_selections_pdf',
  // EZD-2032: the storage policy check for a live client link's sheet images.
  'client_sheet_object_readable',
  // EZD-2032: the signed-out client page's Plans tab (S18; Q-0911).
  'client_sheets',
  // EZD-3135b: the storage policy check for a live client link's frozen surface images, and the page's surfaces.
  'client_surface_image_readable',
  'client_surfaces',
  'error_tunnel_take',
  'health',
  'record_error_alert',
  'release_error_alert_email',
  // EZD-1213: the storage policy check for a live render-only link's labelled image (S08b Copy link).
  'render_link_object_readable',
  // EZD-1104a: the local render worker's four steps (the worker's own key or one-time token checked inside).
  'render_worker_claim',
  'render_worker_complete',
  'render_worker_exchange',
  // EZD-3143: the worker reports a failed bundle claim (its key and claim checked inside).
  'render_worker_fail',
  'render_worker_heartbeat',
  // EZD-1213: the signed-out answer of a render-only link (S08b Send image, Copy link).
  'resolve_render_link',
  'resolve_sent_package',
  'resolve_share_link',
  'sign_in_throttle_settle',
  'sign_in_throttle_take',
  // EZD-919: the signed-out supplier note page behind a flag's Copy link (S12 Keep plan, flag to supplier).
  'supplier_note',
  // EZD-1210: the client's email check before signing (S18 Signature card; R24 #32).
  'verify_client_email',
];

describe('EZD-1932 public functions fail closed', () => {
  let sql: Sql;

  beforeAll(() => {
    sql = adminSql();
  });

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  it('EZD-1932 F1 a new public function is not executable by anon or authenticated until granted', async () => {
    const name = `ezd1932_probe_${Date.now().toString(36)}`;
    const fn = `public.${name}()`;
    const result = await withRollback(sql, async (tx) => {
      await tx.unsafe('set local role postgres');
      await tx.unsafe(`create function ${fn} returns int language sql as 'select 1'`);
      const can = async (role: string) => {
        const rows = await tx`select has_function_privilege(${role}, ${fn}, 'execute') as ok`;
        return rows[0].ok as boolean;
      };
      const before = { anon: await can('anon'), authenticated: await can('authenticated') };

      // Calling it as each role is refused (42501 insufficient_privilege).
      const refused: Record<string, string | undefined> = {};
      for (const role of ['anon', 'authenticated']) {
        await tx.unsafe('savepoint call_probe');
        try {
          await tx.unsafe(`set local role ${role}`);
          await tx.unsafe(`select ${fn}`);
          refused[role] = 'ran';
        } catch (e) {
          refused[role] = (e as { code?: string }).code;
        }
        await tx.unsafe('rollback to savepoint call_probe');
        await tx.unsafe('set local role postgres');
      }

      await tx.unsafe(`grant execute on function ${fn} to anon, authenticated`);
      const after = { anon: await can('anon'), authenticated: await can('authenticated') };
      await tx.unsafe('set local role authenticated');
      const ran = await tx.unsafe(`select ${fn} as v`);
      return { before, refused, after, value: ran[0].v as number };
    });

    expect(result.before).toEqual({ anon: false, authenticated: false });
    expect(result.refused).toEqual({ anon: '42501', authenticated: '42501' });
    expect(result.after).toEqual({ anon: true, authenticated: true });
    expect(result.value).toBe(1);
  });

  it('EZD-1932 F1 the default privileges of postgres grant execute on functions to neither anon, authenticated nor PUBLIC', async () => {
    const rows = await sql<{ schema: string | null; grantee: string }[]>`
      select n.nspname::text as schema, coalesce(r.rolname::text, 'PUBLIC') as grantee
      from pg_default_acl d
      join pg_roles o on o.oid = d.defaclrole
      left join pg_namespace n on n.oid = d.defaclnamespace
      cross join lateral aclexplode(d.defaclacl) x
      left join pg_roles r on r.oid = x.grantee
      where o.rolname = 'postgres' and d.defaclobjtype = 'f' and x.privilege_type = 'EXECUTE'
        and (n.nspname = 'public' or d.defaclnamespace = 0)`;
    const grantees = rows.map((r) => r.grantee);
    expect(grantees).not.toContain('anon');
    expect(grantees).not.toContain('authenticated');
    expect(grantees).not.toContain('PUBLIC');
    // The global entry exists, so PUBLIC's built-in execute is revoked rather than never stated.
    const global = await sql<{ n: number }[]>`
      select count(*)::int as n from pg_default_acl d join pg_roles o on o.oid = d.defaclrole
      where o.rolname = 'postgres' and d.defaclobjtype = 'f' and d.defaclnamespace = 0`;
    expect(global[0].n).toBe(1);
  });

  it('EZD-1932 F2 the security definer functions in public that anon can execute are exactly the signed-out set', async () => {
    const rows = await sql<{ name: string }[]>`
      select distinct p.proname::text as name
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')`;
    expect(rows.map((r) => r.name).sort()).toEqual(SIGNED_OUT_DEFINERS);
  });
});
