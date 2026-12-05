// EZD-910 (AC-EZD-910-1 "Accepting Arch rev C leaves model objects unchanged and flagged"; S11 Keep Arch rev B, Accept
// Arch rev C; S11 Decisions 1, 5; vault/build/assumptions/EZD-910.md Settled "What the buttons act on", "Flags after
// Accept"). Untagged, so desktop 1600 x 1000. The test makes its own company (never tenant 1).
// One reference with two ready versions, as the reference_convert job leaves them: Arch rev B (current, the EZD-901a
// fixture) and C (fixtures/synthetic/architect-plan-rev.dxf, the wall 108 moved 6" east). A member with Upload
// references opens reference mode: the diff shows C against B with "Keep Arch rev B" and "Accept Arch rev C". Keep
// stores C as kept (B stays current, Keep goes, Accept stays). Accept makes C current: the buttons hide, the selects
// keep the pair, the change list still lists the moved wall, the plan reads its references again, and the project's
// model objects and checkpoints are as they were. The Files tab, open beside the inspector, follows both choices.
import type { Page } from '@playwright/test';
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
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';

const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('EZD-910 Keep or accept a revision', () => {
  let tenant = '';
  const seeded: SeededReference[] = [];

  test.afterAll(async () => {
    try {
      for (const s of seeded) await removeSeededReference(adminDb(), s);
      if (tenant) await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('Keep stores the choice; Accept makes Arch rev C current and leaves the model unchanged and flagged (AC-EZD-910-1)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'upload_references']);
    const at = { tenantId: tenant, projectId: ids.P1, uploadSource: true };
    const b = await seedReadyReference(adminDb(), { ...at, revLabel: 'B' });
    seeded.push(b);
    const c = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev.dxf',
      versionOf: b.referenceId,
      versionNo: 2,
      revLabel: 'C',
    });
    seeded.push(c);

    const versionOf = async (id: string) =>
      (
        await harnessSql()<{ is_current: boolean; decision: string | null }[]>`
          select is_current, decision from public.reference_drawing where id = ${id}::uuid`
      )[0];
    const model = async () =>
      (
        await harnessSql()<{ objects: string; checkpoints: number }[]>`
          select
            (select coalesce(string_agg(object_id::text || ':' || updated_seq::text, ',' order by object_id), '')
               from public.model_object where project_id = ${ids.P1}::uuid) as objects,
            (select count(*)::int from public.model_version where project_id = ${ids.P1}::uuid) as checkpoints`
      )[0];

    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    const reference = page.locator('[data-rail-tool="reference"]');
    if (!(await reference.isVisible())) await page.locator('[data-rail-tool="more-tools"]').click();
    await reference.click();
    await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');

    const diff = tid(page, 'reference-diff');
    await expect(diff).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'reference-diff-current')).toHaveValue(c.referenceId);
    await expect(tid(page, 'reference-diff-compared')).toHaveValue(b.referenceId);
    await expect(diff).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    const movedRow = tid(page, 'reference-diff-row').filter({
      hasText: 'LWPOLYLINE moved 6" east',
    });
    await expect(movedRow).toHaveCount(1);
    await expect(tid(page, 'reference-keep')).toHaveText('Keep Arch rev B');
    await expect(tid(page, 'reference-accept')).toHaveText('Accept Arch rev C');
    const before = await model();
    // The Files tab, open beside the inspector: C is new (no decision), B is current.
    await tid(page, 'reference-tab-files').click();
    const rowC = page.locator('[data-testid="reference-version-row"][data-version="2"]');
    const rowB = page.locator('[data-testid="reference-version-row"][data-version="1"]');
    await expect(rowC).toHaveAttribute('data-current', 'false');
    await expect(rowC.getByTestId('reference-new-rev')).toBeVisible();

    // Keep Arch rev B: C is stored as kept, B stays current; Accept stays available.
    await tid(page, 'reference-keep').click();
    await expect(tid(page, 'reference-keep')).toHaveCount(0);
    await expect(tid(page, 'reference-accept')).toBeVisible();
    expect(await versionOf(c.referenceId)).toEqual({ is_current: false, decision: 'kept' });
    expect(await versionOf(b.referenceId)).toMatchObject({ is_current: true });
    // The Files tab reads the versions again: C is no longer new.
    await expect(rowC.getByTestId('reference-new-rev')).toHaveCount(0);
    await expect(rowB).toHaveAttribute('data-current', 'true');

    // Accept Arch rev C: C is current; the plan reads its references again.
    const relisted = page.waitForResponse(
      (r) =>
        r.request().method() === 'GET' &&
        new URL(r.url()).pathname === `/api/projects/${ids.P1}/references`,
    );
    await tid(page, 'reference-accept').click();
    await relisted;
    await expect(tid(page, 'reference-decide')).toHaveCount(0);
    expect(await versionOf(c.referenceId)).toEqual({ is_current: true, decision: 'accepted' });
    expect(await versionOf(b.referenceId)).toMatchObject({ is_current: false });
    await expect(rowC).toHaveAttribute('data-current', 'true');
    await expect(rowB).toHaveAttribute('data-current', 'false');

    // AC-EZD-910-1: model objects unchanged (no checkpoint either) and still flagged: the pair stays in the selects
    // and its change list still lists the moved wall.
    expect(await model()).toEqual(before);
    await expect(tid(page, 'reference-diff-current')).toHaveValue(c.referenceId);
    await expect(tid(page, 'reference-diff-compared')).toHaveValue(b.referenceId);
    await expect(diff).toHaveAttribute('data-state', 'ready');
    await expect(movedRow).toHaveCount(1);
  });
});
