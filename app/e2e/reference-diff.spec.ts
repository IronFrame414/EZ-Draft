// EZD-909b (AC-EZD-909b-1 "A moved wall in the new version is listed and tagged on the canvas"; AC-EZD-909b-2 "choosing
// another pair queues one job, and a second visit to that pair uses the cached result"; S11 Inspector, Chip;
// vault/build/assumptions/EZD-909b.md Settled "AC tests": "AC-909b-1: with the fixture pair, the moved wall has a row
// and a canvas tag. AC-909b-2: choosing another pair adds exactly one job row, and choosing it again adds none and reads
// the stored diff"). Untagged, so desktop 1600 x 1000. The test makes its own company (never tenant 1).
// One reference with three ready versions, as the reference_convert job leaves them: Arch rev B (current, the EZD-901a
// fixture), C (fixtures/synthetic/architect-plan-rev.dxf) and D (the same revision with every handle stripped). In
// both revisions the wall 108 (LWPOLYLINE on A-WALL) moved 6" east (architect-plan-rev.dxf.expected.json). The default
// pair is D (newest) against B (current); the diff jobs run through the app's own job runner.
// EZD-2201 (AC-EZD-2201-3): this spec passes 20 runs in a row with 4 workers, with no longer timeout and no retry; its
// jobs finish on screen even when every live job message is lost (lib/jobs/quiet-reads.ts).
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('EZD-909b Reference diff view', () => {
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

  test('the moved wall is listed and tagged; another pair queues one job and a second visit uses the cache (AC-EZD-909b-1, -2)', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects']);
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
    const d = await seedReadyReference(adminDb(), {
      ...at,
      fixture: 'fixtures/synthetic/architect-plan-rev-nohandles.dxf',
      versionOf: b.referenceId,
      versionNo: 3,
      revLabel: 'D',
    });
    seeded.push(d);

    const diffJobs = async (from: string, to: string) =>
      (
        await harnessSql()<{ n: number }[]>`
          select count(*)::int as n from public.job
          where tenant_id = ${tenant}::uuid and kind = 'diff'
            and payload ->> 'fromVersionId' = ${from} and payload ->> 'toVersionId' = ${to}`
      )[0].n;

    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 60_000 });
    const reference = page.locator('[data-rail-tool="reference"]');
    if (!(await reference.isVisible())) await page.locator('[data-rail-tool="more-tools"]').click();
    await reference.click();
    await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');

    // The default pair: Current is the newest (D), Compared the accepted current one (B).
    const diff = tid(page, 'reference-diff');
    await expect(diff).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'reference-diff-current')).toHaveValue(d.referenceId);
    await expect(tid(page, 'reference-diff-compared')).toHaveValue(b.referenceId);
    await expect(diff).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    expect(await diffJobs(b.referenceId, d.referenceId)).toBe(1);

    // AC-EZD-909b-1: the moved wall has a row and a canvas tag.
    const movedRow = tid(page, 'reference-diff-row').filter({
      hasText: 'LWPOLYLINE moved 6" east',
    });
    await expect(movedRow).toHaveCount(1);
    await expect(movedRow).toHaveAttribute('data-kind', 'moved');
    await expect(tid(page, 'reference-diff-chip')).toHaveText('Show Arch rev D changes');
    const movedTag = page.locator('[data-testid="reference-diff-tag"][data-kind="moved"]');
    await expect(movedTag).toHaveCount(1);
    await expect(movedTag).toHaveText('MOVED 6"');
    await expect(movedTag).toBeVisible();
    // The chip turns the tags off and on.
    await tid(page, 'reference-diff-chip').click();
    await expect(movedTag).toHaveCount(0);
    await tid(page, 'reference-diff-chip').click();
    await expect(movedTag).toHaveCount(1);

    // AC-EZD-909b-2: choosing another pair (C against B) adds exactly one job row.
    expect(await diffJobs(b.referenceId, c.referenceId)).toBe(0);
    await tid(page, 'reference-diff-current').selectOption(c.referenceId);
    await expect(diff).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
    await expect(tid(page, 'reference-diff-chip')).toHaveText('Show Arch rev C changes');
    await expect(
      tid(page, 'reference-diff-row').filter({ hasText: 'LWPOLYLINE moved 6" east' }),
    ).toHaveCount(1);
    expect(await diffJobs(b.referenceId, c.referenceId)).toBe(1);

    // A second visit to each pair adds no job and reads the stored diff.
    await tid(page, 'reference-diff-current').selectOption(d.referenceId);
    await expect(tid(page, 'reference-diff-chip')).toHaveText('Show Arch rev D changes');
    await expect(diff).toHaveAttribute('data-state', 'ready');
    await tid(page, 'reference-diff-current').selectOption(c.referenceId);
    await expect(tid(page, 'reference-diff-chip')).toHaveText('Show Arch rev C changes');
    await expect(diff).toHaveAttribute('data-state', 'ready');
    expect(await diffJobs(b.referenceId, c.referenceId)).toBe(1);
    expect(await diffJobs(b.referenceId, d.referenceId)).toBe(1);
  });
});
