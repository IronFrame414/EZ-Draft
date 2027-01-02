// EZD-3135a (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
// approves matches what was modeled"; AC-EZD-3135a-1..3; CLAUDE.md rule 4). Against the local database:
//   - AC-1: a client send freezes one entry per filled slot of its version (object id, slot key, room and label,
//     selection id, name, kind, swatch or image path) and no cost, price, supplier or link field; an empty slot, a
//     slot whose selection is gone and a demo object give none; the table check refuses any other key;
//   - AC-2: approve_surface with a live token and a frozen surface stores one row (a second approval keeps it); an
//     expired, revoked or wrong token, or a surface not in the list, is refused and stores nothing; anon only, behind
//     the gate header;
//   - AC-3: no member of either company reads, inserts, changes or deletes a row directly; project_surface_approvals
//     answers the company's own project and null for the other company's.
// Expected values: the ticket's frozen fields, the EZD-3125 slot wording (Floor, Fronts, "{face}, band {n}") and this
// ticket's label rule ("{object}, {part}", assumptions EZD-3135a), never a run of the code.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import type { Database } from '../db/database.types';
import { sendToClient } from './sends';
import { approveSurface, listSurfaceApprovals, type FrozenSurface } from './surfaces';
import { hashClientToken, newClientToken } from './token';

const SENDER = ['view_projects', 'edit_model', 'send_to_client'] as const;
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const SUPPLIER_LINK = 'https://supplier-shop.example.test/item/4410';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const tokenOf = (link: string) => link.split('/').pop() as string;

type Shared = { surfaces?: FrozenSurface[] } & Record<string, unknown>;

describe('EZD-3135a surface approval (database)', () => {
  let tenant = '';
  let other = '';
  let project = '';
  let otherProject = '';
  let s: Session;
  let theirs: Session;
  let releaseQueue: (() => Promise<void>) | undefined;

  const room = randomUUID();
  const demoRoom = randomUUID();
  const cabinet = randomUUID();
  const wall = randomUUID();
  const band = randomUUID();
  const gone = randomUUID();
  let paint = '';
  let door = '';
  let tile = '';
  let doorPath = '';
  let tilePath = '';

  let sendId = '';
  let tokenHash = '';
  let shared: Shared = {};

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    [project] = await createProjects(tenant, 1);
    [otherProject] = await createProjects(other, 1);
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Rosa Diaz', 'rosa@example.test') returning id`;
    await sql`update public.project set customer_id = ${c.id}::uuid where id = ${project}::uuid`;

    // The project's own floor: a model object's level is a floor object of the project.
    const [floor] = await sql<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    const LEVEL = floor.object_id;

    // EZD-2232: each image sits in its own row's folder, so the row ids are picked first.
    door = randomUUID();
    tile = randomUUID();
    doorPath = `${tenant}/${project}/selections/${door}/door.jpg`;
    tilePath = `${tenant}/${project}/selections/${tile}/tile.jpg`;
    const [a] = await sql<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tenant}::uuid, ${project}::uuid, 'color', 'Alabaster',
        ${sql.json({ brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'eggshell' })}) returning id`;
    paint = a.id;
    await sql`
      insert into public.material_selection (id, tenant_id, project_id, kind, name, data)
      values (${door}::uuid, ${tenant}::uuid, ${project}::uuid, 'product_image', 'Shaker door, white',
        ${sql.json({ imagePath: doorPath, width: 24, height: 30, productName: 'Shaker 24', link: SUPPLIER_LINK })})`;
    await sql`
      insert into public.material_selection (id, tenant_id, project_id, kind, name, data)
      values (${tile}::uuid, ${tenant}::uuid, ${project}::uuid, 'tile_plank', 'Subway 3x6',
        ${sql.json({ imagePath: tilePath, width: 3, length: 6, pattern: 'offset', groutWidth: 0.125, groutColor: '#FFFFFF' })})`;

    // Kitchen: 0..120 by 0..120 on LEVEL. Its floor holds the paint, its ceiling is empty, its base trim names a
    // selection that is gone. The cabinet stands inside; the wall runs +x along y = 0, so its left face looks in.
    const kitchen = {
      status: 'new',
      level: LEVEL,
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 120 },
          { x: 0, y: 120 },
        ],
      },
      attributes: {
        name: 'Kitchen',
        materials: { floor: { selectionId: paint }, trim_base: { selectionId: gone } },
      },
    };
    const demo = {
      status: 'demo',
      level: LEVEL,
      geometry: {
        boundary: [
          { x: 200, y: 0 },
          { x: 300, y: 0 },
          { x: 300, y: 100 },
          { x: 200, y: 100 },
        ],
      },
      attributes: { name: 'Old pantry', materials: { floor: { selectionId: paint } } },
    };
    const box = {
      status: 'new',
      level: LEVEL,
      geometry: {
        host: { kind: 'run', runId: randomUUID() },
        offset: 0,
        position: { x: 60, y: 60 },
      },
      attributes: {
        code: 'B24',
        width: 24,
        depth: 24,
        materials: { fronts: { selectionId: door } },
      },
    };
    const wallData = {
      status: 'new',
      level: LEVEL,
      geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
      attributes: { faces: { left: [{ id: band, selectionId: tile }], right: [] } },
    };
    await sql`insert into public.model_object (tenant_id, project_id, object_id, type, schema_version, data, updated_seq)
      values (${tenant}::uuid, ${project}::uuid, ${room}::uuid, 'room', 1, ${sql.json(kitchen)}, 1),
             (${tenant}::uuid, ${project}::uuid, ${demoRoom}::uuid, 'room', 1, ${sql.json(demo)}, 2),
             (${tenant}::uuid, ${project}::uuid, ${cabinet}::uuid, 'cabinet_box', 1, ${sql.json(box)}, 3),
             (${tenant}::uuid, ${project}::uuid, ${wall}::uuid, 'wall', 1, ${sql.json(wallData)}, 4)`;

    const sender = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, sender.membershipId, [...SENDER]);
    s = await signIn(sender.email);
    const them = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, them.membershipId, [...SENDER]);
    theirs = await signIn(them.email);

    const out = await sendToClient(
      db(s),
      { projectId: project, note: null },
      { env: ENV, kick: () => {}, requestIp: async () => null },
    );
    if (!out.ok) throw new Error(`send failed: ${out.code}`);
    sendId = out.send.id;
    tokenHash = hashClientToken(tokenOf(out.send.link));
    const [row] = await sql<{ shared: Shared }[]>`
      select shared from public.sent_package where id = ${sendId}::uuid`;
    shared = row.shared ?? {};
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  const count = async (): Promise<number> => {
    const rows = await harnessSql()<{ n: string }[]>`
      select count(*)::text as n from public.surface_approval where sent_package_id = ${sendId}::uuid`;
    return Number(rows[0].n);
  };

  it('AC-EZD-3135a-1 a client send freezes one entry per filled slot, with no cost, price or supplier field', () => {
    const surfaces = [...(shared.surfaces ?? [])].sort((a, b) =>
      a.slotKey.localeCompare(b.slotKey),
    );
    expect(surfaces).toEqual([
      {
        objectId: wall,
        slotKey: `faces.left.${band}`,
        room: 'Kitchen',
        label: 'Wall, Left face, band 1',
        selectionId: tile,
        name: 'Subway 3x6',
        kind: 'tile_plank',
        swatch: null,
        thumbPath: tilePath,
      },
      {
        objectId: room,
        slotKey: 'floor',
        room: 'Kitchen',
        label: 'Floor',
        selectionId: paint,
        name: 'Alabaster',
        kind: 'color',
        swatch: '#EDEAE0',
        thumbPath: null,
      },
      {
        objectId: cabinet,
        slotKey: 'fronts',
        room: 'Kitchen',
        label: 'Cabinet B24, Fronts',
        selectionId: door,
        name: 'Shaker door, white',
        kind: 'product_image',
        swatch: null,
        thumbPath: doorPath,
      },
    ]);
    const text = JSON.stringify(shared.surfaces).toLowerCase();
    for (const word of [
      'price',
      'cost',
      'supplier',
      'link',
      'brand',
      'productname',
      'supplier-shop.example.test',
    ])
      expect(text).not.toContain(word);
  });

  it('AC-EZD-3135a-1 the table refuses a frozen surface with any other field, and a second freeze', async () => {
    const first = (shared.surfaces ?? [])[0]!;
    const missing: Record<string, unknown> = { ...first };
    delete missing.thumbPath;
    for (const bad of [{ ...first, price: 12.5 }, { ...first, room: 3 }, missing, 'floor']) {
      await expect(
        harnessSql()`update public.sent_package
          set shared = jsonb_set(shared, '{surfaces}', ${harnessSql().json([bad] as never)})
          where id = ${sendId}::uuid`,
      ).rejects.toMatchObject({ code: '23514' });
    }
    const again = await db(s).rpc('freeze_send_surfaces', {
      p_sent_package: sendId,
      p_surfaces: [],
    });
    expect(again.error?.code).toBe('P0002');
    const foreign = await db(theirs).rpc('freeze_send_surfaces', {
      p_sent_package: sendId,
      p_surfaces: [],
    });
    expect(foreign.error?.code).toBe('P0002');
  });

  it('AC-EZD-3135a-2 a live token and a frozen surface store one row naming the frozen selection', async () => {
    const anon = anonDb({ gate: true }) as unknown as SupabaseClient<Database>;
    const first = await approveSurface(anon, { tokenHash, objectId: room, slotKey: 'floor' });
    expect(first.status).toBe('approved');
    if (first.status !== 'approved') return;
    expect(first.approval).toMatchObject({ objectId: room, slotKey: 'floor', selectionId: paint });
    const second = await approveSurface(anon, { tokenHash, objectId: room, slotKey: 'floor' });
    expect(second).toEqual(first);
    expect(await count()).toBe(1);
    const [row] = await harnessSql()<
      { tenant_id: string; project_id: string; selection_id: string }[]
    >`
      select tenant_id, project_id, selection_id from public.surface_approval where sent_package_id = ${sendId}::uuid`;
    expect(row).toEqual({ tenant_id: tenant, project_id: project, selection_id: paint });
  });

  it('AC-EZD-3135a-2 a surface not in the list, or a wrong, revoked or expired token, is refused', async () => {
    const anon = anonDb({ gate: true }) as unknown as SupabaseClient<Database>;
    const before = await count();
    // Not in the frozen list: an empty slot, a slot whose selection is gone, the demo room, another object.
    expect(await approveSurface(anon, { tokenHash, objectId: room, slotKey: 'ceiling' })).toEqual({
      status: 'invalid',
    });
    expect(await approveSurface(anon, { tokenHash, objectId: room, slotKey: 'trim_base' })).toEqual(
      {
        status: 'invalid',
      },
    );
    expect(await approveSurface(anon, { tokenHash, objectId: demoRoom, slotKey: 'floor' })).toEqual(
      {
        status: 'invalid',
      },
    );
    expect(
      await approveSurface(anon, { tokenHash, objectId: randomUUID(), slotKey: 'fronts' }),
    ).toEqual({
      status: 'invalid',
    });
    // A token no send has.
    expect(
      await approveSurface(anon, {
        tokenHash: newClientToken().hash,
        objectId: cabinet,
        slotKey: 'fronts',
      }),
    ).toEqual({ status: 'not_found' });
    const sql = harnessSql();
    await sql`update public.sent_package set revoked_at = now() where id = ${sendId}::uuid`;
    expect(await approveSurface(anon, { tokenHash, objectId: cabinet, slotKey: 'fronts' })).toEqual(
      {
        status: 'not_found',
      },
    );
    const [made] = await sql<{ created_at: Date; expires_at: Date }[]>`
      select created_at, expires_at from public.sent_package where id = ${sendId}::uuid`;
    await sql`update public.sent_package set revoked_at = null, created_at = now() - interval '31 days',
      expires_at = now() - interval '1 minute' where id = ${sendId}::uuid`;
    expect(await approveSurface(anon, { tokenHash, objectId: cabinet, slotKey: 'fronts' })).toEqual(
      {
        status: 'not_found',
      },
    );
    await sql`update public.sent_package set created_at = ${made.created_at}, expires_at = ${made.expires_at}
      where id = ${sendId}::uuid`;
    expect(await count()).toBe(before);
  });

  it('AC-EZD-3135a-2 approve_surface is anon only and needs the gate header', async () => {
    const args = { p_token_hash: tokenHash, p_object: cabinet, p_slot: 'fronts' };
    const noGate = await anonDb({ gate: false }).rpc('approve_surface', args);
    expect(noGate.error?.code).toBe('42501');
    const member = await db(s).rpc('approve_surface', args);
    expect(member.error).not.toBeNull();
    expect(await count()).toBe(1);
  });

  it('AC-EZD-3135a-3 no member reads or writes a row directly; the members read stays in the company', async () => {
    for (const session of [s, theirs]) {
      const read = await db(session)
        .from('surface_approval')
        .select('id')
        .eq('sent_package_id', sendId);
      expect(read.data ?? []).toEqual([]);
      const write = await db(session).from('surface_approval').insert({
        tenant_id: tenant,
        project_id: project,
        sent_package_id: sendId,
        object_id: cabinet,
        slot_key: 'fronts',
        selection_id: door,
      });
      expect(write.error).not.toBeNull();
      const change = await db(session)
        .from('surface_approval')
        .update({ selection_id: door })
        .eq('sent_package_id', sendId)
        .select('id');
      expect(change.data ?? []).toEqual([]);
      const del = await db(session)
        .from('surface_approval')
        .delete()
        .eq('sent_package_id', sendId)
        .select('id');
      expect(del.data ?? []).toEqual([]);
    }
    const anon = await anonDb({ gate: true })
      .from('surface_approval')
      .select('id')
      .eq('sent_package_id', sendId);
    expect(anon.data ?? []).toEqual([]);
    expect(await count()).toBe(1);
    const [row] = await harnessSql()<{ selection_id: string }[]>`
      select selection_id from public.surface_approval where sent_package_id = ${sendId}::uuid`;
    expect(row.selection_id).toBe(paint);

    const mine = await listSurfaceApprovals(db(s), project);
    expect(mine).toEqual([
      { objectId: room, slotKey: 'floor', selectionId: paint, approvedAt: expect.any(String) },
    ]);
    expect(await listSurfaceApprovals(db(theirs), project)).toBeNull();
    expect(await listSurfaceApprovals(db(theirs), otherProject)).toEqual([]);
  });
});

// CLAUDE.md rule 4: the shared two-company check of the surface_approval table.
describeTenantIsolation('surface_approval', {
  makeRow: async (tenantId, ctx) => {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${ctx.projectIds[0]}::uuid, ${tenantId}::uuid, '{}'::jsonb, 1) returning id`;
    const [sp] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenantId}::uuid, ${ctx.projectIds[0]}::uuid, ${v.id}::uuid, 'client', '["c@example.test"]'::jsonb,
        ${newClientToken().hash}, now() + interval '1 day') returning id`;
    return {
      tenant_id: tenantId,
      project_id: ctx.projectIds[0],
      sent_package_id: sp.id,
      object_id: randomUUID(),
      slot_key: 'floor',
      selection_id: randomUUID(),
    };
  },
});
