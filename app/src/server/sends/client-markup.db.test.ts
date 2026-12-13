// EZD-1216 (Q-0782; AC-EZD-1216-1, -2, -4; vault/build/assumptions/EZD-1216.md Settled "Client pen markup: where it is
// stored" (render_comment.strokes: at most 50 strokes of at most 2,000 points [x, y] in 0..1; strokes, text or both;
// pin_xy is the first point of the first stroke; written through EZD-1204's anon definer function behind the token
// resolver with the same rate limit; size checked on the server; cross-company database test), "What the office sees";
// CLAUDE.md rule 4). On the local stack, through the client route (/api/c/[token]/comments) and members' sessions
// (20261210010000_client_pen_markup.sql):
//   - AC-1: two strokes and a note on a shared sheet read back in the office Client comments list with both strokes
//     and the note, pinned at the first point;
//   - AC-2: strokes on a rendering read back in S08b's comment list as a client pin with the client's name;
//   - AC-4: 51 strokes, a 2,001-point stroke, a point outside 0..1, a body over the limit, strokes on a reply and a
//     markup with no strokes and no note are refused (the route, the function and the table each refuse), and the
//     21st post in an hour answers 429;
//   - another company's member never reads the strokes.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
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
import { GET, POST } from '../../app/api/c/[token]/comments/route';
import type { ClientComment, Stroke } from '../../components/client/client-page-model';
import type { Database } from '../db/database.types';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import { readRenderComments } from '../renders/comments';
import { readOpenClientComments } from './client-comments';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;

async function post(token: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': address() },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function read(token: string): Promise<ClientComment[]> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}/comments`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { comments: ClientComment[] }).comments;
}

const line = (n: number, y = 0.5): Stroke => Array.from({ length: n }, (_, i) => [Math.round((i / n) * 1e4) / 1e4, y]);

const TWO: Stroke[] = [
  [
    [0.4, 0.6],
    [0.45, 0.62],
    [0.5, 0.6],
  ],
  [
    [0.1, 0.2],
    [0.15, 0.25],
  ],
];

describe('EZD-1216 client pen markup', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let versionA = '';
  let renderNo = 0;
  let viewer: Member;
  let sViewer: Session;
  let sB: Session;
  const sql = () => harnessSql();

  async function clientReadyRender(): Promise<string> {
    const id = randomUUID();
    const dir = `${tA}/${pA}/${id}`;
    await sql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        output_path, preview_path, thumb_path, model_checked_at)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${versionA}::uuid, 'standard', 'Daylight', ${++renderNo},
        'client_ready', ${`K${String(renderNo % 100).padStart(2, '0')}`}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
        ${`${dir}/400.jpg`}, '9999-12-31T00:00:00Z')`;
    return id;
  }

  async function send(o: { renders: string[]; sheets?: string[] }): Promise<{ token: string; id: string }> {
    const token = randomBytes(32).toString('base64url');
    const shared = { offers: [], renders: o.renders.map((renderId) => ({ renderId, thumbPath: 'x', previewPath: 'x' })) };
    const [row] = await sql()<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared, created_by, sheet_set_kind)
      values (${tA}::uuid, ${pA}::uuid, ${versionA}::uuid, 'client',
        ${sql().json([{ email: 'pat@example.test', name: 'Pat Hendricks' }])},
        ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day', ${sql().json(shared)},
        ${viewer.appUserId}::uuid, ${o.sheets ? 'client' : null})
      returning id`;
    if (o.sheets) {
      const result = {
        dir: `${tA}/${pA}/client-sheets/${row!.id}`,
        sheets: o.sheets.map((number) => ({
          number,
          title: 'Floor plan',
          width: 2400,
          height: 1600,
          thumbWidth: 400,
          thumbHeight: 267,
        })),
      };
      await sql()`
        insert into public.job (tenant_id, project_id, kind, payload, status, progress, max_attempts, result)
        values (${tA}::uuid, ${pA}::uuid, 'client_sheet_images', ${sql().json({ sentPackageId: row!.id })},
          'done', 100, 3, ${sql().json(result)})`;
    }
    return { token, id: row!.id };
  }

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    await createProjects(tB, 1);
    viewer = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sViewer = await signIn(viewer.email);
    sB = await signIn(b.email);
    const [cust] = await sql()<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tA}::uuid, 'Pat Hendricks', ${`pat-${randomUUID()}@example.test`}) returning id`;
    await sql()`update public.project set customer_id = ${cust!.id}::uuid where id = ${pA}::uuid`;
    const [v] = await sql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, version_no, is_sent, sent_at)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1, 1, true, now()) returning id`;
    versionA = v!.id;
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1216-1: two strokes and a note on a shared sheet show in the office Client comments list', async () => {
    const { token } = await send({ renders: [], sheets: ['A1.0', 'A2.0'] });
    const res = await post(token, { sheet: 'A2.0', strokes: TWO, text: '  Move the door here  ' });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };

    const [row] = await sql()<{ strokes: unknown; pin_xy: number[]; text: string; kind: string }[]>`
      select strokes, pin_xy, text, kind from public.render_comment where id = ${id}::uuid`;
    expect(row).toMatchObject({ strokes: TWO, pin_xy: [0.4, 0.6], text: 'Move the door here', kind: 'client' });

    const listed = (await readOpenClientComments(db(sViewer), pA)).find((c) => c.id === id);
    expect(listed).toMatchObject({
      sheet: 'A2.0',
      n: 1,
      x: 0.4,
      y: 0.6,
      clientName: 'Pat Hendricks',
      text: 'Move the door here',
      strokes: TWO,
    });
    // The client reads its own markup back too.
    expect((await read(token)).find((c) => c.id === id)).toMatchObject({ sheet: 'A2.0', strokes: TWO, x: 0.4 });
  });

  it('AC-EZD-1216-2: strokes on a rendering read back in S08b as a client pin with the client name', async () => {
    const renderId = await clientReadyRender();
    const { token } = await send({ renders: [renderId] });
    // A markup may have no note.
    const res = await post(token, { renderId, strokes: [TWO[1]], text: '' });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const pin = (await readRenderComments(db(sViewer), renderId)).find((c) => c.id === id);
    expect(pin).toMatchObject({
      n: 1,
      kind: 'client',
      author: 'Pat Hendricks',
      text: '',
      x: 0.1,
      y: 0.2,
      strokes: [TWO[1]],
    });
    // Notification and review item as EZD-1204's client comment (Settled "What the office sees").
    const [told] = await sql()<{ n: number }[]>`
      select count(*)::int as n from public.notification
      where user_id = ${viewer.appUserId}::uuid and kind = 'client_response' and payload ->> 'action' = 'commented'
        and link = ${`/projects/${pA}/renders/${renderId}`}`;
    expect(told!.n).toBe(1);
    const [review] = await sql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item
      where project_id = ${pA}::uuid and source = 'client_comment' and source_ref = ${id} and resolved_at is null`;
    expect(review!.n).toBe(1);
    // Another company's member never reads the strokes (CLAUDE.md rule 4).
    expect(await readRenderComments(db(sB), renderId)).toEqual([]);
    const { data } = await db(sB).from('render_comment').select('id, strokes').eq('id', id);
    expect(data ?? []).toEqual([]);
  });

  it('AC-EZD-1216-4: a stroke payload over the server limit is refused', async () => {
    const renderId = await clientReadyRender();
    const { token } = await send({ renders: [renderId] });
    // Exactly at the limits it is taken: 50 strokes, one of 2,000 points.
    const atLimit = [line(2000), ...Array.from({ length: 49 }, () => line(2))];
    expect((await post(token, { renderId, strokes: atLimit, text: '' })).status).toBe(201);
    // 51 strokes.
    expect((await post(token, { renderId, strokes: Array.from({ length: 51 }, () => line(2)), text: 'x' })).status).toBe(400);
    // A stroke of 2,001 points.
    expect((await post(token, { renderId, strokes: [line(2001)], text: 'x' })).status).toBe(400);
    // A point off the image, or not a pair.
    expect((await post(token, { renderId, strokes: [[[1.5, 0.5]]], text: 'x' })).status).toBe(400);
    expect((await post(token, { renderId, strokes: [[[0.5]]], text: 'x' })).status).toBe(400);
    expect((await post(token, { renderId, strokes: [], text: 'x' })).status).toBe(400);
    // A body over 1,700,000 bytes.
    // A valid body padded with JSON whitespace, so only the size check can refuse it.
    const big = JSON.stringify({ renderId, strokes: [line(2)], text: 'x' }).replace(/}$/, `${' '.repeat(1_700_001)}}`);
    expect((await post(token, big)).status).toBe(400);
    // No strokes and no note.
    expect((await post(token, { renderId, x: 0.5, y: 0.5, text: '  ' })).status).toBe(400);
    // Strokes on a reply.
    const first = (await read(token)).find((c) => c.parentId === null)!;
    expect((await post(token, { parentId: first.id, strokes: [line(2)], text: 'x' })).status).toBe(400);

    // The function refuses what the route would have stopped (called as the signed-out client, past the route).
    const anon = createSessionClient(SIGNED_OUT_JAR);
    const call = async (strokes: unknown, parent: string | null = null) => {
      const { data, error } = await anon.rpc('add_client_comment', {
        p_token_hash: createHash('sha256').update(token).digest('hex'),
        p_render: (parent ? null : renderId) as string,
        p_sheet: null as unknown as string,
        p_parent: parent as string,
        p_x: null as unknown as number,
        p_y: null as unknown as number,
        p_text: 'x',
        p_strokes: strokes as never,
      });
      expect(error).toBeNull();
      return (data as { status: string }).status;
    };
    expect(await call(Array.from({ length: 51 }, () => line(2)))).toBe('invalid');
    expect(await call([line(2001)])).toBe('invalid');
    expect(await call([[[0.5, -0.1]]])).toBe('invalid');
    expect(await call({ not: 'a list' })).toBe('invalid');
    expect(await call([line(2)], first.id)).toBe('invalid');

    // The table refuses an oversized or misplaced stroke list even past the function.
    const insert = (strokes: unknown, kind = 'client') =>
      sql()`
        insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, client_name,
          author_user_id, text, strokes)
        values (${tA}::uuid, ${pA}::uuid, ${renderId}::uuid, array[0.5, 0.5]::double precision[], ${kind},
          ${kind === 'client' ? 'Pat' : null}, null, 'x', ${sql().json(strokes as never)})`;
    await expect(insert(Array.from({ length: 51 }, () => line(2)))).rejects.toThrow(/render_comment_strokes/);
    await expect(insert([line(2001)])).rejects.toThrow(/render_comment_strokes/);
    await expect(insert([[[0.5, 2]]])).rejects.toThrow(/render_comment_strokes/);
    await expect(insert([line(2)], 'internal')).rejects.toThrow(/render_comment_strokes_owner/);
    // Empty text needs strokes.
    await expect(
      sql()`
        insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, client_name, text)
        values (${tA}::uuid, ${pA}::uuid, ${renderId}::uuid, array[0.5, 0.5]::double precision[], 'client', 'Pat', '')`,
    ).rejects.toThrow(/render_comment_text_check/);
  });

  it('AC-EZD-1216-4: markups count in the link\'s comment limit (21st in an hour answers 429)', async () => {
    const renderId = await clientReadyRender();
    const { token } = await send({ renders: [renderId] });
    for (let i = 0; i < 20; i++) {
      expect((await post(token, { renderId, strokes: [line(3)], text: '' })).status).toBe(201);
    }
    const res = await post(token, { renderId, strokes: [line(3)], text: '' });
    expect(res.status).toBe(429);
  });
});
