// EZD-3147 (2.5D build spec "Flow of one render" step 1: "the user picks a camera (saved views, presets, or the current
// 3D view) and a quality level, then presses Render"; "Screen layout": "cameras in Render"; AC-EZD-3147-1, -2, -3;
// vault/build/assumptions/EZD-3147.md). Untagged, so desktop 1600 x 1000 in Chromium. Each test has its own company
// with fixture S (P1), the sample kitchen added on its floor (as open-elevation.spec.ts), the stub image model on the
// Fast tier, and a member with View projects, Edit model and Run fast renders. The press makes no live call (CLAUDE.md
// rule 5): the bundle goes to the local storage; no worker takes it.
// Expected values worked by hand (lazy/render-setup/cameras.test.tsx): the kitchen is 145 1/2" x 169 1/2" inside, its
// center (72.75, 84.75); corner 1's preset stands 12" from (0, 0) toward the center, at (7.8161, 9.1054), 66" up, and
// looks level at (72.75, 84.75, 66). In scene.json (metres, Y up, plan y to -Z): position (0.19853, 1.6764, -0.23128),
// target (1.84785, 1.6764, -2.15265).
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { Page, Request } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { open3dTab } from './helpers/scene-3d';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): string[] };
  __ezdraft3d?: { camera(): { position: number[] } };
};

const slow = { timeout: 30_000 };
const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function open(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  await harnessSql()`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03)`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'run_fast_renders'] as never);
  await signInAs(m.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', slow);
  const roomId = await seedKitchen(page);
  return { projectId: ids.P1!, roomId };
}

// The sample kitchen with new ids on the open floor; answers its room's id once the page holds it.
async function seedKitchen(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const model = sampleKitchenModel();
  const newId = new Map(model.map((o) => [o.id, crypto.randomUUID()]));
  const remap = (data: unknown): Record<string, unknown> => {
    let s = JSON.stringify(data);
    for (const [from, to] of newId) s = s.split(from).join(to);
    return JSON.parse(s) as Record<string, unknown>;
  };
  const changes: Change[] = model
    .filter((o) => o.type !== 'floor')
    .map((o) => ({
      id: newId.get(o.id)!,
      value: { type: o.type, schemaVersion: o.schema_version, data: { ...remap(o.data), level } },
    }));
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);
  const roomId = newId.get(model.find((o) => o.type === 'room')!.id)!;
  await expect
    .poll(
      () =>
        page.evaluate(
          (id) => (window as unknown as Win).__ezdraftEditor.objects().some((o) => o.id.toLowerCase() === id),
          roomId.toLowerCase(),
        ),
      slow,
    )
    .toBe(true);
  return roomId;
}

async function openRender(page: Page) {
  await tab(page, 'Render').click();
  await expect(tab(page, 'Render')).toHaveAttribute('aria-current', 'page');
  await expect(tid(page, 'render-cameras-panel')).toBeVisible(slow);
}

// The kitchen's presets, by its room id (fixture S has rooms of its own).
const kitchenPresets = (page: Page, roomId: string) =>
  page.locator(`[data-testid="render-camera-preset"][data-preset^="${roomId.toLowerCase()}:"]`);

const cameraNow = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d?.camera().position ?? null);

// The bytes the page sends to the bundle's scene.json (the TUS POST names the object; its PATCH carries the bytes).
function watchSceneUpload(page: Page): () => Promise<{ camera: { position: number[]; target: number[]; fov: number } }> {
  const locations = new Set<string>();
  const patches: Request[] = [];
  page.on('response', (res) => {
    const req = res.request();
    if (req.method() !== 'POST') return;
    const meta = req.headers()['upload-metadata'];
    const name = meta
      ?.split(',')
      .map((p) => p.trim().split(' '))
      .find(([k]) => k === 'objectName')?.[1];
    if (name && Buffer.from(name, 'base64').toString().endsWith('/bundle/scene.json')) {
      const at = res.headers()['location'];
      if (at) locations.add(new URL(at, req.url()).href);
    }
  });
  page.on('request', (req) => {
    if (req.method() === 'PATCH') patches.push(req);
  });
  return async () => {
    let body: Buffer | null = null;
    await expect
      .poll(() => {
        const p = patches.find((r) => locations.has(r.url()));
        body = p?.postDataBuffer() ?? null;
        return body !== null;
      }, slow)
      .toBe(true);
    return JSON.parse(body!.toString()) as { camera: { position: number[]; target: number[]; fov: number } };
  };
}

test.describe('EZD-3147 Render view: cameras panel', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3147-1, AC-EZD-3147-3: the Cameras panel lists saved views, four presets for the kitchen and Current 3D view; Render is disabled until a camera is picked; no Style step or site photo', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const { roomId } = await open(page, signInAs);
    await openRender(page);
    const panel = tid(page, 'render-cameras-panel');
    await expect(panel.getByRole('heading', { name: 'Saved views' })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Presets' })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Current 3D view' })).toBeVisible();
    const presets = kitchenPresets(page, roomId);
    await expect(presets).toHaveCount(4, slow);
    for (let n = 1; n <= 4; n++)
      await expect(panel.getByRole('button', { name: `Kitchen · corner ${n}`, exact: true }).first()).toBeVisible();
    await expect(panel.getByRole('button', { name: /^Current 3D view/ })).toBeEnabled(slow);
    // No Style step, no site photo, no step bar on a bundle render.
    for (const id of ['render-steps', 'render-photo-input', 'render-photo-drop', 'render-style-panel', 'render-model-view'])
      await expect(tid(page, id)).toHaveCount(0);
    const render = tid(page, 'render-generate');
    await expect(render).toHaveText('Render', slow);
    await expect(render).toBeDisabled();
    // Keyboard path: Tab reaches each camera button and Enter picks it.
    await presets.nth(1).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(presets.nth(0)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(presets.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(presets.nth(1)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(presets.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(presets.nth(0)).toHaveAttribute('aria-pressed', 'false');
    await expect(render).toBeEnabled();
    await expect(tid(page, 'render-status-angle')).toContainText('Kitchen · corner 2');
  });

  test('AC-EZD-3147-2, AC-EZD-3147-3: a preset is shown from inside the room looking at its center, and Render queues one bundle render whose scene.json holds that camera', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const { projectId, roomId } = await open(page, signInAs);
    const scene = watchSceneUpload(page);
    await openRender(page);
    const corner1 = kitchenPresets(page, roomId).nth(0);
    await expect(corner1).toBeEnabled(slow);
    await corner1.press('Enter');
    // The main canvas shows the 3D scene from the preset.
    await expect.poll(() => cameraNow(page), slow).not.toBeNull();
    await expect
      .poll(async () => (await cameraNow(page))!.map((v) => Math.round(v * 100) / 100), slow)
      .toEqual([7.82, 9.11, 66]);
    await tid(page, 'render-generate').click();
    await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 60_000 });
    const file = await scene();
    const want = { position: [0.19853, 1.6764, -0.23128], target: [1.84785, 1.6764, -2.15265] };
    file.camera.position.forEach((v, i) => expect(v).toBeCloseTo(want.position[i]!, 4));
    file.camera.target.forEach((v, i) => expect(v).toBeCloseTo(want.target[i]!, 4));
    expect(file.camera.fov).toBe(50);
    // One render, a bundle render.
    const rows = await harnessSql()<{ kind: string | null }[]>`
      select inputs->>'renderKind' as kind from public.render where project_id = ${projectId}::uuid`;
    expect(rows).toEqual([{ kind: 'bundle' }]);
  });

  test('AC-EZD-3147-2: Current 3D view gives the 3D tab camera, even after a preset was shown, and the 3D tab keeps its camera', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const { roomId } = await open(page, signInAs);
    await open3dTab(page);
    await expect.poll(() => cameraNow(page), slow).not.toBeNull();
    const tabCamera = (await cameraNow(page))!;
    const scene = watchSceneUpload(page);
    await openRender(page);
    await kitchenPresets(page, roomId).nth(2).click();
    await expect
      .poll(async () => (await cameraNow(page))!.map((v) => Math.round(v)), slow)
      .toEqual([138, 160, 66]);
    const current = tid(page, 'render-camera-current');
    await current.press('Enter');
    await expect(current).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => (await cameraNow(page))!.map((v) => Math.round(v * 100) / 100), slow)
      .toEqual(tabCamera.map((v) => Math.round(v * 100) / 100));
    await tid(page, 'render-generate').click();
    await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 60_000 });
    const file = await scene();
    // scene.json is the 3D tab camera in metres, Y up, plan y to -Z.
    const m = 0.0254;
    const want = [tabCamera[0]! * m, tabCamera[2]! * m, -tabCamera[1]! * m];
    file.camera.position.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 3));
    // Back on the 3D tab, its own camera.
    await kitchenPresets(page, roomId).nth(0).click();
    await tab(page, '3D').click();
    await expect
      .poll(async () => (await cameraNow(page))!.map((v) => Math.round(v * 100) / 100), slow)
      .toEqual(tabCamera.map((v) => Math.round(v * 100) / 100));
  });
});
