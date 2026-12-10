// EZD-1206 (AC-EZD-1206-1 "The sent package lists the three options with a layout snapshot each, and its client payload
// has no cost fields"; S07 Controls "Send options to client", "Copy link", "Option status pill"; S07 Permissions;
// vault/build/assumptions/EZD-1206.md Settled rows, "AC added" -2 to -4). Desktop 1600 x 1000, untagged. Each test
// makes its own company (never tenant 1) with fixture S (P1, client "Zed Co"). The model, put in through the editor's
// test hook, is one 120" x 96" room with three options of one group (no patches: each draws the room). From the 3D
// inspector, Send options to client opens the Send dialog with the group ticked; Send draws the three options from the
// 3D camera, uploads them and sends with no renders; the pill then reads "Sent · Version 1" and Copy link appears.
// The client page lists the three options, each with its picture. A member without Send to client sees no Send
// options. No import.meta or __dirname (L-017).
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
import { open3dTab } from './helpers/scene-3d';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);

const ROOM = '40000000-0000-4000-8000-000000001206';
const GROUP = '70000000-0000-4000-8000-000000001206';
const OPTS = { A: '80000000-0000-4000-8000-00000000206a', B: '80000000-0000-4000-8000-00000000206b', C: '80000000-0000-4000-8000-00000000206c' };
const WALLS = [0, 1, 2, 3].map((i) => `60000000-0000-4000-8000-00000000206${i}`);
const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 0, y: 96 },
  { x: 120, y: 96 },
  { x: 120, y: 0 },
];

function walls(): { data: Record<string, unknown> }[] {
  return RING.map((start, i) => {
    const made = createWallData({ start, end: RING[(i + 1) % 4]!, level: crypto.randomUUID(), thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    return { data: made.data as unknown as Record<string, unknown> };
  });
}

async function setUp(page: Page, signInAs: (email: string) => Promise<unknown>, permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  await page.evaluate(
    ({ version, wallData, room, ROOM, GROUP, OPTS, WALLS }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      const v = (type: string, data: Record<string, unknown>) => ({ type, schemaVersion: version, data });
      const option = (label: 'A' | 'B' | 'C', name: string) =>
        v('design_option', { groupId: GROUP, groupName: 'Ceiling beams', label, name, status: 'draft', modelDelta: [] });
      w.__ezdraftEditor.edit([
        ...wallData.map((d, i) => ({ id: WALLS[i]!, value: v('wall', { ...d.data, level: floor.id }) })),
        { id: ROOM, value: v('room', { ...room, level: floor.id }) },
        { id: OPTS.A, value: option('A', 'Box beams') },
        { id: OPTS.B, value: option('B', 'Solid beams') },
        { id: OPTS.C, value: option('C', 'Faux beams') },
      ]);
    },
    {
      version: CURRENT_SCHEMA_VERSION,
      wallData: walls(),
      room: {
        geometry: { boundary: RING },
        status: 'existing',
        attributes: newRoomAttributes('Family room'),
        closureOverride: null,
      },
      ROOM,
      GROUP,
      OPTS,
      WALLS,
    },
  );
  await open3dTab(page);
  return { tenant, projectId: ids.P1 };
}

test.describe('EZD-1206 Send options to client', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1206-1, -2, -3: the three options go to the client with a picture each and read Sent · Version 1', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await setUp(page, signInAs, ['view_projects', 'edit_model', 'send_to_client', 'see_company_costs']);
    const sql = harnessSql();
    await expect
      .poll(
        async () =>
          (
            await sql<{ n: number }[]>`select count(*)::int as n from public.model_object
              where project_id = ${c.projectId}::uuid and type = 'design_option' and not deleted`
          )[0]?.n,
        { timeout: 30_000 },
      )
      .toBe(3);
    await expect(tid(page, 'scene-3d-options')).toBeVisible();
    await expect(tid(page, 'scene-3d-options-status')).toHaveText('Draft');
    await expect(tid(page, 'scene-3d-option-copy-link')).toHaveCount(0);

    await expect(tid(page, 'scene-3d-option-send')).toHaveText('Send options to client');
    await tid(page, 'scene-3d-option-send').click();
    await expect(tid(page, 'send-composer')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
    const group = tid(page, 'send-option-group');
    await expect(group).toHaveCount(1);
    await expect(group).toBeChecked();
    await expect(tid(page, 'send-option-groups')).toContainText('Ceiling beams · options A, B, C');

    await tid(page, 'send-submit').click();
    await expect(tid(page, 'send-dialog')).toHaveAttribute('data-send-state', 'sent', { timeout: 60_000 });
    const link = (await tid(page, 'send-copy-link').getAttribute('data-link')) as string;
    await tid(page, 'send-cancel').click();

    // AC-EZD-1206-3: the pill and Copy link beside Send options.
    await expect(tid(page, 'scene-3d-options-status')).toHaveText('Sent · Version 1', { timeout: 30_000 });
    await expect(tid(page, 'scene-3d-option-copy-link')).toHaveAttribute('data-link', link);

    // AC-EZD-1206-2: the six pictures are in the send's folder.
    const [sent] = await sql<{ id: string }[]>`
      select id from public.sent_package where project_id = ${c.projectId}::uuid and kind = 'client'`;
    const files = await sql<{ n: number }[]>`
      select count(*)::int as n from storage.objects
      where bucket_id = 'exports' and name like ${`%/sent/${sent!.id}/option-%`}`;
    expect(files[0]!.n).toBe(6);

    // AC-EZD-1206-1: the client page lists the three options, each with its picture, and no cost.
    const answer = await page.request.get(`/api/c/${link.slice(link.lastIndexOf('/') + 1)}`);
    expect(answer.status()).toBe(200);
    const keys: string[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) {
          keys.push(k);
          walk(x);
        }
    };
    walk(await answer.json());
    expect(keys.filter((k) => /cost|price|markup|sell|delta/i.test(k))).toEqual([]);
    await page.goto(new URL(link).pathname);
    const cards = tid(page, 'client-option-group');
    await expect(cards).toBeVisible({ timeout: 30_000 });
    await expect(cards).toContainText('Ceiling beams');
    for (const [l, name] of [
      ['A', 'Box beams'],
      ['B', 'Solid beams'],
      ['C', 'Faux beams'],
    ] as const) {
      const card = tid(page, `client-option-${l}`);
      await expect(card).toContainText(name);
      await expect(card.locator('img')).toHaveAttribute('alt', `Option ${l}: ${name}`);
    }
  });

  test('AC-EZD-1206-4: without Send to client there is no Send options to client', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model']);
    await expect(tid(page, 'scene-3d-options')).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'scene-3d-option-send')).toHaveCount(0);
  });
});
