// EZD-735 on the local stack (AC-EZD-735-1 "Downloading a Scope PDF for a revision gives one PDF with the scope text and
// both drawings"; Q-0190; vault/build/assumptions/EZD-735.md Settled rows). The export job, given { scope: { versionId
// } }, writes one 11x17 PDF (1224 x 792 pt) named "{address} Scope {version}.pdf" with the project name, address, the
// version label and date, SCOPE OF WORK with the project's scope of work and the revision's description, and the
// BEFORE and AFTER drawings: Before is the proposed plan of the version sent or issued before the picked one, else the
// picked version's existing plan; After is the picked version's proposed plan with what was removed red and dashed and
// what is new or changed highlighted, by object id (Q-0700).
//
// The model: a 12'-0" kitchen wall K kept throughout; Rev 0 (issued 2026-11-20) also has a dining wall D; Rev 1
// (issued 2026-11-25) drops D and adds a pantry wall P (new). The checkpoints and revisions are written as the issue
// writes them (03c model_version, permit_revision). No new table or policy (the job, model_version and permit_revision
// tables keep their own RLS tests); a job of another company that names this project finds nothing.
import { CURRENT_SCHEMA_VERSION, createWallData, type ObjectStatus } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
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
} from '../../../../test-harness/rls/fixtures';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';
import { CHANGED_TINT, REMOVED_TINT } from './scope-pdf';

const CREATED_AT = '2026-11-26T10:00:00.000Z';
const SCOPE = 'Open the kitchen to the dining room.';
const REV1_NOTE = 'Remove the dining wall and add the pantry wall.';

type Stored = { id: string; type: string; schema_version: number; data: Record<string, unknown> };

describe('EZD-735 Scope PDF job', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let rev0 = '';
  let rev1 = '';
  const K = randomUUID();
  const D = randomUUID();
  const P = randomUUID();
  const jobIds: string[] = [];

  async function newJob(tenant: string, payload: PdfExportPayload): Promise<string> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tenant, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3 })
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

  async function pdfAt(path: string) {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return getDocument({ data: new Uint8Array(await data.arrayBuffer()), disableFontFace: true, useSystemFonts: false })
      .promise;
  }

  const wall = (id: string, level: string, x0: number, y0: number, x1: number, y1: number, status: ObjectStatus): Stored => {
    const w = createWallData({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, level, status });
    if (!w.ok) throw new Error(w.reason);
    return { id, type: 'wall', schema_version: CURRENT_SCHEMA_VERSION, data: w.data as never };
  };

  // A checkpoint issued as Rev N, as the issue writes it.
  async function issued(revNo: number, objects: Stored[], at: string, description: string | null): Promise<string> {
    const id = randomUUID();
    const sql = harnessSql();
    await sql`
      insert into public.model_version (id, project_id, tenant_id, model_json, schema_version, label, is_snapshot, cause, created_at)
      values (${id}::uuid, ${pA}::uuid, ${tA}::uuid, ${sql.json({ objects } as never)}, ${CURRENT_SCHEMA_VERSION},
        ${`Rev ${revNo}`}, true, 'issue', ${at}::timestamptz)`;
    await sql`
      insert into public.permit_revision (tenant_id, project_id, rev_no, model_version_id, issued_at, description)
      values (${tA}::uuid, ${pA}::uuid, ${revNo}, ${id}::uuid, ${at}::timestamptz, ${description})`;
    return id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    const editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Golfview kitchen',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: SCOPE as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;
    const [floor] = await harnessSql()<Stored[]>`
      select object_id as id, type, schema_version, data from public.model_object
      where project_id = ${pA}::uuid and type = 'floor'`;
    const level = floor!.id;
    const kept = wall(K, level, 0, 0, 144, 0, 'existing');
    const dining = wall(D, level, 0, 0, 0, 120, 'existing');
    const pantry = wall(P, level, 144, 0, 144, 120, 'new');
    rev0 = await issued(0, [floor!, kept, dining], '2026-11-20T10:00:00Z', null);
    rev1 = await issued(1, [floor!, kept, pantry], '2026-11-25T10:00:00Z', REV1_NOTE);
    // The working copy: the kept wall, the dining wall marked Demo, the pantry wall new.
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-735' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [kept, wall(D, level, 0, 0, 0, 120, 'demo'), pantry].map((o) => ({
        id: o.id,
        base_seq: 0,
        deleted: false,
        type: o.type,
        schema_version: o.schema_version,
        data: o.data,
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

  const text = async (path: string) => {
    const pdf = await pdfAt(path);
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++)
      pages.push(
        ((await (await pdf.getPage(n)).getTextContent()).items as { str?: string }[]).map((i) => i.str ?? '').join(' '),
      );
    return { pdf, text: pages.join(' ').replace(/\s+/g, ' ') };
  };

  // The strokes inside each drawing, with the stroke colour and dash in force.
  async function strokes(path: string) {
    const page = await (await pdfAt(path)).getPage(1);
    const ops = (await page.getOperatorList()) as { fnArray: number[]; argsArray: unknown[][] };
    const tags: string[] = [];
    const out: { drawing: string | undefined; color: string; dashed: boolean }[] = [];
    let color = '';
    let dashed = false;
    ops.fnArray.forEach((fn, i) => {
      const args = ops.argsArray[i]!;
      if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) {
        const a = args[0] as string | { name?: string };
        tags.push(typeof a === 'string' ? a : (a?.name ?? ''));
      } else if (fn === OPS.endMarkedContent) tags.pop();
      else if (fn === OPS.setStrokeRGBColor) color = String(args[0]).toLowerCase();
      else if (fn === OPS.setDash) dashed = Array.isArray(args[0]) && (args[0] as unknown[]).length > 0;
      else if (fn === OPS.constructPath && (args[0] === OPS.stroke || args[0] === OPS.closeStroke)) {
        if (tags.includes('EZ_check_dimension') || tags.includes('EZ_scale_bar')) return;
        out.push({ drawing: tags.find((t) => t === 'EZ_scope_before' || t === 'EZ_scope_after'), color, dashed });
      }
    });
    return out;
  }

  it('is safe to run twice', async () => {
    const id = await newJob(tA, { scope: { versionId: rev1 } });
    await expectSafeToRunTwice('export', {
      payload: { scope: { versionId: rev1 } },
      job: { id, tenant_id: tA, project_id: pA, kind: 'export', created_at: CREATED_AT },
    });
  });

  it('AC-EZD-735-1 @smoke a Scope PDF for a revision is one PDF with the scope text and both drawings', async () => {
    const id = await newJob(tA, { scope: { versionId: rev1 } });
    const result = await run({ scope: { versionId: rev1 } }, { id, tenant_id: tA, project_id: pA });
    expect(result).toEqual({
      files: [
        {
          name: '336 Golfview Rd Scope Rev 1.pdf',
          key: 'scope',
          sheets: [],
          bucket: 'exports',
          path: `${tA}/${pA}/${id}/scope.pdf`,
        },
      ],
    });
    const path = result.files[0]!.path;
    const { pdf, text: all } = await text(path);
    expect(pdf.numPages).toBe(1);
    expect((await pdf.getPage(1)).view).toEqual([0, 0, 1224, 792]);
    for (const s of ['Golfview kitchen', '336 Golfview Rd', 'Rev 1', 'Nov 26, 2026', 'SCOPE OF WORK', SCOPE, REV1_NOTE])
      expect(all).toContain(s);
    // Before is Rev 0's proposed plan, After Rev 1's; a 12' x 10' plan fits both columns at 1/4" = 1'-0".
    expect(all).toMatch(/BEFORE Rev 0 .*1\/4" = 1'-0"/);
    expect(all).toMatch(/AFTER Rev 1 .*1\/4" = 1'-0"/);

    const s = await strokes(path);
    const before = s.filter((x) => x.drawing === 'EZ_scope_before');
    const after = s.filter((x) => x.drawing === 'EZ_scope_after');
    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    // Before is drawn in black; After shows the dining wall removed (red, dashed) and the pantry wall added (amber).
    expect(before.every((x) => x.color === '#000000')).toBe(true);
    expect(after.some((x) => x.color === REMOVED_TINT.color && x.dashed)).toBe(true);
    expect(after.some((x) => x.color === CHANGED_TINT.color && !x.dashed)).toBe(true);
  });

  it('the first revision has no version before it, so Before is its existing plan', async () => {
    const id = await newJob(tA, { scope: { versionId: rev0 } });
    const result = await run({ scope: { versionId: rev0 } }, { id, tenant_id: tA, project_id: pA });
    expect(result.files.map((f) => f.name)).toEqual(['336 Golfview Rd Scope Rev 0.pdf']);
    const { text: all } = await text(result.files[0]!.path);
    expect(all).toMatch(/BEFORE Existing /);
    expect(all).toContain(SCOPE);
    // Rev 0 has no description.
    expect(all).not.toContain(REV1_NOTE);
  });

  it('the working copy compares against the newest revision', async () => {
    const id = await newJob(tA, { scope: { versionId: null } });
    const result = await run({ scope: { versionId: null } }, { id, tenant_id: tA, project_id: pA });
    expect(result.files.map((f) => f.name)).toEqual(['336 Golfview Rd Scope Working copy.pdf']);
    const { text: all } = await text(result.files[0]!.path);
    expect(all).toMatch(/BEFORE Rev 1 /);
    expect(all).toMatch(/AFTER Working copy /);
  });

  it('refuses a checkpoint that is neither sent nor issued, and a job of another company finds nothing', async () => {
    const [plain] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, cause)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, ${CURRENT_SCHEMA_VERSION}, 'snapshot') returning id`;
    const id = await newJob(tA, { scope: { versionId: plain!.id } });
    await expect(
      run({ scope: { versionId: plain!.id } }, { id, tenant_id: tA, project_id: pA }),
    ).rejects.toMatchObject({ code: 'version_not_found' });
    await expect(
      run({ scope: { versionId: rev1 } }, { id: randomUUID(), tenant_id: tB, project_id: pA }),
    ).rejects.toMatchObject({ code: 'project_not_found' });
  });
});
