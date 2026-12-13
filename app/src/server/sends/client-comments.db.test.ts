// EZD-1204 (AC-EZD-1204-1 "A client pin appears on the render in S08b"; vault/build/assumptions/EZD-1204.md Settled
// "AC added" (AC-EZD-1204-2 to -6), "Data for client comments and replies", "How the client writes", "Comment rate
// limit" (20 per link per hour), "What the client sees", "Who is told, and how" (as replaced by EZD-1201's row: the
// sender plus active members with Send to client), "The review pill", "Events"; S08b Decision 4; Q-0783; CLAUDE.md
// rule 4). On the local stack, through the client route (/api/c/[token]/comments) and members' sessions
// (20261209230000_client_comments.sql):
//   - AC-1, AC-2: a client pin posted through the link reads back in S08b's comment list (readRenderComments) as kind
//     client with the customer's name, numbered on the render;
//   - AC-3: the client read never returns a staff top-level pin (nor anything under it), but returns a staff reply in a
//     client thread under the member's first name;
//   - AC-4: one client_response notification (action commented) for the sender, one client_comment review item; a
//     reply adds no review item; resolve and delete close it;
//   - AC-5: the 21st comment within an hour answers 429;
//   - AC-6: a comment on a shared sheet stores sheet_number and pin_xy;
//   - refused: a render the link does not show, text over 1,000 characters, a reply to a staff pin; another company's
//     link and member never see or reach these comments.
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
import type { ClientComment } from '../../components/client/client-page-model';
import type { Database } from '../db/database.types';
import {
  createRenderComment,
  deleteRenderComment,
  readRenderComments,
  replyRenderComment,
  setRenderCommentResolved,
} from '../renders/comments';
import { StorageError, signedDownloadUrl } from '../storage/objects';
import { adminDb } from '../../../test-harness/rls/fixtures';
import { readOpenClientComments } from './client-comments';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;

async function post(token: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function read(token: string): Promise<{ status: number; comments: ClientComment[] }> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}/comments`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  if (res.status !== 200) return { status: res.status, comments: [] };
  return { status: 200, comments: ((await res.json()) as { comments: ClientComment[] }).comments };
}

describe('EZD-1204 client comments', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let versionA = '';
  let versionB = '';
  let renderNo = 0;
  let sender: Member;
  let viewer: Member;
  let editor: Member;
  let sViewer: Session;
  let sEditor: Session;
  let sB: Session;
  const sql = () => harnessSql();

  async function version(t: string, p: string): Promise<string> {
    const [v] = await sql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    return v!.id;
  }

  async function clientReadyRender(t: string, p: string, v: string): Promise<string> {
    const id = randomUUID();
    const dir = `${t}/${p}/${id}`;
    await sql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        output_path, preview_path, thumb_path, model_checked_at)
      values (${id}::uuid, ${t}::uuid, ${p}::uuid, ${v}::uuid, 'standard', 'Daylight', ${++renderNo}, 'client_ready',
        ${`K${String(renderNo % 100).padStart(2, '0')}`}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
        ${`${dir}/400.jpg`}, '9999-12-31T00:00:00Z')`;
    return id;
  }

  async function send(o: {
    t: string;
    p: string;
    v: string;
    renders: string[];
    by?: string;
    sheets?: string[];
  }): Promise<{ token: string; id: string }> {
    const token = randomBytes(32).toString('base64url');
    const shared = { offers: [], renders: o.renders.map((renderId) => ({ renderId, thumbPath: 'x', previewPath: 'x' })) };
    const [row] = await sql()<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared, created_by, sheet_set_kind)
      values (${o.t}::uuid, ${o.p}::uuid, ${o.v}::uuid, 'client',
        ${sql().json([{ email: 'pat@example.test', name: 'Pat Hendricks' }])},
        ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day', ${sql().json(shared)},
        ${o.by ?? null}::uuid, ${o.sheets ? 'client' : null})
      returning id`;
    if (o.sheets) {
      const result = {
        dir: `${o.t}/${o.p}/client-sheets/${row!.id}`,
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
        values (${o.t}::uuid, ${o.p}::uuid, 'client_sheet_images', ${sql().json({ sentPackageId: row!.id })},
          'done', 100, 3, ${sql().json(result)})`;
    }
    return { token, id: row!.id };
  }

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    sender = await createMember({ tenantId: tA, scope: 'all' });
    viewer = await createMember({ tenantId: tA, scope: 'all' });
    editor = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    // The sender holds View projects only (no Send to client), so the only client_response is theirs as the sender.
    await setPermissions(tA, sender.membershipId, ['view_projects']);
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    await setPermissions(tA, editor.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sViewer = await signIn(viewer.email);
    sEditor = await signIn(editor.email);
    sB = await signIn(b.email);
    await sql()`update public.app_user set name = 'Josh Bishop' where id = ${viewer.appUserId}::uuid`;
    const [cust] = await sql()<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tA}::uuid, 'Pat Hendricks', ${`pat-${randomUUID()}@example.test`}) returning id`;
    await sql()`update public.project set customer_id = ${cust!.id}::uuid where id = ${pA}::uuid`;
    versionA = await version(tA, pA);
    // The sent version is Version 1 (the notification's version label, as approve and choose word it).
    await sql()`update public.model_version set version_no = 1, is_sent = true, sent_at = now()
      where id = ${versionA}::uuid`;
    versionB = await version(tB, pB);
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1204-1, AC-EZD-1204-2: a client pin posted through the link shows on the render in S08b as a client pin with the customer name', async () => {
    const renderId = await clientReadyRender(tA, pA, versionA);
    const { token } = await send({ t: tA, p: pA, v: versionA, renders: [renderId], by: sender.appUserId });
    // A staff pin first, so the client pin is number 2 on the render (S08b numbers every pin, EZD-1112).
    const staff = await createRenderComment(db(sViewer), renderId, { x: 0.2, y: 0.2, text: 'Check the beam' });
    expect(staff.ok).toBe(true);

    const res = await post(token, { renderId, x: 0.25, y: 0.75, text: '  Can the island be 6" longer?  ' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string };

    const pins = await readRenderComments(db(sViewer), renderId);
    const pin = pins.find((c) => c.id === body.id);
    expect(pin).toMatchObject({
      n: 2,
      kind: 'client',
      author: 'Pat Hendricks',
      text: 'Can the island be 6" longer?',
      x: 0.25,
      y: 0.75,
      resolved: false,
    });
    const [row] = await sql()<{ author_user_id: string | null; sent_package_id: string | null }[]>`
      select author_user_id, sent_package_id from public.render_comment where id = ${body.id}::uuid`;
    expect(row!.author_user_id).toBeNull();
    expect(row!.sent_package_id).not.toBeNull();
    // The office list numbers it as S08b does (pin 2, after the staff pin) and links to the render view.
    const listed = (await readOpenClientComments(db(sViewer), pA)).find((c) => c.id === body.id);
    expect(listed).toMatchObject({ n: 2, href: `/projects/${pA}/renders/${renderId}`, clientName: 'Pat Hendricks' });
    // Another company's member never reads it (CLAUDE.md rule 4).
    expect(await readRenderComments(db(sB), renderId)).toEqual([]);
  });

  it('AC-EZD-1204-3: the client read never returns a staff top-level pin, but returns a staff reply in a client thread', async () => {
    const renderId = await clientReadyRender(tA, pA, versionA);
    const { token } = await send({ t: tA, p: pA, v: versionA, renders: [renderId], by: sender.appUserId });
    const staff = await createRenderComment(db(sViewer), renderId, { x: 0.1, y: 0.1, text: 'Internal note' });
    if (!staff.ok) throw new Error('staff pin');
    const res = await post(token, { renderId, x: 0.5, y: 0.5, text: 'Beams stained?' });
    const clientPin = ((await res.json()) as { id: string }).id;

    const reply = await replyRenderComment(db(sViewer), clientPin, 'Yes, to match the floor.');
    expect(reply.ok).toBe(true);
    // A member cannot reply under a staff pin (only client threads take replies).
    expect(await replyRenderComment(db(sViewer), staff.id, 'Under staff')).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    // Nor can the client.
    expect((await post(token, { parentId: staff.id, text: 'Sneaky' })).status).toBe(400);

    const { comments } = await read(token);
    const ids = comments.map((c) => c.id);
    expect(ids).toContain(clientPin);
    expect(ids).not.toContain(staff.id);
    const staffReply = comments.find((c) => reply.ok && c.id === reply.id);
    expect(staffReply).toMatchObject({ parentId: clientPin, byClient: false, name: 'Josh', text: 'Yes, to match the floor.' });
    expect(comments.find((c) => c.id === clientPin)).toMatchObject({ byClient: true, name: 'Pat Hendricks' });

    // The client replies in their own thread; S08b shows the thread under the pin, with no number of its own.
    expect((await post(token, { parentId: clientPin, text: 'Great, thanks' })).status).toBe(201);
    const pins = await readRenderComments(db(sViewer), renderId);
    expect(pins.map((p) => p.n)).toEqual([1, 2]);
    expect(pins.find((p) => p.id === clientPin)?.replies?.map((r) => r.text)).toEqual([
      'Yes, to match the floor.',
      'Great, thanks',
    ]);
  });

  it('AC-EZD-1204-4: a client comment adds one client_response commented notification for the sender and one client_comment review item', async () => {
    const renderId = await clientReadyRender(tA, pA, versionA);
    const { token } = await send({ t: tA, p: pA, v: versionA, renders: [renderId], by: sender.appUserId });
    const res = await post(token, { renderId, x: 0.3, y: 0.3, text: 'Lighter grout?' });
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;

    const notes = await sql()<{ user_id: string; payload: { action: string; version: string }; link: string }[]>`
      select user_id, payload, link from public.notification
      where tenant_id = ${tA}::uuid and kind = 'client_response' and link = ${`/projects/${pA}/renders/${renderId}`}`;
    expect(notes).toHaveLength(1);
    expect(notes[0]!.user_id).toBe(sender.appUserId);
    expect(notes[0]!.payload).toEqual({ action: 'commented', version: 'Version 1' });
    expect(notes[0]!.link).toBe(`/projects/${pA}/renders/${renderId}`);

    const items = await sql()<{ resolved_at: string | null }[]>`
      select resolved_at from public.review_item
      where project_id = ${pA}::uuid and source = 'client_comment' and source_ref = ${id}`;
    expect(items).toHaveLength(1);
    expect(items[0]!.resolved_at).toBeNull();

    // client.commented with ids and the pin, never the text.
    const [event] = await sql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log where tenant_id = ${tA}::uuid and action = 'client.commented'
        and details ->> 'commentId' = ${id}`;
    expect(event!.details).toMatchObject({ commentId: id, renderId, pin: [0.3, 0.3] });
    expect(JSON.stringify(event!.details)).not.toContain('grout');

    // A reply adds no review item.
    expect((await post(token, { parentId: id, text: 'Or darker' })).status).toBe(201);
    const [{ n }] = await sql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item where project_id = ${pA}::uuid and source = 'client_comment'
        and source_ref in (select id::text from public.render_comment where parent_id = ${id}::uuid)`;
    expect(n).toBe(0);

    // The office list shows it; Resolve (Edit model) closes the review item and takes it off the list.
    expect((await readOpenClientComments(db(sEditor), pA)).map((c) => c.id)).toContain(id);
    expect((await setRenderCommentResolved(db(sViewer), id, true)).ok).toBe(false);
    expect((await setRenderCommentResolved(db(sEditor), id, true)).ok).toBe(true);
    const [closed] = await sql()<{ resolved_at: string | null }[]>`
      select resolved_at from public.review_item
      where project_id = ${pA}::uuid and source = 'client_comment' and source_ref = ${id}`;
    expect(closed!.resolved_at).not.toBeNull();
    expect((await readOpenClientComments(db(sEditor), pA)).map((c) => c.id)).not.toContain(id);
    // A resolved client pin stays visible to the client.
    expect((await read(token)).comments.find((c) => c.id === id)?.resolved).toBe(true);

    // Delete closes a new pin's item too, and its replies go with it.
    const second = ((await (await post(token, { renderId, x: 0.6, y: 0.6, text: 'Bigger window?' })).json()) as {
      id: string;
    }).id;
    expect((await deleteRenderComment(db(sEditor), second)).ok).toBe(true);
    const [gone] = await sql()<{ resolved_at: string | null }[]>`
      select resolved_at from public.review_item
      where project_id = ${pA}::uuid and source = 'client_comment' and source_ref = ${second}`;
    expect(gone!.resolved_at).not.toBeNull();
  });

  it('AC-EZD-1204-5: comment 21 within an hour on one link answers 429', async () => {
    const renderId = await clientReadyRender(tA, pA, versionA);
    const { token } = await send({ t: tA, p: pA, v: versionA, renders: [renderId] });
    for (let i = 0; i < 20; i++) {
      expect((await post(token, { renderId, x: 0.5, y: 0.5, text: `Comment ${i + 1}` })).status).toBe(201);
    }
    const res = await post(token, { renderId, x: 0.5, y: 0.5, text: 'Comment 21' });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('client_comment_throttled');
  });

  it('AC-EZD-1204-6: a client comment on a shared sheet stores the sheet and pin_xy', async () => {
    const { token, id: sendId } = await send({ t: tA, p: pA, v: versionA, renders: [], sheets: ['A1.0', 'A2.0'] });
    const res = await post(token, { sheet: 'A2.0', x: 0.4, y: 0.6, text: 'Move the door?' });
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;
    const [row] = await sql()<
      { render_id: string | null; sheet_number: string; pin_xy: number[]; sent_package_id: string; kind: string }[]
    >`select render_id, sheet_number, pin_xy, sent_package_id, kind from public.render_comment where id = ${id}::uuid`;
    expect(row).toEqual({
      render_id: null,
      sheet_number: 'A2.0',
      pin_xy: [0.4, 0.6],
      sent_package_id: sendId,
      kind: 'client',
    });
    // A sheet the send does not share is refused.
    expect((await post(token, { sheet: 'Z9.9', x: 0.4, y: 0.6, text: 'Nope' })).status).toBe(400);
    const { comments } = await read(token);
    expect(comments.find((c) => c.id === id)).toMatchObject({ sheet: 'A2.0', renderId: null, x: 0.4, y: 0.6 });
    // The office list names the sheet and shows its page from that send (the second sheet's image, 02.webp).
    const path = `${tA}/${pA}/client-sheets/${sendId}/02.webp`;
    const up = await adminDb().storage.from('exports').upload(path, Buffer.from('RIFF'), {
      contentType: 'image/webp',
      upsert: true,
    });
    if (up.error) throw new Error(`upload failed: ${up.error.message}`);
    try {
      const office = await readOpenClientComments(db(sViewer), pA);
      const row = office.find((c) => c.id === id);
      expect(row).toMatchObject({ sheet: 'A2.0', n: 1, href: null, renderCode: null, x: 0.4, y: 0.6 });
      expect(row!.image).toMatchObject({ width: 2400, height: 1600 });
      expect(row!.image!.src).toContain('02.webp');
      // Another company's member cannot sign it (CLAUDE.md rule 4), and a send with no sheet pin stays closed.
      const refused = await signedDownloadUrl(db(sB), { bucket: 'exports', path }).then(
        () => 'signed',
        (e: unknown) => (e instanceof StorageError ? e.code : 'other'),
      );
      expect(refused).toBe('object_not_found');
      const other = await send({ t: tA, p: pA, v: versionA, renders: [], sheets: ['A1.0'] });
      const closedPath = `${tA}/${pA}/client-sheets/${other.id}/01.webp`;
      await adminDb().storage.from('exports').upload(closedPath, Buffer.from('RIFF'), { upsert: true });
      const closed = await signedDownloadUrl(db(sViewer), { bucket: 'exports', path: closedPath }).then(
        () => 'signed',
        (e: unknown) => (e instanceof StorageError ? e.code : 'other'),
      );
      expect(closed).toBe('object_not_found');
      await adminDb().storage.from('exports').remove([closedPath]);
    } finally {
      await adminDb().storage.from('exports').remove([path]);
    }
  });

  it('refuses a render the link does not show, long text, and another company reaches nothing', async () => {
    const shown = await clientReadyRender(tA, pA, versionA);
    const hidden = await clientReadyRender(tA, pA, versionA);
    const { token } = await send({ t: tA, p: pA, v: versionA, renders: [shown] });
    expect((await post(token, { renderId: hidden, x: 0.5, y: 0.5, text: 'Hi' })).status).toBe(400);
    expect((await post(token, { renderId: shown, x: 0.5, y: 0.5, text: 'x'.repeat(1001) })).status).toBe(400);
    expect((await post(token, { renderId: shown, x: 1.5, y: 0.5, text: 'Hi' })).status).toBe(400);
    expect((await post(token, { renderId: shown, x: 0.5, y: 0.5, text: 'x'.repeat(1000) })).status).toBe(201);

    // Company B's live link cannot pin company A's render, nor see A's comments.
    const renderB = await clientReadyRender(tB, pB, versionB);
    const { token: tokenB } = await send({ t: tB, p: pB, v: versionB, renders: [renderB] });
    expect((await post(tokenB, { renderId: shown, x: 0.5, y: 0.5, text: 'Hi' })).status).toBe(400);
    expect((await read(tokenB)).comments).toEqual([]);
    // Company B's member cannot read, resolve or reply to A's client pins.
    expect(await readOpenClientComments(db(sB), pA)).toEqual([]);
    const aPin = (await read(token)).comments[0]!.id;
    expect((await setRenderCommentResolved(db(sB), aPin, true)).ok).toBe(false);
    expect((await replyRenderComment(db(sB), aPin, 'Hi')).ok).toBe(false);
    // An unknown link reads 404.
    expect((await read(randomBytes(32).toString('base64url'))).status).toBe(404);
  });
});
