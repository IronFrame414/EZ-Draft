// EZD-1606 (CLAUDE.md rule 4; S09 Decision 5; Q-0192; vault/build/assumptions/EZD-1606.md Settled "Writes and the AC";
// 20261205150000_catalog_item_writes.sql): members add and change catalog items within their company, and an item saved
// to one project only within that project's scope (the EZD-006 template). Another company can neither read nor change a
// library item or a project-only item, and a member whose scope leaves the project out cannot see, add or change the
// project-only item. Expected values from the policy template: refused inserts fail with 42501, refused updates touch
// no row.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('EZD-1606 catalog_item member writes', () => {
  let tenantA = '';
  let tenantB = '';
  let pA = '';
  let pOther = '';
  let editor: Session;
  let scoped: Session;
  let stranger: Session;
  let libraryId = '';
  let projectId = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [pA, pOther] = await createProjects(tenantA, 2);
    const a = await createMember({ tenantId: tenantA, scope: 'all' });
    const s = await createMember({ tenantId: tenantA, scope: 'listed', listed: [pOther!] });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    editor = await signIn(a.email);
    scoped = await signIn(s.email);
    stranger = await signIn(b.email);
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('a member adds a library item and a project-only item in their own company', async () => {
    const lib = await editor.serverDb
      .from('catalog_item')
      .insert({ tenant_id: tenantA, category: 'tile', name: 'Library tile' })
      .select('id, project_id')
      .single();
    expect(lib.error).toBeNull();
    expect(lib.data!.project_id).toBeNull();
    libraryId = lib.data!.id;
    const own = await editor.serverDb
      .from('catalog_item')
      .insert({ tenant_id: tenantA, project_id: pA, category: 'tile', name: 'Project tile' })
      .select('id, project_id')
      .single();
    expect(own.error).toBeNull();
    expect(own.data!.project_id).toBe(pA);
    projectId = own.data!.id;
  });

  it('another company cannot read, add to or change either item', async () => {
    const read = await stranger.serverDb.from('catalog_item').select('id').in('id', [libraryId, projectId]);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const ins = await stranger.serverDb.from('catalog_item').insert({ tenant_id: tenantA, category: 'tile', name: 'Planted' });
    expect(ins.error?.code).toBe('42501');
    const insProject = await stranger.serverDb
      .from('catalog_item')
      .insert({ tenant_id: tenantB, project_id: pA, category: 'tile', name: 'Planted' });
    expect(insProject.error).not.toBeNull();
    const upd = await stranger.serverDb
      .from('catalog_item')
      .update({ name: 'Taken' })
      .in('id', [libraryId, projectId])
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([]);
    // Nor move an own item into the other company.
    const own = await stranger.serverDb
      .from('catalog_item')
      .insert({ tenant_id: tenantB, category: 'tile', name: 'Mine' })
      .select('id')
      .single();
    expect(own.error).toBeNull();
    const move = await stranger.serverDb
      .from('catalog_item')
      .update({ tenant_id: tenantA })
      .eq('id', own.data!.id)
      .select('id');
    expect(move.error?.code).toBe('42501');
  });

  it('a member whose scope leaves the project out cannot see, add or change its project-only item', async () => {
    const read = await scoped.serverDb.from('catalog_item').select('id').in('id', [libraryId, projectId]);
    expect(read.error).toBeNull();
    expect(read.data!.map((r) => r.id)).toEqual([libraryId]);
    const ins = await scoped.serverDb
      .from('catalog_item')
      .insert({ tenant_id: tenantA, project_id: pA, category: 'tile', name: 'Out of scope' });
    expect(ins.error?.code).toBe('42501');
    const upd = await scoped.serverDb
      .from('catalog_item')
      .update({ name: 'Changed' })
      .eq('id', projectId)
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([]);
    // Nor move a library item into that project.
    const move = await scoped.serverDb
      .from('catalog_item')
      .update({ project_id: pA })
      .eq('id', libraryId)
      .select('id');
    expect(move.error?.code).toBe('42501');
    const [row] = await harnessSql()<{ name: string; project_id: string | null }[]>`
      select name, project_id from public.catalog_item where id = ${projectId}::uuid`;
    expect(row).toEqual({ name: 'Project tile', project_id: pA });
  });

  it('a member in scope changes their own items', async () => {
    const upd = await editor.serverDb
      .from('catalog_item')
      .update({ finish: 'Matte' })
      .in('id', [libraryId, projectId])
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data!.map((r) => r.id).sort()).toEqual([libraryId, projectId].sort());
  });
});
