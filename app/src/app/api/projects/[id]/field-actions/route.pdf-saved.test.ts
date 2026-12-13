// EZD-1411 (S17 Save PDF; Permissions "Save PDF: View projects (scoped to assigned projects)", Decision 6; Events
// field_pack.pdf_saved (new); vault/build/assumptions/EZD-1411.md Settled "Offline Save PDF": sent online, or queued as a
// typed action; CLAUDE.md rule 4). Set up as ./route.test.ts. A pdf_saved field action needs View projects only (a
// crew member with nothing else records it), is refused to a member Listed on another project (404) and to another
// company (404), takes only { issueId, language } (400 otherwise), and once recorded writes field_pack.pdf_saved to the
// event log once, a resend (duplicate) writing nothing more.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../e2e/fixtures/field-pack';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
import { holdJobQueueSharedForFile } from '../../../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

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

async function call(id: string, body: unknown, membership: string | null, path = '') {
  const route = path === '/photo' ? await import('./photo/route') : await import('./route');
  const req = new Request(`http://localhost/api/projects/${id}/field-actions${path}`, {
    method: 'POST',
    headers: membership === null ? {} : { 'x-ezdraft-membership': membership },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const res = await route.POST(req, { params: Promise.resolve({ id }) });
  return { res, body: (await res.json()) as Record<string, unknown> };
}

const DEVICE = '22222222-2222-4222-8222-222222222222';
const action = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  deviceId: DEVICE,
  kind: 'task_check',
  ops: { taskId: 'T1', done: true },
  baseVersionId: null,
  queuedAt: Date.UTC(2026, 10, 21, 14, 30, 0),
  photo: null,
  ...over,
});

describe('EZD-1411 pdf_saved field action', () => {
  let tenantA = '';
  let project = '';
  let issueId = '';
  let crew: { cookies: Map<string, string>; membershipId: string };
  let otherCrew: { cookies: Map<string, string>; membershipId: string };
  let crewB: { cookies: Map<string, string>; membershipId: string };

  const member = async (tenant: string, permissions: string[], listed: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'listed', listed });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return { cookies: await cookiesFor(m.email), membershipId: m.membershipId };
  };

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    let other = '';
    [project, other] = (await createProjects(tenantA, 2)) as [string, string];
    const [projectB] = (await createProjects(tenantB, 1)) as [string];
    issueId = (await seedFieldPack(harnessSql(), { tenantId: tenantA, projectId: project })).issueId;
    crew = await member(tenantA, ['view_projects'], [project]);
    otherCrew = await member(tenantA, ['view_projects'], [other]);
    crewB = await member(tenantB, ['view_projects'], [projectB]);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  const saved = (over: Record<string, unknown> = {}) =>
    action({ kind: 'pdf_saved', ops: { issueId, language: 'es' }, ...over });

  it('refuses another project, another company and ops other than { issueId, language }', async () => {
    state.store = new Map(otherCrew.cookies);
    expect((await call(project, saved(), otherCrew.membershipId)).res.status).toBe(404);
    state.store = new Map(crewB.cookies);
    expect((await call(project, saved(), crewB.membershipId)).res.status).toBe(404);
    state.store = new Map(crew.cookies);
    for (const ops of [{}, { issueId }, { issueId, language: 'fr' }, { issueId: 'x', language: 'en' }, { issueId, language: 'en', more: 1 }]) {
      const r = await call(project, saved({ ops }), crew.membershipId);
      expect(r.res.status).toBe(400);
    }
  });

  it('records Save PDF with View projects only and logs field_pack.pdf_saved once', async () => {
    state.store = new Map(crew.cookies);
    const a = saved();
    const first = await call(project, a, crew.membershipId);
    expect(first.res.status).toBe(200);
    expect(first.body.status).toBe('synced');
    const again = await call(project, a, crew.membershipId);
    expect(again.res.status).toBe(200);
    expect(again.body.status).toBe('duplicate');
    const rows = await harnessSql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log
      where tenant_id = ${tenantA}::uuid and action = 'field_pack.pdf_saved'`;
    expect(rows.map((r) => r.details)).toEqual([
      expect.objectContaining({ fieldPackIssueId: issueId, language: 'es', changeId: a.id }),
    ]);
  });
});
