// EZD-809 (AC-EZD-809-1 "A leader ending on nothing shows the warning and 'Snap to blocking' fixes it."; S10 Controls
// Warning marker "Click opens the warning in the inspector", Warning row with fix link "Fix link applies the suggested
// change", Status bar fields "Warnings count opens the warning"; S10 Decision 8; vault/build/assumptions/EZD-809.md
// Settled "leader_snap_tolerance defaults to Not set", "Fix link and warning text"). Local stack, real sign-in.
// A member with Edit model makes a blank detail (1 1/2" = 1'-0": 12 px per inch at 100%), draws a typed 10" × 1 3/4"
// rectangle and makes it the company part "2x8 blocking", then draws a leader whose arrow end is 90 px (7 1/2") above
// the rectangle's top edge, on nothing. The company's Leader snap is set to 1/16" as fixture input. The inspector
// shows "Leader 1 points to empty space", "Ends 7 1/2" from the nearest line." and "Snap to blocking"; the status bar
// counts 1 and the canvas has one marker. The fix moves the saved end 7 1/2" down onto the top edge, attached to the
// rectangle; the warning, the marker and the count go.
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
import type { Page } from '@playwright/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

type Pt = { x: number; y: number };
type Saved = {
  shapes: { id: string }[];
  parts: { name: string }[];
  leaders: { points: Pt[]; attachedTo: string | null }[];
};

async function saved(projectId: string): Promise<Saved | null> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return (data as { data: Saved }[])[0]?.data ?? null;
}

const tid = (page: Page, id: string) => page.getByTestId(id);
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Detail tools' }).getByRole('button', { name, exact: true });

test.describe('EZD-809 Legibility warnings', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-809-1: a leader ending on nothing warns and Snap to blocking fixes it', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    await harnessSql()`insert into public.library_item (tenant_id, kind, name, data)
      values (${tenant}::uuid, 'part', '2x8 blocking', '{"size":"between studs"}'::jsonb)`;
    await harnessSql()`update public.tenant
      set defaults = coalesce(defaults, '{}'::jsonb) || '{"leader_snap_tolerance": 0.0625}'::jsonb
      where id = ${tenant}::uuid`;
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_model']);
    await signInAs(member.email);
    const project = ids.P1;

    await page.goto(`/projects/${project}/details/new`);
    await tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await tid(page, 'new-detail-title').fill('Floating shelf at range wall');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    const drawing = tid(page, 'detail-drawing');
    await expect(drawing).toBeVisible();
    await expect(tid(page, 'detail-warning-count')).toHaveText('0');

    // A 10" × 1 3/4" rectangle from (200, 150), right and down; selected, it becomes the part "2x8 blocking".
    await tool(page, 'Rectangle').click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(drawing).not.toHaveAttribute('data-tool');
    await drawing.click({ position: { x: 260, y: 160 } });
    await expect(drawing).toHaveAttribute('data-selected', '1');
    await tid(page, 'detail-add-part').click();
    await tid(page, 'detail-add-part-list')
      .getByRole('button', { name: /2x8 blocking/ })
      .click();
    await expect(tid(page, 'detail-part-row')).toHaveCount(1);

    // A leader with its arrow end at (260, 60): 90 px, 7 1/2", above the rectangle's top edge, on nothing.
    await tool(page, 'Leader').click();
    await expect(drawing).toHaveAttribute('data-tool', 'leader');
    await drawing.click({ position: { x: 260, y: 60 } });
    await drawing.click({ position: { x: 380, y: 40 } });
    const box = tid(page, 'detail-text-box');
    await expect(box).toBeFocused();
    await box.fill('Blocking');
    await box.press('Enter');
    await expect
      .poll(async () => (await saved(project))?.leaders.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    await page.keyboard.press('Escape');
    const before = (await saved(project))!;
    expect(before.leaders[0]!.attachedTo).toBeNull();
    const [end, label] = before.leaders[0]!.points as [Pt, Pt];

    // The warning: one marker on the canvas, the status bar count, and the inspector row with its fix.
    await expect(tid(page, 'detail-warning-marker')).toHaveCount(1);
    await expect(tid(page, 'detail-warning-count')).toHaveText('1');
    const row = tid(page, 'detail-warning');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Leader 1 points to empty space');
    await expect(row).toContainText('Ends 7 1/2" from the nearest line.');
    await expect(tid(page, 'detail-leader-check-off')).toHaveCount(0);

    // The marker and the status bar count open the warning in the inspector.
    await tid(page, 'detail-warning-marker').click();
    await expect(row).toHaveAttribute('data-open', '');
    await tid(page, 'detail-warning-count').click();
    await expect(row).toBeFocused();

    // The fix: the end moves 7 1/2" straight down onto the top edge and attaches to the rectangle.
    await row.getByRole('button', { name: 'Snap to blocking' }).click();
    await expect(row).toHaveCount(0);
    await expect(tid(page, 'detail-warning-marker')).toHaveCount(0);
    await expect(tid(page, 'detail-warning-count')).toHaveText('0');
    await expect
      .poll(async () => (await saved(project))?.leaders[0], { timeout: 15_000 })
      .toEqual({
        ...before.leaders[0]!,
        points: [{ x: end.x, y: end.y - 7.5 }, label],
        attachedTo: before.shapes[0]!.id,
      });
  });

  test('with Leader snap not set the check is off and says so', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_model']);
    await signInAs(member.email);
    await page.goto(`/projects/${ids.P1}/details/new`);
    await tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await tid(page, 'new-detail-title').fill('Floating shelf at range wall');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    await expect(tid(page, 'detail-drawing')).toBeVisible();
    // No Settings → Defaults permission: the line to ask, not the link.
    await expect(tid(page, 'detail-leader-check-off')).toHaveText(
      'Leader check is off until set Not set in Defaults. Ask your supervisor.',
    );
    await expect(tid(page, 'detail-warning-count')).toHaveText('0');
  });
});
