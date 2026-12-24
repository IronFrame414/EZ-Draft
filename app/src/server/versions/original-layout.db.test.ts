// EZD-3038a O1-O4 (AC-EZD-3038a-1, -2; CLAUDE.md rule 4 company isolation). Local database, real sign-in, through
// the helpers the route calls. Expected values: decision row 2 (Josh, 2026-12-19) as the ticket states it: setting
// freezes one model_version labelled "Original layout" through the existing checkpoint and points
// project.original_version_id at it; it can be reopened, and setting again freezes a new Original layout version
// that replaces the earlier one as the project's original while the earlier row is kept as history; the state is
// written only through definer functions that check Edit model.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import type { Database } from '../db/database.types';
import {
  ORIGINAL_LAYOUT_LABEL,
  readOriginalLayout,
  reopenOriginalLayout,
  setOriginalLayout,
} from './original-layout';

// set_original_layout writes model_version, whose trigger can queue a takeoff_snapshot job (EZD-2095).
holdJobQueueSharedForFile();

const EDITOR = ['view_projects', 'edit_model'] as const;
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

type VerRow = {
  id: string;
  label: string | null;
  is_snapshot: boolean;
  is_sent: boolean;
  model_json: { objects: { id: string; type: string }[] };
};
type ProjectState = { original_version_id: string | null; original_reopened: boolean };

const versions = (project: string) =>
  harnessSql()<VerRow[]>`
    select id, label, is_snapshot, is_sent, model_json from public.model_version
    where project_id = ${project}::uuid order by created_at, id`;
const stateOf = async (project: string): Promise<ProjectState> => {
  const [r] = await harnessSql()<ProjectState[]>`
    select original_version_id, original_reopened from public.project where id = ${project}::uuid`;
  return r;
};

async function floorOf(project: string): Promise<string> {
  const [f] = await harnessSql()<{ object_id: string }[]>`
    select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor'`;
  return f.object_id;
}

async function acquire(s: Session, project: string): Promise<number> {
  const r = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
  if (r.error) throw new Error(`acquire failed: ${r.error.message}`);
  const d = r.data as { status: string; lock_epoch: number };
  if (d.status !== 'acquired') throw new Error(`acquire answered ${d.status}`);
  return Number(d.lock_epoch);
}

async function saveWall(s: Session, project: string, epoch: number, id: string, x: number) {
  const level = await floorOf(project);
  const r = await s.serverDb.rpc('save_objects', {
    p_project: project,
    p_lock_epoch: epoch,
    p_changes: [
      {
        id,
        base_seq: 0,
        deleted: false,
        type: 'wall',
        schema_version: 1,
        data: {
          geometry: { start: { x: 0, y: 0 }, end: { x, y: 0 } },
          status: 'existing',
          level,
          attributes: {
            thickness: 4.5,
            thicknessSide: 'right',
            height: 96,
            topCutToCeiling: false,
            bearing: false,
          },
        },
      },
    ],
  });
  if (r.error || (r.data as { status: string }).status !== 'saved')
    throw new Error(`save failed: ${r.error?.message ?? JSON.stringify(r.data)}`);
}

describe('EZD-3038a Original layout (database)', () => {
  let tenant = '';
  let pFlow = '';
  let pFresh = '';
  let pLocked = '';
  let pOther = '';
  let s: Session;
  let viewer: Session;
  let otherS: Session;
  const w1 = randomUUID();
  const w2 = randomUUID();

  beforeAll(async () => {
    tenant = await createTenant();
    [pFlow, pFresh, pLocked] = await createProjects(tenant, 3);
    const editor = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, editor.membershipId, [...EDITOR]);
    const v = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, v.membershipId, ['view_projects']);
    const other = await createTenant();
    [pOther] = await createProjects(other, 1);
    const o = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, o.membershipId, [...EDITOR]);
    s = await signIn(editor.email);
    viewer = await signIn(v.email);
    otherS = await signIn(o.email);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('O1 @smoke set writes one Original layout row and points the project at it; reopen and set again writes a second, moves the pointer and keeps the first (AC-EZD-3038a-1)', async () => {
    expect(await readOriginalLayout(db(s), pFlow)).toEqual({ versionId: null, reopened: false });
    const epoch = await acquire(s, pFlow);
    await saveWall(s, pFlow, epoch, w1, 120);

    const first = await setOriginalLayout(db(s), pFlow);
    if (!first.ok) throw new Error(`set answered ${first.code}`);
    const v1 = first.state.versionId as string;
    expect(first.state).toEqual({ versionId: v1, reopened: false });
    let rows = await versions(pFlow);
    expect(rows.map((r) => r.id)).toEqual([v1]);
    expect(rows[0].label).toBe(ORIGINAL_LAYOUT_LABEL);
    expect(rows[0].label).toBe('Original layout');
    // A named row: the daily cleanup never deletes it (it keeps the history).
    expect(rows[0].is_snapshot).toBe(true);
    expect(rows[0].is_sent).toBe(false);
    expect(rows[0].model_json.objects.filter((o) => o.type === 'wall').map((o) => o.id)).toEqual([
      w1,
    ]);
    expect(await stateOf(pFlow)).toEqual({ original_version_id: v1, original_reopened: false });
    expect(await readOriginalLayout(db(s), pFlow)).toEqual({ versionId: v1, reopened: false });

    // Set while it is set and not reopened: refused, nothing written.
    expect(await setOriginalLayout(db(s), pFlow)).toEqual({
      ok: false,
      code: 'original_layout_set',
    });
    expect((await versions(pFlow)).length).toBe(1);

    const reopened = await reopenOriginalLayout(db(s), pFlow);
    expect(reopened).toEqual({ ok: true, state: { versionId: v1, reopened: true } });
    expect(await stateOf(pFlow)).toEqual({ original_version_id: v1, original_reopened: true });
    expect(await readOriginalLayout(db(s), pFlow)).toEqual({ versionId: v1, reopened: true });
    // Reopen while reopened: refused.
    expect(await reopenOriginalLayout(db(s), pFlow)).toEqual({
      ok: false,
      code: 'original_layout_not_set',
    });

    // The correction: a second wall, then set again.
    await saveWall(s, pFlow, epoch, w2, 96);
    const second = await setOriginalLayout(db(s), pFlow);
    if (!second.ok) throw new Error(`second set answered ${second.code}`);
    const v2 = second.state.versionId as string;
    expect(v2).not.toBe(v1);
    expect(second.state).toEqual({ versionId: v2, reopened: false });
    rows = await versions(pFlow);
    expect(rows.map((r) => r.id)).toEqual([v1, v2]);
    expect(rows.map((r) => r.label)).toEqual(['Original layout', 'Original layout']);
    expect(rows.map((r) => r.is_snapshot)).toEqual([true, true]);
    expect(
      rows[1].model_json.objects
        .filter((o) => o.type === 'wall')
        .map((o) => o.id)
        .sort(),
    ).toEqual([w1, w2].sort());
    expect(await stateOf(pFlow)).toEqual({ original_version_id: v2, original_reopened: false });

    // The earlier row is history: it cannot be deleted while the project exists.
    await expect(
      harnessSql()`delete from public.model_version where id = ${v1}::uuid`,
    ).rejects.toThrow(/model_version_kept/);
    expect((await versions(pFlow)).map((r) => r.id)).toEqual([v1, v2]);
  });

  it('O2 reopen before any set is refused and writes nothing (AC-EZD-3038a-1)', async () => {
    expect(await reopenOriginalLayout(db(s), pFresh)).toEqual({
      ok: false,
      code: 'original_layout_not_set',
    });
    expect(await stateOf(pFresh)).toEqual({ original_version_id: null, original_reopened: false });
    expect(await versions(pFresh)).toEqual([]);
  });

  it('O5 Set does not block on a key-share lock on the project row, the lock a save inserting model_object rows takes (review: lock order)', async () => {
    let release: () => void = () => {};
    const released = new Promise<void>((r) => (release = r));
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((r) => (locked = r));
    const held = harnessSql().begin(async (tx) => {
      await tx`select 1 from public.project where id = ${pLocked}::uuid for key share`;
      locked();
      await released;
    });
    await isLocked;
    try {
      const answer = await Promise.race([
        setOriginalLayout(db(s), pLocked),
        new Promise<'blocked'>((r) => setTimeout(() => r('blocked'), 5000)),
      ]);
      expect(answer).not.toBe('blocked');
      expect(answer).toMatchObject({ ok: true, state: { reopened: false } });
    } finally {
      release();
      await held;
    }
    expect((await stateOf(pLocked)).original_version_id).not.toBeNull();
  });

  it('O3 a user without Edit model cannot set or reopen it, and no member writes the state directly (AC-EZD-3038a-2)', async () => {
    const before = await stateOf(pFlow);
    const count = (await versions(pFlow)).length;
    expect(await setOriginalLayout(db(viewer), pFlow)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await reopenOriginalLayout(db(viewer), pFlow)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await setOriginalLayout(db(viewer), pFresh)).toEqual({
      ok: false,
      code: 'permission_denied',
    });

    // Straight to the table, the viewer and the editor alike: refused by the guard.
    for (const who of [viewer, s]) {
      const u = await db(who)
        .from('project')
        .update({ original_reopened: true, original_version_id: null })
        .eq('id', pFlow)
        .select('id');
      expect(u.error?.code).toBe('42501');
    }
    const ins = await db(s)
      .from('project')
      .insert({
        tenant_id: tenant,
        name: 'Guarded',
        address: '1 Guard St',
        type: 'kitchen',
        original_reopened: true,
      })
      .select('id');
    expect(ins.error?.code).toBe('42501');

    expect(await stateOf(pFlow)).toEqual(before);
    expect((await versions(pFlow)).length).toBe(count);
    expect(await stateOf(pFresh)).toEqual({ original_version_id: null, original_reopened: false });
  });

  it('O4 another company cannot read or change the original layout state or its version (AC-EZD-3038a-2; rule 4)', async () => {
    const before = await stateOf(pFlow);
    const v = before.original_version_id as string;

    expect(await readOriginalLayout(db(otherS), pFlow)).toBeNull();
    const read = await db(otherS).from('model_version').select('id').eq('id', v);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);

    expect(await setOriginalLayout(db(otherS), pFlow)).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(await reopenOriginalLayout(db(otherS), pFlow)).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    const u = await db(otherS)
      .from('project')
      .update({ original_reopened: true })
      .eq('id', pFlow)
      .select('id');
    expect(u.data ?? []).toEqual([]);
    // The version row itself: no write reaches it from the other company.
    const vu = await db(otherS)
      .from('model_version')
      .update({ label: 'Changed' })
      .eq('id', v)
      .select('id');
    expect(vu.data ?? []).toEqual([]);
    const vd = await db(otherS).from('model_version').delete().eq('id', v).select('id');
    expect(vd.data ?? []).toEqual([]);
    const [kept] = await harnessSql()<{ label: string | null }[]>`
      select label from public.model_version where id = ${v}::uuid`;
    expect(kept.label).toBe('Original layout');

    expect(await stateOf(pFlow)).toEqual(before);
    expect((await versions(pFlow)).length).toBe(2);
    // The other company's own project is untouched by all of this, and its editor still works on it.
    expect(await stateOf(pOther)).toEqual({ original_version_id: null, original_reopened: false });
    const own = await setOriginalLayout(db(otherS), pOther);
    expect(own.ok).toBe(true);
    expect(await stateOf(pFlow)).toEqual(before);
  });
});
