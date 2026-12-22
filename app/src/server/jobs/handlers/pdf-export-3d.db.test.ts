// EZD-3096 on the local stack (AC-EZD-3096-4 "Exporting that one sheet alone and exporting the whole set both include
// the drawing"; AC-EZD-3096-1 no image object for it): a permit set whose A3.0 holds one 3D line drawing of a saved
// view (EZD-3095) is exported one page at a time (`split: 'sheet'`, the one sheet alone) and as one combined file (the
// whole set). Both A3.0 pages stroke the drawing's segments inside its /EZ_view3d_<view> marked content and paint no
// image. The model is the cabinet and wall of hidden-line.test.ts, seen from the south. A second viewport names
// another company's saved view: only this company's and project's rows are read, so it prints nothing. No new table or policy (camera_view, job,
// project and model_object keep their own RLS tests).
import { randomUUID } from 'node:crypto';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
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
} from '../../../../test-harness/rls/fixtures';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-21T10:00:00.000Z';
const STROKING = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.closeFillStroke]);
const IMAGES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);

// The count of line-to points stroked inside marked content `tag`, and the count of painted images, on one page.
function pageMarks(opList: { fnArray: number[]; argsArray: unknown[][] }, tag: string) {
  const tags: (string | null)[] = [];
  let lines = 0;
  let images = 0;
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (IMAGES.has(fn)) images += 1;
    else if (fn === OPS.constructPath && tags.includes(tag)) {
      const [op, [buffer]] = args as [number, [ArrayLike<number> | undefined]];
      if (!STROKING.has(op) || !buffer) return;
      for (let k = 0; k < buffer.length; ) {
        const code = buffer[k++];
        if (code === 1) lines += 1;
        k += code === 0 || code === 1 ? 2 : code === 2 ? 6 : code === 3 ? 4 : 0;
      }
    }
  });
  return { lines, images };
}

describe('EZD-3096 a 3D line drawing in the exported set', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  const viewId = randomUUID();
  const otherViewId = randomUUID();
  const jobIds: string[] = [];

  async function run(payload: PdfExportPayload): Promise<PdfExportResult> {
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push(id);
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id, tenant_id: tA, project_id: pA, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  async function marksAt(path: string, pageNo: number, view: string = viewId) {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    const pdf = await getDocument({
      data: new Uint8Array(await data.arrayBuffer()),
      disableFontFace: true,
      useSystemFonts: false,
    }).promise;
    const page = await pdf.getPage(pageNo);
    return pageMarks((await page.getOperatorList()) as never, `EZ_view3d_${view.replace(/-/g, '_')}`);
  }

  async function project(name: string, address: string) {
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    const editor = await signIn(m.email);
    const made = await editor.serverDb.rpc('create_project', {
      p_name: name,
      p_address: address,
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (made.error) throw made.error;
    return { tenant, editor, projectId: (made.data as { project_id: string }[])[0]!.project_id };
  }

  const camera = (id: string, tenant: string, projectId: string, position: number[]) => ({
    id,
    tenant_id: tenant,
    project_id: projectId,
    name: 'From the south',
    mode: 'orbit',
    position,
    target: [12, 0, 17],
    up: [0, 0, 1],
    fov: 50,
    half_height: null,
    eye_height: null,
  });

  beforeAll(async () => {
    release = await holdJobQueueShared();
    const a = await project('Golfview', '336 Golfview Rd');
    tA = a.tenant;
    pA = a.projectId;
    const b = await project('Other', '1 Other St');
    tB = b.tenant;
    pB = b.projectId;
    const views = await adminDb()
      .from('camera_view')
      .insert([camera(viewId, tA, pA, [12, -500, 17]), camera(otherViewId, tB, pB, [12, 500, 17])]);
    if (views.error) throw views.error;

    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pA}::uuid and type = 'floor'`;
    const level = floor!.object_id;
    const wall = createWallData({
      start: { x: -24, y: -48 },
      end: { x: 48, y: -48 },
      level,
      thicknessSide: 'right',
      status: 'existing',
      height: 96,
    });
    if (!wall.ok) throw new Error(wall.reason);
    const cabinetId = randomUUID();
    const change = (type: string, data: unknown, id: string = randomUUID()) => ({
      id,
      base_seq: 0,
      deleted: false,
      type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data,
    });
    const lock = await a.editor.serverDb.rpc('acquire_edit_lock', { p_project: pA, p_device_id: 'dev-a' });
    if (lock.error) throw lock.error;
    const saved = await a.editor.serverDb.rpc('save_objects', {
      p_project: pA,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [
        change('wall', wall.data),
        change(
          'cabinet_box',
          {
            status: 'new',
            level,
            attributes: {
              code: 'B24',
              boxType: 'base',
              width: 24,
              depth: 24,
              height: 34.5,
              faceLayout: 'drawer_door_1',
              hingeSide: 'left',
              finishedEnds: 'none',
              catalogItemId: null,
              finish: null,
            },
          },
          cabinetId,
        ),
        change('cabinet_run', {
          geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
          level,
          attributes: { name: 'Island', base: [cabinetId], upper: [] },
        }),
        change('sheet_set', {
          kind: 'permit',
          sheetIds: [],
          size: '24x36',
          keyPlacement: 'every_sheet',
          submittalProfileId: null,
          lastIssuedVersionId: null,
          viewports: [
            { id: randomUUID(), sheet: 'A3.0', kind: '3d', level: null, view: 'proposed', scale: 'nts', savedView: viewId },
            // Another company's saved view: never read for this project, so this viewport draws empty.
            {
              id: randomUUID(),
              sheet: 'A3.0',
              kind: '3d',
              level: null,
              view: 'proposed',
              scale: 'nts',
              savedView: otherViewId,
            },
          ],
          viewportSheets: ['A3.0'],
        }),
      ] as never,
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
      await adminDb().from('camera_view').delete().in('id', [viewId, otherViewId]);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3096-4 the one sheet alone and the whole set both print A3.0’s drawing as stroked lines, no image', async () => {
    const single = await run({ set: 'permit', split: 'sheet' });
    const a3 = single.files.find((f) => f.key === 'A3.0');
    expect(a3?.sheets).toEqual(['A3.0']);
    const alone = await marksAt(a3!.path, 1);
    expect(alone.lines).toBeGreaterThan(0);
    expect(alone.images).toBe(0);

    const whole = await run({ set: 'permit', split: 'set' });
    expect(whole.files).toHaveLength(1);
    const page = whole.files[0]!.sheets.indexOf('A3.0') + 1;
    expect(page).toBeGreaterThan(0);
    const inSet = await marksAt(whole.files[0]!.path, page);
    expect(inSet.lines).toBe(alone.lines);
    expect(inSet.images).toBe(0);
  }, 120000);

  it('a viewport naming another company’s saved view prints nothing for it', async () => {
    const whole = await run({ set: 'permit', split: 'set' });
    const page = whole.files[0]!.sheets.indexOf('A3.0') + 1;
    expect((await marksAt(whole.files[0]!.path, page, otherViewId)).lines).toBe(0);
    expect((await marksAt(whole.files[0]!.path, page)).lines).toBeGreaterThan(0);
  }, 120000);
});
