// EZD-913 on the local stack (AC-EZD-913-1 "An exported DXF re-parsed by the app's parser contains the model's walls
// and sheet linework"; 08 Exports CAD; vault/build/assumptions/EZD-913.md Settled): the export job's CAD run reads the
// project's model with the secret key, writes one DXF to the exports bucket under the job's folder, named
// "{address} CAD.dxf", and the EZD-901a reader reads back the model's walls and each permit sheet's block. Fixture: the
// 12' x 10' synthetic room (4 existing walls, no openings); by the drawing list's item shapes (build.ts) each wall is one
// closed outline and two faces, so the model holds 4 LWPOLYLINEs and 8 LINEs on EZ-EXIST. Sheets: the default permit
// set of a project with no Reflected ceiling plan box (EZD-701, as the EZD-715 test), each a block with its border. A job
// of another company that names this project finds nothing and writes nothing. No new table or policy.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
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
import { decodeReferenceDxf, parseReferenceDxf } from '../reference-dxf/convert';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const DEFAULT_PERMIT_SHEETS = ['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0', 'A5.0', 'E1.0', 'E2.0', 'R1.0'];
const CREATED_AT = '2026-11-26T10:00:00.000Z';
// The 12' x 10' room: 144" x 120".
const WALLS = [
  [{ x: 0, y: 0 }, { x: 144, y: 0 }],
  [{ x: 144, y: 0 }, { x: 144, y: 120 }],
  [{ x: 144, y: 120 }, { x: 0, y: 120 }],
  [{ x: 0, y: 120 }, { x: 0, y: 0 }],
] as const;

type Ent = { type: string; layer?: string; name?: string };
type Parsed = { header?: Record<string, unknown>; entities?: Ent[]; blocks?: Record<string, { entities?: Ent[] }> };
const count = (list: Ent[] | undefined, type: string, layer: string) =>
  (list ?? []).filter((e) => e.type === type && e.layer === layer).length;

describe('EZD-913 CAD (DXF) export job', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let editor: Session;
  const jobIds: string[] = [];

  async function newJob(payload: PdfExportPayload): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push(id);
    return id;
  }

  async function run(payload: PdfExportPayload, job: { id: string; tenant_id: string; project_id: string }) {
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { ...job, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  async function dxfAt(path: string) {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return parseReferenceDxf(decodeReferenceDxf(new Uint8Array(await data.arrayBuffer()))) as unknown as Parsed;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Golfview',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor'`;
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-a' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: WALLS.map(([start, end]) => ({
        id: randomUUID(),
        base_seq: 0,
        deleted: false,
        type: 'wall',
        schema_version: 1,
        data: {
          geometry: { start, end },
          status: 'existing',
          level: floor!.object_id,
          attributes: { thickness: 4.5, thicknessSide: 'right', height: 96, topCutToCeiling: false, bearing: false },
        },
      })),
    });
    if (saved.error) throw saved.error;
  }, 120000);

  afterAll(async () => {
    try {
      for (const id of jobIds) {
        const prefix = `${tA}/${pA}/${id}`;
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('is safe to run twice', async () => {
    const id = await newJob({ cad: { level: null } });
    await expectSafeToRunTwice('export', {
      payload: { cad: { level: null } },
      job: { id, tenant_id: tA, project_id: pA, kind: 'export', created_at: CREATED_AT },
    });
  });

  it('AC-EZD-913-1 writes one DXF whose re-parse holds the model walls and the sheet linework', async () => {
    const id = await newJob({ cad: { level: null } });
    const result = await run({ cad: { level: null } }, { id, tenant_id: tA, project_id: pA });
    expect(result.files).toEqual([
      {
        name: '336 Golfview Rd CAD.dxf',
        key: 'cad',
        sheets: DEFAULT_PERMIT_SHEETS,
        bucket: 'exports',
        path: `${tA}/${pA}/${id}/cad.dxf`,
      },
    ]);
    const dxf = await dxfAt(result.files[0]!.path);
    expect(dxf.header!['$ACADVER']).toBe('AC1021');
    expect(dxf.header!['$INSUNITS']).toBe(1);
    const model = dxf.entities!.filter((e) => e.type !== 'INSERT');
    expect(count(model, 'LWPOLYLINE', 'EZ-EXIST')).toBe(4);
    expect(count(model, 'LINE', 'EZ-EXIST')).toBe(8);
    expect(dxf.entities!.filter((e) => e.type === 'INSERT').map((e) => e.name)).toEqual(
      DEFAULT_PERMIT_SHEETS.map((n) => `SHEET ${n}`),
    );
    for (const n of DEFAULT_PERMIT_SHEETS) expect(count(dxf.blocks![`SHEET ${n}`]?.entities, 'LWPOLYLINE', 'EZ-SHEET')).toBe(1);
    // A1.0, the existing plan, draws the room's walls.
    const a1 = dxf.blocks!['SHEET A1.0']!.entities;
    expect(count(a1, 'LWPOLYLINE', 'EZ-EXIST')).toBe(4);
    expect(count(a1, 'LINE', 'EZ-EXIST')).toBe(8);
  });

  it('a job of another company naming this project finds nothing and writes nothing', async () => {
    const id = randomUUID();
    await expect(run({ cad: { level: null } }, { id, tenant_id: tB, project_id: pA })).rejects.toMatchObject({
      code: 'project_not_found',
    });
    const { data } = await adminDb().storage.from('exports').list(`${tB}/${pA}/${id}`);
    expect(data ?? []).toEqual([]);
  });
});
