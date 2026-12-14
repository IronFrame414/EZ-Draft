// EZD-2148 (Q-0934; S01 States "Locked by another editor: card can show the editor's initials"; AC-EZD-2148-1,
// -2): on the Projects page, another member's lock shows their initials on the project's card (the full name as
// its accessible name), the viewer's own lock shows none, and a lock taken or released while the page is open shows
// without a reload: the holder change pushes project_lock.changed on the viewer's user channel and the page reads
// the holders again (vault/build/assumptions/EZD-2148.md). The lock is changed by updating its row, as the lock
// functions do, so the trigger fires. Untagged, so desktop 1600 x 1000. Its own company (never tenant 1).
// AC-EZD-2148-4 ("The gate passes") is the gate itself, `node scripts/check.mjs`, which runs this spec, the unit and
// database tests of this ticket (card, store, route, lock holder reads and push), the money-scan case of the new
// route and the API gate list with the new function.
import {
  cleanup,
  closeHarness,
  createTenant,
  expect,
  harnessSql,
  test,
} from '../test-harness/e2e/test';
import { ownerMember, seedFixtureH, viewerMember } from '../test-harness/projects-search-fixture';

test.describe('EZD-2148 lock holder on the Projects card', () => {
  test.afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  async function makeLock(tenant: string, project: string, holder: string | null) {
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
      values (${project}::uuid, ${tenant}::uuid, ${holder}::uuid,
        ${holder === null ? null : new Date().toISOString()}::timestamptz)`;
  }

  async function setHolder(project: string, holder: string | null) {
    await harnessSql()`
      update public.edit_lock
      set holder_app_user_id = ${holder}::uuid,
        since = ${holder === null ? null : new Date().toISOString()}::timestamptz
      where project_id = ${project}::uuid`;
  }

  test('EZD-2148 lock holder initials on the Projects card follow the lock without a reload', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureH(tenant);
    const owner = await ownerMember(tenant);
    const editor = await viewerMember(tenant);
    await harnessSql()`update public.app_user set name = 'Dana Reyes' where id = ${editor.appUserId}::uuid`;
    // The owner's own lock on Hall: no initials there.
    await makeLock(tenant, ids.hall, owner.appUserId);
    await makeLock(tenant, ids.kitchen, null);
    await signInAs(owner.email);
    await page.goto('/');
    const card = (id: string) =>
      page.locator(`[data-testid="project-card"][data-project-id="${id}"]`);
    await expect(card(ids.kitchen).getByTestId('project-card-name')).toBeVisible();
    await expect(card(ids.hall).getByTestId('project-card-name')).toBeVisible();
    await expect(card(ids.kitchen).getByTestId('project-card-lock-holder')).toHaveCount(0);
    await expect(card(ids.hall).getByTestId('project-card-lock-holder')).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { __ezd2148: boolean }).__ezd2148 = true;
    });
    // The user channel is joined (the bell's signal; the page's handle shares the channel).
    await expect(page.getByTestId('notification-bell')).toHaveAttribute('data-realtime', 'ready');

    // Another member takes the lock: the initials show, with the full name.
    await setHolder(ids.kitchen, editor.appUserId);
    await expect(card(ids.kitchen).getByRole('img', { name: 'Dana Reyes' })).toHaveText('DR');
    await expect(card(ids.hall).getByTestId('project-card-lock-holder')).toHaveCount(0);

    // They release it: the initials go.
    await setHolder(ids.kitchen, null);
    await expect(card(ids.kitchen).getByTestId('project-card-lock-holder')).toHaveCount(0);

    // The same document throughout (no reload).
    expect(
      await page.evaluate(() => (window as unknown as { __ezd2148?: boolean }).__ezd2148),
    ).toBe(true);
  });
});
