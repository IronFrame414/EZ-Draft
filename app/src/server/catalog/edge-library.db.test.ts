// EZD-1617 (S15e Decision 3 "The edge profile library (eased, bevel, half bullnose, full bullnose, ogee, mitered apron,
// custom: name and section drawing) is managed here"; vault/build/assumptions/EZD-1617.md Settled "Edge profile
// library": the six standard profiles are fixed; "Custom profile" adds one with Name, Thickness and Radius; "A custom
// profile offered on any top cannot be removed ('Offered on {n} tops in {m} projects')"; Settled "S04b reads it": a
// custom profile added in Settings appears in Edit offered edges (the library read); CLAUDE.md rule 4: one company
// never changes another company's profiles). Calls go through the gated serverDb.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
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
import type { Database } from '../db/database.types';
import { customSectionSvg } from '../../lib/catalog/edge-library';
import {
  addEdgeProfile,
  deleteEdgeProfile,
  edgeProfileUsage,
  listEdgeProfiles,
  updateEdgeProfile,
} from '../countertops/edge-profiles';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const PIECE_1 = '11111111-1111-4111-8111-111111111111';
const PIECE_2 = '22222222-2222-4222-8222-222222222222';

describe('EZD-1617 edge profile library writes', () => {
  let tenantA = '';
  let tenantB = '';
  let projects: string[] = [];
  let owner: Session; // settings_catalog, company A
  let viewer: Session; // view_projects only, company A
  let ownerB: Session; // settings_catalog, company B

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    projects = await createProjects(tenantA, 2);
    const m1 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m1.membershipId, ['view_projects', 'settings_catalog']);
    owner = await signIn(m1.email);
    const m2 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m2.membershipId, ['view_projects']);
    viewer = await signIn(m2.email);
    const m3 = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, m3.membershipId, ['view_projects', 'settings_catalog']);
    ownerB = await signIn(m3.email);
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  const input = (name: string) => ({ name, thickness: 1.25, radius: 0.625, sectionSvg: customSectionSvg(1.25, 0.625) });

  it('a custom profile added in Settings is in the library (Edit offered edges reads it), after the seven', async () => {
    const added = await addEdgeProfile(db(owner), input('Hendricks bullnose'));
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.tenantId).toBe(tenantA);
    expect(added.profile).toMatchObject({ name: 'Hendricks bullnose', custom: true, thickness: 1.25, radius: 0.625 });
    expect(added.profile.key).toMatch(/^custom_[0-9a-f]{12}$/);
    // Another member of the company (View projects, as Edit offered edges) reads it.
    const lib = await listEdgeProfiles(db(viewer));
    expect(lib.map((p) => p.name)).toEqual([
      'Eased',
      'Bevel',
      'Half bullnose',
      'Full bullnose',
      'Ogee',
      'Mitered apron',
      'Custom',
      'Hendricks bullnose',
    ]);
    expect(lib.map((p) => p.custom)).toEqual([false, false, false, false, false, false, true, true]);
  });

  it('a repeated name is refused, ignoring case; without settings_catalog every write is refused', async () => {
    expect(await addEdgeProfile(db(owner), input('hendricks BULLNOSE'))).toEqual({ ok: false, code: 'name_taken' });
    expect(await addEdgeProfile(db(viewer), input('Other'))).toEqual({ ok: false, code: 'permission_denied' });
    const lib = await listEdgeProfiles(db(owner));
    const custom = lib.find((p) => p.key === 'custom')!;
    expect(await updateEdgeProfile(db(viewer), custom.id, { name: 'X' })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await deleteEdgeProfile(db(viewer), custom.id)).toEqual({ ok: false, code: 'permission_denied' });
  });

  it('the six standard profiles are fixed: no rename, redraw or removal', async () => {
    const lib = await listEdgeProfiles(db(owner));
    const eased = lib.find((p) => p.key === 'eased')!;
    expect(await updateEdgeProfile(db(owner), eased.id, { name: 'Soft' })).toEqual({
      ok: false,
      code: 'standard_profile',
    });
    expect(await deleteEdgeProfile(db(owner), eased.id)).toEqual({ ok: false, code: 'standard_profile' });
    const [row] = await harnessSql()<{ name: string }[]>`select name from public.edge_profile where id = ${eased.id}::uuid`;
    expect(row?.name).toBe('Eased');
  });

  it('a custom profile is renamed and redrawn; null fields are kept', async () => {
    const lib = await listEdgeProfiles(db(owner));
    const custom = lib.find((p) => p.key === 'custom')!;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="M0 10 H60 V30 H0 Z"/></svg>';
    const r = await updateEdgeProfile(db(owner), custom.id, { name: 'Waterfall', sectionSvg: svg });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.profile).toMatchObject({ name: 'Waterfall', sectionSvg: svg, thickness: null, radius: null });
    const t = await updateEdgeProfile(db(owner), custom.id, { thickness: 1.5 });
    expect(t.ok && t.profile).toMatchObject({ name: 'Waterfall', sectionSvg: svg, thickness: 1.5 });
    expect(await updateEdgeProfile(db(owner), custom.id, { thickness: 13 })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
  });

  it("another company cannot change or remove company A's profiles", async () => {
    const lib = await listEdgeProfiles(db(owner));
    const mine = lib.find((p) => p.name === 'Hendricks bullnose')!;
    expect(await updateEdgeProfile(db(ownerB), mine.id, { name: 'Taken' })).toEqual({ ok: false, code: 'not_found' });
    expect(await deleteEdgeProfile(db(ownerB), mine.id)).toEqual({ ok: false, code: 'not_found' });
    const [row] = await harnessSql()<{ name: string }[]>`select name from public.edge_profile where id = ${mine.id}::uuid`;
    expect(row?.name).toBe('Hendricks bullnose');
    // Company B's library is its own seven.
    expect((await listEdgeProfiles(db(ownerB))).map((p) => p.name)).not.toContain('Hendricks bullnose');
    expect(await edgeProfileUsage(db(ownerB))).toEqual({});
  });

  it('a custom profile offered on tops cannot be removed (3 tops in 2 projects); once withdrawn it is removed', async () => {
    const lib = await listEdgeProfiles(db(owner));
    const mine = lib.find((p) => p.name === 'Hendricks bullnose')!;
    const eased = lib.find((p) => p.key === 'eased')!;
    const offer = (project: string, piece: string) => harnessSql()`
      insert into public.selection_offer (tenant_id, project_id, kind, subject_id, choices, price_deltas)
      values (${tenantA}::uuid, ${project}::uuid, 'edge_profile', ${piece}::uuid,
        array[${eased.id}::uuid, ${mine.id}::uuid], array[0, 25]::numeric[])`;
    await offer(projects[0]!, PIECE_1);
    await offer(projects[0]!, PIECE_2);
    await offer(projects[1]!, PIECE_1);

    expect((await edgeProfileUsage(db(owner)))[mine.id]).toEqual({ tops: 3, projects: 2 });
    expect(await deleteEdgeProfile(db(owner), mine.id)).toEqual({
      ok: false,
      code: 'profile_in_use',
      tops: 3,
      projects: 2,
    });

    await harnessSql()`delete from public.selection_offer where tenant_id = ${tenantA}::uuid`;
    expect(await deleteEdgeProfile(db(owner), mine.id)).toEqual({ ok: true, tenantId: tenantA });
    expect((await listEdgeProfiles(db(owner))).map((p) => p.id)).not.toContain(mine.id);
  });

  it('members still write no profile row directly (RLS)', async () => {
    const before = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.edge_profile where tenant_id = ${tenantA}::uuid`;
    await db(owner)
      .from('edge_profile')
      .insert({ tenant_id: tenantA, key: 'custom_000000000000', name: 'Direct', section_svg: '<svg/>', position: 9 });
    const lib = await listEdgeProfiles(db(owner));
    await db(owner).from('edge_profile').update({ name: 'Direct' }).eq('id', lib[0]!.id);
    const after = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.edge_profile where tenant_id = ${tenantA}::uuid`;
    expect(after[0]?.n).toBe(before[0]?.n);
    const [first] = await harnessSql()<{ name: string }[]>`select name from public.edge_profile where id = ${lib[0]!.id}::uuid`;
    expect(first?.name).toBe('Eased');
  });
});
