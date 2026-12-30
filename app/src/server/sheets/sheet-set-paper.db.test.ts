// EZD-3088a (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper": "Paper sizes: 11x17 by default";
// audit decision 4 "Lift the forced 24x36 on permit sets"; spec Q1 "Three sizes: 8 1/2 x 11 (letter), 11x17
// (default), 24x36"; AC-EZD-3088a-1, AC-EZD-3088a-2). Local database, real sign-in: a letter set of either kind saves
// and is read back at letter; a stored 24x36 permit set keeps 24x36; a permit set first stored by the issue (none
// stored before) is 11x17 (migration 20261230120000_permit_set_default_11x17.sql), and the issue never changes the
// size of a stored set. No new table or policy: the sets live in model_object under its RLS, and another company's
// member can neither read nor change a letter set.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { acknowledgeDimensions } from '../../lib/sheets/issue-checklist';
import { defaultSheetSetData } from '../../lib/sheets/sheet-set';
import type { Database } from '../db/database.types';
import { issuePermitSet } from './issue-revision';
import { loadProjectSheetSets } from './sheets';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const PERMS = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;

const setData = (kind: 'permit' | 'client', size: string) => ({ ...defaultSheetSetData(kind), size });

describe('EZD-3088a letter, 11x17 and 24x36 sets (database)', () => {
  let a: Session;
  let other: Session;
  let releaseQueue: (() => Promise<void>) | undefined;

  const created = async (name: string) => {
    const r = await a.serverDb.rpc('create_project', {
      p_name: name,
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (r.error) throw new Error(r.error.message);
    return (r.data as { project_id: string }[])[0].project_id;
  };
  const save = async (s: Session, project: string, id: string, data: unknown, baseSeq = 0) => {
    const lock = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-3088a' });
    if (lock.error) return { error: lock.error, data: null };
    return s.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        { id, base_seq: baseSeq, deleted: false, type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data },
      ],
    });
  };
  const sizes = async (s: Session, project: string) =>
    (await loadProjectSheetSets(s.serverDb, project))?.map((x) => [x.kind, x.size]) ?? null;
  const storedSize = async (project: string, id: string) => {
    const [r] = await harnessSql()<{ size: string }[]>`
      select data ->> 'size' as size from public.model_object
      where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    return r?.size;
  };
  const issue = (project: string, id: string) =>
    issuePermitSet(db(a), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      // As the route sends it: the default data with the dimensions the issue acknowledges (the function takes 1 to
      // 5000; the route sends no set when there are none, and then stores none).
      sheetSet: { id, data: acknowledgeDimensions(defaultSheetSetData('permit'), [randomUUID()]) },
    });

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [...PERMS]);
    a = await signIn(m.email);
    const tenantB = await createTenant();
    const o = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, o.membershipId, [...PERMS]);
    other = await signIn(o.email);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('AC-EZD-3088a-2: a new project reads both sets at 11x17', async () => {
    const p = await created('Paper new');
    expect(await sizes(a, p)).toEqual([
      ['permit', '11x17'],
      ['client', '11x17'],
    ]);
  });

  it('AC-EZD-3088a-1: a letter permit set and a letter client set save and are read back at 8.5x11', async () => {
    const p = await created('Paper letter');
    const permit = randomUUID();
    const client = randomUUID();
    expect((await save(a, p, permit, setData('permit', '8.5x11'))).error).toBeNull();
    expect((await save(a, p, client, setData('client', '8.5x11'))).error).toBeNull();
    expect(await storedSize(p, permit)).toBe('8.5x11');
    expect(await storedSize(p, client)).toBe('8.5x11');
    expect(await sizes(a, p)).toEqual([
      ['permit', '8.5x11'],
      ['client', '8.5x11'],
    ]);
  });

  it('AC-EZD-3088a-2: a saved 24x36 permit set keeps 24x36, before and after an issue', async () => {
    const p = await created('Paper saved 24x36');
    const id = randomUUID();
    expect((await save(a, p, id, setData('permit', '24x36'))).error).toBeNull();
    expect(await sizes(a, p)).toEqual([
      ['permit', '24x36'],
      ['client', '11x17'],
    ]);
    // The route sends the default data; the function finds the stored set and never writes its size.
    const r = await issue(p, randomUUID());
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    expect(await storedSize(p, id)).toBe('24x36');
  });

  it('AC-EZD-3088a-2: a saved letter permit set keeps 8.5x11 through an issue', async () => {
    const p = await created('Paper saved letter');
    const id = randomUUID();
    expect((await save(a, p, id, setData('permit', '8.5x11'))).error).toBeNull();
    const r = await issue(p, randomUUID());
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    expect(await storedSize(p, id)).toBe('8.5x11');
  });

  it('AC-EZD-3088a-2: with no set stored, the issue stores the permit set at 11x17', async () => {
    const p = await created('Paper issue default');
    const id = randomUUID();
    const r = await issue(p, id);
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    expect(await storedSize(p, id)).toBe('11x17');
    expect(await sizes(a, p)).toEqual([
      ['permit', '11x17'],
      ['client', '11x17'],
    ]);
  });

  it("another company can neither read nor change a company's letter set", async () => {
    const p = await created('Paper isolation');
    const id = randomUUID();
    expect((await save(a, p, id, setData('permit', '8.5x11'))).error).toBeNull();
    expect(await loadProjectSheetSets(other.serverDb, p)).toBeNull();
    const read = await other.serverDb.from('model_object').select('object_id').eq('project_id', p);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const change = await save(other, p, id, setData('permit', '24x36'), 1);
    expect(change.error).not.toBeNull();
    expect(await storedSize(p, id)).toBe('8.5x11');
  });
});
