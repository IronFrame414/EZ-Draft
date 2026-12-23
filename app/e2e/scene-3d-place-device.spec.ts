// EZD-3071 (AC-EZD-3071-4 "The tool is a labeled rail button with a keyboard path"; 2.5D build spec "Tools by view", 3D
// "Select, and place on a face"; vault/build/assumptions/EZD-3071.md): the 3D rail's place on a face button, pressed
// from the keyboard. Desktop 1600 x 1000. Each test makes its own company (never tenant 1) with fixture S and its own
// member. One click on a seeded wall's inside face places a receptacle through the real scene; the over-counter rule
// and the drag on a face are unit tests (lazy/scene-3d/place-on-face.test.ts). The walls and the point clicked are
// scene-3d-finish.spec.ts's. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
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
import { open3dTab } from './helpers/scene-3d';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraft3d?: { ndcOf(p: [number, number, number]): [number, number] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const railTool = (page: Page, t: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail-tool="${t}"]`);

async function openAs(page: Page, signInAs: (email: string) => Promise<unknown>, perms: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, perms as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
}

// Four walls clockwise, the first the north wall from (0,120) to (144,120) with its thickness to its right (south), so
// its inside face is its right face at y 115.5 (4 1/2" walls).
async function seedBox(page: Page): Promise<string> {
  const ring: Point[] = [
    { x: 0, y: 120 },
    { x: 144, y: 120 },
    { x: 144, y: 0 },
    { x: 0, y: 0 },
  ];
  const make = ring.map((start, i) => {
    const made = createWallData({
      start,
      end: ring[(i + 1) % 4]!,
      level: crypto.randomUUID(),
      thicknessSide: 'right',
      status: 'existing',
    });
    if (!made.ok) throw new Error('wall data');
    return made.data as unknown as Record<string, unknown>;
  });
  return page.evaluate(
    ({ version, make }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      const changes = make.map((data) => ({
        id: crypto.randomUUID(),
        value: { type: 'wall', schemaVersion: version, data: { ...data, level: floor.id } },
      }));
      w.__ezdraftEditor.edit(changes);
      return changes[0]!.id;
    },
    { version: CURRENT_SCHEMA_VERSION, make },
  );
}

async function pagePoint(page: Page, p: [number, number, number]) {
  const rect = await id(page, 'scene-3d-surface').boundingBox();
  if (!rect) throw new Error('no 3D surface');
  const [x, y] = await page.evaluate((q) => (window as unknown as Win).__ezdraft3d!.ndcOf(q), p);
  return { x: rect.x + ((x + 1) / 2) * rect.width, y: rect.y + ((1 - y) / 2) * rect.height };
}

test.describe('EZD-3071 Place device on wall in 3D', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3071-4 the tool is a labeled rail button pressed with the keyboard', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model']);
    await open3dTab(page);
    const place = railTool(page, 'place-device-3d');
    await expect(place).toHaveAccessibleName('Place device on wall');
    await expect(place).toHaveAttribute('aria-pressed', 'false');
    // The keyboard path: focus the button (Tab reaches it) and press Enter; the tool's card opens with its kind list.
    await place.focus();
    await expect(place).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(place).toHaveAttribute('aria-pressed', 'true');
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'false');
    const kind = page.getByLabel('Kind to place');
    await expect(id(page, 'scene-3d-place')).toBeVisible();
    await expect(kind).toHaveValue('receptacle_duplex');
    await kind.selectOption('switch_single');
    await expect(kind).toHaveValue('switch_single');
    // Space presses it again: the tool is off and Select is back.
    await place.focus();
    await page.keyboard.press('Space');
    await expect(place).toHaveAttribute('aria-pressed', 'false');
    await expect(railTool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'scene-3d-place')).toHaveCount(0);
    // Its key, Shift+E, does the same.
    await expect(place).toHaveAttribute('aria-keyshortcuts', 'Shift+E');
    await page.locator('body').press('Shift+E');
    await expect(place).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.locator('body').press('Shift+E');
    await expect(place).toHaveAttribute('aria-pressed', 'false');
  });

  test('AC-EZD-3071-1 a receptacle clicked high on a wall face is stored on that wall at 16"', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects', 'edit_model']);
    const north = await seedBox(page);
    await open3dTab(page);
    await railTool(page, 'place-device-3d').click();
    await expect(railTool(page, 'place-device-3d')).toHaveAttribute('aria-pressed', 'true');
    // 72" along the north wall's inside face and 80" up: the device goes to the receptacle's 16", not 80".
    const at = await pagePoint(page, [72, 115.5, 80]);
    await page.mouse.click(at.x, at.y);
    await expect
      .poll(async () => {
        const all = await page.evaluate(() => (window as unknown as Win).__ezdraftEditor.objects());
        return all.filter((o) => o.type === 'device').map((o) => o.data);
      })
      .toHaveLength(1);
    const [device] = (await page.evaluate(() => (window as unknown as Win).__ezdraftEditor.objects())).filter(
      (o) => o.type === 'device',
    );
    const host = (device!.data.geometry as { host: Record<string, unknown> }).host;
    expect(host).toMatchObject({ kind: 'wall', wallId: north, side: 'right', height: 16 });
    expect(Math.abs((host.offset as number) - 72)).toBeLessThan(1);
    expect((device!.data.attributes as { kind: string }).kind).toBe('receptacle_duplex');
  });

  test('a member without Edit model has no place on a face button', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await openAs(page, signInAs, ['view_projects']);
    await open3dTab(page);
    await expect(railTool(page, 'measure')).toBeVisible();
    await expect(railTool(page, 'place-device-3d')).toHaveCount(0);
  });
});
