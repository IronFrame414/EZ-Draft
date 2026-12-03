// EZD-718 (AC-EZD-718-1; 12 Acceptance tests "Revisions | Edit after Rev 0, send to client → Rev 1 with clouds on
// exactly the changed objects"; 09h Revision rules "Changed objects clouded with delta tag automatically"): the sheets
// a client gets for a send after Rev 0 are Rev 1's, clouded around exactly the objects Rev 1 changed. Local database,
// real sign-in: three walls saved, Rev 0 issued (issue_permit_set), two walls edited, the permit set sent to the client
// (send_to_client, which numbers Rev 1), then the send's client_sheet_images job run in-process with the raster step
// stubbed (it only records the pages it is given; no image is encoded).
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import type { Database } from '../../db/database.types';
import { sendToClient } from '../../sends/sends';
import { issuePermitSet } from '../../sheets/issue-revision';
import type { PdfSheet } from '../pdf-export/write-pdf';
import { getHandlers } from '../handlers';

const pagesSeen = vi.hoisted(() => [] as PdfSheet[]);
vi.mock('../client-sheet-images/raster', () => ({
  SHEET_IMAGE_TYPE: 'image/webp',
  sheetImages: async (_size: unknown, page: PdfSheet) => {
    pagesSeen.push(page);
    const img = { bytes: Buffer.from('stub'), width: 1, height: 1 };
    return { full: img, thumb: img };
  },
}));

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };

describe('EZD-718 a client send after Rev 0: the client sheets carry Rev 1 clouds on exactly the changed objects', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let project = '';
  let s: Session;
  const walls = [randomUUID(), randomUUID(), randomUUID()];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'send_to_client',
      'issue_permit_sets',
      'issue_revisions',
    ]);
    s = await signIn(m.email);
    const made = await s.serverDb.rpc('create_project', {
      p_name: 'Revision sheets 718',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    project = (made.data as { project_id: string }[])[0]!.project_id;
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', ${`zed-${randomUUID()}@example.test`}) returning id`;
    await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${project}::uuid`;
  }, 180000);

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'exports' and name like ${tenant + '/%'}`;
      if (rows.length > 0) await adminDb().storage.from('exports').remove(rows.map((r) => r.name));
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-718-1 the sent sheets cloud the two edited walls, numbered 1, and nothing else', async () => {
    const sql = harnessSql();
    const [floor] = await sql<{ object_id: string }[]>`
      select object_id::text from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    const lock = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-718s' });
    if (lock.error) throw lock.error;
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const save = async (changes: { id: string; base: number; y: number; length: number }[]) => {
      const r = await s.serverDb.rpc('save_objects', {
        p_project: project,
        p_lock_epoch: epoch,
        p_changes: changes.map((c) => {
          const w = createWallData({ start: { x: 0, y: c.y }, end: { x: c.length, y: c.y }, level: floor!.object_id });
          if (!w.ok) throw new Error(w.reason);
          return { id: c.id, base_seq: c.base, deleted: false, type: 'wall', schema_version: CURRENT_SCHEMA_VERSION, data: w.data };
        }),
      });
      if (r.error) throw r.error;
    };
    await save(walls.map((w, i) => ({ id: w, base: 0, y: i * 96, length: 144 })));
    const r0 = await issuePermitSet(s.serverDb as unknown as SupabaseClient<Database>, {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
    });
    if (!r0.ok) throw new Error('issue refused: ' + r0.code);
    await save([
      { id: walls[0]!, base: 1, y: 0, length: 168 },
      { id: walls[1]!, base: 1, y: 96, length: 180 },
    ]);

    const sent = await sendToClient(
      s.serverDb as unknown as SupabaseClient<Database>,
      { projectId: project, note: null, set: { kind: 'permit', id: null } },
      { env: ENV, requestIp: async () => null, kick: () => {} },
    );
    if (!sent.ok) throw new Error('send refused: ' + sent.code);
    const [job] = await sql<{ id: string; tenant_id: string; project_id: string }[]>`
      select id, tenant_id, project_id from public.job
      where kind = 'client_sheet_images' and payload ->> 'sentPackageId' = ${sent.send.id}`;

    const handler = getHandlers().client_sheet_images!;
    let state: unknown = null;
    for (;;) {
      const outcome = await handler.run({
        job: { ...job!, kind: 'client_sheet_images', attempts: 1 },
        payload: handler.payload.parse({ sentPackageId: sent.send.id }),
        state,
        progress: async () => {},
        timeLeft: () => Number.MAX_SAFE_INTEGER,
        sleep: async () => {},
        signal: new AbortController().signal,
      } as never);
      if ('done' in outcome) break;
      state = outcome.continue;
    }

    const clouds = pagesSeen.flatMap((p) => (p.clouds ?? []).map((c) => ({ sheet: p.number, id: c.id, rev: c.rev })));
    const ids = [...new Set(clouds.map((c) => c.id))].sort();
    expect(ids).toEqual([walls[0]!, walls[1]!].map((w) => w.toLowerCase()).sort());
    expect(clouds.every((c) => c.rev === 1)).toBe(true);
    // The proposed plan draws both edited (existing) walls.
    expect(clouds.filter((c) => c.sheet === 'A3.0').map((c) => c.id).sort()).toEqual(ids);
  });
});
