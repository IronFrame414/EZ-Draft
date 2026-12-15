// EZD-2148 (Q-0934; S01 States "Locked by another editor: card can show the editor's initials"; AC-EZD-2148-1,
// -3). Expected values: the initials rule of app/src/lib/users/initials.ts (EZD-103a Decided "Initials": first and
// last word of the name, else the email's first character, upper case), so "Dana Reyes" is "DR"; the viewer's own
// lock and a free lock show no holder (AC-EZD-2148-1); another company's names are never shown (AC-EZD-2148-3, the
// edit_lock and app_user read rules; the project_lock.changed push goes only to active members of the project's
// company whose scope covers it, with the project id only: architecture Realtime "Payload rule"). Calls go through the gated serverDb of `signIn` (RLS applies).
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  listedViewer,
  ownerMember,
  seedFixtureH,
  viewerMember,
  type HKey,
} from '../../../test-harness/projects-search-fixture';
import {
  cleanup,
  closeHarness,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { listLockHolders, listProjects } from './projects';

const typed = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

async function setHolder(tenant: string, project: string, holder: string | null): Promise<void> {
  const sql = harnessSql();
  await sql`delete from public.edit_lock where project_id = ${project}::uuid`;
  await sql`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
    values (${project}::uuid, ${tenant}::uuid, ${holder}::uuid, ${holder === null ? null : new Date().toISOString()}::timestamptz)`;
}

async function cardOf(s: Session, id: string) {
  const page = await listProjects(typed(s), { tab: 'all', sort: 'edited', after: null });
  return page.items.find((i) => i.id === id);
}

describe('EZD-2148 lock holder on the Projects card', () => {
  let tenantA = '';
  let tenantB = '';
  let A: Record<HKey, string>;
  let B: Record<HKey, string>;
  let owner: Session;
  let editor: Member;
  let editorS: Session;
  let nameless: Member;
  let outsider: Member;
  let outsiderS: Session;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    A = await seedFixtureH(tenantA);
    B = await seedFixtureH(tenantB);
    const ownerM = await ownerMember(tenantA);
    editor = await viewerMember(tenantA);
    nameless = await viewerMember(tenantA);
    outsider = await ownerMember(tenantB);
    const sql = harnessSql();
    await sql`update public.app_user set name = '  Dana   Reyes ' where id = ${editor.appUserId}::uuid`;
    await sql`update public.app_user set name = null where id = ${nameless.appUserId}::uuid`;
    await sql`update public.app_user set name = 'Olive Other' where id = ${outsider.appUserId}::uuid`;
    owner = await signIn(ownerM.email);
    editorS = await signIn(editor.email);
    outsiderS = await signIn(outsider.email);
    await setHolder(tenantA, A.kitchen, editor.appUserId);
    await setHolder(tenantA, A.primary, nameless.appUserId);
    await setHolder(tenantA, A.guest, null);
    await setHolder(tenantB, B.kitchen, outsider.appUserId);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it("AC-EZD-2148-1: another member's lock gives the card their name and initials; never the email", async () => {
    const card = await cardOf(owner, A.kitchen);
    expect(card?.lockHolder).toEqual({ name: 'Dana   Reyes', initials: 'DR' });
    expect(JSON.stringify(card)).not.toContain(editor.email);
  });

  it('AC-EZD-2148-1: a holder without a name gives name null and the first character of the email', async () => {
    const card = await cardOf(owner, A.primary);
    expect(card?.lockHolder).toEqual({ name: null, initials: nameless.email[0].toUpperCase() });
    expect(JSON.stringify(card)).not.toContain(nameless.email);
  });

  it("AC-EZD-2148-1: a free lock, no lock row and the viewer's own lock give no holder", async () => {
    expect(await cardOf(owner, A.guest)).not.toHaveProperty('lockHolder');
    expect(await cardOf(owner, A.hall)).not.toHaveProperty('lockHolder');
    expect(await cardOf(editorS, A.kitchen)).not.toHaveProperty('lockHolder');
  });

  it('AC-EZD-2148-2: listLockHolders reads the same holders for the cards on screen', async () => {
    const all = [A.kitchen, A.primary, A.guest, A.hall, A.laundry];
    expect(await listLockHolders(typed(owner), all)).toEqual({
      [A.kitchen]: { name: 'Dana   Reyes', initials: 'DR' },
      [A.primary]: { name: null, initials: nameless.email[0].toUpperCase() },
    });
    expect(await listLockHolders(typed(editorS), all)).toEqual({
      [A.primary]: { name: null, initials: nameless.email[0].toUpperCase() },
    });
    // A taken and a released lock show on the next read.
    await setHolder(tenantA, A.hall, editor.appUserId);
    await setHolder(tenantA, A.kitchen, null);
    expect(Object.keys(await listLockHolders(typed(owner), [A.kitchen, A.hall]))).toEqual([A.hall]);
    await setHolder(tenantA, A.hall, null);
    await setHolder(tenantA, A.kitchen, editor.appUserId);
  });

  it("AC-EZD-2148-3: another company never reads this company's holders, by list or by id", async () => {
    expect(await listLockHolders(typed(outsiderS), [A.kitchen, A.primary])).toEqual({});
    const page = await listProjects(typed(outsiderS), { tab: 'all', sort: 'edited', after: null });
    expect(page.items.map((i) => i.id)).not.toContain(A.kitchen);
    expect(JSON.stringify(page)).not.toContain('Dana');
    // And this company never reads the other company's holder.
    expect(await listLockHolders(typed(owner), [B.kitchen])).toEqual({});
  });

  it("AC-EZD-2148-3: a holder who is not a member of the viewer's company is never named", async () => {
    await setHolder(tenantA, A.laundry, outsider.appUserId);
    expect(await cardOf(owner, A.laundry)).not.toHaveProperty('lockHolder');
    expect(await listLockHolders(typed(owner), [A.laundry])).toEqual({});
    await setHolder(tenantA, A.laundry, null);
  });

  it('more than 500 ids is refused by the database', async () => {
    const ids = Array.from({ length: 501 }, () => crypto.randomUUID());
    await expect(listLockHolders(typed(owner), ids)).rejects.toMatchObject({ code: '22023' });
  });

  it('AC-EZD-2148-2, -3: a holder change pushes project_lock.changed { projectId } to members in scope only', async () => {
    const sql = harnessSql();
    const listedIn = await listedViewer(tenantA, [A.kitchen]);
    const listedOut = await listedViewer(tenantA, [A.hall]);
    const otherB = await viewerMember(tenantB);
    const ownerId = (
      await sql<{ id: string }[]>`
      select u.id from public.app_user u join public.membership m on m.user_id = u.id
      where m.tenant_id = ${tenantA}::uuid and u.name = 'Pat Owner'`
    )[0].id;
    // The mark goes over as text: sent as a timestamptz, the driver cuts it to the millisecond, and the pushes
    // of the step before, made in that same millisecond, would count again (EZD-2115).
    const recipients = async (since: string) =>
      sql<{ topic: string; payload: Record<string, unknown> }[]>`
        select topic, payload from realtime.messages
        where event = 'project_lock.changed' and inserted_at >= ${since}::text::timestamptz
          and payload ->> 'projectId' = ${A.kitchen}`;
    const now = async () => (await sql<{ t: string }[]>`select clock_timestamp()::text as t`)[0].t;

    // Released (update to no holder), then taken by another member (update), then the same holder again (no push).
    const t0 = await now();
    await sql`update public.edit_lock set holder_app_user_id = null, since = null where project_id = ${A.kitchen}::uuid`;
    let got = await recipients(t0);
    const expected = [ownerId, editor.appUserId, nameless.appUserId, listedIn.appUserId]
      .map((id) => `user:${id}`)
      .sort();
    expect(got.map((r) => r.topic).sort()).toEqual(expected);
    for (const r of got) {
      // realtime.send adds the message id as `id`; the trigger's own payload is the project id only.
      expect(Object.keys(r.payload).filter((k) => k !== 'id')).toEqual(['projectId']);
      expect(r.payload.projectId).toBe(A.kitchen);
    }
    const t1 = await now();
    await sql`update public.edit_lock set holder_app_user_id = ${editor.appUserId}::uuid, since = now()
      where project_id = ${A.kitchen}::uuid`;
    got = await recipients(t1);
    expect(got.map((r) => r.topic).sort()).toEqual(expected);
    const topics = got.map((r) => r.topic);
    for (const m of [listedOut, outsider, otherB])
      expect(topics).not.toContain(`user:${m.appUserId}`);
    const t2 = await now();
    await sql`update public.edit_lock set since = now(), lock_epoch = lock_epoch + 1 where project_id = ${A.kitchen}::uuid`;
    expect(await recipients(t2)).toEqual([]);
  });
});
