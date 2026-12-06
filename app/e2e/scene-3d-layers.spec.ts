// EZD-1005 (AC-EZD-1005-1 "Setting Ceiling to 50% sets its material opacity to 0.5 and leaves beams opaque"; S07
// Layout "Layers (visibility, opacity)"; Controls "Layer row visibility", "Layer opacity (e.g. Ceiling 50%)", "Scan
// mesh layer"; board S07ThreeD; Q-0775; vault/build/assumptions/EZD-1005.md Settled rows). Untagged, so desktop
// 1600 x 1000. The benchmark project (POST /api/benchmark/project, EZD-237) in its own company, opened by a member
// with View projects, Edit model and System status; it has rooms with ceilings and no beams, so one beam set is put
// on a room of each floor through the editor hook (the open floor's is drawn). The material opacities are read
// through the 3D dev hook. The benchmark has no Polycam scan, so there is no Scan mesh row.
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
import { appOriginHeaders } from '../test-harness/e2e/same-origin';

type Obj = { id: string; type: string; schemaVersion: number; data: Record<string, unknown> };
type Layer = { id: string; visible: boolean; opacity: number; materials: number[] };
type Win = {
  __ezdraft3d?: { stats(): { frames: number; beams: number; ceilings: number }; layers(): Layer[] };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const layers = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.layers());
const layer = async (page: Page, id: string) => (await layers(page)).find((l) => l.id === id)!;

test.describe('EZD-1005 3D layers', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1005-1 Ceiling at 50% draws the ceiling material at 0.5 and leaves the beams opaque; eyes hide rows', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ]);
    await signInAs(m.email);
    const made = await page.request.post('/api/benchmark/project', {
      headers: appOriginHeaders(),
    });
    expect([200, 201]).toContain(made.status());
    const projectId = ((await made.json()) as { project: { id: string } }).project.id;
    await page.goto(`/projects/${projectId}`);
    await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
      timeout: 30_000,
    });
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 30_000,
    });

    // One beam set on an existing room of each floor: two beams on its flat ceiling, bottom 90" AFF.
    await page.evaluate(() => {
      const w = window as unknown as Win;
      const all = w.__ezdraftEditor.objects();
      const levels = new Set(all.filter((o) => o.type === 'floor').map((o) => o.id));
      const changes: unknown[] = [];
      for (const level of levels) {
        const room = all.find(
          (o) => o.type === 'room' && o.data.level === level && o.data.status === 'existing',
        );
        if (room === undefined) continue;
        changes.push({
          id: crypto.randomUUID(),
          value: {
            type: 'beam',
            schemaVersion: room.schemaVersion,
            data: {
              geometry: { roomId: room.id, shift: { x: 0, y: 0 } },
              status: 'existing',
              level,
              attributes: {
                placement: 'on_flat',
                heightAff: 90,
                match: 'custom',
                matchRoomId: null,
                width: 6,
                height: 8,
                layout: { by: 'count', count: 2 },
                length: null,
                direction: 'across_ridge',
                endDetail: 'square',
              },
            },
          },
        });
      }
      w.__ezdraftEditor.edit(changes);
    });

    await tab(page, '3D').click();
    await expect
      .poll(async () =>
        page.evaluate(() => (window as unknown as Win).__ezdraft3d?.stats().frames ?? 0),
      )
      .toBeGreaterThan(0);
    await expect
      .poll(async () => page.evaluate(() => (window as unknown as Win).__ezdraft3d!.stats().beams))
      .toBe(1);

    // The left panel: Layers, the decided rows in the board's order, and the sync footer under them.
    const panel = tid(page, 'scene-3d-layers');
    await expect(panel.getByRole('heading', { name: 'Layers' })).toBeVisible();
    await expect(panel.getByRole('listitem')).toHaveText([
      /^Walls \+ openings/,
      /^Ceiling/,
      /^Faux beams/,
      /^Cabinets \+ tops/,
      /^Fixtures \+ appliances/,
      /^Lighting \+ devices/,
      /^Demo/,
    ]);
    await expect(tid(page, 'scene-3d-layer-scan')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-sync')).toHaveText('Model synced with plan');
    await expect(tid(page, 'scene-3d-layer-demo')).toHaveAttribute('data-visible', 'false');

    // AC-EZD-1005-1: click the Ceiling value twice, 100 → 75 → 50%.
    const value = tid(page, 'scene-3d-layer-opacity-ceiling');
    await expect(value).toHaveText('100%');
    await value.click();
    await expect(value).toHaveText('75%');
    await value.click();
    await expect(value).toHaveText('50%');
    const ceiling = await layer(page, 'ceiling');
    expect(ceiling.opacity).toBe(0.5);
    expect(ceiling.materials.length).toBeGreaterThan(0);
    for (const o of ceiling.materials) expect(o).toBe(0.5);
    const beams = await layer(page, 'beams');
    expect(beams.materials.length).toBeGreaterThan(0);
    for (const o of beams.materials) expect(o).toBe(1);
    for (const o of (await layer(page, 'walls')).materials) expect(o).toBe(1);

    // The eye hides its row only; Demo turns on from its eye.
    const eye = tid(page, 'scene-3d-layer-eye-ceiling');
    await expect(eye).toHaveAttribute('aria-label', 'Hide Ceiling');
    await eye.click();
    await expect(tid(page, 'scene-3d-layer-ceiling')).toHaveAttribute('data-visible', 'false');
    await expect(eye).toHaveAttribute('aria-label', 'Show Ceiling');
    expect((await layer(page, 'beams')).visible).toBe(true);
    await tid(page, 'scene-3d-layer-eye-demo').click();
    await expect(tid(page, 'scene-3d-layer-demo')).toHaveAttribute('data-visible', 'true');
    expect((await layer(page, 'demo')).visible).toBe(true);
    await page.goto('about:blank');
  });
});
