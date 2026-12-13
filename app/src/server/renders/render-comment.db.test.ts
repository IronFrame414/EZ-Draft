// EZD-1112 (AC-EZD-1112-1 "A pin added by a view-only user saves"; S08b Permissions "Add comment pin: View projects. No
// edit lock needed"; S08b Controls "Add comment pin ... Pins numbered in order", "Resolve / delete comment: Author or
// Edit model"; S08b Decision 8; vault/build/assumptions/EZD-1112.md Settled "Pins": "pin_xy as fractions 0-1 of the
// image, numbered by creation order per render. Insert needs View projects and no lock; resolve or delete: the author,
// or Edit model; delete is a hard delete ... render.comment_created goes to the event log only"; CLAUDE.md rule 4).
// On the local stack with members' sessions (20261208210000_render_comment_write.sql):
// - a member holding only View projects adds a pin while another member holds the project's edit lock; it is stored
//   as theirs, internal, at the fractions given, and render.comment_created is in the event log on the project;
// - pins are numbered 1, 2, 3 in creation order, and the next pin after a delete takes the next number in order;
// - refused: no View projects, a listed member without the project, another company's member (and that member never
//   reads the pins), a position outside the image, empty text;
// - resolve and delete: the author and a member with Edit model may; another view-only member may not; another
//   company's member cannot reach the pin; delete leaves no row.
import { randomUUID } from 'node:crypto';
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
import type { Database } from '../db/database.types';
import {
  createRenderComment,
  deleteRenderComment,
  forViewer,
  readRenderComments,
  setRenderCommentResolved,
} from './comments';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1112 render comment pins', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let renderId = '';
  let viewer: Member;
  let other: Member;
  let editor: Member;
  let sViewer: Session;
  let sOther: Session;
  let sEditor: Session;
  let sNone: Session;
  let sListed: Session;
  let sB: Session;

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = await createProjects(tA, 2);
    viewer = await createMember({ tenantId: tA, scope: 'all' });
    other = await createMember({ tenantId: tA, scope: 'all' });
    editor = await createMember({ tenantId: tA, scope: 'all' });
    const none = await createMember({ tenantId: tA, scope: 'all' });
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pA2!] });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    await setPermissions(tA, other.membershipId, ['view_projects']);
    await setPermissions(tA, editor.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tA, none.membershipId, ['run_fast_renders']);
    await setPermissions(tA, listed.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'edit_model']);
    sViewer = await signIn(viewer.email);
    sOther = await signIn(other.email);
    sEditor = await signIn(editor.email);
    sNone = await signIn(none.email);
    sListed = await signIn(listed.email);
    sB = await signIn(b.email);

    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    renderId = randomUUID();
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, output_path,
        preview_path, thumb_path)
      values (${renderId}::uuid, ${tA}::uuid, ${pA}::uuid, ${v!.id}::uuid, 'fast', 1, 'needs_review',
        ${`${tA}/${pA}/${renderId}/full.png`}, ${`${tA}/${pA}/${renderId}/1600.jpg`},
        ${`${tA}/${pA}/${renderId}/400.jpg`})`;
    // Another member holds the project's edit lock: a pin needs no lock (S08b Permissions, Decision 8).
    await sql`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
      values (${pA}::uuid, ${tA}::uuid, ${editor.appUserId}::uuid, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id, since = now()`;
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1112-1: a pin added by a view-only user saves (no edit lock), with render.comment_created logged', async () => {
    const r = await createRenderComment(db(sViewer), renderId, {
      x: 0.46,
      y: 0.63,
      text: '  Island reads too long.  ',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [row] = await harnessSql()<
      {
        tenant_id: string;
        project_id: string;
        render_id: string;
        pin_xy: number[];
        kind: string;
        author_user_id: string;
        client_name: string | null;
        text: string;
        resolved: boolean;
      }[]
    >`select tenant_id, project_id, render_id, pin_xy, kind, author_user_id, client_name, text, resolved
      from public.render_comment where id = ${r.id}::uuid`;
    expect(row).toEqual({
      tenant_id: tA,
      project_id: pA,
      render_id: renderId,
      pin_xy: [0.46, 0.63],
      kind: 'internal',
      author_user_id: viewer.appUserId,
      client_name: null,
      text: 'Island reads too long.',
      resolved: false,
    });
    const events = await harnessSql()<
      { action: string; object_type: string; object_id: string; details: unknown }[]
    >`
      select action, object_type, object_id, details from public.event_log
      where tenant_id = ${tA}::uuid and action = 'render.comment_created' and details ->> 'commentId' = ${r.id}`;
    expect(events).toEqual([
      {
        action: 'render.comment_created',
        object_type: 'project',
        object_id: pA,
        details: { renderId, commentId: r.id },
      },
    ]);
    // The view-only member reads it back as theirs.
    const list = forViewer(await readRenderComments(db(sViewer), renderId), {
      appUserId: viewer.appUserId,
      editModel: false,
    });
    expect(list.map((c) => [c.n, c.x, c.y, c.text, c.kind, c.canModerate])).toEqual([
      [1, 0.46, 0.63, 'Island reads too long.', 'internal', true],
    ]);
    expect(list[0]).not.toHaveProperty('authorUserId');
    // S08b Comment pin "author": the member's name, or their email when they have none.
    const [u] = await harnessSql()<{ name: string | null; email: string }[]>`
      select name, email from public.app_user where id = ${viewer.appUserId}::uuid`;
    expect(list[0]!.author).toBe(u!.name?.trim() ? u!.name.trim() : u!.email);
  });

  it('pins are numbered in creation order; a delete renumbers the later ones in order', async () => {
    const two = await createRenderComment(db(sOther), renderId, {
      x: 0.71,
      y: 0.27,
      text: 'Hood should be plaster',
    });
    const three = await createRenderComment(db(sViewer), renderId, {
      x: 0,
      y: 1,
      text: 'Corner pin',
    });
    expect(two.ok && three.ok).toBe(true);
    const before = await readRenderComments(db(sViewer), renderId);
    expect(before.map((c) => [c.n, c.text])).toEqual([
      [1, 'Island reads too long.'],
      [2, 'Hood should be plaster'],
      [3, 'Corner pin'],
    ]);
    if (!two.ok) return;
    expect(await deleteRenderComment(db(sOther), two.id)).toEqual({ ok: true });
    const after = await readRenderComments(db(sViewer), renderId);
    expect(after.map((c) => [c.n, c.text])).toEqual([
      [1, 'Island reads too long.'],
      [2, 'Corner pin'],
    ]);
    const [gone] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render_comment where id = ${two.id}::uuid`;
    expect(gone!.n).toBe(0);
  });

  it('refused: no View projects, a project out of scope, another company, a point off the image, empty text', async () => {
    const pin = { x: 0.5, y: 0.5, text: 'Refused' };
    expect(await createRenderComment(db(sNone), renderId, pin)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await createRenderComment(db(sListed), renderId, pin)).toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(await createRenderComment(db(sB), renderId, pin)).toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(await createRenderComment(db(sViewer), renderId, { ...pin, x: 1.01 })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(await createRenderComment(db(sViewer), renderId, { ...pin, y: -0.01 })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(await createRenderComment(db(sViewer), renderId, { ...pin, text: '   ' })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    // Another company and an out-of-scope member read none of the pins.
    expect(await readRenderComments(db(sB), renderId)).toEqual([]);
    expect(await readRenderComments(db(sListed), renderId)).toEqual([]);
    // The member's own table write is refused: the functions are the only path.
    const direct = await db(sViewer)
      .from('render_comment')
      .insert({
        tenant_id: tA,
        project_id: pA,
        render_id: renderId,
        pin_xy: [0.5, 0.5],
        kind: 'internal',
        author_user_id: viewer.appUserId,
        text: 'Direct',
      });
    expect(direct.error).not.toBeNull();
    const [n] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render_comment where text in ('Refused', 'Direct')`;
    expect(n!.n).toBe(0);
  });

  it('resolve and delete: the author or Edit model; not another view-only member or another company', async () => {
    const mine = await createRenderComment(db(sViewer), renderId, {
      x: 0.2,
      y: 0.2,
      text: 'Check grout colour',
    });
    if (!mine.ok) throw new Error(mine.code);
    expect(await setRenderCommentResolved(db(sOther), mine.id, true)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await deleteRenderComment(db(sOther), mine.id)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await setRenderCommentResolved(db(sB), mine.id, true)).toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(await deleteRenderComment(db(sB), mine.id)).toEqual({ ok: false, code: 'not_found' });
    expect(await deleteRenderComment(db(sListed), mine.id)).toEqual({
      ok: false,
      code: 'not_found',
    });
    // Another member sees it but may not change it.
    const seen = forViewer(await readRenderComments(db(sOther), renderId), {
      appUserId: other.appUserId,
      editModel: false,
    });
    expect(seen.find((c) => c.id === mine.id)?.canModerate).toBe(false);

    expect(await setRenderCommentResolved(db(sViewer), mine.id, true)).toEqual({
      ok: true,
      resolved: true,
    });
    expect(
      (await readRenderComments(db(sViewer), renderId)).find((c) => c.id === mine.id)?.resolved,
    ).toBe(true);
    expect(await setRenderCommentResolved(db(sEditor), mine.id, false)).toEqual({
      ok: true,
      resolved: false,
    });
    expect(
      (await readRenderComments(db(sViewer), renderId)).find((c) => c.id === mine.id)?.resolved,
    ).toBe(false);
    expect(await deleteRenderComment(db(sEditor), mine.id)).toEqual({ ok: true });
    const [n] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render_comment where id = ${mine.id}::uuid`;
    expect(n!.n).toBe(0);
    expect(await deleteRenderComment(db(sEditor), mine.id)).toEqual({
      ok: false,
      code: 'not_found',
    });
  });
});
