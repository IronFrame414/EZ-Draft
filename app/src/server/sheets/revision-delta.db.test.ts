// EZD-718 (AC-EZD-718-1; 12 Acceptance tests "Revisions | Edit after Rev 0, send to client → Rev 1 with clouds on
// exactly the changed objects"; 09h Revision rules "Rev 0 at permit issue; changes after that are gathered and
// numbered Rev 1, 2... when next sent to client or department ... Changed objects clouded with delta tag
// automatically"; 03c permit_revision delta_object_ids; Q-0200 "an undone change removes its cloud"; 07
// revision.created "rev no, changed objects, before/after images, quantity changes"; vault/build/assumptions/EZD-718.md
// Settled rows). Local database, real sign-in: saves through save_objects, Rev 0 through issue_permit_set, Rev 1
// through send_to_client, Rev 2 through issue_permit_set. CLAUDE.md rule 4: one company never reads or changes another
// company's changed-object set or draft.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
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
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import type { Database } from '../db/database.types';
import { sendToClient } from '../sends/sends';
import { rectCloudData } from '../../editor/tools/revision-cloud-tool';
import { issuePermitSet, loadRevisionDraft, loadRevisionRemoved } from './issue-revision';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const ALL = [
  'view_projects',
  'create_projects',
  'edit_model',
  'send_to_client',
  'issue_permit_sets',
  'issue_revisions',
] as const;
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const sorted = (ids: string[]) => [...ids].sort();

describe('EZD-718 revision clouds: the changed-object set and each revision delta (database)', () => {
  describeTenantIsolation('revision_change', {
    makeRow: (t, ctx) => ({ tenant_id: t, project_id: ctx.projectIds[0], object_id: randomUUID() }),
    update: { changed_at: new Date().toISOString() },
  });

  let tenant = '';
  let project = '';
  let a: Session;
  let other: Session;
  let epoch = 0;
  let floorId = '';
  const seqs = new Map<string, number>();
  const datas = new Map<string, Record<string, unknown>>();
  let release: () => Promise<void>;

  const wallData = (length: number) => {
    const w = createWallData({ start: { x: 0, y: 0 }, end: { x: length, y: 0 }, level: floorId });
    if (!w.ok) throw new Error(w.reason);
    return w.data as unknown as Record<string, unknown>;
  };
  const save = async (id: string, type: string, data: Record<string, unknown> | null) => {
    const r = await a.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: [
        data === null
          ? { id, base_seq: seqs.get(id)!, deleted: true }
          : {
              id,
              base_seq: seqs.get(id) ?? 0,
              deleted: false,
              type,
              schema_version: CURRENT_SCHEMA_VERSION,
              data,
            },
      ],
    });
    if (r.error) throw new Error(r.error.message);
    const [row] = await harnessSql()<{ updated_seq: string }[]>`
      select updated_seq from public.model_object where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    seqs.set(id, Number(row!.updated_seq));
  };
  const saveWall = async (id: string, length: number) => {
    const data = wallData(length);
    await save(id, 'wall', data);
    return data;
  };
  const changeSet = async () =>
    (
      await harnessSql()<{ object_id: string }[]>`
        select object_id::text from public.revision_change where project_id = ${project}::uuid`
    ).map((r) => r.object_id);
  const revision = async (revNo: number) => {
    const [row] = await harnessSql()<{ delta_object_ids: string[]; sent_to: string; id: string }[]>`
      select id, sent_to, delta_object_ids::text[] as delta_object_ids from public.permit_revision
      where project_id = ${project}::uuid and rev_no = ${revNo}`;
    return row!;
  };
  const issue = async () => {
    const r = await issuePermitSet(db(a), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
    });
    if (!r.ok) throw new Error('issue refused: ' + r.code);
    return r;
  };

  const w1 = randomUUID();
  const w2 = randomUUID();
  const w3 = randomUUID();
  const w4 = randomUUID();
  const w5 = randomUUID();
  const setId = randomUUID();
  const noteId = randomUUID();
  const cloudId = randomUUID();
  const earlyCloud = randomUUID();
  const lateCloud = randomUUID();
  // A manual plan cloud as the Revision cloud tool stores it: no number (EZD-232).
  const planCloud = () => {
    const c = rectCloudData({ x: 0, y: 0 }, { x: 48, y: 48 }, floorId);
    if (c === null) throw new Error('cloud too small');
    return c as unknown as Record<string, unknown>;
  };
  const cloudRev = async (id: string) => {
    const [row] = await harnessSql()<{ rev: unknown }[]>`
      select data -> 'attributes' -> 'rev' as rev from public.model_object
      where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    return row!.rev;
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [...ALL]);
    a = await signIn(m.email);
    const otherTenant = await createTenant();
    const mo = await createMember({ tenantId: otherTenant, scope: 'all' });
    await setPermissions(otherTenant, mo.membershipId, [...ALL]);
    other = await signIn(mo.email);

    const created = await a.serverDb.rpc('create_project', {
      p_name: 'Revisions 718',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (created.error) throw new Error(created.error.message);
    project = (created.data as { project_id: string }[])[0]!.project_id;
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
    await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${project}::uuid`;
    const [floor] = await sql<{ object_id: string }[]>`
      select object_id::text from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    floorId = floor!.object_id;
    const lock = await a.serverDb.rpc('acquire_edit_lock', {
      p_project: project,
      p_device_id: 'dev-718',
    });
    if (lock.error) throw new Error(lock.error.message);
    epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  });

  it('changes before Rev 0 are not gathered, and Rev 0 has no delta', async () => {
    for (const [id, len] of [
      [w1, 120],
      [w2, 96],
      [w3, 144],
      [w4, 60],
    ] as const)
      datas.set(id, await saveWall(id, len));
    // Settled "Clouds added or removed by hand": none is numbered before Rev 0.
    await save(earlyCloud, 'revision_cloud', planCloud());
    expect(await cloudRev(earlyCloud)).toBeNull();
    expect(await changeSet()).toEqual([]);
    const r0 = await issue();
    expect(r0.revNo).toBe(0);
    expect((await revision(0)).delta_object_ids).toEqual([]);
  });

  it('AC-EZD-718-1 edit two objects after Rev 0, send to client: Rev 1 holds exactly those two', async () => {
    await saveWall(w1, 132);
    await saveWall(w2, 108);
    // An undone change: w3 edited, then saved back to its Rev 0 data, loses its cloud (Q-0200).
    await saveWall(w3, 150);
    await save(w3, 'wall', datas.get(w3)!);
    // An object added and removed since Rev 0 was never sent.
    await saveWall(w5, 40);
    await save(w5, 'wall', null);
    // A manual plan cloud drawn now gets the number of the revision being drafted, Rev 1, and keeps it when the
    // editor (which never learns the number) saves it again; the cloud drawn before Rev 0 stays unnumbered.
    await save(lateCloud, 'revision_cloud', planCloud());
    expect(await cloudRev(lateCloud)).toBe(1);
    await save(lateCloud, 'revision_cloud', planCloud());
    expect(await cloudRev(lateCloud)).toBe(1);
    await save(earlyCloud, 'revision_cloud', planCloud());
    expect(await cloudRev(earlyCloud)).toBeNull();
    expect(sorted(await changeSet())).toEqual(sorted([w1, w2, w3, w5]));
    expect(sorted(await loadRevisionDraft(db(a), project))).toEqual(sorted([w1, w2]));

    const sent = await sendToClient(
      db(a),
      { projectId: project, note: null, set: null },
      { env: ENV, requestIp: async () => null, kick: () => {} },
    );
    if (!sent.ok) throw new Error('send refused: ' + sent.code);
    const r1 = await revision(1);
    expect(r1.sent_to).toBe('client');
    expect(sorted(r1.delta_object_ids)).toEqual(sorted([w1, w2]));
    // Rev 1's frozen version prints the plan cloud with its number.
    const [frozen] = await harnessSql()<{ rev: unknown }[]>`
      select x -> 'data' -> 'attributes' -> 'rev' as rev
      from public.permit_revision r
      join public.model_version v on v.id = r.model_version_id,
        jsonb_array_elements(v.model_json -> 'objects') as x
      where r.project_id = ${project}::uuid and r.rev_no = 1 and lower(x ->> 'id') = ${lateCloud}`;
    expect(frozen!.rev).toBe(1);
    // The set is emptied by the send.
    expect(await changeSet()).toEqual([]);
    expect(await loadRevisionDraft(db(a), project)).toEqual([]);
  });

  it('revision.created is logged for Rev 1 with its rev no and changed objects', async () => {
    const rows = await harnessSql()<
      { details: { rev_no: number; changed_object_ids: string[]; sent_to: string } }[]
    >`
      select details from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'revision.created' and object_id = ${project}::uuid`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.details.rev_no).toBe(1);
    expect(rows[0]!.details.sent_to).toBe('client');
    expect(sorted(rows[0]!.details.changed_object_ids)).toEqual(sorted([w1, w2]));
  });

  it('a removed object and a sheet note count, a sheet cloud and the sheet set do not; Rev 2 holds them', async () => {
    await save(w4, 'wall', null);
    await save(setId, 'sheet_set', {
      kind: 'permit',
      sheetIds: [],
      size: '24x36',
      keyPlacement: 'every_sheet',
      submittalProfileId: null,
      lastIssuedVersionId: null,
      revisionNote: { rev: 2, text: 'Moved the sink wall' },
      annotations: [
        { id: noteId, sheet: 'A3.0', kind: 'text', at: { x: 2, y: 2 }, text: 'Verify in field' },
        {
          id: cloudId,
          sheet: 'A3.0',
          kind: 'cloud',
          boundary: [
            { x: 1, y: 1 },
            { x: 3, y: 1 },
            { x: 3, y: 3 },
          ],
        },
      ],
    });
    expect(sorted(await loadRevisionDraft(db(a), project))).toEqual(sorted([w4, noteId]));
    // Settled "Which objects count as changed": the removed wall comes back as Rev 1 stored it, for its cloud.
    const removed = await loadRevisionRemoved(db(a), project);
    expect(removed.map((o) => [o.id, o.type])).toEqual([[w4, 'wall']]);
    // As saved, plus the object number the save gave it.
    expect(removed[0]!.data).toMatchObject(datas.get(w4)!);
    const r2 = await issue();
    expect(r2.revNo).toBe(2);
    expect(sorted((await revision(2)).delta_object_ids)).toEqual(sorted([w4, noteId]));
  });

  it('the note typed under the draft row becomes the revision description; Rev 1, sent with none, has none', async () => {
    const rows = await harnessSql()<{ rev_no: number; description: string | null }[]>`
      select rev_no, description from public.permit_revision where project_id = ${project}::uuid order by rev_no`;
    expect(rows.map((r) => [r.rev_no, r.description])).toEqual([
      [0, null],
      [1, null],
      [2, 'Moved the sink wall'],
    ]);
  });

  it('after the send nothing is removed any more', async () => {
    expect(await loadRevisionRemoved(db(a), project)).toEqual([]);
  });

  it("another company's member cannot read the draft", async () => {
    await expect(loadRevisionDraft(db(other), project)).rejects.toMatchObject({ code: 'P0002' });
    await expect(loadRevisionRemoved(db(other), project)).rejects.toMatchObject({ code: 'P0002' });
    const seen = await other.serverDb
      .from('revision_change')
      .select('object_id')
      .eq('project_id', project);
    expect(seen.data ?? []).toEqual([]);
  });
});
