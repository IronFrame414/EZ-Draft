// EZD-1005 (AC-EZD-1005-1 "Setting Ceiling to 50% sets its material opacity to 0.5 and leaves beams opaque"; S07
// Layout "Layers (visibility, opacity)"; Controls "Layer row visibility", "Layer opacity (e.g. Ceiling 50%)", "Scan
// mesh layer"; board S07ThreeD; Q-0775; vault/build/assumptions/EZD-1005.md Settled rows). Untagged, so desktop
// 1600 x 1000. The benchmark project (POST /api/benchmark/project, EZD-237) in its own company, opened by a member
// with View projects, Edit model and System status; it has rooms with ceilings and no beams, so one beam set is put
// on a room of each floor through the editor hook (EZD-1022: both floors are drawn, stacked). The material opacities
// are read through the 3D dev hook. The benchmark has no Polycam scan, so there is no Scan mesh row.
// EZD-1022 (Q-0776; AC-EZD-1022-3): the benchmark's two floors are a Layers row each, after the type rows; hiding the
// second hides only its objects, and its value steps its opacity as the other rows.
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
import { open3dTab } from './helpers/scene-3d';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; schemaVersion: number; data: Record<string, unknown> };
type Layer = { id: string; visible: boolean; opacity: number; materials: number[] };
type FloorRow = Layer & { name: string; elevation: number; drawn: number };
type Win = {
  __ezdraft3d?: {
    stats(): { frames: number; beams: number; ceilings: number };
    layers(): Layer[];
    floors(): FloorRow[];
  };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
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
    await expectEditorReady(page);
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

    await open3dTab(page);
    await expect
      .poll(async () => page.evaluate(() => (window as unknown as Win).__ezdraft3d!.stats().beams))
      .toBe(2);

    // The left panel: Layers, the decided rows in the board's order, and the sync footer under them.
    const panel = tid(page, 'scene-3d-layers');
    await expect(panel.getByRole('heading', { name: 'Layers' })).toBeVisible();
    // EZD-3042: the ten model layers, then Ceiling and Faux beams.
    await expect(panel.getByRole('listitem')).toHaveText([
      /^Walls/,
      /^Demo/,
      /^Doors and windows/,
      /^Base cabinets/,
      /^Wall cabinets/,
      /^Tall cabinets/,
      /^Electrical/,
      /^Lighting/,
      /^Plumbing/,
      /^Dimensions/,
      /^Ceiling/,
      /^Faux beams/,
      /^Floor 1/,
      /^Floor 2/,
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

    // AC-EZD-1022-3: the Floor 2 row's eye hides Floor 2's objects only; its value steps its opacity.
    const floorRows = () => page.evaluate(() => (window as unknown as Win).__ezdraft3d!.floors());
    const [f1, f2] = await floorRows();
    expect([f1!.name, f2!.name]).toEqual(['Floor 1', 'Floor 2']);
    expect(f1!.elevation).toBe(0);
    expect(f2!.elevation).toBeGreaterThan(0);
    expect(f1!.drawn).toBeGreaterThan(0);
    expect(f2!.drawn).toBeGreaterThan(0);
    const floor2Eye = tid(page, `scene-3d-floor-eye-${f2!.id}`);
    await expect(floor2Eye).toHaveAttribute('aria-label', 'Hide Floor 2');
    await floor2Eye.click();
    await expect(tid(page, `scene-3d-floor-${f2!.id}`)).toHaveAttribute('data-visible', 'false');
    const hidden = await floorRows();
    expect(hidden[1]!.drawn).toBe(0);
    expect(hidden[0]!.drawn).toBe(f1!.drawn);
    await floor2Eye.click();
    await expect(tid(page, `scene-3d-floor-${f2!.id}`)).toHaveAttribute('data-visible', 'true');
    const floor2Value = tid(page, `scene-3d-floor-opacity-${f2!.id}`);
    await expect(floor2Value).toHaveText('100%');
    await floor2Value.click();
    await expect(floor2Value).toHaveText('75%');
    const stepped = await floorRows();
    expect(stepped[1]!.materials.length).toBeGreaterThan(0);
    // Floor 2's own materials at 75%, times their type row (Ceiling at 50%). EZD-3042: a window's pane is the glass,
    // drawn at 0.35 before the rows' opacities.
    const near = (want: number[]) => (o: number) =>
      expect(
        want.some((x) => Math.abs(x - o) < 1e-9),
        `${o}`,
      ).toBe(true);
    stepped[1]!.materials.forEach(near([0.75, 0.375, 0.75 * 0.35, 0.375 * 0.35]));
    stepped[0]!.materials.forEach(near([1, 0.5, 0.35, 0.5 * 0.35]));
    await page.goto('about:blank');
  });
});
