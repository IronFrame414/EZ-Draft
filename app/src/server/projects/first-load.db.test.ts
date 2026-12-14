// EZD-2157 (AC-EZD-2157-2, -4). Expected values: fixture S (app/test-harness/projects-fixture.ts) and EZD-117a D1,
// D2, D4 (projects.db.test.ts: the counts of fixture S, the `edited` order P4 P1 P2 P3 P5 P6, a listed member's
// two projects P4 P3; Q-0201 archived never listed; Q-0202 scope); architecture "Projects page" (48 per page,
// PROJECT_PAGE_SIZE). AC-EZD-2157-2: the server's first page and counts equal what the client loader's first
// requests give for the same user, read here the way the routes read them (the loader's own URLs through the
// routes' parsers). AC-EZD-2157-4: two companies; neither read holds the other company's projects. Calls go
// through the gated serverDb of `signIn` (RLS applies).
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { seedFixtureS, seedGenerated, type FixtureKey } from '../../../test-harness/projects-fixture';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { projectCountsUrl, projectsUrl } from '../../lib/projects/projects';
import { createProjectListStore } from '../../lib/projects/projects-store';
import { readFirstProjectCounts, readFirstProjectPage } from './first-load';
import { countProjects, listProjects, parseProjectListQuery, parseProjectSearch } from './projects';

const typed = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const paramsOf = (url: string) => new URL(url, 'http://localhost').searchParams;

// What the browser got on first load before this ticket: the store's first requests, answered as the routes do.
async function clientFirstLoad(s: Session) {
  const store = createProjectListStore({
    fetchPage: () => new Promise(() => {}),
    fetchCounts: () => new Promise(() => {}),
  });
  const { tab, sort, search } = store.get();
  const listParams = paramsOf(projectsUrl({ tab, sort, after: null, ...(search ? { search } : {}) }));
  const query = parseProjectListQuery(listParams);
  const q = parseProjectSearch(listParams);
  if (query === null || q === null) throw new Error('first load query refused');
  const countsSearch = parseProjectSearch(paramsOf(projectCountsUrl(search || undefined)));
  if (countsSearch === null) throw new Error('first load counts query refused');
  return {
    page: await listProjects(typed(s), query, q),
    counts: await countProjects(typed(s), countsSearch),
  };
}

describe('EZD-2157 the server first page and counts', () => {
  let P: Record<FixtureKey, string>;
  let otherIds: string[] = [];
  let owner: Session;
  let listed: Session;
  let other: Session;
  let big: Session;

  beforeAll(async () => {
    const tenant = await createTenant();
    P = await seedFixtureS(tenant);
    const m1 = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m1.membershipId, ['view_projects']);
    owner = await signIn(m1.email);
    const m2 = await createMember({ tenantId: tenant, scope: 'listed', listed: [P.P3, P.P4] });
    await setPermissions(tenant, m2.membershipId, ['view_projects']);
    listed = await signIn(m2.email);

    const otherTenant = await createTenant();
    otherIds = (await createProjects(otherTenant, 2)).map((id) => String(id));
    const m3 = await createMember({ tenantId: otherTenant, scope: 'all' });
    await setPermissions(otherTenant, m3.membershipId, ['view_projects']);
    other = await signIn(m3.email);

    const bigTenant = await createTenant();
    await seedGenerated(bigTenant, 60);
    const m4 = await createMember({ tenantId: bigTenant, scope: 'all' });
    await setPermissions(bigTenant, m4.membershipId, ['view_projects']);
    big = await signIn(m4.email);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-2157-2 fixture S: the projects, their order and the counts, equal to the client loader first load', async () => {
    const page = await readFirstProjectPage(typed(owner));
    const counts = await readFirstProjectCounts(typed(owner));
    expect(page.items.map((i) => i.id)).toEqual([P.P4, P.P1, P.P2, P.P3, P.P5, P.P6]);
    expect(page.next).toBeNull();
    expect(counts).toEqual({
      all: 6,
      draft: 2,
      client_review: 1,
      permit_submitted: 1,
      approved: 1,
      in_build: 1,
      complete: 0,
      archived: 1,
    });
    const client = await clientFirstLoad(owner);
    expect(page).toEqual(client.page);
    expect(counts).toEqual(client.counts);
  });

  it('AC-EZD-2157-2 60 projects: the first 48 and the cursor of the next page, equal to the client loader first load', async () => {
    const page = await readFirstProjectPage(typed(big));
    expect(page.items).toHaveLength(48);
    expect(page.next).not.toBeNull();
    expect((await readFirstProjectCounts(typed(big))).all).toBe(60);
    const client = await clientFirstLoad(big);
    expect(page).toEqual(client.page);
    // Scrolling goes on from the server cursor through the route's parser: the other 12, none repeated.
    const more = parseProjectListQuery(
      paramsOf(projectsUrl({ tab: 'all', sort: 'edited', after: page.next })),
    );
    expect(more).not.toBeNull();
    const second = await listProjects(typed(big), more!);
    expect(second.items).toHaveLength(12);
    expect(second.next).toBeNull();
    const firstIds = new Set(page.items.map((i) => i.id));
    expect(second.items.filter((i) => firstIds.has(i.id))).toEqual([]);
  });

  it('AC-EZD-2157-2 a listed member: only the listed projects, equal to the client loader first load', async () => {
    const page = await readFirstProjectPage(typed(listed));
    const counts = await readFirstProjectCounts(typed(listed));
    expect(page.items.map((i) => i.id)).toEqual([P.P4, P.P3]);
    expect(counts).toMatchObject({ all: 2, draft: 1, in_build: 1, archived: 0 });
    const client = await clientFirstLoad(listed);
    expect(page).toEqual(client.page);
    expect(counts).toEqual(client.counts);
  });

  it('AC-EZD-2157-4 two companies: each server read holds only its own company projects', async () => {
    const mine = await readFirstProjectPage(typed(owner));
    const theirs = await readFirstProjectPage(typed(other));
    expect(otherIds).toHaveLength(2);
    expect(theirs.items.map((i) => i.id).sort()).toEqual([...otherIds].sort());
    expect((await readFirstProjectCounts(typed(other))).all).toBe(2);
    const fixtureIds = new Set(Object.values(P));
    expect(theirs.items.filter((i) => fixtureIds.has(i.id))).toEqual([]);
    expect(mine.items.filter((i) => otherIds.includes(i.id))).toEqual([]);
    // The other company's two projects are not in the first company's counts.
    expect((await readFirstProjectCounts(typed(owner))).all).toBe(6);
  });
});
