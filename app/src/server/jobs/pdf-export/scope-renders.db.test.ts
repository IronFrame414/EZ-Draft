// EZD-737 on the local stack (AC-EZD-737-1 "Choosing an approved render puts it in the Scope PDF"; Q-0190 "written
// scope plus before/after drawings or renders, from any revision or design option"; vault/build/assumptions/EZD-737.md
// Settled "Which renders can be picked": "Approved or client-ready renders; either Before or After can be 'Drawing'
// (EZD-735) or a render; the 1600 px preview prints with the label, no cost"; Settled "Design option pick": "the After
// drawing applies that option's patches (EZD-1009 apply), and the render list narrows to that option's renders").
//
// The model, as EZD-735's test: a kept kitchen wall K; Rev 0 also has a dining wall D; Rev 1 drops D and adds a pantry
// wall P; the working copy is Rev 1 with D marked Demo, plus design option A ("Kitchen layout · A · Island") whose one
// patch adds an island wall I. Renders: K-01 "Kitchen view" approved, K-02 "Pantry view" client-ready, K-03 "Draft
// view" needs review, K-04 "Island view" approved and made with option A; each with a 1600 px JPEG preview in its own
// folder of the renders bucket. Another company's approved render names the same project id in its job and finds
// nothing. No new table or policy (render, model_object and job keep their own RLS tests).
import { CURRENT_SCHEMA_VERSION, createWallData, type ObjectStatus } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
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
import { waitForStorageReady } from '../../../../test-harness/storage/storage-state';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from '../handlers/pdf-export';
import { CHANGED_TINT } from '../handlers/scope-pdf';

const CREATED_AT = '2026-12-08T10:00:00.000Z';

type Stored = { id: string; type: string; schema_version: number; data: Record<string, unknown> };

describe('EZD-737 Scope PDF with renders', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let rev1 = '';
  let optionA = '';
  const K = randomUUID();
  const D = randomUUID();
  const P = randomUUID();
  const I = randomUUID();
  const renders = { approved: '', ready: '', review: '', option: '', other: '' };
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

  async function run(payload: PdfExportPayload, tenant = tA): Promise<PdfExportResult> {
    const id = await newJob(tenant, payload);
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id, tenant_id: tenant, project_id: pA, kind: 'export', attempts: 1, created_at: CREATED_AT },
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

  const text = async (path: string) => {
    const pdf = await pdfAt(path);
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++)
      pages.push(
        ((await (await pdf.getPage(n)).getTextContent()).items as { str?: string }[]).map((i) => i.str ?? '').join(' '),
      );
    return pages.join(' ').replace(/\s+/g, ' ');
  };

  // Per drawing column (EZ_scope_before / EZ_scope_after): the images painted and the strokes with their colour.
  async function columns(path: string) {
    const page = await (await pdfAt(path)).getPage(1);
    const ops = (await page.getOperatorList()) as { fnArray: number[]; argsArray: unknown[][] };
    const tags: string[] = [];
    const out = {
      before: { images: 0, strokes: [] as string[] },
      after: { images: 0, strokes: [] as string[] },
    };
    let color = '';
    ops.fnArray.forEach((fn, i) => {
      const args = ops.argsArray[i]!;
      const col = tags.includes('EZ_scope_before') ? out.before : tags.includes('EZ_scope_after') ? out.after : null;
      if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) {
        const a = args[0] as string | { name?: string };
        tags.push(typeof a === 'string' ? a : (a?.name ?? ''));
      } else if (fn === OPS.endMarkedContent) tags.pop();
      else if (fn === OPS.setStrokeRGBColor) color = String(args[0]).toLowerCase();
      else if (fn === OPS.paintImageXObject) {
        if (col) col.images++;
      } else if (fn === OPS.constructPath && (args[0] === OPS.stroke || args[0] === OPS.closeStroke)) {
        if (tags.includes('EZ_check_dimension') || tags.includes('EZ_scale_bar')) return;
        if (col) col.strokes.push(color);
      }
    });
    return out;
  }

  const wall = (id: string, level: string, x0: number, y0: number, x1: number, y1: number, status: ObjectStatus): Stored => {
    const w = createWallData({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, level, status });
    if (!w.ok) throw new Error(w.reason);
    return { id, type: 'wall', schema_version: CURRENT_SCHEMA_VERSION, data: w.data as never };
  };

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

  // A render with its 1600 px JPEG preview in its own folder, as the render job stores it (renders/paths.ts).
  async function render(
    tenant: string,
    project: string,
    version: string,
    o: { no: number; code: string; name: string; status: string; option?: string },
  ): Promise<string> {
    const id = randomUUID();
    const dir = `${tenant}/${project}/${id}`;
    const jpeg = await sharp({ create: { width: 160, height: 90, channels: 3, background: '#7a9cc6' } })
      .jpeg()
      .toBuffer();
    const up = await adminDb()
      .storage.from('renders')
      .upload(`${dir}/1600.jpg`, jpeg, { contentType: 'image/jpeg', upsert: true });
    if (up.error) throw up.error;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, code, name, status,
        output_path, preview_path, thumb_path, cost_usd, design_option_id)
      values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${version}::uuid, 'photoreal', ${o.no}, ${o.code},
        ${o.name}, ${o.status}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14,
        ${o.option ?? null}::uuid)`;
    return id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    await waitForStorageReady({ withinMs: 5000 });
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
      p_scope_of_work: 'Open the kitchen to the dining room.' as never,
    });
    if (made.error) throw made.error;
    pA = (made.data as { project_id: string }[])[0]!.project_id;
    const [floor] = await harnessSql()<Stored[]>`
      select object_id as id, type, schema_version, data from public.model_object
      where project_id = ${pA}::uuid and type = 'floor'`;
    const level = floor!.id;
    const kept = wall(K, level, 0, 0, 144, 0, 'existing');
    const pantry = wall(P, level, 144, 0, 144, 120, 'new');
    await issued(0, [floor!, kept, wall(D, level, 0, 0, 0, 120, 'existing')], '2026-11-20T10:00:00Z', null);
    rev1 = await issued(1, [floor!, kept, pantry], '2026-11-25T10:00:00Z', null);
    optionA = randomUUID();
    const island = wall(I, level, 48, 48, 96, 48, 'new');
    const option: Stored = {
      id: optionA,
      type: 'design_option',
      schema_version: CURRENT_SCHEMA_VERSION,
      data: {
        groupId: randomUUID(),
        groupName: 'Kitchen layout',
        label: 'A',
        name: 'Island',
        status: 'draft',
        modelDelta: [{ op: 'add', object: { id: I, type: 'wall', data: island.data } }],
      },
    };
    const lock = await editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-737' });
    if (lock.error) throw lock.error;
    const saved = await editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [kept, wall(D, level, 0, 0, 0, 120, 'demo'), pantry, option].map((o) => ({
        id: o.id,
        base_seq: 0,
        deleted: false,
        type: o.type,
        schema_version: o.schema_version,
        data: o.data,
      })),
    });
    if (saved.error) throw saved.error;

    renders.approved = await render(tA, pA, rev1, { no: 1, code: 'K01', name: 'Kitchen view', status: 'approved' });
    renders.ready = await render(tA, pA, rev1, { no: 2, code: 'K02', name: 'Pantry view', status: 'client_ready' });
    renders.review = await render(tA, pA, rev1, { no: 3, code: 'K03', name: 'Draft view', status: 'needs_review' });
    renders.option = await render(tA, pA, rev1, {
      no: 4,
      code: 'K04',
      name: 'Island view',
      status: 'approved',
      option: optionA,
    });
    // Another company's approved render.
    const mB = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, mB.membershipId, ['view_projects', 'create_projects']);
    const madeB = await (await signIn(mB.email)).serverDb.rpc('create_project', {
      p_name: 'Other',
      p_address: '1 Other St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (madeB.error) throw madeB.error;
    pB = (madeB.data as { project_id: string }[])[0]!.project_id;
    const [vB] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pB}::uuid, ${tB}::uuid, '{"objects":[]}'::jsonb, ${CURRENT_SCHEMA_VERSION}) returning id`;
    renders.other = await render(tB, pB, vB!.id, { no: 1, code: 'K01', name: 'Other view', status: 'approved' });
  }, 120000);

  afterAll(async () => {
    try {
      for (const id of jobIds) {
        const prefix = `${tA}/${pA}/${id}`;
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and (name like ${tA + '/%'} or name like ${tB + '/%'})`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('a run with a render is safe to run twice', async () => {
    const payload = { scope: { versionId: rev1, after: renders.approved } };
    const id = await newJob(tA, payload);
    await expectSafeToRunTwice('export', {
      payload,
      job: { id, tenant_id: tA, project_id: pA, kind: 'export', created_at: CREATED_AT },
    });
  });

  it('AC-EZD-737-1 @smoke choosing an approved render puts it in the Scope PDF', async () => {
    const result = await run({ scope: { versionId: rev1, after: renders.approved } });
    expect(result.files.map((f) => f.name)).toEqual(['336 Golfview Rd Scope Rev 1.pdf']);
    const path = result.files[0]!.path;
    const c = await columns(path);
    // After is the render's preview, not a drawing; Before is still Rev 0's drawing.
    expect(c.after.images).toBe(1);
    expect(c.after.strokes).toEqual([]);
    expect(c.before.images).toBe(0);
    expect(c.before.strokes.length).toBeGreaterThan(0);
    const all = await text(path);
    // The render's caption "K-01 · Kitchen view" and the EZD-1111 label print with it; no cost.
    expect(all).toMatch(/AFTER K-01 .*Kitchen view/);
    expect(all).toContain('AI rendering');
    expect(all).toContain('drawings govern');
    expect(all).not.toContain('0.14');
  });

  it('a client-ready render can be the Before image, and both can be renders', async () => {
    const one = await run({ scope: { versionId: rev1, before: renders.ready } });
    const c1 = await columns(one.files[0]!.path);
    expect(c1.before.images).toBe(1);
    expect(c1.after.images).toBe(0);
    expect(c1.after.strokes.length).toBeGreaterThan(0);
    expect(await text(one.files[0]!.path)).toMatch(/BEFORE K-02 .*Pantry view/);

    const both = await run({ scope: { versionId: rev1, before: renders.ready, after: renders.approved } });
    const c2 = await columns(both.files[0]!.path);
    expect([c2.before.images, c2.after.images]).toEqual([1, 1]);
  });

  it('refuses a render that is not approved, of another company, or of another design option', async () => {
    await expect(run({ scope: { versionId: rev1, after: renders.review } })).rejects.toMatchObject({
      code: 'render_not_found',
    });
    await expect(run({ scope: { versionId: rev1, after: renders.other } })).rejects.toMatchObject({
      code: 'render_not_found',
    });
    // The base model's list holds no option render; option A's list holds no base render.
    await expect(run({ scope: { versionId: rev1, after: renders.option } })).rejects.toMatchObject({
      code: 'render_not_found',
    });
    await expect(
      run({ scope: { versionId: rev1, designOptionId: optionA, after: renders.approved } }),
    ).rejects.toMatchObject({ code: 'render_not_found' });
    await expect(run({ scope: { versionId: rev1, designOptionId: randomUUID() } })).rejects.toMatchObject({
      code: 'design_option_not_found',
    });
  });

  it('a design option: After applies its patches, and its own render can be picked', async () => {
    const amber = (strokes: string[]) => strokes.filter((c) => c === CHANGED_TINT.color).length;
    const base = await run({ scope: { versionId: null } });
    const baseAmber = amber((await columns(base.files[0]!.path)).after.strokes);

    const withA = await run({ scope: { versionId: null, designOptionId: optionA } });
    const path = withA.files[0]!.path;
    // Option A adds the island wall, new in After, so After marks more than the base model does.
    expect(amber((await columns(path)).after.strokes)).toBeGreaterThan(baseAmber);
    expect(await text(path)).toMatch(/AFTER Working copy .*Island/);

    const render = await run({ scope: { versionId: null, designOptionId: optionA, after: renders.option } });
    const c = await columns(render.files[0]!.path);
    expect(c.after.images).toBe(1);
    expect(await text(render.files[0]!.path)).toMatch(/AFTER K-04 .*Island view/);
  });
});
