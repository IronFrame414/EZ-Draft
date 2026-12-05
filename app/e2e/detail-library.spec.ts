// EZD-814 (AC-EZD-814-1 "A library detail copied into a job and edited leaves the library copy unchanged."; S10 Tab:
// Library "copy a saved detail into the job. Copy is edited in place; the library version does not change.";
// vault/build/assumptions/EZD-814.md Settled "Library copy": a new project detail with librarySourceId and the next
// number, badge "Library copy"). Local stack, real sign-in. A member with Edit model copies the company's "Shower curb"
// from the Library tab, renames the copy, and the saved copy and the library row are read back (service role).
import type { DetailData } from '@ezdraft/geometry';
import { newDetailData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

async function projectDetails(projectId: string): Promise<DetailData[]> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return (data as { data: DetailData }[]).map((r) => r.data);
}

test.describe('EZD-814 Detail library', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-814-1: a library detail copied into a job and edited leaves the library copy unchanged', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const keynote = randomUUID();
    const content: DetailData = {
      ...newDetailData({
        number: 1,
        title: 'Shower curb',
        scale: '1-1/2',
        start: 'blank',
        layerId: randomUUID(),
        layerName: 'Layer 1',
      }),
      keynotes: [{ id: keynote, number: 1, text: 'Slope pan 1/4" per foot', bubble: null }],
    };
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.detail (tenant_id, title, scale, data)
      values (${tenant}::uuid, 'Shower curb', '1-1/2', ${harnessSql().json(content as never)})
      returning id`;
    const [before] = await harnessSql()<{ data: unknown; title: string; updated_at: Date }[]>`
      select data, title, updated_at from public.detail where id = ${row.id}::uuid`;
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_model']);
    await signInAs(member.email);

    await page.goto(`/projects/${ids.P1}/details/new`);
    await page.getByRole('tab', { name: 'Library' }).click();
    await page.getByRole('button', { name: 'Copy Shower curb into this job' }).click();
    await expect(page.getByTestId('detail-badge')).toHaveText('Library copy');
    const title = page.getByTestId('detail-title');
    await expect(title).toHaveValue('Shower curb');

    await title.fill('Shower curb at hall bath');
    await title.press('Enter');
    await expect
      .poll(async () => (await projectDetails(ids.P1))[0]?.title, { timeout: 15_000 })
      .toBe('Shower curb at hall bath');
    const [copy] = await projectDetails(ids.P1);
    expect(copy.librarySourceId).toBe(row.id);
    expect(copy.start).toBe('copy');
    expect(copy.keynotes.map((k) => k.text)).toEqual(['Slope pan 1/4" per foot']);

    const [after] = await harnessSql()<{ data: unknown; title: string; updated_at: Date }[]>`
      select data, title, updated_at from public.detail where id = ${row.id}::uuid`;
    expect(after.title).toBe('Shower curb');
    expect(after.data).toEqual(before.data);
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
  });
  // Settled "S15h Open and Add": library mode at a Settings route, no Place or Extrude; saves write the library row.
  test('S15h Add and Open: the library editor makes and saves a library detail', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, ['settings_libraries']);
    await signInAs(member.email);

    await page.goto('/settings/libraries/details/new');
    await page.getByRole('button', { name: '+ New detail' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await expect(dialog.getByRole('radio', { name: 'Underlay' })).toHaveCount(0);
    await page.getByTestId('new-detail-title').fill('Tile threshold');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('detail-inspector')).toBeVisible();
    await expect(page.getByTestId('detail-place-on-sheet')).toHaveCount(0);
    await expect(page.getByTestId('detail-extrude')).toHaveCount(0);

    const rows = async () =>
      harnessSql()<{ id: string; title: string }[]>`
        select id, title from public.detail where tenant_id = ${tenant}::uuid`;
    await expect
      .poll(async () => (await rows()).map((r) => r.title), { timeout: 15_000 })
      .toEqual(['Tile threshold']);
    const [made] = await rows();

    await page.goto(`/settings/libraries/details/${made.id}`);
    const title = page.getByTestId('detail-title');
    await expect(title).toHaveValue('Tile threshold');
    await title.fill('Tile threshold, marble');
    await title.press('Enter');
    await expect
      .poll(async () => (await rows()).map((r) => r.title), { timeout: 15_000 })
      .toEqual(['Tile threshold, marble']);
  });
});
