// EZD-801 (AC-EZD-801-1 "A detail saves and reopens with its content."; 03b rule 3; 03c detail; CLAUDE.md rule 4;
// vault/build/assumptions/EZD-801.md Settled "Where details live", "Detail number"):
// - a project detail is a detail model object with no level: it saves through save_objects and reopens through the
//   model load with the same title, scale, sheet, keynotes, steps and parts;
// - the next number never reuses a deleted detail's number;
// - public.detail, the company detail library: one company never reads or changes another company's rows, and no
//   member writes another company's row (EZD-817 adds own-company writes for Settings > Libraries).
// Expected values are the fixture's own (the board S10Detail's text) and the Settled rows.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, newDetailData, type DetailData } from '@ezdraft/geometry';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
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
import type { PermissionKey } from '../../lib/permissions/catalog';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { loadModel, saveObjects, type ObjectChange } from '../model/model';
import { loadLibraryDetails, loadProjectDetails } from './detail';

type Db = SupabaseClient<Database>;
const EDITOR: readonly PermissionKey[] = ['view_projects', 'edit_model'];
const db = (s: Session) => s.serverDb as unknown as Db;

const ctxOf = (m: Member): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(EDITOR),
  listedProjectIds: new Set<string>(),
});

const upsert = (id: string, data: DetailData, baseSeq = 0): ObjectChange => ({
  id,
  baseSeq,
  deleted: false,
  type: 'detail',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as unknown as Record<string, unknown>,
});

const shelf = (number: number): DetailData => ({
  ...newDetailData({
    number,
    title: 'Floating shelf at range wall',
    scale: 'nts',
    start: 'blank',
    layerId: randomUUID(),
    layerName: 'Layer 1',
  }),
  keynotes: [
    {
      id: randomUUID(),
      number: 1,
      text: 'White oak shelf, 1 3/4", finish to match cabinets',
      bubble: null,
    },
    { id: randomUUID(), number: 2, text: '1/2" steel rod, 3 per shelf, welded to plate', bubble: null },
  ],
  steps: [
    { id: randomUUID(), text: 'Open wall, add 2x8 blocking, notch 3/16" for plate', layer: null },
    { id: randomUUID(), text: 'Lag plate, check level across all rods', layer: null },
  ],
  parts: [
    {
      id: randomUUID(),
      name: 'White oak shelf',
      size: '1 3/4 × 10 × 48',
      qty: 1,
      existing: false,
      libraryPartId: null,
      shapeIds: [],
    },
  ],
});

describe('EZD-801 detail (database)', () => {
  let tenant = '';
  let other = '';
  let project = '';
  let otherProject = '';
  let a: Member;
  let b: Member;
  let sa: Session;
  let sb: Session;

  beforeAll(async () => {
    tenant = await createTenant();
    other = await createTenant();
    [project] = await createProjects(tenant, 1);
    [otherProject] = await createProjects(other, 1);
    a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, [...EDITOR]);
    b = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, b.membershipId, [...EDITOR]);
    sa = await signIn(a.email);
    sb = await signIn(b.email);
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  describeTenantIsolation('detail', {
    makeRow: (t) => ({ tenant_id: t, title: 'Iso detail', scale: 'nts', data: {} }),
  });

  it('AC-1 a detail saves and reopens with its content', async () => {
    const id = randomUUID();
    const data = shelf(1);
    const saved = await saveObjects(db(sa), project, { lockEpoch: 0, changes: [upsert(id, data)] }, a.appUserId);
    expect(saved.ok).toBe(true);
    // Reopen: the model load the editor opens with.
    const model = await loadModel(db(sa), project, ctxOf(a));
    const found = model?.objects.find((o) => o.id === id);
    expect(found?.type).toBe('detail');
    expect(found?.data).toEqual(data);
    // An edit saves over it and reopens changed.
    const seq = saved.ok ? saved.objects[0].updatedSeq : 0;
    const edited: DetailData = { ...data, title: 'D-1 Floating shelf', scale: '3', sheet: 'A4.0' };
    const again = await saveObjects(
      db(sa),
      project,
      { lockEpoch: 0, changes: [upsert(id, edited, seq)] },
      a.appUserId,
    );
    expect(again.ok).toBe(true);
    const reopened = await loadModel(db(sa), project, ctxOf(a));
    expect(reopened?.objects.find((o) => o.id === id)?.data).toEqual(edited);
  });

  it('a detail with a missing title is refused and nothing is written', async () => {
    const id = randomUUID();
    const r = await saveObjects(
      db(sa),
      project,
      { lockEpoch: 0, changes: [upsert(id, { ...shelf(2), title: '' })] },
      a.appUserId,
    );
    expect(r).toEqual({ ok: false, code: 'invalid_object', invalid: [{ id, issue: 'invalid_data' }] });
    const rows = await harnessSql()`select 1 from public.model_object where object_id = ${id}::uuid`;
    expect(rows).toHaveLength(0);
  });

  it('a deleted detail keeps its number: the next one is past it', async () => {
    const [p] = await createProjects(tenant, 1);
    const one = randomUUID();
    const two = randomUUID();
    const s1 = await saveObjects(
      db(sa),
      p,
      { lockEpoch: 0, changes: [upsert(one, shelf(1)), upsert(two, shelf(2))] },
      a.appUserId,
    );
    expect(s1.ok).toBe(true);
    expect((await loadProjectDetails(db(sa), p))?.nextNumber).toBe(3);
    const seqTwo = s1.ok ? s1.objects.find((o) => o.id === two)!.updatedSeq : 0;
    const del = await saveObjects(
      db(sa),
      p,
      { lockEpoch: 0, changes: [{ id: two, baseSeq: seqTwo, deleted: true }] },
      a.appUserId,
    );
    expect(del.ok).toBe(true);
    const after = await loadProjectDetails(db(sa), p);
    expect(after?.details.map((d) => d.number)).toEqual([1]);
    expect(after?.nextNumber).toBe(3);
  });

  it("another company's member reads neither the project's details nor the company library", async () => {
    await saveObjects(
      db(sa),
      project,
      { lockEpoch: 0, changes: [upsert(randomUUID(), shelf(5))] },
      a.appUserId,
    );
    expect(await loadProjectDetails(db(sb), project)).toBeNull();
    expect((await loadProjectDetails(db(sb), otherProject))?.details).toEqual([]);
    const lib = await adminDb()
      .from('detail')
      .insert({ tenant_id: tenant, title: 'Shelf bracket', scale: '3', data: {} })
      .select('id')
      .single();
    expect(lib.error).toBeNull();
    expect((await loadLibraryDetails(db(sa))).map((r) => r.id)).toContain(lib.data!.id);
    expect((await loadLibraryDetails(db(sb))).map((r) => r.id)).not.toContain(lib.data!.id);
  });

  // EZD-817: members now write their own company's library rows (Settings > Libraries; the routes check the
  // Libraries switch, as library_item's do). Another company's rows stay out of reach.
  it("a member writes only their own company's library rows", async () => {
    const other = await createTenant();
    const ins = await db(sa).from('detail').insert({ tenant_id: other, title: 'Direct', scale: 'nts', data: {} });
    expect(ins.error).not.toBeNull();
    const rows = await harnessSql()`select 1 from public.detail where title = 'Direct'`;
    expect(rows).toHaveLength(0);
  });
});
