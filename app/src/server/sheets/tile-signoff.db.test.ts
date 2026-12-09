// EZD-734 (Q-0179; Q-0782; AC-EZD-734-1 "A signed-off layout shows who signed and when", AC-EZD-734-2 "A changed
// layout needs a new sign-off"; vault/build/assumptions/EZD-734.md Settled rows; CLAUDE.md rule 4). Against the local
// database, through loadTileSignoff and the member's session. Expected values from the Settled rows:
//   - the client's Approve of a send whose shared sheets include A7.0 is the sign-off: its printed name, time and
//     time zone are read back (selection_set has no read policy; project_selection_offers hands it over);
//   - an approved send that did not share a tile sheet is no sign-off;
//   - a tile layout, or its host room, changed in the working copy since the approved version reads as changed;
//   - a newer approved send sharing A7.0 is the new sign-off and reads as signed again, with the new name and date;
//   - another company's member gets nothing (not_found); no email, IP or signature path leaves.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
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
import { tileSignoffLine } from '../../lib/sheets/tile-signoff-line';
import type { Database } from '../db/database.types';
import { newClientToken } from '../sends/token';
import { loadTileSignoff } from './tile-signoff';

type Obj = { id: string; type: string; schema_version: number; data: Record<string, unknown> };

describe('EZD-734 tile layout client sign-off', () => {
  let tenant = '';
  let other = '';
  let projects: string[] = [];
  let appUser = '';
  let mine: SupabaseClient<Database>;
  let theirs: SupabaseClient<Database>;

  /** A floor, a room with a floor tile layout and a wall with a wall tile layout, in the working copy. */
  function model(): Obj[] {
    const floor = randomUUID();
    const room = randomUUID();
    const wall = randomUUID();
    return [
      { id: floor, type: 'floor', schema_version: 1, data: { name: 'First floor', order: 0 } },
      { id: room, type: 'room', schema_version: 1, data: { level: floor, name: 'Primary bath' } },
      { id: wall, type: 'wall', schema_version: 1, data: { level: floor, thickness: 4.5 } },
      {
        id: randomUUID(),
        type: 'tile_layout',
        schema_version: 1,
        data: {
          level: floor,
          status: 'new',
          geometry: { host: { kind: 'floor', roomId: room }, start: { x: 0, y: 0 } },
          attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 24, joint: 0.125 },
        },
      },
      {
        id: randomUUID(),
        type: 'tile_layout',
        schema_version: 1,
        data: {
          level: floor,
          status: 'new',
          geometry: { host: { kind: 'wall', wallId: wall, side: 'left', height: 96 }, start: { x: 0, y: 0 } },
          attributes: { pattern: 'straight', tileWidth: 3, tileHeight: 6, joint: 0.0625 },
        },
      },
    ];
  }

  async function writeObjects(project: string, objects: Obj[]) {
    const sql = harnessSql();
    for (const o of objects) {
      await sql`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
          updated_by, deleted)
        values (${project}::uuid, ${o.id}::uuid, ${tenant}::uuid, ${o.type}, ${sql.json(o.data as never)},
          ${o.schema_version}, 1, ${appUser}::uuid, false)
        on conflict (project_id, object_id) do update set data = excluded.data`;
    }
  }

  /** A client send of a sent version holding `objects`, sharing `sheets`, approved at `at` by `name`. */
  async function approvedSend(
    project: string,
    objects: Obj[],
    sheets: string[],
    name: string,
    at: string,
    tz = 'America/Chicago',
  ): Promise<void> {
    const sql = harnessSql();
    const [{ n }] = await sql<{ n: number }[]>`
      select coalesce(max(version_no), 0)::int + 1 as n from public.model_version where project_id = ${project}::uuid`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tenant}::uuid, ${sql.json({ objects } as never)}, 1, true, ${n}, now())
      returning id`;
    const { hash } = newClientToken();
    const [send] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared, sheet_set_kind)
      values (${tenant}::uuid, ${project}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
        now() + interval '30 days', ${sql.json({ sheets } as never)}, 'permit')
      returning id`;
    const set = randomUUID();
    await sql`
      insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items,
        printed_name, verified_email, signature_path, ip, approved_tz, approved_at)
      values (${set}::uuid, ${tenant}::uuid, ${project}::uuid, ${send.id}::uuid, ${v.id}::uuid, '[]'::jsonb, ${name},
        'jo@example.com', ${`${tenant}/${project}/approvals/${set}.png`}, '203.0.113.7', ${tz}, ${at}::timestamptz)`;
  }

  /** The member's read of the project's sign-off; the project is always in reach here. */
  async function read(project: string) {
    const r = await loadTileSignoff(mine, project);
    if (r === 'not_found') throw new Error('project not found');
    return r;
  }

  // EZD-1212: a selection_set row queues a Selections PDF export job (the selection_set trigger), so the file holds
  // the shared job-queue lock until cleanup has removed its rows (EZD-009 Step 8).
  let releaseQueue: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    projects = await createProjects(tenant, 3);
    const me = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, me.membershipId, ['view_projects']);
    const them = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, them.membershipId, ['view_projects']);
    appUser = me.appUserId;
    const s: Session = await signIn(me.email);
    const so: Session = await signIn(them.email);
    mine = s.serverDb as unknown as SupabaseClient<Database>;
    theirs = so.serverDb as unknown as SupabaseClient<Database>;
  }, 240000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('AC-EZD-734-1 @smoke a signed-off layout shows who signed and when; another company reads nothing', async () => {
    const project = projects[0];
    const objects = model();
    await writeObjects(project, objects);
    // Before any sign-off: nothing.
    expect(await read(project)).toBeNull();
    await approvedSend(project, objects, ['A0.0', 'A1.0', 'A7.0'], 'Jo Hendricks', '2026-12-09T15:00:00Z');

    const signoff = await read(project);
    expect(signoff).toEqual({
      printedName: 'Jo Hendricks',
      approvedAt: expect.any(String),
      timeZone: 'America/Chicago',
      changed: false,
    });
    expect(Date.parse(signoff!.approvedAt)).toBe(Date.parse('2026-12-09T15:00:00Z'));
    expect(tileSignoffLine(signoff)).toEqual({
      key: 'office.sheets.tile_signed',
      params: { name: 'Jo Hendricks', date: 'Dec 9, 2026' },
    });
    // Nothing of the email, the IP or the signature file leaves.
    const raw = JSON.stringify((await mine.rpc('project_selection_offers', { p_project: project })).data);
    for (const secret of ['jo@example.com', '203.0.113.7', 'approvals/']) expect(raw).not.toContain(secret);

    // CLAUDE.md rule 4: another company's member reads no sign-off of this project.
    expect(await loadTileSignoff(theirs, project)).toBe('not_found');
    const their = await theirs.rpc('project_selection_offers', { p_project: project });
    expect(their.data).toBeNull();
  });

  it('an approved send that did not share a tile sheet is no sign-off', async () => {
    const project = projects[1];
    const objects = model();
    await writeObjects(project, objects);
    await approvedSend(project, objects, ['A0.0', 'A1.0'], 'Jo Hendricks', '2026-12-09T15:00:00Z');
    expect(await read(project)).toBeNull();
  });

  it('AC-EZD-734-2 a changed layout needs a new sign-off, and the new sign-off reads signed again', async () => {
    const project = projects[2];
    const objects = model();
    await writeObjects(project, objects);
    await approvedSend(project, objects, ['A7.0'], 'Jo Hendricks', '2026-12-09T15:00:00Z');
    expect((await read(project))?.changed).toBe(false);

    // The floor tile's size changes in the working copy.
    const floorTile = objects[3];
    const edited: Obj = {
      ...floorTile,
      data: {
        ...floorTile.data,
        attributes: { pattern: 'straight', tileWidth: 18, tileHeight: 18, joint: 0.125 },
      },
    };
    await writeObjects(project, [edited]);
    const changed = await read(project);
    expect(changed?.changed).toBe(true);
    expect(tileSignoffLine(changed)).toEqual({ key: 'office.sheets.tile_changed' });

    // The host room changes too; still changed.
    const roomEdit: Obj = { ...objects[1], data: { ...objects[1].data, name: 'Hall bath' } };
    await writeObjects(project, [roomEdit]);
    expect((await read(project))?.changed).toBe(true);

    // A later approved send without the tile sheet does not sign it off.
    const now = [objects[0], roomEdit, objects[2], edited, objects[4]];
    await approvedSend(project, now, ['A0.0'], 'Sam Ortiz', '2026-12-10T15:00:00Z');
    expect((await read(project))?.changed).toBe(true);

    // A new send sharing A7.0 of the changed layout, approved: signed again by the new signer.
    await approvedSend(project, now, ['A0.0', 'A7.0'], 'Sam Ortiz', '2026-12-11T15:00:00Z', 'America/New_York');
    const again = await read(project);
    expect(again?.changed).toBe(false);
    expect(tileSignoffLine(again)).toEqual({
      key: 'office.sheets.tile_signed',
      params: { name: 'Sam Ortiz', date: 'Dec 11, 2026' },
    });
  });
});
