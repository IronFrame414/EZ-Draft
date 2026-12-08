// EZD-1406 (AC-EZD-1406-1 "A delta over tolerance turns amber and shows the notice"; S17 Tab: Measure, "Plan canvas:
// tap point", "Measured value field ... Focused after A and B are set", "Measurement readout", "Tolerance notice";
// States "Within tolerance" / "Over tolerance"; vault/build/assumptions/EZD-1406.md Settled "Test numbers": Defaults
// tolerance 1/8"; drawing 36", measured 36 1/4", delta +1/4": amber plus notice; 36 1/8": neutral, no notice). A crew
// member (View projects only) of a company of its own (never tenant 1) opens a pack whose kitchen has SB36 on the back
// wall (field-pack/measure-test-model.ts: its front corners (15, 24) and (51, 24) are 36" apart), taps near the two
// corners on the Measure tab, and types the measured value.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { measureObjects } from '../src/field-pack/measure-test-model';
import { seedFieldPack } from './fixtures/field-pack';

async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const floor = crypto.randomUUID();
  await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen'],
    floor,
    objects: measureObjects(floor),
  });
  await harnessSql()`update public.tenant set defaults = ${harnessSql().json({ measurement_tolerance: 0.125 })}
    where id = ${tenant}::uuid`;
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, ['view_projects'] as never);
  return { project, crew };
}

// A tap on the Measure canvas at model inches (x, y up), a little off the point so the snap has work to do.
async function tapAt(page: Page, x: number, y: number) {
  const at = await page.getByTestId('measure-svg').evaluate(
    (svg, p) => {
      const s = svg as SVGSVGElement;
      const pt = s.createSVGPoint();
      pt.x = p.x;
      pt.y = -p.y;
      const m = s.getScreenCTM();
      if (m === null) throw new Error('no screen matrix');
      const out = pt.matrixTransform(m);
      return { x: out.x, y: out.y };
    },
    { x, y },
  );
  await page.mouse.click(at.x + 2, at.y - 2);
}

test.describe('EZD-1406 Measure tab', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-1406-1 a delta over tolerance turns amber and shows the notice',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Kitchen', exact: true }).click();
      await page.getByRole('tab', { name: 'Measure' }).click();
      await expect(page.getByTestId('measure-svg')).toBeVisible();
      await expect(page.getByTestId('measure-hint')).toHaveText('Tap two points');

      await tapAt(page, 15, 24);
      await expect(page.getByTestId('measure-point-a')).toHaveAttribute('data-x', '15');
      await tapAt(page, 51, 24);
      await expect(page.getByTestId('measure-point-b')).toHaveAttribute('data-x', '51');
      await expect(page.getByTestId('measure-point-b')).toHaveAttribute('data-y', '24');

      const field = page.getByTestId('measured-field');
      await expect(field).toBeFocused();
      await expect(page.getByTestId('measure-label')).toHaveText('Sink base · SB36 · A to B');
      await expect(page.getByTestId('measure-drawing')).toHaveText('Drawing 36"');
      await expect(page.getByTestId('measure-target')).toBeAttached();

      await field.fill('36 1/4"');
      await expect(page.getByTestId('measure-value')).toHaveText('36 1/4"');
      const delta = page.getByTestId('measure-delta');
      await expect(delta).toHaveText('+1/4"');
      await expect(delta).toHaveAttribute('data-over', 'true');
      await expect(page.getByTestId('tolerance-notice')).toHaveText(
        'Over the 1/8" tolerance. Add a filler or confirm with office before ordering.',
      );
      // Amber: the pill is not the neutral one.
      const colours = await delta.evaluate((el) => getComputedStyle(el).backgroundColor);
      await field.fill('36 1/8');
      await expect(delta).toHaveText('+1/8"');
      await expect(delta).toHaveAttribute('data-over', 'false');
      await expect(page.getByTestId('tolerance-notice')).toHaveCount(0);
      expect(await delta.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(colours);

      // A third tap starts a new measurement.
      await tapAt(page, 100, 80);
      await expect(page.getByTestId('measure-point-b')).toHaveCount(0);
      await expect(page.getByTestId('measure-sheet')).toHaveAttribute('data-state', 'empty');
      await expect(field).toHaveValue('');
    },
  );

  // EZD-1424 (AC-EZD-1424-1 "The Measure tab opens Field measure for the project"; S17 Tab: Measure; S17b Entry
  // points "Field pack → Measure tab → Field measure"; assumptions EZD-1424 Settled "Button": shown with View
  // projects). The same crew member (View projects only) taps Field measure at the top of the Measure tab.
  test(
    'AC-EZD-1424-1 the Measure tab opens Field measure for the project',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await page.getByRole('tab', { name: 'Measure' }).click();
      const entry = page.getByRole('link', { name: 'Field measure' });
      await expect(entry).toBeVisible();
      await entry.click();
      await expect(page).toHaveURL(new RegExp(`/projects/${project}/field-measure$`));
      await expect(page.getByTestId('field-measure')).toBeVisible();
    },
  );
});

