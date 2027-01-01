// EZD-1119 (AC-EZD-1119-1 "A client-ready render appears on R-1", AC-EZD-1119-2 "an unapproved one does not"; AC
// added "A linked cabinet lists on R-1 with room, item and finish and no price; the R-1 page of the exported PDF
// contains the client-ready render image"; vault/build/assumptions/EZD-1119.md Settled "Which renders print", "The
// drawing list has no image item": "In the PDF: the 1600 px copy"). The export job writes the client set (R-1 only,
// S13 Decision 10) of a project with board S04's back wall run (editor/cabinets/test-utils/board-run.ts) in a Kitchen,
// SB36 (box 4) linked to the R23 seed item "Sink base" (model SB36), one client-ready render K01 and one render in needs
// review B01, each with a stored 1600 px copy. No new table or policy (pdf-export.db.test.ts proves another company's
// job finds nothing). EZD-3136 (AC-EZD-3136-1, -2): R-1's schedule reads the filled slots and the project's
// selections: the run's counter slot holds a slab selection whose link is a supplier's address; SB36 still links its
// catalog item, which R-1 no longer lists.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { boardModel, CAB_FLOOR, CAB_RUN, cabId } from '../../../editor/cabinets/test-utils/board-run';
import { roomValue } from '../../../editor/tools/test-utils/fixtures';
import { RENDERS_BUCKET } from '../../renders/paths';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-08T10:00:00.000Z';

describe('EZD-1119 R-1 in the exported PDF', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let editor: Session;
  const jobIds: string[] = [];
  const uploaded: string[] = [];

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

  async function pdfAt(path: string) {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return getDocument({ data: new Uint8Array(await data.arrayBuffer()), disableFontFace: true, useSystemFonts: false })
      .promise;
  }

  async function insertRender(status: string, code: string, name: string, no: number, version: string) {
    const id = randomUUID();
    const dir = `${tA}/${pA}/${id}`;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code, name,
        output_path, preview_path, thumb_path, cost_usd)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${version}::uuid, 'standard', ${no}, ${status}, ${code}, ${name},
        ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.08)`;
    const jpeg = await sharp({ create: { width: 16, height: 12, channels: 3, background: '#4477aa' } })
      .jpeg()
      .toBuffer();
    const up = await adminDb()
      .storage.from(RENDERS_BUCKET)
      .upload(`${dir}/1600.jpg`, jpeg, { contentType: 'image/jpeg', upsert: true });
    if (up.error) throw up.error;
    uploaded.push(`${dir}/1600.jpg`);
    return id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    await harnessSql()`select private.seed_catalog_generic_line(${tA}::uuid)`;
    const [sb] = await harnessSql()<{ id: string }[]>`
      select id from public.catalog_item where tenant_id = ${tA}::uuid and line = 'Generic' and model = 'SB36'`;
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: 'Golfview finishes',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;
    const [slab] = await harnessSql()<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tA}::uuid, ${pA}::uuid, 'stone_slab', 'Calacatta',
        ${harnessSql().json({ imagePath: null, width: 126, height: 63, vein: 'horizontal', link: 'https://stone.acmesupplyhouse.example/c' })})
      returning id`;
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor'`;
    const level = floor!.object_id;
    const objects = new Map(boardModel());
    objects.delete(CAB_FLOOR);
    objects.set(
      randomUUID(),
      roomValue(
        [
          { x: 0, y: 0 },
          { x: 117.5, y: 0 },
          { x: 117.5, y: 144 },
          { x: 0, y: 144 },
        ],
        'Kitchen',
        null,
        level,
      ),
    );
    const relevel = (id: string, v: { type: string; data: unknown }) => {
      const data = { ...(v.data as Record<string, unknown>) };
      if (data.level === CAB_FLOOR) data.level = level;
      if (id === cabId(4))
        data.attributes = { ...(data.attributes as Record<string, unknown>), catalogItemId: sb!.id };
      if (id === CAB_RUN)
        data.attributes = { ...(data.attributes as Record<string, unknown>), materials: { counter: { selectionId: slab!.id } } };
      return data;
    };
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-1119' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [...objects].map(([id, v]) => ({
        id,
        base_seq: 0,
        deleted: false,
        type: v.type,
        schema_version: CURRENT_SCHEMA_VERSION,
        data: relevel(id, v),
      })),
    });
    if (saved.error) throw saved.error;
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    await insertRender('client_ready', 'K01', 'Island view', 1, v!.id);
    await insertRender('needs_review', 'B01', 'Vanity wall', 2, v!.id);
  }, 120000);

  afterAll(async () => {
    try {
      if (uploaded.length > 0) await adminDb().storage.from(RENDERS_BUCKET).remove(uploaded);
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

  it('AC-EZD-1119-1, -2, AC-EZD-3136-1, -2: R-1 lists the filled slot and holds the client-ready render image only', async () => {
    const id = await newJob({ set: 'client' });
    const result = await run({ set: 'client' }, { id, tenant_id: tA, project_id: pA });
    expect(result.files.map((f) => f.sheets)).toEqual([['R-1']]);
    const pdf = await pdfAt(result.files[0]!.path);
    const page = await pdf.getPage(1);
    const text = (await page.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ');
    expect(text).toContain('Finish schedule');
    expect(text).toContain('Kitchen');
    expect(text).toContain('Counter');
    // pdf.js reads each word as its own item: compare with the spaces folded.
    expect(text.replace(/\s+/g, ' ')).toContain('Calacatta, 126" x 63"');
    expect(text).not.toContain('Sink base');
    expect(text).not.toMatch(/acmesupplyhouse|https?:/);
    expect(text).toContain('K-01');
    expect(text).toContain('·');
    expect(text).toContain('Island view');
    expect(text).toContain('For illustration; drawings govern');
    // The render in needs review is not on R1.0.
    expect(text).not.toContain('B-01');
    expect(text).not.toContain('Vanity wall');
    // No price on the sheet.
    expect(text).not.toMatch(/\$/);
    const ops = await page.getOperatorList();
    const images = ops.fnArray.filter((f) => f === OPS.paintImageXObject);
    expect(images).toHaveLength(1);
  });
});
