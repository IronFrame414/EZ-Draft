// EZD-3125 (2.5D build spec "Selections and materials"; AC-EZD-3125-1, -2, -3; vault/build/assumptions/EZD-3125.md).
// Desktop. Each test makes its own company (never tenant 1) with fixture S and its own member; two project selections
// are seeded in the database. A closed 144 x 120 room (as ceiling-rcp.spec.ts) is selected by a click inside it on
// the ceiling surface. The Material section reads the selections only when opened; a pick goes through the real save
// and is read back after a reload; a deleted selection reads as empty. Helpers are copies of ceiling-rcp.spec.ts.
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Page } from '@playwright/test';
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

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const slot = (page: Page, key: string) => page.locator(`[data-testid="inspector-material-slot"][data-slot="${key}"]`);
const saved = (page: Page) => expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function fixture(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  const sql = harnessSql();
  const rows = await sql<{ id: string }[]>`
    insert into public.material_selection (tenant_id, project_id, kind, name, data)
    values
      (${tenant}::uuid, ${ids.P1}::uuid, 'color', 'Alabaster',
        ${sql.json({ brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'eggshell' })}),
      (${tenant}::uuid, ${ids.P1}::uuid, 'stone_slab', 'Calacatta slab',
        ${sql.json({ imagePath: null, width: 126, height: 63, vein: 'horizontal' })})
    returning id`;
  return { ids, user, alabaster: rows[0]!.id, slab: rows[1]!.id };
}

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

async function seedRoom(page: Page) {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 144, y: 0 },
    { x: 144, y: 120 },
    { x: 0, y: 120 },
  ];
  const walls = ring.map((start, i) => {
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level, thicknessSide: 'right', status: 'existing' });
    if (!made.ok) throw new Error('wall data');
    return { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
  });
  const room = {
    id: crypto.randomUUID(),
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: ring },
        status: 'existing',
        level,
        attributes: newRoomAttributes('Family room'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), [...walls, room]);
  return room.id;
}

// Selects the room: a click inside it on the ceiling surface (as ceiling-rcp.spec.ts AC-EZD-514).
async function selectRoom(page: Page) {
  await id(page, 'surface-ceiling').click();
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (q) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(q),
    { x: 40, y: 40 },
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
  await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'room');
}

function selectionRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('material-selections')) urls.push(new URL(r.url()).pathname);
  });
  return urls;
}

const openSection = (page: Page) => page.locator('[data-testid="inspector-material"] > summary').click();

test.describe('EZD-3125 Material section', () => {
  test.use({ serviceWorkers: 'block' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3125-1, -2, -3: read on open, a pick saved and reloaded, Clear, and a deleted selection reads empty', async ({
    page,
    signInAs,
  }) => {
    const { ids, user, slab, alabaster } = await fixture(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const roomId = await seedRoom(page);
    await saved(page);
    const requests = selectionRequests(page);
    await selectRoom(page);

    // Folded under the room's panel; nothing read yet.
    await expect(id(page, 'inspector-material')).toBeVisible();
    await expect(id(page, 'inspector-material-slot')).toHaveCount(0);
    expect(requests).toEqual([]);

    await openSection(page);
    await expect(id(page, 'inspector-material-slot')).toHaveCount(5);
    expect(requests.sort()).toEqual(['/api/company/material-selections', `/api/projects/${ids.P1}/material-selections`]);
    await expect(slot(page, 'floor').getByTestId('inspector-material-value')).toHaveText('Neutral (no selection)');

    // Pick the slab for the floor: one slot set, shown by name and type, saved.
    await slot(page, 'floor').getByTestId('inspector-material-picker').selectOption(slab);
    await expect(slot(page, 'floor').getByTestId('inspector-material-value')).toHaveText('Calacatta slab · Stone or slab');
    await expect(slot(page, 'ceiling').getByTestId('inspector-material-value')).toHaveText('Neutral (no selection)');
    await saved(page);
    expect(requests).toHaveLength(2);

    // Reload: the pick survives.
    await openReady(page, ids.P1);
    await selectRoom(page);
    await openSection(page);
    await expect(slot(page, 'floor').getByTestId('inspector-material-value')).toHaveText('Calacatta slab · Stone or slab');
    const stored = await page.evaluate(
      (rid) => (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.id === rid)!.data,
      roomId,
    );
    expect((stored as { attributes: { materials?: unknown } }).attributes.materials).toEqual({
      floor: { selectionId: slab },
    });

    // Clear empties the slot.
    await slot(page, 'floor').getByTestId('inspector-material-clear').click();
    await expect(slot(page, 'floor').getByTestId('inspector-material-value')).toHaveText('Neutral (no selection)');

    // A slot whose selection row is deleted shows empty, with no error, on the next open.
    await slot(page, 'ceiling').getByTestId('inspector-material-picker').selectOption(alabaster);
    await expect(slot(page, 'ceiling').getByTestId('inspector-material-value')).toHaveText('Alabaster · Color');
    await saved(page);
    await harnessSql()`delete from public.material_selection where id = ${alabaster}::uuid`;
    await openSection(page); // fold
    await openSection(page); // open again: read again
    await expect(slot(page, 'ceiling').getByTestId('inspector-material-value')).toHaveText('Neutral (no selection)');
    await expect(id(page, 'inspector-material').getByRole('alert')).toHaveCount(0);
  });

  test('AC-EZD-3125-3: without Edit model the slots are text with no picker', async ({ page, signInAs }) => {
    const { ids, user, slab } = await fixture(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const roomId = await seedRoom(page);
    await page.evaluate(
      ({ rid, sel, version }) => {
        const w = window as unknown as Window2;
        const room = w.__ezdraftEditor.objects().find((o) => o.id === rid)!;
        const data = room.data as { attributes: Record<string, unknown> };
        w.__ezdraftEditor.edit([
          {
            id: rid,
            value: {
              type: 'room',
              schemaVersion: version,
              data: { ...data, attributes: { ...data.attributes, materials: { floor: { selectionId: sel } } } },
            },
          },
        ]);
      },
      { rid: roomId, sel: slab, version: CURRENT_SCHEMA_VERSION },
    );
    await saved(page);

    await setPermissions(
      (await harnessSql()<{ tenant_id: string }[]>`select tenant_id from public.project where id = ${ids.P1}::uuid`)[0]!
        .tenant_id,
      user.membershipId,
      ['view_projects'] as never,
    );
    await openReady(page, ids.P1);
    await selectRoom(page);
    await openSection(page);
    await expect(slot(page, 'floor').getByTestId('inspector-material-value')).toHaveText('Calacatta slab · Stone or slab');
    await expect(id(page, 'inspector-material').locator('select')).toHaveCount(0);
    await expect(id(page, 'inspector-material-clear')).toHaveCount(0);
  });
});
