// EZD-801 (AC-EZD-801-1 "A detail saves and reopens with its content."; S10 Layout; S10 Controls; vault/build/assumptions/
// EZD-801.md Settled "Where details live", "Detail number", "How the editor is reached"). Local stack, real sign-in.
// A member with Edit model opens the detail editor's Empty state, makes a detail through New detail (title, NTS),
// adds a keynote and a step, and the detail is saved as a `detail` model object (read as the service role). A reload
// of the detail's own page shows the same title, scale, keynote and step. The project's first detail is number 1
// (Settled "Detail number": a project-wide sequence), so the header reads "Detail D-1".
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

const EDITOR = ['view_projects', 'edit_model'];
const TITLE = 'Floating shelf at range wall';
const KEYNOTE = 'White oak shelf, 1 3/4", finish to match cabinets';
const STEP = 'Open wall, add 2x8 blocking, notch 3/16" for plate';

type DetailRow = {
  object_id: string;
  data: {
    number: number;
    title: string;
    scale: string;
    start: string;
    keynotes: { number: number; text: string }[];
    steps: { text: string }[];
    layers: { name: string; visible: boolean }[];
  };
};

async function savedDetails(projectId: string): Promise<DetailRow[]> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('object_id, data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return data as DetailRow[];
}

test.describe('EZD-801 Detail data and editor shell', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-801-1 a detail saves and reopens with its content', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    await page.goto(`/projects/${ids.P1}/details/new`);
    await expect(page.getByTestId('detail-empty')).toBeVisible();
    await page.getByRole('button', { name: '+ New detail' }).click();
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await page.getByTestId('new-detail-title').fill(TITLE);
    await dialog.getByRole('radio', { name: 'NTS' }).click();
    await dialog.getByRole('button', { name: 'Create' }).click();

    const inspector = page.getByTestId('detail-inspector');
    await expect(inspector.getByRole('heading', { name: 'Detail D-1' })).toBeVisible();
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);
    await expect(page.getByTestId('detail-badge')).toHaveText('Custom');

    await inspector.getByRole('button', { name: '+ Add' }).click();
    const keynote = inspector.getByRole('textbox', { name: 'Keynote 1' });
    await keynote.fill(KEYNOTE);
    await keynote.press('Enter');
    await inspector.getByRole('button', { name: 'Add step' }).click();
    const step = inspector.getByRole('textbox', { name: 'Step 1' });
    await step.fill(STEP);
    await step.press('Enter');

    // Saved with the model: one detail object holding the content.
    await expect
      .poll(
        async () => {
          const rows = await savedDetails(ids.P1);
          return rows.map((r) => ({
            number: r.data.number,
            title: r.data.title,
            scale: r.data.scale,
            start: r.data.start,
            keynotes: r.data.keynotes.map((k) => [k.number, k.text]),
            steps: r.data.steps.map((s) => s.text),
          }));
        },
        { timeout: 15_000 },
      )
      .toEqual([
        {
          number: 1,
          title: TITLE,
          scale: 'nts',
          start: 'blank',
          keynotes: [[1, KEYNOTE]],
          steps: [STEP],
        },
      ]);
    const [row] = await savedDetails(ids.P1);
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}/details/${row!.object_id}$`));

    // Reopened: the detail's own page shows the saved content.
    await page.reload();
    await expect(inspector.getByRole('heading', { name: 'Detail D-1' })).toBeVisible();
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);
    await expect(inspector.getByRole('radio', { name: 'NTS' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(inspector.getByRole('textbox', { name: 'Keynote 1' })).toHaveValue(KEYNOTE);
    await expect(inspector.getByRole('textbox', { name: 'Step 1' })).toHaveValue(STEP);
    await expect(page.getByTestId('detail-title-bubble')).toContainText(TITLE);
  });

  // EZD-808 (S10 Tab: Layers; vault/build/assumptions/EZD-808.md Settled "Layers"): add a layer, rename it, hide it;
  // the detail saves the layers and a reload shows them as left.
  test('EZD-808 layers: add, rename and hide save with the detail', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    await page.goto(`/projects/${ids.P1}/details/new`);
    await page.getByRole('button', { name: '+ New detail' }).click();
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await page.getByTestId('new-detail-title').fill(TITLE);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('detail-inspector')).toBeVisible();

    await page.getByRole('tab', { name: 'Layers' }).click();
    const layers = page.getByTestId('detail-layers');
    await expect(layers.getByRole('textbox', { name: 'Name of Layer 1' })).toHaveValue('Layer 1');
    await page.getByRole('button', { name: 'Add layer' }).click();
    // The new layer is the one new shapes go on.
    await expect(layers.getByRole('radio', { name: 'Draw on Layer 2' })).toBeChecked();
    const name = layers.getByRole('textbox', { name: 'Name of Layer 2' });
    await name.fill('Step 2 blocking');
    await name.press('Enter');
    await layers.getByRole('checkbox', { name: 'Show Step 2 blocking' }).uncheck();
    // Hidden: drawing goes back to Layer 1.
    await expect(layers.getByRole('radio', { name: 'Draw on Layer 1' })).toBeChecked();

    const want = [
      { name: 'Layer 1', visible: true },
      { name: 'Step 2 blocking', visible: false },
    ];
    await expect
      .poll(
        async () =>
          (await savedDetails(ids.P1)).map((r) =>
            r.data.layers.map((l) => ({ name: l.name, visible: l.visible })),
          ),
        { timeout: 15_000 },
      )
      .toEqual([want]);

    await page.reload();
    await page.getByRole('tab', { name: 'Layers' }).click();
    await expect(layers.getByRole('checkbox', { name: 'Show Step 2 blocking' })).not.toBeChecked();
    await expect(layers.getByRole('checkbox', { name: 'Show Layer 1' })).toBeChecked();
  });

  // Board S10Detail rail: Check above Help at the bottom; a press returns to the Plan tab, which opens Help there.
  test('the detail rail has Check above Help, and Help opens Help on the plan', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    await page.goto(`/projects/${ids.P1}/details/new`);
    await expect(page.getByTestId('detail-empty')).toBeVisible();
    const rail = page.locator('[data-shell-region="rail"]');
    const check = rail.getByRole('button', { name: 'Check', exact: true });
    const help = rail.getByRole('button', { name: 'Help', exact: true });
    await expect(check).toBeVisible();
    await expect(help).toBeVisible();
    const [checkBox, helpBox] = [await check.boundingBox(), await help.boundingBox()];
    expect(checkBox!.y).toBeLessThan(helpBox!.y);

    await help.click();
    await expect(page.getByTestId('help-panel')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}$`));
  });

  // EZD-802 (AC-EZD-802-1 "Blank and Parts starts create a detail."; vault/build/assumptions/EZD-802.md Settled rows):
  // New detail from the Library tab offers Blank and Parts only; Scale starts on 1 1/2" (offered by default); a Blank
  // start and a Parts start each save a detail with that start, and the Parts start opens on the Parts tab.
  test('AC-EZD-802-1 Blank and Parts starts create a detail', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    await page.goto(`/projects/${ids.P1}/details/new`);
    await expect(page.getByTestId('detail-empty')).toBeVisible();
    const panel = page.getByTestId('detail-left-panel');
    const dialog = page.getByRole('dialog', { name: 'New detail' });

    // Blank, from the Empty state.
    await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await expect(dialog.getByRole('radio', { name: 'Blank' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // EZD-812 shows Underlay (detail-underlay.spec.ts) and EZD-814 Copy saved detail; Cut from model stays hidden.
    await expect(dialog.getByRole('radio', { name: 'Cut from model' })).toHaveCount(0);
    await expect(dialog.getByRole('radio', { name: 'Copy saved detail' })).toHaveCount(1);
    await expect(dialog.getByRole('radio', { name: '1 1/2"' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByTestId('new-detail-title').fill('Blocking at grab bar');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('detail-title')).toHaveValue('Blocking at grab bar');

    // Parts, from "+ New detail" in the Library tab: the new detail opens on the Parts tab.
    await panel.getByRole('tab', { name: 'Library' }).click();
    await panel.getByRole('button', { name: '+ New detail' }).click();
    await dialog.getByRole('radio', { name: 'Parts' }).click();
    await page.getByTestId('new-detail-title').fill(TITLE);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('detail-title')).toHaveValue(TITLE);
    await expect(panel.getByRole('tab', { name: 'Parts' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(panel.getByRole('region', { name: 'Parts list' })).toBeVisible();

    await expect
      .poll(
        async () =>
          (await savedDetails(ids.P1))
            .map((r) => ({
              number: r.data.number,
              title: r.data.title,
              scale: r.data.scale,
              start: r.data.start,
            }))
            .sort((a, b) => a.number - b.number),
        { timeout: 15_000 },
      )
      .toEqual([
        { number: 1, title: 'Blocking at grab bar', scale: '1-1/2', start: 'blank' },
        { number: 2, title: TITLE, scale: '1-1/2', start: 'parts' },
      ]);
  });
});
