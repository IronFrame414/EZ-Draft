// EZD-3135b (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
// approves matches what was modeled"; AC-EZD-3135b-1, AC-EZD-3135b-3; CLAUDE.md rule 4). Against the local database,
// through the client page's routes (GET and POST /api/c/[token]/surfaces):
//   - AC-1: the page reads the send's frozen surfaces in their frozen order, each with its room, part, the
//     selection's name, the color's swatch or a signed link to the image, and no approval; approving one shows it
//     approved and leaves the others open, also on a fresh read;
//   - AC-3: the answer holds no cost, price, supplier or link field (and no selection id), and not the supplier's
//     address the selection holds;
//   - the link's own refusals (unknown, not on the send, a bad body, revoked, expired); client_surfaces is anon only
//     behind the gate header;
//   - rule 4: another company's live link reads none of these surfaces and cannot sign their image, even when its own
//     send names that path; an image path no frozen surface names is never signed.
// Expected values: the frozen entries this file writes, never a run of the code.
import { randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import {
  adminDb,
  anonDb,
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../test-harness/rls/fixtures';
import { GET, POST } from '../../app/api/c/[token]/surfaces/route';
import type { ClientSurface } from '../../components/client/client-page-model';
import { createSessionClient } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { MONEY_FIELDS } from '../db/money-fields';
import { StorageError, signedDownloadUrl } from '../storage/objects';
import { newClientToken } from './token';

const norm = (k: string) => k.toLowerCase().replace(/[_-]/g, '');
const MONEY_KEYS = new Set(MONEY_FIELDS.flatMap((f) => [norm(f.column), ...f.responseKeys.map(norm)]));
const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const SUPPLIER_LINK = 'https://supplier-shop.example.test/item/4410';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}

const get = (token: string) =>
  GET(new Request(`http://localhost:3000/api/c/${token}/surfaces`, { headers: { 'x-forwarded-for': address() } }), {
    params: Promise.resolve({ token }),
  });

const post = (token: string, body: unknown) =>
  POST(
    new Request(`http://localhost:3000/api/c/${token}/surfaces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );

async function surfaces(token: string): Promise<ClientSurface[]> {
  const res = await get(token);
  expect(res.status).toBe(200);
  return ((await res.json()) as { surfaces: ClientSurface[] }).surfaces;
}

const signedOut = () =>
  createSessionClient({ getAll: () => [], set: () => {}, isHttps: () => false }) as unknown as SupabaseClient<Database>;

async function signCode(client: SupabaseClient<Database>, path: string): Promise<string> {
  try {
    await signedDownloadUrl(client, { bucket: 'media', path });
    return 'signed';
  } catch (e) {
    return e instanceof StorageError ? e.code : 'other';
  }
}

describe('EZD-3135b client surface approval page (database)', () => {
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let sendA = '';
  let tokenA = '';
  let tokenB = '';
  let doorPath = '';
  let strayPath = '';
  let paint = '';
  let door = '';
  let releaseQueue: (() => Promise<void>) | undefined;
  const sql = () => harnessSql();

  const room = randomUUID();
  const cabinet = randomUUID();
  const wall = randomUUID();
  const band = randomUUID();

  async function send(t: string, p: string, shared: unknown): Promise<{ id: string; token: string }> {
    const [v] = await sql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    const token = newClientToken();
    const [sp] = await sql()<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared)
      values (${t}::uuid, ${p}::uuid, ${v!.id}::uuid, 'client', '["rosa@example.test"]'::jsonb, ${token.hash},
        now() + interval '7 days', ${sql().json(shared as never)}) returning id`;
    return { id: sp!.id, token: token.token };
  }

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    // EZD-2232: the image sits in its own row's folder, so the row id is picked first.
    door = randomUUID();
    doorPath = `${tA}/${pA}/selections/${door}/door.webp`;
    strayPath = `${tA}/${pA}/selections/${randomUUID()}/other.webp`;
    for (const path of [doorPath, strayPath]) {
      const up = await adminDb().storage.from('media').upload(path, JPEG, { contentType: 'image/webp', upsert: true });
      if (up.error) throw new Error(`upload failed: ${up.error.message}`);
    }
    const [a] = await sql()<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tA}::uuid, ${pA}::uuid, 'color', 'Alabaster',
        ${sql().json({ brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'eggshell' })}) returning id`;
    paint = a!.id;
    await sql()`
      insert into public.material_selection (id, tenant_id, project_id, kind, name, data)
      values (${door}::uuid, ${tA}::uuid, ${pA}::uuid, 'product_image', 'Shaker door, white',
        ${sql().json({ imagePath: doorPath, width: 24, height: 30, productName: 'Shaker 24', link: SUPPLIER_LINK })})`;
    // The frozen list as freeze_send_surfaces writes it (EZD-3135a): two Kitchen surfaces, then one with no room.
    const a1 = await send(tA, pA, {
      surfaces: [
        { objectId: room, slotKey: 'floor', room: 'Kitchen', label: 'Floor', selectionId: paint, name: 'Alabaster',
          kind: 'color', swatch: '#EDEAE0', thumbPath: null },
        { objectId: cabinet, slotKey: 'fronts', room: 'Kitchen', label: 'Cabinet B24, Fronts', selectionId: door,
          name: 'Shaker door, white', kind: 'product_image', swatch: null, thumbPath: doorPath },
        { objectId: wall, slotKey: `faces.left.${band}`, room: null, label: 'Wall, Left face, band 1',
          selectionId: paint, name: 'Alabaster', kind: 'color', swatch: '#EDEAE0', thumbPath: null },
      ],
    });
    sendA = a1.id;
    tokenA = a1.token;
    // Company B's own live send, whose frozen list names company A's image path.
    const b1 = await send(tB, pB, {
      surfaces: [
        { objectId: randomUUID(), slotKey: 'fronts', room: 'Bath', label: 'Cabinet, Fronts', selectionId: randomUUID(),
          name: 'Borrowed door', kind: 'product_image', swatch: null, thumbPath: doorPath },
      ],
    });
    tokenB = b1.token;
  }, 180000);

  afterAll(async () => {
    try {
      await adminDb().storage.from('media').remove([doorPath, strayPath]);
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('AC-EZD-3135b-1 the page lists the frozen surfaces with name and swatch or image, none approved', async () => {
    const list = await surfaces(tokenA);
    expect(list.map((s) => ({ ...s, thumb: s.thumb === null ? null : 'link' }))).toEqual([
      { objectId: room, slotKey: 'floor', room: 'Kitchen', label: 'Floor', name: 'Alabaster', kind: 'color',
        swatch: '#EDEAE0', thumb: null, approvedAt: null },
      { objectId: cabinet, slotKey: 'fronts', room: 'Kitchen', label: 'Cabinet B24, Fronts',
        name: 'Shaker door, white', kind: 'product_image', swatch: null, thumb: 'link', approvedAt: null },
      { objectId: wall, slotKey: `faces.left.${band}`, room: null, label: 'Wall, Left face, band 1',
        name: 'Alabaster', kind: 'color', swatch: '#EDEAE0', thumb: null, approvedAt: null },
    ]);
    expect(list[1]!.thumb).toMatch(/\/storage\/v1\/object\/sign\/media\/.+door\.webp\?token=/);
  });

  it('AC-EZD-3135b-1 approving one surface shows it approved and leaves the others open', async () => {
    const res = await post(tokenA, { objectId: cabinet, slotKey: 'fronts' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { approval: { objectId: string; slotKey: string; approvedAt: string } };
    expect(body.approval).toEqual({ objectId: cabinet, slotKey: 'fronts', approvedAt: expect.any(String) });
    const list = await surfaces(tokenA);
    expect(list.map((s) => [s.slotKey, s.approvedAt === null ? 'open' : 'approved'])).toEqual([
      ['floor', 'open'],
      ['fronts', 'approved'],
      [`faces.left.${band}`, 'open'],
    ]);
    expect(Date.parse(list[1]!.approvedAt!)).toBe(Date.parse(body.approval.approvedAt));
    // The row names the frozen selection.
    const [row] = await sql()<{ selection_id: string }[]>`
      select selection_id from public.surface_approval where sent_package_id = ${sendA}::uuid`;
    expect(row!.selection_id).toBe(door);
  });

  it('AC-EZD-3135b-3 the answers hold no cost, price, supplier or link field', async () => {
    const res = await get(tokenA);
    const text = await res.text();
    const keys = keysOf(JSON.parse(text)).map(norm);
    expect(keys.filter((k) => MONEY_KEYS.has(k))).toEqual([]);
    for (const k of keys) {
      for (const word of ['price', 'cost', 'supplier', 'link', 'brand', 'productname', 'selectionid', 'thumbpath'])
        expect(k).not.toContain(word);
    }
    expect(text).not.toContain('supplier-shop.example.test');
    expect(text).not.toContain(paint);
    // EZD-2232: the image sits in its own selection's folder, so the signed picture link names that folder, as every
    // path the app writes always has; outside the picture link the selection id is still not sent.
    const withoutThumbs = JSON.stringify(
      (JSON.parse(text) as { surfaces: Record<string, unknown>[] }).surfaces.map((x) => ({ ...x, thumb: null })),
    );
    expect(withoutThumbs).not.toContain(door);
    const approve = await (await post(tokenA, { objectId: room, slotKey: 'floor' })).json();
    expect(keysOf(approve).sort()).toEqual(['approval', 'approvedAt', 'objectId', 'slotKey']);
  });

  it('EZD-3135b the link refuses an unknown token, a surface not on the send and a bad body', async () => {
    expect((await post(newClientToken().token, { objectId: room, slotKey: 'floor' })).status).toBe(404);
    expect((await get(newClientToken().token)).status).toBe(404);
    expect((await post(tokenA, { objectId: room, slotKey: 'ceiling' })).status).toBe(400);
    expect((await post(tokenA, { objectId: randomUUID(), slotKey: 'floor' })).status).toBe(400);
    expect((await post(tokenA, { objectId: room, slotKey: 'floor', selectionId: door })).status).toBe(400);
    expect((await post(tokenA, { objectId: 'not-a-uuid', slotKey: 'floor' })).status).toBe(400);
    expect((await post(tokenA, '{')).status).toBe(400);
  });

  it('EZD-3135b client_surfaces is anon only and needs the gate header', async () => {
    const hash = newClientToken().hash;
    const noGate = await anonDb({ gate: false }).rpc('client_surfaces', { p_token_hash: hash });
    expect(noGate.error?.code).toBe('42501');
    const direct = await anonDb({ gate: false }).rpc('client_surface_image_readable', { p_name: doorPath });
    expect(direct.error).not.toBeNull();
    expect(await signCode(anonDb({ gate: false }) as unknown as SupabaseClient<Database>, doorPath)).not.toBe(
      'signed',
    );
  });

  it('rule 4: another company reads none of these surfaces and cannot sign their image; stray paths never sign', async () => {
    const theirs = await surfaces(tokenB);
    expect(theirs.map((s) => s.name)).toEqual(['Borrowed door']);
    expect(JSON.stringify(theirs)).not.toContain(room);
    // Company B's send names company A's path, but the path is not in B's folder: no link.
    expect(theirs[0]!.thumb).toBeNull();
    // While A's link is live its frozen image signs; a file no frozen surface names never does.
    expect(await signCode(signedOut(), doorPath)).toBe('signed');
    expect(await signCode(signedOut(), strayPath)).toBe('object_not_found');
    // Once A's link is revoked, only B's live send names the path, and B is another company.
    await sql()`update public.sent_package set revoked_at = now() where id = ${sendA}::uuid`;
    expect(await signCode(signedOut(), doorPath)).toBe('object_not_found');
    expect((await get(tokenA)).status).toBe(404);
    expect((await post(tokenA, { objectId: room, slotKey: 'floor' })).status).toBe(404);
    // Expired: the page's answer is the expired one with the company name.
    await sql()`update public.sent_package set revoked_at = null, created_at = now() - interval '31 days',
      expires_at = now() - interval '1 minute' where id = ${sendA}::uuid`;
    expect((await get(tokenA)).status).toBe(410);
    expect((await post(tokenA, { objectId: wall, slotKey: `faces.left.${band}` })).status).toBe(404);
    expect(await signCode(signedOut(), doorPath)).toBe('object_not_found');
  });
});
