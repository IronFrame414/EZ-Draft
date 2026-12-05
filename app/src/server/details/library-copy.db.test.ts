// EZD-814 (AC-EZD-814-1 "A library detail copied into a job and edited leaves the library copy unchanged."; S10 Tab:
// Library; S15h Detail row "Editing a library detail does not change copies already placed in projects."; S15h
// Validation "shows how many projects hold copies"; vault/build/assumptions/EZD-814.md Settled "Library copy", "Save
// to company library"; CLAUDE.md rule 4). Local database, real sign-in. A project detail is saved to the company
// library, copied into a second project through the model save, edited and saved again; the library row's title,
// scale, data and updated_at stay as they were, and the other way round. Another company never reads or changes the
// row. Expected values are the Settled rows'.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, newDetailData, type DetailData } from '@ezdraft/geometry';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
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
import { copyOfLibraryDetail, libraryDataOf } from '../../lib/details/detail-library';
import { withKeynoteText, withNewKeynote } from '../../editor/details/detail-model';
import type { Database } from '../db/database.types';
import { libraryUsageCount } from '../libraries/library-details';
import { saveObjects, type ObjectChange } from '../model/model';
import {
  readLibraryDetailContent,
  saveDetailToLibrary,
  writeLibraryDetailContent,
} from './library-copy';

type Db = SupabaseClient<Database>;
type Who = { member: Member; session: Session; db: Db };

const KEYNOTE = '33333333-3333-4333-8333-333333333333';

async function memberOf(tenant: string): Promise<Who> {
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, [
    'view_projects',
    'edit_model',
    'edit_catalog',
  ]);
  const session = await signIn(member.email);
  return { member, session, db: session.serverDb as unknown as Db };
}

const upsert = (id: string, data: DetailData, baseSeq = 0): ObjectChange => ({
  id,
  baseSeq,
  deleted: false,
  type: 'detail',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as unknown as Record<string, unknown>,
});

async function save(w: Who, project: string, changes: ObjectChange[]) {
  const r = await saveObjects(w.db, project, { lockEpoch: 0, changes }, w.member.appUserId);
  if (!r.ok) throw new Error(`save refused: ${r.code}`);
  return r.objects;
}

const libraryRow = async (id: string) =>
  (
    await harnessSql()<{ title: string; scale: string; data: unknown; updated_at: Date }[]>`
      select title, scale, data, updated_at from public.detail where id = ${id}::uuid`
  )[0];

const objectData = async (project: string, id: string) =>
  (
    await harnessSql()<{ data: DetailData }[]>`
      select data from public.model_object where project_id = ${project}::uuid and object_id = ${id}::uuid`
  )[0].data;

function jobDetail(number: number): DetailData {
  const d = newDetailData({
    number,
    title: 'Shower curb',
    scale: '1-1/2',
    start: 'blank',
    layerId: randomUUID(),
    layerName: 'Layer 1',
  });
  return withKeynoteText(withNewKeynote(d, KEYNOTE), KEYNOTE, 'Slope pan 1/4" per foot');
}

describe('EZD-814 library copy (database)', () => {
  let tenantA = '';
  let tenantB = '';
  let a: Who;
  let b: Who;
  let projectA2 = '';
  let libraryId = '';
  let copyId = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    a = await memberOf(tenantA);
    b = await memberOf(tenantB);
    [projectA2] = await createProjects(tenantA, 1);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('Save to company library writes a row without placement, underlay or extrusions', async () => {
    const placed: DetailData = {
      ...jobDetail(1),
      sheet: 'A5.1',
      placement: { sheet: 'A5.1', position: { x: 2, y: 3 } },
    };
    const saved = await saveDetailToLibrary(a.db, tenantA, placed, a.member.appUserId);
    libraryId = saved.id;
    expect([saved.title, saved.scale]).toEqual(['Shower curb', '1-1/2']);
    const row = await libraryRow(libraryId);
    expect(row.data).toEqual(libraryDataOf(placed));
    expect((row.data as DetailData).placement).toBeNull();
  });

  it('AC-EZD-814-1: a copy edited in the job leaves the library row unchanged', async () => {
    const before = await libraryRow(libraryId);
    const content = await readLibraryDetailContent(a.db, libraryId);
    expect(content).not.toBeNull();
    copyId = randomUUID();
    const copy = copyOfLibraryDetail({ libraryId, source: content!.data, number: 4 });
    const [first] = await save(a, projectA2, [upsert(copyId, copy)]);
    expect((await objectData(projectA2, copyId)).librarySourceId).toBe(libraryId);

    // The job edits its copy: a new keynote text, a new title.
    const edited: DetailData = {
      ...withKeynoteText(copy, KEYNOTE, 'Curb 4" high at this job'),
      title: 'Shower curb at hall bath',
    };
    await save(a, projectA2, [upsert(copyId, edited, first.updatedSeq)]);
    const stored = await objectData(projectA2, copyId);
    expect(stored.keynotes[0].text).toBe('Curb 4" high at this job');
    expect(stored.title).toBe('Shower curb at hall bath');

    const after = await libraryRow(libraryId);
    expect(after.title).toBe(before.title);
    expect(after.scale).toBe(before.scale);
    expect(after.data).toEqual(before.data);
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
    expect((after.data as DetailData).keynotes[0].text).toBe('Slope pan 1/4" per foot');
  });

  it('the project holding the copy is counted (S15h "how many projects hold copies")', async () => {
    expect(await libraryUsageCount(a.db, 'detail', libraryId)).toBe(1);
  });

  it('editing the library row leaves the copy in the job unchanged (S15h Detail row)', async () => {
    const before = await objectData(projectA2, copyId);
    const content = await readLibraryDetailContent(a.db, libraryId);
    const changed = withKeynoteText(content!.data, KEYNOTE, 'Library text changed');
    expect(await writeLibraryDetailContent(a.db, libraryId, changed)).not.toBeNull();
    expect((await libraryRow(libraryId)).data).toEqual(libraryDataOf(changed));
    expect(await objectData(projectA2, copyId)).toEqual(before);
  });

  it('another company neither reads nor changes the library row (rule 4)', async () => {
    const before = await libraryRow(libraryId);
    expect(await readLibraryDetailContent(b.db, libraryId)).toBeNull();
    expect(await writeLibraryDetailContent(b.db, libraryId, jobDetail(1))).toBeNull();
    // An insert naming company A is refused by the insert policy.
    await expect(
      saveDetailToLibrary(b.db, tenantA, jobDetail(1), b.member.appUserId),
    ).rejects.toThrow();
    const after = await libraryRow(libraryId);
    expect(after.data).toEqual(before.data);
  });
});
