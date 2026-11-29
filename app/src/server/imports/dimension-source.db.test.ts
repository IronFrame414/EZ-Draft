// EZD-724 (AC-EZD-724-1 "Dismissed warning stays hidden for that set", AC-EZD-724-2 "it is gone after issue"; 13a #10
// "'All dimensions typed' ... means some dimensions still come from a scan or scaled PDF rather than typed or laser
// entry"; S13 Decision 3). On the local stack, with no injected facts: Finish import writes each wall read off a scan
// or a scaled PDF with its length source (a CAD wall, or one whose length was typed in the review, has none); a
// dimension placed on such a wall makes the issue checklist show the warning; a dismissal saved on the permit set
// hides it; a new one brings it back; an issue clears it and Rev N holds the list. Items: the room-12x10 walls of
// finish-import.db.test.ts.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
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
import { acknowledgeDimensions } from '../../lib/sheets/issue-checklist';
import { defaultSheetSetData } from '../../lib/sheets/sheet-set';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { loadIssueChecklist } from '../sheets/issue-checklist';
import { issuePermitSet } from '../sheets/issue-revision';
import { startSourceFileUpload, type DbClient } from '../storage';
import { finishImport, importObjects } from './finish-import';
import { saveImportReview } from './review';

const db = (s: Session) => s.serverDb as unknown as DbClient;
const typed = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const PERMS = ['view_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;
const ctxOf = (m: Member): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(PERMS),
  listedProjectIds: new Set<string>(),
});

const wall = (n: number, side: string, sx: number, sy: number, ex: number, ey: number) => ({
  id: `w${n}`,
  type: 'wall' as const,
  number: n,
  side: side as 'north',
  confidence: 95,
  geometry: { start: { x: sx, y: sy }, end: { x: ex, y: ey } },
  thickness: 4.5,
});
const WALLS = [wall(1, 'south', 144, 0, 0, 0), wall(2, 'east', 144, 120, 144, 0)];
const ACCEPT = WALLS.map((w) => ({ item_id: w.id, decision: 'accepted' as const, fix: null }));

type WallRow = { object_id: string; data: { geometry: { end: { x: number } }; attributes: { lengthSource?: string } } };

describe('EZD-724 importObjects: the length source of an imported wall', () => {
  const ctx = { level: randomUUID(), appUserId: randomUUID(), now: '2026-11-28T12:00:00Z', firstRoomNumber: 1 };
  const sources = (kind: 'scan' | 'pdf') => new Map(WALLS.map((w) => [w.id, kind] as const));
  const built = (lengthSources: ReadonlyMap<string, 'scan' | 'pdf'> | undefined, fixes = {}) =>
    importObjects(WALLS, fixes, { ...ctx, newId: () => randomUUID(), lengthSources })!.objects.map(
      (o) => (o.data as WallRow['data']).attributes.lengthSource,
    );

  it('a scan wall is scan, a scaled PDF wall is pdf, and a wall with no source carries none', () => {
    expect(built(sources('scan'))).toEqual(['scan', 'scan']);
    expect(built(sources('pdf'))).toEqual(['pdf', 'pdf']);
    expect(built(undefined)).toEqual([undefined, undefined]);
  });

  it('a wall whose length was typed or lasered in the review carries none', () => {
    const fixes = { w1: { geometry: { start: { x: 150, y: 0 }, end: { x: 0, y: 0 } }, typed: 150 } };
    expect(built(sources('scan'), fixes)).toEqual([undefined, 'scan']);
  });
});

describe('EZD-724 from an imported wall to the All dimensions typed warning (database)', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let a: Member;
  let sA: Session;
  let b: Member;
  let sB: Session;
  const epochs = new Map<string, number>();

  // A finished import of the two walls, from a session of the given source kind.
  async function imported(kind: 'scan' | 'pdf' | 'dxf'): Promise<{ project: string; walls: WallRow[] }> {
    const [project] = await createProjects(tA, 1);
    const { sourceFile } = await startSourceFileUpload(db(sA), {
      projectId: project!,
      kind: 'polycam_dxf',
      originalName: 'room.dxf',
      contentType: 'image/vnd.dxf',
      size: 10,
      uploadedBy: a.appUserId,
    });
    const job = await adminDb()
      .from('job')
      .insert({
        tenant_id: tA,
        project_id: project,
        kind: 'import',
        payload: { sourceFileIds: [sourceFile.id] },
        status: 'done',
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
        created_by: a.appUserId,
        finished_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (job.error) throw job.error;
    const jobId = (job.data as { id: string }).id;
    const s = await adminDb().from('import_session').insert({
      tenant_id: tA,
      project_id: project,
      source_file_id: sourceFile.id,
      job_id: jobId,
      source_kind: kind,
      status: 'ready',
      items: WALLS,
      summary: {},
    });
    if (s.error) throw s.error;
    await saveImportReview(db(sA), project!, jobId, { mode: null, changes: ACCEPT });
    const result = await finishImport(db(sA), project!, jobId, a.appUserId);
    expect(result.status).toBe('finished');
    const walls = await harnessSql()<WallRow[]>`
      select object_id, data from public.model_object
      where project_id = ${project!}::uuid and type = 'wall' and not deleted
      order by (data -> 'attributes' ->> 'number')::int`;
    return { project: project!, walls: [...walls] };
  }

  const save = async (project: string, id: string, type: string, data: unknown, baseSeq = 0) => {
    if (!epochs.has(project)) {
      const lock = await sA.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-724' });
      if (lock.error) throw new Error(lock.error.message);
      epochs.set(project, Number((lock.data as { lock_epoch: number }).lock_epoch));
    }
    const r = await sA.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epochs.get(project)!,
      p_changes: [{ id, base_seq: baseSeq, deleted: false, type, schema_version: CURRENT_SCHEMA_VERSION, data }],
    });
    if (r.error) throw new Error(r.error.message);
    expect((r.data as { status?: string }).status ?? 'saved').not.toBe('conflict');
  };

  // A dimension with no typed value on the wall's face (the Dimension tool, wall_face).
  const dimension = async (project: string, wallId: string) => {
    const floor = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    const id = randomUUID();
    await save(project, id, 'dimension', {
      geometry: { kind: 'wall_face', wallId, face: 'left' },
      status: 'existing',
      level: floor[0]!.object_id,
      attributes: { kind: 'linear', offset: 12, override: null, auto: null, room: null },
    });
    return id;
  };

  const row = async (project: string, s = sA, m = a) => {
    const out = await loadIssueChecklist(typed(s), project, ctxOf(m), m);
    return out === null ? null : (out.checklist.rows.find((r) => r.id === 'dimensions') ?? 'none');
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, [...PERMS]);
    sA = await signIn(a.email);
    const tB = await createTenant();
    b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, [...PERMS]);
    sB = await signIn(b.email);
  }, 180_000);

  afterAll(async () => {
    try {
      if (tA) await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('Finish import writes scan and PDF walls with their source; CAD walls have none', async () => {
    expect((await imported('scan')).walls.map((w) => w.data.attributes.lengthSource)).toEqual(['scan', 'scan']);
    expect((await imported('pdf')).walls.map((w) => w.data.attributes.lengthSource)).toEqual(['pdf', 'pdf']);
    const cad = await imported('dxf');
    expect(cad.walls.map((w) => w.data.attributes.lengthSource)).toEqual([undefined, undefined]);
    // A dimension on a CAD wall is not drawn-only.
    await dimension(cad.project, cad.walls[0]!.object_id);
    expect(await row(cad.project)).toBe('none');
  });

  it('AC-EZD-724-1, -2: the warning shows for a dimension on a scanned wall, stays hidden once dismissed on the set, and is gone after issue', async () => {
    const { project, walls } = await imported('scan');
    expect(await row(project)).toBe('none');
    const first = await dimension(project, walls[0]!.object_id);
    expect(await row(project)).toMatchObject({ status: 'warning', link: 'show', detail: { count: 1, ids: [first] } });
    // Another company reads nothing of it.
    expect(await row(project, sB, b)).toBeNull();

    // Dismiss: the permit set saved with the shown dimension acknowledged (as the Sheets screen's model edit saves it).
    const setId = randomUUID();
    await save(project, setId, 'sheet_set', acknowledgeDimensions(defaultSheetSetData('permit'), [first]));
    expect(await row(project)).toBe('none');
    expect(await row(project)).toBe('none');

    // A new drawn-only dimension brings it back, for that one only.
    const second = await dimension(project, walls[1]!.object_id);
    expect(await row(project)).toMatchObject({ detail: { count: 1, ids: [second] } });

    // Issue: the still-shown one is added to the stored set (the first stays), and Rev 0 holds both.
    const issued = await issuePermitSet(typed(sA), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      sheetSet: { id: randomUUID(), data: acknowledgeDimensions(defaultSheetSetData('permit'), [second]) },
    });
    expect(issued).toMatchObject({ ok: true, revNo: 0 });
    if (!issued.ok) return;
    expect(await row(project)).toBe('none');
    const [frozen] = await harnessSql()<{ model_json: { objects: { id: string; data: { acknowledgedDimensions?: string[] } }[] } }[]>`
      select model_json from public.model_version where id = ${issued.modelVersionId}::uuid`;
    expect(frozen!.model_json.objects.find((o) => o.id === setId)?.data.acknowledgedDimensions).toEqual([first, second]);
  });

  it('typing the wall length (the wall saved without its source) clears the warning', async () => {
    const { project, walls } = await imported('pdf');
    const w = walls[0]!;
    await dimension(project, w.object_id);
    expect(await row(project)).toMatchObject({ detail: { count: 1 } });
    const { lengthSource: _drop, ...attributes } = w.data.attributes;
    void _drop;
    await save(project, w.object_id, 'wall', { ...w.data, attributes }, 1);
    expect(await row(project)).toBe('none');
  });
});
