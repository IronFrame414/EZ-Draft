// EZD-650 (vault/build/assumptions/EZD-650.md Settled "Garage door number and schedule"): a garage door takes the door
// number series in the database too (20261205200000_garage_door_number_key.sql). Local database, real sign-in, as
// object-numbers.db.test.ts.
import { randomUUID } from 'node:crypto';
import { createOpeningData, createWallData, CURRENT_SCHEMA_VERSION, type OpeningKind } from '@ezdraft/geometry';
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

type Rec = Record<string, unknown>;
const EDITOR: readonly PermissionKey[] = ['view_projects', 'edit_model'];

const ctxOf = (m: Member): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set<PermissionKey>(EDITOR),
  listedProjectIds: new Set<string>(),
});
const dbOf = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const floorOf = async (project: string): Promise<string> => {
  const [first] = await harnessSql()<{ object_id: string }[]>`
    select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor'`;
  return first.object_id;
};

function openingData(level: string, kind: OpeningKind): Rec {
  const w = createWallData({ start: { x: 0, y: 0 }, end: { x: 240, y: 0 }, level });
  if (!w.ok) throw new Error('createWallData refused the test wall');
  const d = createOpeningData({
    kind,
    host: { id: randomUUID(), type: 'wall', data: w.data },
    center: { x: 120, y: 0 },
  });
  return { ...d, geometry: { ...d.geometry, hostWallId: null }, status: 'new' };
}

const upsert = (id: string, data: Rec): ObjectChange => ({
  id,
  baseSeq: 0,
  deleted: false,
  type: 'opening',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});

afterAll(async () => {
  await cleanup();
  await closeHarness();
});

describe('EZD-650 garage door numbers (database)', () => {
  let tenant = '';
  let member: Member;
  let session: Session;

  beforeAll(async () => {
    tenant = await createTenant();
    member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, [...EDITOR]);
    session = await signIn(member.email);
  }, 180000);

  it('a garage door saved after a door gets the next door number, and the load counts it as a door', async () => {
    const [p] = await createProjects(tenant, 1);
    const floor = await floorOf(p);
    const door = randomUUID();
    const garage = randomUUID();
    const window = randomUUID();
    const save = async (changes: ObjectChange[]) => {
      const r = await saveObjects(dbOf(session), p, { lockEpoch: 0, changes }, member.appUserId);
      if (!r.ok) throw new Error(`save refused: ${r.code}`);
      return r.objects;
    };
    await save([upsert(door, openingData(floor, 'door'))]);
    await save([upsert(window, openingData(floor, 'window'))]);
    const answer = await save([upsert(garage, openingData(floor, 'garage_door'))]);
    expect(answer.find((o) => o.id === garage)?.number).toBe(2);
    const load = await loadModel(dbOf(session), p, ctxOf(member));
    expect(load?.numberHighs).toEqual({ wall: 0, door: 2, window: 1 });
  }, 120000);
});
