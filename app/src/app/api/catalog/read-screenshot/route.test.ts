// EZD-1604 (AC-EZD-1604-2 "A pasted screenshot fills fields from the stub"; S09 Controls "Mode toggle: Screenshot",
// "Chip: Upload screenshot"; Decision 2; Permissions "Add product ... Edit catalog"; vault/build/assumptions/EZD-1604.md
// Settled "Pasted text and screenshots as job input" (type by signature, server re-encode dropping EXIF and GPS);
// 05-screens.md#Q-0637 (the server takes at most 4,000,000 bytes of JPEG by its first bytes and re-encodes it)):
// POST /api/catalog/read-screenshot. Same sign-in and mocks as read-link/route.test.ts; the job runner kick is mocked.
// Expected values: the route header order, the job payload (catalog.read_screenshot, image/jpeg) and a stored copy with
// no EXIF or GPS.
import sharp from 'sharp';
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

async function jpegWithGps(): Promise<Buffer> {
  return sharp({ create: { width: 640, height: 400, channels: 3, background: '#335577' } })
    .withExif({ IFD0: { Copyright: 'EZD-1604 test' }, IFD3: { GPSLatitudeRef: 'N', GPSLongitudeRef: 'W' } })
    .jpeg()
    .toBuffer();
}

async function call(fields: Record<string, string | Blob> | null, raw?: RequestInit): Promise<{ res: Response; json: unknown }> {
  const route = await import('./route');
  let init: RequestInit;
  if (fields === null) init = raw!;
  else {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    init = { body: form };
  }
  const res = await route.POST(new Request('http://localhost/api/catalog/read-screenshot', { method: 'POST', ...init }));
  return { res, json: await jsonOf(res) };
}

const jpegBlob = (b: Uint8Array) => new Blob([new Uint8Array(b)], { type: 'image/jpeg' });

describe('EZD-1604 catalog read-screenshot route', () => {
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
    const jpeg = await jpegWithGps();
    expect((await call({ projectId: p1, screenshot: jpegBlob(jpeg) })).res.status).toBe(401);
  });

  it('403 without Edit catalog', async () => {
    state.store = new Map(viewer);
    const jpeg = await jpegWithGps();
    const { res, json } = await call({ projectId: p1, screenshot: jpegBlob(jpeg) });
    expect(res.status).toBe(403);
    expect(codeOf(json)).toBe('permission_denied');
  });

  it('400 invalid_input for JSON, no file, an empty file or one over 4,000,000 bytes', async () => {
    state.store = new Map(editor);
    const cases: [Record<string, string | Blob> | null, RequestInit?][] = [
      [null, { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: p1 }) }],
      [{ projectId: p1 }],
      [{ projectId: 'nope', screenshot: jpegBlob(await jpegWithGps()) }],
      [{ projectId: p1, screenshot: jpegBlob(new Uint8Array(0)) }],
      [{ projectId: p1, screenshot: jpegBlob(new Uint8Array(4_000_001).fill(0xff)) }],
    ];
    for (const [fields, raw] of cases) {
      const { res, json } = await call(fields, raw);
      expect(res.status).toBe(400);
      expect(codeOf(json)).toBe('invalid_input');
    }
    expect(await jobsOf(tenant)).toBe(0);
  });

  it('400 screenshot_unreadable for a file that is not a JPEG by its first bytes, or a broken JPEG', async () => {
    state.store = new Map(editor);
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#000' } }).png().toBuffer();
    for (const bytes of [png, Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02])]) {
      // The declared type is ignored: only the bytes count.
      const { res, json } = await call({ projectId: p1, screenshot: jpegBlob(bytes) });
      expect(res.status).toBe(400);
      expect(codeOf(json)).toBe('screenshot_unreadable');
    }
    expect(await jobsOf(tenant)).toBe(0);
  });

  it('400 invalid_url for a kept link that is not an http or https page link', async () => {
    state.store = new Map(editor);
    const { res, json } = await call({ projectId: p1, sourceUrl: 'ftp://x.example/p', screenshot: jpegBlob(await jpegWithGps()) });
    expect(res.status).toBe(400);
    expect(codeOf(json)).toBe('invalid_url');
  });

  it('404 for a project outside the listed scope; another company gets no job', async () => {
    const jpeg = await jpegWithGps();
    state.store = new Map(listed);
    expect((await call({ projectId: p1, screenshot: jpegBlob(jpeg) })).res.status).toBe(404);
    state.store = new Map(editor);
    expect([403, 404]).toContain((await call({ projectId: p3, screenshot: jpegBlob(jpeg) })).res.status);
    expect(await jobsOf(other)).toBe(0);
  });

  it('202 stores a re-encoded JPEG with no EXIF or GPS and queues catalog.read_screenshot', async () => {
    const jpeg = await jpegWithGps();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    state.store = new Map(editor);
    const { res, json } = await call({ projectId: p1, sourceUrl: LINK, screenshot: jpegBlob(jpeg) });
    expect(res.status).toBe(202);
    const job = await jobOf((json as { jobId: string }).jobId);
    expect(job.project_id).toBe(p1);
    expect(job.kind).toBe('ai_read');
    expect(job.created_by).toBe(editorId);
    expect(job.payload.purpose).toBe('catalog.read_screenshot');
    expect(job.payload.input.mediaType).toBe('image/jpeg');
    expect(job.payload.input.sourceUrl).toBe(LINK);
    expect(job.payload.input.image.bucket).toBe('jobs');
    expect(job.payload.input.image.path).toMatch(new RegExp(`^${tenant}/${p1}/[0-9a-f-]{36}/in/screenshot\\.jpg$`));
    const copy = await stored(job.payload.input.image.path);
    expect([...copy.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const meta = await sharp(copy).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect([meta.width, meta.height]).toEqual([640, 400]);
  });

  it('202 with no link leaves the source empty', async () => {
    state.store = new Map(editor);
    const { res, json } = await call({ projectId: p1, screenshot: jpegBlob(await jpegWithGps()) });
    expect(res.status).toBe(202);
    expect((await jobOf((json as { jobId: string }).jobId)).payload.input.sourceUrl).toBeNull();
  });
});
