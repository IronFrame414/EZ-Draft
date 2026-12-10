// EZD-1414 on the local stack (AC-EZD-1414-1 "A flagged conflict appears in the review pill and opens its location";
// vault/build/assumptions/EZD-1414.md Settled "The list": the field_conflict notification opens the list; "How a
// conflict leaves the list": "Mark resolved" (Edit model, no lock) sets field_pin status resolved and resolves its
// review item; CLAUDE.md rule 4: one company cannot read or change another company's rows).
// Expected values come from the action sent (as EZD-1407's test): points (15, 24) and (51, 24) are 36" apart on the
// drawing, the crew measured 36 1/4" (36.25), so the delta is 0.25 and the pin sits at their middle, (33, 24).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { syncFieldAction, type SyncBody } from '../outbox/field-actions';
import type { DbClient } from '../storage/objects';
import { readFieldConflicts, resolveFieldConflict } from './conflicts';

const DEVICE = '66666666-6666-4666-8666-666666666666';
const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

type Who = { session: Session; appUserId: string };
const db = (w: Who) => w.session.serverDb as never;

async function memberWith(
  tenant: string,
  permissions: string[],
  scope: { listed: string[] } | 'all' = 'all',
): Promise<Who> {
  const m = await createMember(
    scope === 'all' ? { tenantId: tenant, scope: 'all' } : { tenantId: tenant, scope: 'listed', listed: scope.listed },
  );
  await setPermissions(tenant, m.membershipId, permissions as never);
  return { session: await signIn(m.email), appUserId: m.appUserId };
}

const pinOf = async (id: string) =>
  (await harnessSql()<{ status: string }[]>`select status from public.field_pin where id = ${id}::uuid`)[0]!.status;

const openItems = async (projectId: string) =>
  (
    await harnessSql()<{ source_ref: string }[]>`
      select source_ref from public.review_item
      where project_id = ${projectId}::uuid and source = 'field_conflict' and resolved_at is null`
  ).map((r) => r.source_ref);

const pillCount = async (projectId: string) =>
  (await harnessSql()<{ n: number }[]>`select open_items_count as n from public.project where id = ${projectId}::uuid`)[0]!
    .n;

type Rpc = (fn: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
const rpc = (w: Who): Rpc => w.session.serverDb.rpc.bind(w.session.serverDb) as unknown as Rpc;

let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-1414 Field conflicts list', () => {
  let tA = '';
  let pA = '';
  let pA2 = '';
  let issue = '';
  let crew: Who;
  let office: Who;
  let viewer: Who;
  let officeElsewhere: Who;
  let other: Who;

  /** The crew flags a conflict; answers its pin id. */
  const flag = async (): Promise<string> => {
    const body: SyncBody = {
      id: crypto.randomUUID(),
      deviceId: DEVICE,
      kind: 'conflict_flag',
      ops: {
        issueId: issue,
        roomId: null,
        objectId: null,
        a: { x: 15, y: 24 },
        b: { x: 51, y: 24 },
        measured: 36.25,
        drawing: 36,
        note: 'Sink base is wider than drawn',
      },
      baseVersionId: null,
      queuedAt: Date.now(),
      photo: null,
    };
    expect(await syncFieldAction(db(crew) as DbClient, pA, body)).toMatchObject({ ok: true, status: 'synced' });
    return (await harnessSql()<{ id: string }[]>`select id from public.field_pin where change_id = ${body.id}::uuid`)[0]!
      .id;
  };

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    crew = await memberWith(tA, CREW);
    office = await memberWith(tA, ['view_projects', 'edit_model']);
    viewer = await memberWith(tA, ['view_projects']);
    officeElsewhere = await memberWith(tA, ['view_projects', 'edit_model'], { listed: [pA2] });
    await harnessSql()`update public.app_user set name = 'Luis Ortega' where id = ${crew.appUserId}::uuid`;
    issue = (await seedFieldPack(harnessSql(), { tenantId: tA, projectId: pA })).issueId;
    const tB = await createTenant();
    await createProjects(tB, 1);
    other = await memberWith(tB, ['view_projects', 'edit_model', ...CREW]);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1414-1 a flagged conflict is on the pill and the list, and its notification opens the list', async () => {
    const before = await pillCount(pA);
    const id = await flag();
    expect(await openItems(pA)).toContain(id);
    expect(await pillCount(pA)).toBe(before + 1);

    const links = await harnessSql()<{ link: string }[]>`
      select link from public.notification
      where project_id = ${pA}::uuid and user_id = ${office.appUserId}::uuid and kind = 'field_conflict'`;
    expect(links.map((l) => l.link)).toContain(`/projects/${pA}?review=field-conflicts`);

    const view = await readFieldConflicts(db(office), pA);
    expect(view.conflicts.find((c) => c.id === id)).toMatchObject({
      objectId: null,
      object: { kind: 'none' },
      measured: 36.25,
      drawing: 36,
      delta: 0.25,
      xy: { x: 33, y: 24 },
      note: 'Sink base is wider than drawn',
      photoUrl: null,
      flaggedBy: 'Luis Ortega',
    });
    // Another company's member sees none of it.
    expect((await readFieldConflicts(db(other), pA)).conflicts).toEqual([]);
  });

  it('Mark resolved needs Edit model and the project in scope; another company cannot resolve it', async () => {
    const id = await flag();
    const before = await pillCount(pA);
    expect((await rpc(viewer)('resolve_field_conflict', { p_project: pA, p_pin: id })).error?.code).toBe('42501');
    expect((await rpc(officeElsewhere)('resolve_field_conflict', { p_project: pA, p_pin: id })).error?.code).toBe(
      'P0002',
    );
    expect((await rpc(other)('resolve_field_conflict', { p_project: pA, p_pin: id })).error?.code).toBe('P0002');
    expect(await resolveFieldConflict(db(viewer), pA, id)).toEqual({ ok: false, code: 'permission_denied' });
    expect(await resolveFieldConflict(db(other), pA, id)).toEqual({ ok: false, code: 'not_found' });
    // Members cannot write the pin straight (no update policy).
    await office.session.serverDb.from('field_pin').update({ status: 'resolved' } as never).eq('id', id);
    expect(await pinOf(id)).toBe('open');
    expect(await openItems(pA)).toContain(id);
    expect(await pillCount(pA)).toBe(before);
  });

  it('Mark resolved takes the conflict off the list and the pill; a second press changes nothing', async () => {
    const id = await flag();
    const before = await pillCount(pA);
    expect(await resolveFieldConflict(db(office), pA, id)).toEqual({ ok: true });
    expect(await pinOf(id)).toBe('resolved');
    expect(await openItems(pA)).not.toContain(id);
    expect(await pillCount(pA)).toBe(before - 1);
    expect((await readFieldConflicts(db(office), pA)).conflicts.map((c) => c.id)).not.toContain(id);

    const again = await rpc(office)('resolve_field_conflict', { p_project: pA, p_pin: id });
    expect(again.data).toEqual({ status: 'resolved' });
    expect(await pillCount(pA)).toBe(before - 1);
  });

  it('only conflict pins of the project are resolved', async () => {
    const [note] = await harnessSql()<{ id: string }[]>`
      insert into public.field_pin (tenant_id, project_id, xy, kind, note, created_by, created_at)
      values (${tA}::uuid, ${pA}::uuid, '{"x":1,"y":2}', 'note', 'Photo note', ${crew.appUserId}::uuid, now())
      returning id`;
    expect((await rpc(office)('resolve_field_conflict', { p_project: pA, p_pin: note!.id })).error?.code).toBe('P0002');
    const id = await flag();
    expect((await rpc(office)('resolve_field_conflict', { p_project: pA2, p_pin: id })).error?.code).toBe('P0002');
    expect(await pinOf(id)).toBe('open');
  });
});
