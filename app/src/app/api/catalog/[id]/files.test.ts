// EZD-2117 (AC-EZD-2117-1, -2; S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; Permissions
// "Add product, edit fields ...: Edit catalog"; Events emitted "catalog_item.updated"): POST and PUT
// /api/catalog/[id]/spec-sheet and POST /api/catalog/[id]/texture. Same sign-in and mocks as ./route.test.ts.
// Expected values: the route header order; 52,428,800 bytes for a spec sheet (SOURCE_MAX_BYTES, assumptions EZD-1605
// Settled "Spec sheet PDF storage") and 4,000,000 bytes for a picture; the event names the field (`specSheet`,
// `texture`), never a file name or path.
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
} from '../../../../../test-harness/rls/fixtures';
import type { SignedUpload } from '../../../../lib/storage/upload';
import { uploadFile } from '../../../../lib/storage/upload';
import { createSessionClient, type SessionCookieJar } from '../../../../server/auth/supabase-server';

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

const codeOf = (json: unknown) => (json as { error?: { code?: string } }).error?.code;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const PDF = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');

async function startSheet(id: string, body: unknown) {
  const { POST } = await import('./spec-sheet/route');
  const res = await POST(
    new Request(`http://localhost/api/catalog/${id}/spec-sheet`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params(id),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function finishSheet(id: string, body: unknown) {
  const { PUT } = await import('./spec-sheet/route');
  const res = await PUT(
    new Request(`http://localhost/api/catalog/${id}/spec-sheet`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params(id),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function sendTexture(id: string, bytes: Uint8Array | null) {
  const { POST } = await import('./texture/route');
  const form = new FormData();
  if (bytes !== null) form.set('file', new Blob([bytes as Uint8Array<ArrayBuffer>]), 'photo.png');
  const res = await POST(
    new Request(`http://localhost/api/catalog/${id}/texture`, { method: 'POST', body: form }),
    params(id),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('EZD-2117 catalog item file routes', () => {
  let tenant = '';
  let item = '';
  const ids: Record<'editor' | 'viewer' | 'stranger', string> = { editor: '', viewer: '', stranger: '' };
  const jars = new Map<string, Map<string, string>>();
  const as = (who: keyof typeof ids) => {
    state.store = new Map(jars.get(who));
  };

  const events = async () =>
    harnessSql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'catalog_item.updated' and details ->> 'itemId' = ${item}
      order by at`;

  beforeAll(async () => {
    tenant = await createTenant();
    const other = await createTenant();
    const make = async (who: keyof typeof ids, t: string, perms: Parameters<typeof setPermissions>[2]) => {
      const m = await createMember({ tenantId: t, scope: 'all' });
      await setPermissions(t, m.membershipId, perms);
      ids[who] = m.appUserId;
      jars.set(who, await cookiesFor(m.email));
    };
    await make('editor', tenant, ['view_projects', 'edit_catalog']);
    await make('viewer', tenant, ['view_projects']);
    await make('stranger', other, ['view_projects', 'edit_catalog']);
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name) values (${tenant}::uuid, 'tile', 'Zellige tile')
      returning id`;
    item = row!.id;
  }, 120000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'media' and name like ${`${tenant}/%`}`;
      if (rows.length > 0) await adminDb().storage.from('media').remove(rows.map((r) => r.name));
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('spec sheet: 401, 403 without Edit catalog, 404 for another company, 400 over 52,428,800 bytes', async () => {
    expect((await startSheet(item, { size: 100 })).status).toBe(401);
    as('viewer');
    expect((await startSheet(item, { size: 100 })).status).toBe(403);
    as('stranger');
    const foreign = await startSheet(item, { size: 100 });
    expect([foreign.status, codeOf(foreign.json)]).toEqual([404, 'catalog_item_not_found']);
    as('editor');
    expect(codeOf((await startSheet('not-a-uuid', { size: 100 })).json)).toBe('catalog_item_not_found');
    expect(codeOf((await startSheet(item, { size: 'big' })).json)).toBe('invalid_input');
    const big = await startSheet(item, { size: 52_428_801 });
    expect([big.status, codeOf(big.json)]).toEqual([400, 'file_too_large']);
  });

  it('spec sheet: start, upload, finish answers the item with its Open link and logs the field', async () => {
    as('editor');
    const started = await startSheet(item, { size: PDF.byteLength });
    expect(started.status).toBe(200);
    const upload = started.json.upload as SignedUpload;
    expect(upload.path.startsWith(`${tenant}/tenant/catalog/items/${item}/`)).toBe(true);
    await uploadFile(upload, new Blob([PDF]), { contentType: 'application/pdf' });
    const done = await finishSheet(item, { path: upload.path });
    expect(done.status).toBe(200);
    expect((done.json.item as { specSheetUrl: string }).specSheetUrl).toMatch(/^http.*\.pdf/);
    expect((await events()).map((e) => e.details)).toEqual([
      { itemId: item, category: 'tile', fields: ['specSheet'] },
    ]);
    // Another company cannot point its view at the file, nor finish on the item.
    as('stranger');
    expect((await finishSheet(item, { path: upload.path })).status).toBe(404);
  });

  it('texture: a picture becomes the thumbnail and texture; another kind is refused', async () => {
    as('editor');
    expect(codeOf((await sendTexture(item, null)).json)).toBe('invalid_input');
    const pdf = await sendTexture(item, PDF);
    expect([pdf.status, codeOf(pdf.json)]).toEqual([400, 'file_type']);
    const big = new Uint8Array(4_000_001);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const tooBig = await sendTexture(item, big);
    expect([tooBig.status, codeOf(tooBig.json)]).toEqual([400, 'file_too_large']);
    const png = new Uint8Array(
      await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 120, b: 90 } } })
        .png()
        .toBuffer(),
    );
    const saved = await sendTexture(item, png);
    expect(saved.status).toBe(200);
    const detail = saved.json.item as { thumbUrl: string; textureUrl: string };
    expect(detail.thumbUrl).toMatch(/-thumb\.webp/);
    expect(detail.textureUrl).toMatch(/-texture\.webp/);
    expect((await events()).map((e) => e.details).at(-1)).toEqual({ itemId: item, category: 'tile', fields: ['texture'] });
    as('viewer');
    expect((await sendTexture(item, png)).status).toBe(403);
  });
});
