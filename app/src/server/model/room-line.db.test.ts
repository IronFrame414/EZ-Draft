// EZD-3011 (AC-EZD-3011-3; CLAUDE.md rule 4). Local database, real sign-in (as pins.db.test.ts). A model holding a
// room_line saves and reloads with it through the model object store, and one company cannot read or change another
// company's room_line rows under the existing model_object policies. The room line's data is the committed sample's
// shape (packages/geometry/src/schema/samples/v9.json), put on the test project's floor.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { PermissionKey } from '../../lib/permissions/catalog';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { loadModel, saveObjects, type ObjectChange } from './model';

type Db = SupabaseClient<Database>;
type Who = { member: Member; session: Session };
const EDITOR: readonly PermissionKey[] = ['view_projects', 'edit_model'];

async function editor(tenant: string): Promise<Who> {
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, [...EDITOR]);
  return { member, session: await signIn(member.email) };
}

const ctxOf = (m: Member): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(EDITOR),
  listedProjectIds: new Set<string>(),
});

const floorOf = async (project: string): Promise<string> => {
  const [first] = await harnessSql()<{ object_id: string }[]>`
    select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor'`;
  return first.object_id;
};

const lineData = (level: string, endX = 120) => ({
  geometry: { start: { x: 0, y: 96 }, end: { x: endX, y: 96 } },
  level,
});
const upsert = (id: string, data: Record<string, unknown>, baseSeq = 0): ObjectChange => ({
  id,
  baseSeq,
  deleted: false,
  type: 'room_line',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});

afterAll(async () => {
  try {
    await cleanup();
  } finally {
    await closeHarness();
  }
});

describe('EZD-3011 room line in the model object store (database)', () => {
  let project = '';
  let otherProject = '';
  let level = '';
  let otherLevel = '';
  let a: Who;
  let b: Who;
  const mine = randomUUID();
  const theirs = randomUUID();

  beforeAll(async () => {
    const tenant = await createTenant();
    const other = await createTenant();
    [project] = await createProjects(tenant, 1);
    [otherProject] = await createProjects(other, 1);
    level = await floorOf(project);
    otherLevel = await floorOf(otherProject);
    a = await editor(tenant);
    b = await editor(other);
  }, 180000);

  const db = (w: Who) => w.session.serverDb as unknown as Db;
  const dataOf = async (id: string) =>
    harnessSql()<{ data: unknown; deleted: boolean }[]>`
      select data, deleted from public.model_object where object_id = ${id}::uuid`;

  it('AC-EZD-3011-3 a model holding a room line saves and reloads with it', async () => {
    const saved = await saveObjects(
      db(a),
      project,
      { lockEpoch: 0, changes: [upsert(mine, lineData(level))] },
      a.member.appUserId,
    );
    expect(saved.ok).toBe(true);
    const load = await loadModel(db(a), project, ctxOf(a.member));
    const got = (load?.objects ?? []).filter((o) => o.type === 'room_line');
    expect(got).toHaveLength(1);
    expect(got[0]!.id.toLowerCase()).toBe(mine.toLowerCase());
    expect(got[0]!.data).toEqual(lineData(level));
  });

  it('AC-EZD-3011-3 a room line with start equal to end is refused by the save', async () => {
    const r = await saveObjects(
      db(a),
      project,
      { lockEpoch: 0, changes: [upsert(randomUUID(), lineData(level, 0))] },
      a.member.appUserId,
    );
    expect(r.ok).toBe(false);
  });

  it("AC-EZD-3011-3 another company cannot read or change a company's room line", async () => {
    const before = await dataOf(mine);
    expect(before).toEqual([{ data: lineData(level), deleted: false }]);

    // Read: the row and the model are hidden.
    const read = await db(b).from('model_object').select('object_id').eq('object_id', mine);
    expect(read.data ?? []).toEqual([]);
    const load = await loadModel(db(b), project, ctxOf(b.member));
    expect((load?.objects ?? []).some((o) => o.type === 'room_line')).toBe(false);

    // Change: a direct update or delete touches nothing; a save into the project is refused.
    await db(b)
      .from('model_object')
      .update({ data: lineData(level, 240) })
      .eq('object_id', mine);
    await db(b).from('model_object').delete().eq('object_id', mine);
    const saved = await saveObjects(
      db(b),
      project,
      { lockEpoch: 0, changes: [upsert(mine, lineData(level, 240), 1)] },
      b.member.appUserId,
    );
    expect(saved.ok).toBe(false);
    const gone = await saveObjects(
      db(b),
      project,
      { lockEpoch: 0, changes: [{ id: mine, baseSeq: 1, deleted: true }] },
      b.member.appUserId,
    );
    expect(gone.ok).toBe(false);
    expect(await dataOf(mine)).toEqual(before);
  });

  it("AC-EZD-3011-3 the other way round: a company's own room line is hidden from the first", async () => {
    const saved = await saveObjects(
      db(b),
      otherProject,
      { lockEpoch: 0, changes: [upsert(theirs, lineData(otherLevel))] },
      b.member.appUserId,
    );
    expect(saved.ok).toBe(true);
    const read = await db(a).from('model_object').select('object_id').eq('object_id', theirs);
    expect(read.data ?? []).toEqual([]);
    await db(a)
      .from('model_object')
      .update({ data: lineData(otherLevel, 240) })
      .eq('object_id', theirs);
    expect(await dataOf(theirs)).toEqual([{ data: lineData(otherLevel), deleted: false }]);
  });
});
