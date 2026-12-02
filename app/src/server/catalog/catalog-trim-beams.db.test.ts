// EZD-516 (05-screens.md Q-0768 "Catalog gets a tenth group, Trim and beams, at the end of the list. Faux beam
// finishes pick from it"; CLAUDE.md rule 4; AC-EZD-516-1): catalog_item takes the 'trim_beams' group, still refuses a
// group that is not on the list, and a Trim and beams item of one company is neither read nor changed by a member of
// another (the table's policies are unchanged; this proves them for the new group).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';

async function codeOf(work: PromiseLike<unknown>): Promise<string | null> {
  try {
    await work;
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? 'no_code';
  }
}

describe('EZD-516 catalog_item Trim and beams', () => {
  let tenantA = '';
  let tenantB = '';
  let walnut = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name)
      values (${tenantA}::uuid, 'trim_beams', 'Faux walnut, hand-hewn') returning id`;
    walnut = row!.id;
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('takes trim_beams and still refuses a group that is not on the list', async () => {
    expect(walnut).not.toBe('');
    const insert = (category: string) =>
      harnessSql()`insert into public.catalog_item (tenant_id, category, name)
        values (${tenantA}::uuid, ${category}, 'Crown')`;
    expect(await codeOf(insert('trim_beams'))).toBeNull();
    expect(await codeOf(insert('windows_doors'))).toBeNull();
    expect(await codeOf(insert('beams'))).toBe('23514');
    expect(await codeOf(insert('furniture'))).toBe('23514');
  });

  it("a member reads their own company's Trim and beams item", async () => {
    const member = await createMember({ tenantId: tenantA, scope: 'all' });
    const session = await signIn(member.email);
    const own = await session.serverDb
      .from('catalog_item')
      .select('id, name')
      .eq('category', 'trim_beams')
      .eq('id', walnut);
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ id: walnut, name: 'Faux walnut, hand-hewn' }]);
  });

  it('a member of another company cannot read, change or delete it', async () => {
    const other = await createMember({ tenantId: tenantB, scope: 'all' });
    const session = await signIn(other.email);
    const read = await session.serverDb.from('catalog_item').select('id').eq('id', walnut);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const upd = await session.serverDb
      .from('catalog_item')
      .update({ name: 'Taken' })
      .eq('id', walnut)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const del = await session.serverDb.from('catalog_item').delete().eq('id', walnut).select('id');
    expect(del.data ?? []).toEqual([]);
    const [row] = await harnessSql()<{ name: string }[]>`
      select name from public.catalog_item where id = ${walnut}::uuid`;
    expect(row?.name).toBe('Faux walnut, hand-hewn');
  });
});
