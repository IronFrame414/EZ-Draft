// EZD-1411 (S17 Save PDF; Permissions "Save PDF: View projects (scoped to assigned projects)", Decision 6;
// vault/build/assumptions/EZD-1411.md Settled "Offline Save PDF", wording row "{project name} field pack {label}.pdf";
// CLAUDE.md rule 4). next/headers is mocked and members sign in as in ../../../issue/route.test.ts. Expected values: the
// route order (401 signed out, 403 without View projects, 404 for a bad id, a project out of scope, another company,
// an unknown language or an issue of another project), 409 pdf_not_ready before the job wrote the file, then 200
// application/pdf as an attachment named "<project> field pack Version 2.pdf"; Spanish asked of an issue made in
// English only answers the English file.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../../../../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../../../../server/auth/supabase-server';

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.store].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: unknown) => {
      const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
      if (value === '' || maxAge === 0) state.store.delete(name);
      else state.store.set(name, value);
    },
  }),
  headers: async () => new Headers(),
}));

function jarOver(store: Map<string, string>): SessionCookieJar {
  return {
    getAll: () => [...store].map(([name, value]) => ({ name, value })),
    set: (name, value, options) => {
      if (value === '' || options?.maxAge === 0) store.delete(name);
      else store.set(name, value);
    },
    isHttps: () => false,
  };
}

async function cookiesFor(email: string): Promise<Map<string, string>> {
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({
    type: 'magiclink',
    email,
  });
  if (linkError || !link.properties) throw new Error(`generateLink failed: ${linkError?.message}`);
  const store = new Map<string, string>();
  const { error } = await createSessionClient(jarOver(store)).auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (error) throw new Error(`verifyOtp failed: ${error.message}`);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return store;
}

async function get(id: string, issueId: string, lang: string) {
  const route = await import('./route');
  return route.GET(new Request(`http://localhost/api/projects/${id}/field-pack/pdf/${issueId}/${lang}`), {
    params: Promise.resolve({ id, issueId, lang }),
  });
}

const PDF = new TextEncoder().encode('%PDF-1.7\n% EZD-1411 route test\n%%EOF\n');

describe('EZD-1411 GET /api/projects/[id]/field-pack/pdf/[issueId]/[lang]', () => {
  let tenantA = '';
  let project = '';
  let other = '';
  let projectB = '';
  let issueId = '';
  let otherIssue = '';
  let jobId = '';
  let projectName = '';
  let crew = new Map<string, string>();
  let otherCrew = new Map<string, string>();
  let noView = new Map<string, string>();
  let officeB = new Map<string, string>();
  const paths: string[] = [];
  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenantA = await createTenant();
    const tenantB = await createTenant();
    [project, other] = (await createProjects(tenantA, 2)) as [string, string];
    [projectB] = (await createProjects(tenantB, 1)) as [string];
    const c = await createMember({ tenantId: tenantA, scope: 'listed', listed: [project] });
    await setPermissions(tenantA, c.membershipId, ['view_projects', 'check_off_tasks']);
    crew = await cookiesFor(c.email);
    const oc = await createMember({ tenantId: tenantA, scope: 'listed', listed: [other] });
    await setPermissions(tenantA, oc.membershipId, ['view_projects']);
    otherCrew = await cookiesFor(oc.email);
    const nv = await createMember({ tenantId: tenantA, scope: 'listed', listed: [project] });
    await setPermissions(tenantA, nv.membershipId, ['check_off_tasks']);
    noView = await cookiesFor(nv.email);
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, b.membershipId, ['view_projects']);
    officeB = await cookiesFor(b.email);
    const sql = harnessSql();
    issueId = (await seedFieldPack(sql, { tenantId: tenantA, projectId: project, versionNo: 2 })).issueId;
    otherIssue = (await seedFieldPack(sql, { tenantId: tenantA, projectId: other })).issueId;
    const [row] = await sql<{ pdf_job_id: string; name: string }[]>`
      select i.pdf_job_id, p.name from public.field_pack_issue i join public.project p on p.id = i.project_id
      where i.id = ${issueId}::uuid`;
    jobId = row!.pdf_job_id;
    projectName = row!.name;
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('exports').remove(paths);
      await cleanup();
      await closeHarness();
    } finally {
      await release();
    }
  });

  it('401 signed out, 403 without View projects, 404 for a bad id, out of scope, another company or language', async () => {
    expect((await get(project, issueId, 'en')).status).toBe(401);
    state.store = new Map(noView);
    expect((await get(project, issueId, 'en')).status).toBe(403);
    state.store = new Map(crew);
    expect((await get('not-a-uuid', issueId, 'en')).status).toBe(404);
    expect((await get(project, 'not-a-uuid', 'en')).status).toBe(404);
    expect((await get(project, issueId, 'fr')).status).toBe(404);
    // An issue of another project, named under this one.
    expect((await get(project, otherIssue, 'en')).status).toBe(404);
    state.store = new Map(otherCrew);
    expect((await get(project, issueId, 'en')).status).toBe(404);
    state.store = new Map(officeB);
    expect((await get(project, issueId, 'en')).status).toBe(404);
    state.store = new Map(crew);
    const cross = await get(projectB, issueId, 'en');
    expect(cross.status).toBe(404);
  });

  it('409 pdf_not_ready before the job wrote the file', async () => {
    state.store = new Map(crew);
    const r = await get(project, issueId, 'en');
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: { code: 'pdf_not_ready', message_key: 'error.pdf_not_ready' } });
  });

  it('200 the issued PDF as an attachment; Spanish falls back to the English file', async () => {
    const path = `${tenantA}/${project}/${jobId}/field-pack-en.pdf`;
    const { error } = await adminDb()
      .storage.from('exports')
      .upload(path, PDF, { contentType: 'application/pdf', upsert: true });
    expect(error).toBeNull();
    paths.push(path);
    state.store = new Map(crew);
    for (const lang of ['en', 'es']) {
      const r = await get(project, issueId, lang);
      expect(r.status).toBe(200);
      expect(r.headers.get('Content-Type')).toBe('application/pdf');
      expect(r.headers.get('Cache-Control')).toBe('no-store');
      expect(r.headers.get('Content-Language')).toBe('en');
      const name = `${projectName} field pack Version 2.pdf`;
      expect(r.headers.get('Content-Disposition')).toBe(
        `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      );
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(PDF);
    }
  });
});
