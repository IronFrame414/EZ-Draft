// EZD-3120 (2.5D build spec "Code checks > Behavior": "A Needs data rule asks for the missing value in the
// inspector"; AC-EZD-3120-1, -2). Desktop. A company of its own with fixture S. Two New receptacles hosted on a wall
// (no plan point), each alone on a dedicated 20 A circuit, so NE2-078 (catalog: a single receptacle on an individual
// branch circuit, Needs data) needs each one's "Single or duplex" and lists it under Needs a value. Expected: Go to
// selects the receptacle and its Code section opens with Single or duplex focused; choosing Duplex is one undo step
// and the next run no longer lists that receptacle (a duplex is not a single receptacle, so NE2-078 has nothing to
// check). A member without Edit model sees the same field as text, with no input. The model is seeded through the
// `__ezdraftEditor` test hook (as code-check.spec.ts). No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraftSelection: { ids(): string[] };
};

const tid = (page: Page, testId: string) => page.getByTestId(testId);
const rail = (page: Page) => page.locator('[data-shell-region="rail"]');
const checkTool = (page: Page) => rail(page).locator('[data-rail-tool="check"]');
const needsItem = (page: Page, ruleId: string, objectId: string) =>
  tid(page, 'check-group-needs_value')
    .getByTestId('check-item')
    .and(page.locator(`[data-rule-id="${ruleId}"][data-object-id="${objectId}"]`));
const selected = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftSelection.ids());
const codeOf = (page: Page, objectId: string) =>
  page.evaluate(
    (oid) => (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.id === oid)?.data.code ?? null,
    objectId,
  );
const saved = (page: Page) =>
  expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// One Existing wall (0,0)->(144,0), its thickness to the right, so its left face is the room side; a panel; two
// dedicated circuits; a New duplex hosted on the wall's left face at offsets 36 and 108, 16 in. up, one per circuit.
async function seed(page: Page): Promise<{ first: string; second: string }> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 144, y: 0 },
    level,
    thicknessSide: 'right',
    status: 'existing',
  });
  if (!made.ok) throw new Error('wall data');
  const wall = crypto.randomUUID();
  const panel = crypto.randomUUID();
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const v = CURRENT_SCHEMA_VERSION;
  const circuit = (space: number) => ({
    id: crypto.randomUUID(),
    value: {
      type: 'circuit',
      schemaVersion: v,
      data: {
        status: 'new',
        level,
        attributes: { panel, space, poles: 1, name: `C${space}`, breaker: 20, protection: null, dedicated: true, load: 0 },
      },
    },
  });
  const c1 = circuit(1);
  const c2 = circuit(2);
  const receptacle = (id: string, offset: number, circuitId: string) => ({
    id,
    value: {
      type: 'device',
      schemaVersion: v,
      data: {
        geometry: { host: { kind: 'wall', wallId: wall, side: 'left', offset, height: 16 } },
        status: 'new',
        level,
        attributes: { kind: 'receptacle_duplex', circuit: circuitId },
      },
    },
  });
  await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [
      { id: wall, value: { type: 'wall', schemaVersion: v, data: made.data } },
      {
        id: panel,
        value: {
          type: 'panel',
          schemaVersion: v,
          data: {
            geometry: { point: { x: 72, y: 60 } },
            status: 'new',
            level,
            attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
          },
        },
      },
      c1,
      c2,
      receptacle(first, 36, c1.id),
      receptacle(second, 108, c2.id),
    ],
  );
  return { first, second };
}

test.describe('EZD-3120 Needs a value opens the inspector at the field', () => {
  test.use({ serviceWorkers: 'block' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3120-1, -2: Go to focuses the needed field; the value is one undo step and clears the result; without Edit model it is text', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const editor = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, editor.membershipId, ['view_projects', 'edit_model', 'run_code_check'] as never);
    const viewer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, viewer.membershipId, ['view_projects', 'run_code_check'] as never);

    await signInAs(editor.email);
    await openReady(page, ids.P1);
    const { first, second } = await seed(page);
    await saved(page);

    // AC-1: the run lists NE2-078 under Needs a value for the hosted receptacle, naming Single or duplex.
    await checkTool(page).click();
    const item = needsItem(page, 'NE2-078', first);
    await expect(item).toBeVisible({ timeout: 15_000 });
    await expect(item.getByTestId('check-item-detail')).toContainText('Single or duplex');

    // Go to selects the receptacle; its Code section is open with Single or duplex focused.
    await item.getByTestId('check-go-to').click();
    await expect.poll(() => selected(page)).toEqual([first]);
    const section = tid(page, 'inspector-code');
    await expect(section).toHaveAttribute('open', '');
    const config = section.locator('[data-testid="inspector-code-field"][data-key="receptacle_config"]');
    await expect(config).toBeFocused();

    // Entering the value is one undo step.
    await config.selectOption('duplex');
    await expect.poll(() => codeOf(page, first)).toEqual({ receptacle_config: 'duplex' });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => codeOf(page, first)).toBeNull();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => codeOf(page, first)).toEqual({ receptacle_config: 'duplex' });
    await saved(page);

    // The next run no longer lists it; the other receptacle, not set, is still listed.
    await expect(tid(page, 'check-pill')).toHaveText('Check not run');
    await checkTool(page).click();
    await expect(needsItem(page, 'NE2-078', second)).toBeVisible({ timeout: 15_000 });
    await expect(needsItem(page, 'NE2-078', first)).toHaveCount(0);

    // AC-2: a member without Edit model goes to the same result and sees the value as text, with no input.
    await signInAs(viewer.email);
    await openReady(page, ids.P1);
    await checkTool(page).click();
    const theirs = needsItem(page, 'NE2-078', second);
    await expect(theirs).toBeVisible({ timeout: 15_000 });
    await theirs.getByTestId('check-go-to').click();
    await expect.poll(() => selected(page)).toEqual([second]);
    const shown = tid(page, 'inspector-code');
    await expect(shown).toHaveAttribute('open', '');
    await expect(shown.locator('[data-testid="inspector-code-value"][data-key="receptacle_config"]')).toHaveText(
      'Not set',
    );
    await expect(shown.locator('input, select')).toHaveCount(0);
  });
});
