// EZD-1604 (AC-EZD-1604-1 "A blocked page falls back to pasted text and fills fields"; S09 Controls "Mode toggle:
// Paste text", "Chip: Paste text ... keeps the URL as source"; Permissions "Add product ... Edit catalog";
// vault/build/assumptions/EZD-1604.md Settled "Pasted text and screenshots as job input" (jobs bucket
// <tenant>/<project>/<folder>/in/, at most 100,000 characters), "Keep the URL as source"): POST /api/catalog/read-text.
// Same sign-in and mocks as read-link/route.test.ts; the job runner kick is mocked (no run starts). Expected values:
// the route header order, the job payload (catalog.read_text naming the stored text and the kept link) and the stored
// text, byte for byte.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../server/auth/supabase-server';

vi.mock('../../../../server/jobs/kick', () => ({ kickJobRunner: vi.fn() }));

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
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({ type: 'magiclink', email });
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

async function jsonOf(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const codeOf = (json: unknown) => (json as { error?: { code?: string } }).error?.code;
type JobPayload = {
  purpose: string;
  input: {
    text: { bucket: string; path: string };
    image: { bucket: string; path: string };
    mediaType?: string;
    sourceUrl: string | null;
  };
};

const LINK = 'https://www.shop.example.com/kitchen/faucets/pull-down-kitchen-faucet';
const TEXT = 'Pull-down kitchen faucet, 1 handle\nLarkspur · Model 7594-MB · Matte black\n$289.00';

async function call(json: unknown): Promise<{ res: Response; json: unknown }> {
  const route = await import('./route');
  const res = await route.POST(
    new Request('http://localhost/api/catalog/read-text', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof json === 'string' ? json : JSON.stringify(json),
    }),
  );
  return { res, json: await jsonOf(res) };
}

describe('EZD-1604 catalog read-text route', () => {
  let tenant = '';
  let other = '';
  let p1 = '';
  let p2 = '';
  let p3 = '';
  let editorId = '';
  let editor: Map<string, string>;
  let viewer: Map<string, string>;
  let listed: Map<string, string>;
  let release: () => Promise<void>;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    [p1, p2] = await createProjects(tenant, 2);
    [p3] = await createProjects(other, 1);
    const e = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, e.membershipId, ['view_projects', 'edit_catalog']);
    const v = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, v.membershipId, ['view_projects']);
    const l = await createMember({ tenantId: tenant, scope: 'listed', listed: [p2] });
    await setPermissions(tenant, l.membershipId, ['view_projects', 'edit_catalog']);
    editorId = e.appUserId;
    editor = await cookiesFor(e.email);
    viewer = await cookiesFor(v.email);
    listed = await cookiesFor(l.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    for (const t of [tenant, other]) {
      if (!t) continue;
      await harnessSql()`delete from public.job where tenant_id = ${t}::uuid`;
    }
    await release?.();
    await cleanup();
    await closeHarness();
  });

  async function jobsOf(t: string): Promise<number> {
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where tenant_id = ${t}::uuid`;
    return n;
  }

  async function jobOf(jobId: string) {
    const [job] = await harnessSql()<{ project_id: string; kind: string; payload: JobPayload; created_by: string }[]>`
      select project_id, kind, payload, created_by from public.job where id = ${jobId}::uuid`;
    return job;
  }

  async function stored(path: string): Promise<Uint8Array> {
    const { data, error } = await adminDb().storage.from('jobs').download(path);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  }

  it('401 without a session', async () => {
    expect((await call({ projectId: p1, text: TEXT })).res.status).toBe(401);
  });

  it('403 without Edit catalog', async () => {
    state.store = new Map(viewer);
    const { res, json } = await call({ projectId: p1, text: TEXT });
    expect(res.status).toBe(403);
    expect(codeOf(json)).toBe('permission_denied');
  });

  it('400 for an unreadable body, empty text and text over 100,000 characters', async () => {
    state.store = new Map(editor);
    for (const body of [
      '{',
      { projectId: p1 },
      { projectId: p1, text: '   \n ' },
      { projectId: p1, text: 'x'.repeat(100_001) },
      { projectId: p1, text: TEXT, extra: 1 },
    ]) {
      const { res, json } = await call(body);
      expect(res.status).toBe(400);
      expect(codeOf(json)).toBe('invalid_input');
    }
    expect(await jobsOf(tenant)).toBe(0);
  });

  it('400 invalid_url for a kept link that is not an http or https page link', async () => {
    state.store = new Map(editor);
    for (const sourceUrl of ['ftp://shop.example.com/p', 'javascript:alert(1)', 'https://user:pw@shop.example.com/p']) {
      const { res, json } = await call({ projectId: p1, text: TEXT, sourceUrl });
      expect(res.status).toBe(400);
      expect(codeOf(json)).toBe('invalid_url');
    }
  });

  it('404 for a project outside the listed scope; another company gets no job', async () => {
    state.store = new Map(listed);
    expect((await call({ projectId: p1, text: TEXT })).res.status).toBe(404);
    state.store = new Map(editor);
    expect([403, 404]).toContain((await call({ projectId: p3, text: TEXT })).res.status);
    expect(await jobsOf(other)).toBe(0);
  });

  it('202 stores the text in the jobs bucket and queues catalog.read_text with the kept link', async () => {
    state.store = new Map(editor);
    const { res, json } = await call({ projectId: p1, text: TEXT, sourceUrl: LINK });
    expect(res.status).toBe(202);
    const job = await jobOf((json as { jobId: string }).jobId);
    expect(job.project_id).toBe(p1);
    expect(job.kind).toBe('ai_read');
    expect(job.created_by).toBe(editorId);
    expect(job.payload.purpose).toBe('catalog.read_text');
    expect(job.payload.input.sourceUrl).toBe(LINK);
    expect(job.payload.input.text.bucket).toBe('jobs');
    expect(job.payload.input.text.path).toMatch(new RegExp(`^${tenant}/${p1}/[0-9a-f-]{36}/in/text\\.txt$`));
    expect(new TextDecoder().decode(await stored(job.payload.input.text.path))).toBe(TEXT);
  });

  it('202 with no link leaves the source empty; 100,000 characters are taken', async () => {
    state.store = new Map(editor);
    const long = 'a'.repeat(100_000);
    const { res, json } = await call({ projectId: p1, text: long });
    expect(res.status).toBe(202);
    const job = await jobOf((json as { jobId: string }).jobId);
    expect(job.payload.input.sourceUrl).toBeNull();
    expect((await stored(job.payload.input.text.path)).byteLength).toBe(100_000);
  });
});
