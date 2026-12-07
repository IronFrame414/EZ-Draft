// EZD-724 (AC-EZD-724-2 "it is gone after issue"; S13 Decision 3 "clears when the set is issued"; 13b R3 "Everything
// that prints on a sheet ... is versioned with the model": sheets; vault/build/assumptions/EZD-724.md Settled "Issue
// (EZD-717) adds the list at issue"). Local database, real sign-in, through server/sheets/issue-revision.ts: the issue
// merges the acknowledged dimensions into the stored permit set (never replacing its other data, so a save that
// landed meanwhile is kept) in the same transaction, before the frozen "Rev N"; another company's member can neither
// issue nor change the set.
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
import type { PermissionContext } from '../permissions/context';
import { loadIssueChecklist } from './issue-checklist';
import { issuePermitSet, loadPermitRevisions, loadPermitSet } from './issue-revision';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const PERMS = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;

type Row = { data: { kind?: string; acknowledgedDimensions?: string[] }; updated_seq: string; type: string };
type Doc = { objects: { id: string; type: string; data: { acknowledgedDimensions?: string[] } }[] };

type Person = { appUserId: string; membershipId: string; email: string };
const ctxOf = (m: Person): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(PERMS),
  listedProjectIds: new Set<string>(),
});

describe('EZD-724 an issue acknowledges the drawn-only dimensions on the permit set (database)', () => {
  let a: Session;
  let aPerson: Person;
  let other: Session;
  let otherPerson: Person;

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

  // The permit set saved through save_objects under the edit lock, as a viewport edit or Dismiss saves it.
  const saveSet = async (project: string, setId: string, acknowledged?: string[]) => {
    const lock = await a.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-724' });
    if (lock.error) throw new Error(lock.error.message);
    const r = await a.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        {
          id: setId,
          base_seq: 0,
          deleted: false,
          type: 'sheet_set',
          schema_version: CURRENT_SCHEMA_VERSION,
          data:
            acknowledged === undefined
              ? defaultSheetSetData('permit')
              : acknowledgeDimensions(defaultSheetSetData('permit'), acknowledged),
        },
      ],
    });
    if (r.error) throw new Error(r.error.message);
  };

  const row = async (project: string, id: string) => {
    const [r] = await harnessSql()<Row[]>`
      select data, updated_seq, type from public.model_object
      where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    return r;
  };
  const frozenList = async (versionId: string, setId: string) => {
    const [v] = await harnessSql()<{ model_json: Doc }[]>`
      select model_json from public.model_version where id = ${versionId}::uuid`;
    return v!.model_json.objects.find((o) => o.id === setId)?.data.acknowledgedDimensions;
  };

  // EZD-1611c: an issue queues a takeoff_snapshot job (the permit_revision trigger), so the file holds the shared
  // job-queue lock until its rows are cleaned up (EZD-009 Step 8).
  let releaseQueue: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [...PERMS]);
    a = await signIn(m.email);
    aPerson = m;
    const tenantB = await createTenant();
    const o = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, o.membershipId, [...PERMS]);
    other = await signIn(o.email);
    otherPerson = o;
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  const issueWith = (s: Session, project: string, id: string, dims: string[]) =>
    issuePermitSet(db(s), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      sheetSet: { id, data: acknowledgeDimensions(defaultSheetSetData('permit'), dims) },
    });

  it('AC-EZD-724-2: the ids are merged into the stored permit set, one sequence up, and Rev 0 holds them', async () => {
    const project = await created('Dims stored set');
    const setId = randomUUID();
    const earlier = randomUUID();
    await saveSet(project, setId, [earlier]);
    const before = await row(project, setId);
    const dims = [randomUUID(), randomUUID()];
    // The id sent is not the stored set's: the function finds the permit set itself.
    const r = await issueWith(a, project, randomUUID(), [...dims, earlier.toUpperCase()]);
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    if (!r.ok) return;
    const after = await row(project, setId);
    expect(after!.data.acknowledgedDimensions).toEqual([earlier, ...dims]);
    expect(Number(after!.updated_seq)).toBe(Number(before!.updated_seq) + 1);
    expect(await frozenList(r.modelVersionId, setId)).toEqual([earlier, ...dims]);
    const sets = await harnessSql()<{ n: string }[]>`
      select count(*)::text as n from public.model_object where project_id = ${project}::uuid and type = 'sheet_set'`;
    expect(sets[0]!.n).toBe('1');
  });

  it('a save of the set that lands after the route read it is kept: only the ids are merged', async () => {
    const project = await created('Dims late save');
    const setId = randomUUID();
    await saveSet(project, setId);
    // What the route would send was built before this save (a viewport edit by the lock holder): the set's size
    // stays 24x36 but it now holds a changed sheet and an acknowledged dimension of its own.
    const mine = randomUUID();
    const sql = harnessSql();
    await sql`
      update public.model_object
      set data = data || ${sql.json({ viewportSheets: ['A1.0'], viewports: [], acknowledgedDimensions: [mine] })}::jsonb,
          updated_seq = updated_seq + 1
      where project_id = ${project}::uuid and object_id = ${setId}::uuid`;
    const shown = randomUUID();
    const r = await issueWith(a, project, randomUUID(), [shown]);
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    const after = await row(project, setId);
    expect(after!.data).toMatchObject({
      kind: 'permit',
      viewportSheets: ['A1.0'],
      viewports: [],
      acknowledgedDimensions: [mine, shown],
    });
    expect(Number(after!.updated_seq)).toBe(3);
  });

  it('with the default set (none stored), the issue stores the default permit set with the ids in the revision', async () => {
    const project = await created('Dims default set');
    const setId = randomUUID();
    const dims = [randomUUID()];
    const r = await issueWith(a, project, setId, dims);
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    if (!r.ok) return;
    const stored = await row(project, setId);
    expect(stored!.type).toBe('sheet_set');
    expect(Number(stored!.updated_seq)).toBe(1);
    expect(stored!.data).toEqual(acknowledgeDimensions(defaultSheetSetData('permit'), dims));
    expect(await frozenList(r.modelVersionId, setId)).toEqual(dims);
    expect((await loadPermitSet(db(a), project))?.data.acknowledgedDimensions).toEqual(dims);
  });

  it('the issue leaves the model\'s last save time as it was, so the code check just run stays current', async () => {
    const project = await created('Dims save time');
    const setId = randomUUID();
    await saveSet(project, setId);
    const last = async () => {
      const [r] = await harnessSql()<{ at: string }[]>`
        select max(updated_at)::text as at from public.model_object where project_id = ${project}::uuid`;
      return r!.at;
    };
    const before = await last();
    expect(await issueWith(a, project, randomUUID(), [randomUUID()])).toMatchObject({ ok: true });
    expect(await last()).toBe(before);
    const fresh = await created('Dims save time, no set');
    const [f0] = await harnessSql()<{ at: string }[]>`
      select max(updated_at)::text as at from public.model_object where project_id = ${fresh}::uuid`;
    expect(await issueWith(a, fresh, randomUUID(), [randomUUID()])).toMatchObject({ ok: true });
    const [f1] = await harnessSql()<{ at: string }[]>`
      select max(updated_at)::text as at from public.model_object where project_id = ${fresh}::uuid`;
    expect(f1!.at).toBe(f0!.at);
  });

  it('without a set the issue is EZD-717 unchanged: no sheet_set is written', async () => {
    const project = await created('Dims none');
    const r = await issuePermitSet(db(a), { projectId: project, description: null, electrical: null, ip: null });
    expect(r).toMatchObject({ ok: true, revNo: 0 });
    expect(await loadPermitSet(db(a), project)).toBeNull();
  });

  it('another company cannot issue the project or change its set', async () => {
    const project = await created('Dims other company');
    const setId = randomUUID();
    await saveSet(project, setId);
    const r = await issueWith(other, project, setId, [randomUUID()]);
    expect(r).toEqual({ ok: false, code: 'project_not_found' });
    const after = await row(project, setId);
    expect(after!.data.acknowledgedDimensions).toBeUndefined();
    expect(Number(after!.updated_seq)).toBe(1);
    expect(await loadPermitRevisions(db(a), project)).toEqual([]);
    // Nor read it.
    expect(await loadPermitSet(db(other), project)).toBeNull();
  });

  it('ids that are not uuids, an empty list, or a new id another object holds are refused and nothing issues', async () => {
    const project = await created('Dims refused');
    const floor = await a.serverDb
      .from('model_object')
      .select('object_id')
      .eq('project_id', project)
      .eq('type', 'floor')
      .limit(1)
      .single();
    if (floor.error) throw new Error(floor.error.message);
    const floorId = (floor.data as { object_id: string }).object_id;
    // No permit set stored, and the id for the new one is the floor's.
    expect(await issueWith(a, project, floorId, [randomUUID()])).toEqual({ ok: false, code: 'invalid_input' });
    expect(await issueWith(a, project, randomUUID(), [])).toEqual({ ok: false, code: 'invalid_input' });
    expect(await issueWith(a, project, randomUUID(), ['not-a-uuid'])).toEqual({ ok: false, code: 'invalid_input' });
    expect((await row(project, floorId))!.type).toBe('floor');
    expect(await loadPermitSet(db(a), project)).toBeNull();
    expect(await loadPermitRevisions(db(a), project)).toEqual([]);
  });

  it('AC-EZD-724-1: a dismissal saved on the permit set is what the checklist reads, for this company only', async () => {
    const project = await created('Dims dismissed');
    const dismissed = randomUUID();
    await saveSet(project, randomUUID(), [dismissed]);
    const out = await loadIssueChecklist(db(a), project, ctxOf(aPerson), aPerson);
    expect(out?.facts.dimensions?.acknowledged).toEqual([dismissed]);
    // This project has no imported wall, so nothing is drawn-only and the row is not shown.
    expect(out?.facts.dimensions?.drawnOnly).toEqual([]);
    expect(out?.checklist.rows.some((r) => r.id === 'dimensions')).toBe(false);
    expect(await loadIssueChecklist(db(other), project, ctxOf(otherPerson), otherPerson)).toBeNull();
  });
});
