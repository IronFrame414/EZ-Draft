// EZD-1414 Field conflicts list (AC-EZD-1414-1 "A flagged conflict appears in the review pill and opens its location";
// 04 Header card "N to review" pill; vault/build/assumptions/EZD-1414.md Settled "The list": opened from the review
// list's "Field conflicts" line and S21's "Conflicts (n)" link; "Show on plan" zooms to the pin xy (at least 400%);
// "How a conflict leaves the list": Mark resolved). Local stack, real sign-in. The conflict pin is written as the Flag
// conflict trigger writes it (its own path is in server/field-conflicts/conflicts.db.test.ts): the sink base measured
// 36 1/4" against 36" drawn (+1/4"), pinned at (120, 48) inches.
import type { Locator, Page } from '@playwright/test';
import {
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

type PlanHook = {
  __ezdraftPlan: {
    handle: {
      getZoomPercent(): number;
      getViewCenter(): { x: number; y: number } | null;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

const PIN = { x: 120, y: 48 };

const tid = (page: Page, id: string): Locator => page.getByTestId(id);

async function openReady(page: Page, path: string) {
  await page.goto(path);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
}

test.describe('EZD-1414 field conflicts list', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1414-1 a flagged conflict is in the review pill, opens its place on the plan, and Mark resolved clears it', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const project = (await seedFixtureS(tenant)).P1;
    const office = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, office.membershipId, ['view_projects', 'edit_model'] as never);
    const foreman = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, foreman.membershipId, ['view_projects', 'flag_conflict'] as never);
    await harnessSql()`update public.app_user set name = 'Luis Ortega' where id = ${foreman.appUserId}::uuid`;

    const sql = harnessSql();
    const [pin] = await sql<{ id: string }[]>`
      insert into public.field_pin (tenant_id, project_id, xy, kind, note, measured, drawing, delta, created_by, created_at)
      values (${tenant}::uuid, ${project}::uuid, ${sql.json(PIN)}, 'conflict', 'Sink base is wider than drawn',
        36.25, 36, 0.25, ${foreman.appUserId}::uuid, now())
      returning id`;
    await sql`select private.add_review_item(${project}::uuid, 'field_conflict', ${pin!.id})`;

    // The pill counts it; its review list line opens the Field conflicts list in the editor.
    await signInAs(office.email);
    await openReady(page, `/projects/${project}`);
    const pill = tid(page, 'review-pill');
    await expect(pill).toHaveText('1 to review');
    await pill.click();
    const group = tid(page, 'review-list').getByTestId('review-group');
    await expect(group).toHaveCount(1);
    await expect(group).toHaveAttribute('data-source', 'field_conflict');
    const line = group.getByTestId('review-group-link');
    await expect(line).toHaveText('Field conflicts');
    await expect(line).toHaveAttribute('href', `/projects/${project}?review=field-conflicts`);
    await line.click();
    await expect(page).toHaveURL(new RegExp(`/projects/${project}\\?review=field-conflicts$`));
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await expect(tid(page, 'field-conflicts-panel')).toBeVisible();
    const rows = tid(page, 'field-conflict-row');
    await expect(rows).toHaveCount(1);
    await expect(tid(page, 'field-conflict-delta')).toHaveText('+1/4"');
    await expect(tid(page, 'field-conflict-values')).toHaveText(/^Measured 3' .*1\/4" · Drawing 3'/);
    await expect(tid(page, 'field-conflict-note')).toHaveText('“Sink base is wider than drawn”');
    await expect(tid(page, 'field-conflict-by')).toHaveText(/^Flagged by Luis Ortega · /);

    // Show on plan: at least 400%, the pin at the plan's centre, marked.
    await tid(page, 'field-conflict-show').click();
    await expect(tid(page, 'field-conflict-marker')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as PlanHook).__ezdraftPlan.handle.getZoomPercent()))
      .toBeGreaterThanOrEqual(400);
    const centre = await page.evaluate(() => (window as unknown as PlanHook).__ezdraftPlan.handle.getViewCenter());
    expect(centre!.x).toBeCloseTo(PIN.x, 1);
    expect(centre!.y).toBeCloseTo(PIN.y, 1);
    // The ring is drawn where the plan draws the pin (the plan region's centre, between the panel and the inspector).
    const at = await page.evaluate(
      (p) => (window as unknown as PlanHook).__ezdraftPlan.handle.modelToScreen(p),
      PIN,
    );
    const layer = await tid(page, 'field-conflict-marker-layer').boundingBox();
    const ring = await tid(page, 'field-conflict-marker').boundingBox();
    expect(layer && ring).toBeTruthy();
    expect(Math.abs(ring!.x + ring!.width / 2 - (layer!.x + at.x))).toBeLessThan(1);
    expect(Math.abs(ring!.y + ring!.height / 2 - (layer!.y + at.y))).toBeLessThan(1);

    // The back arrow returns to the panel's tabs and takes the ask off the address.
    await tid(page, 'field-conflicts-back').click();
    await expect(tid(page, 'field-conflicts-panel')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/projects/${project}$`));

    // S21's footnote link opens the list in place of the field measurements review.
    await openReady(page, `/projects/${project}?review=field-measurements`);
    await expect(tid(page, 'field-measurements-panel')).toBeVisible();
    const link = tid(page, 'field-measurements-conflicts-link');
    await expect(link).toHaveText('Conflicts (1)');
    await link.click();
    await expect(tid(page, 'field-conflicts-panel')).toBeVisible();
    await expect(tid(page, 'field-measurements-panel')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/projects/${project}\\?review=field-conflicts$`));

    // Mark resolved takes it off the list and the pill.
    await tid(page, 'field-conflict-resolve').click();
    await expect(tid(page, 'field-conflicts-empty')).toHaveText('No field conflicts', { timeout: 30_000 });
    const [stored] = await harnessSql()<{ status: string }[]>`select status from public.field_pin where id = ${pin!.id}::uuid`;
    expect(stored!.status).toBe('resolved');
    await openReady(page, `/projects/${project}`);
    await expect(tid(page, 'review-pill')).toHaveCount(0);
  });
});
