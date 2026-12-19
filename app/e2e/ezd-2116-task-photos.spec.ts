// EZD-2116 (AC-EZD-2116-1 "A task with 2 synced photos shows 2 thumbnails in the office Field tasks inspector, and a
// click opens the photo full size through a signed link of limited life"; AC-EZD-2116-2 "On the phone, the task row
// opens the same photos; photos still queued on that phone show from the device until they sync"; S22 inspector
// "photos"; S17 Task row). Every test makes its own company (never tenant 1). The synced photos are stored as the
// task_photo action stores them (<tenant>/<project>/field-photos/<change id>.png, appended to field_task.photos by
// 20261126120000_field_task_actions.sql); the phone's photo is added through Add photo, as e2e/field-pack-tasks.spec.ts.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, newRoomAttributes } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { seedFieldPack } from './fixtures/field-pack';

// A 1 x 1 PNG, so a loaded thumbnail has a width.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const madePaths: string[] = [];

/** A project with a Kitchen in its model and one published Demo task in an issued pack. */
async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  const floor = randomUUID();
  const kitchen = randomUUID();
  const add = (id: string, type: string, data: unknown, seq: number) =>
    sql`insert into public.model_object
      (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, deleted)
      values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, ${type}, ${sql.json(data as never)},
        ${CURRENT_SCHEMA_VERSION}, ${seq}, false)`;
  await add(floor, 'floor', { name: 'Floor 1', order: 1 }, 1);
  await add(
    kitchen,
    'room',
    {
      geometry: { boundary: [{ x: 0, y: 0 }, { x: 156, y: 0 }, { x: 156, y: 156 }, { x: 0, y: 156 }] },
      status: 'new',
      level: floor,
      attributes: { ...newRoomAttributes('Kitchen'), roomType: 'kitchen' },
      closureOverride: null,
    },
    2,
  );
  const seeded = await seedFieldPack(sql, {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen'],
    tasks: [{ text: 'Remove upper cabinets', phase: 'Demo', phasePosition: 0, position: 0 }],
  });
  const task = seeded.taskIds[0]!;
  await sql`update public.field_task set room_id = ${kitchen}::uuid where id = ${task}::uuid`;
  return { tenant, project, task };
}

/** A photo synced to the task, stored as the task_photo action stores it. */
async function syncedPhoto(tenant: string, project: string, task: string, minute: number): Promise<string> {
  const changeId = randomUUID();
  const path = `${tenant}/${project}/field-photos/${changeId}.png`;
  const up = await adminDb()
    .storage.from('media')
    .upload(path, new Blob([PNG], { type: 'image/png' }), { contentType: 'image/png' });
  if (up.error) throw up.error;
  madePaths.push(path);
  await harnessSql()`
    update public.field_task
    set photos = photos || jsonb_build_array(jsonb_build_object('path', ${path}::text, 'changeId', ${changeId}::text,
      'at', ${new Date(Date.UTC(2026, 11, 14, 9, minute)).toISOString()}::text))
    where id = ${task}::uuid`;
  return changeId;
}

const loaded = (img: Locator) =>
  expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 10_000 }).toBe(1);

const row = (page: Page, id: string) => page.locator(`li[data-task="${id}"]`);

test.describe('EZD-2116 field task photos', () => {
  test.afterAll(async () => {
    try {
      if (madePaths.length > 0) await adminDb().storage.from('media').remove(madePaths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2116-1 two synced photos show two thumbnails; a click opens one full size through a signed link', async ({
    page,
    context,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { tenant, project, task } = await setup();
    const first = await syncedPhoto(tenant, project, task, 0);
    const second = await syncedPhoto(tenant, project, task, 5);
    const office = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, office.membershipId, ['view_projects', 'edit_field_tasks'] as never);
    await signInAs(office.email);

    await page.goto(`/projects/${project}`);
    await expectEditorReady(page);
    await page.getByTestId('left-panel-tab-tasks').click();
    await page.locator('[data-testid="field-tasks-phase"][data-phase="Demo"]').click();
    // EZD-2134: the row's drag handle is a button too; the task text is the row's last button.
    await page
      .getByTestId('field-task-row')
      .filter({ hasText: 'Remove upper cabinets' })
      .getByRole('button')
      .last()
      .click();
    const inspector = page.getByTestId('field-task-inspector');
    await expect(inspector).toContainText('2 photos');
    const thumbs = inspector.getByTestId('field-task-photos').getByRole('link');
    await expect(thumbs).toHaveCount(2);
    await loaded(thumbs.nth(0).locator('img'));
    await loaded(thumbs.nth(1).locator('img'));

    const [full] = await Promise.all([context.waitForEvent('page'), thumbs.nth(1).click()]);
    await full.waitForLoadState();
    // The route redirected to a signed Storage link of that photo.
    expect(full.url()).toMatch(
      new RegExp(`/storage/v1/object/sign/media/${tenant}/${project}/field-photos/${second}\\.png\\?token=`),
    );
    expect(full.url()).not.toContain(first);
    await full.close();
  });

  // Desktop Chromium, as e2e/field-pack-tasks.spec.ts: Playwright's WebKit refuses to keep a photo in IndexedDB.
  test(
    'AC-EZD-2116-2 the phone task row opens the photos; a queued one shows from the device until it syncs',
    { tag: ['@desktop'] },
    async ({ page, signInAs, network }) => {
      test.setTimeout(120_000);
      const { tenant, project, task } = await setup();
      const synced = await syncedPhoto(tenant, project, task, 0);
      const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
      await setPermissions(tenant, crew.membershipId, ['view_projects', 'check_off_tasks', 'photo_notes'] as never);
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(page.getByTestId('offline-icon')).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
      await page.getByRole('tab', { name: /Tasks/ }).click();

      // Online: the synced photo, through its signed link.
      await row(page, task).getByTestId('task-photos').click();
      const list = row(page, task).getByTestId('task-photo-list');
      await expect(list.locator('li')).toHaveCount(1);
      await expect(list.locator('li[data-kind="server"]')).toHaveCount(1);
      await loaded(list.locator('li img').first());
      // A tap shows it full size, through a fresh signed link.
      await list.getByRole('button', { name: 'Photo 1 of 1' }).click();
      const full = row(page, task).getByTestId('task-photo-full').locator('img');
      await expect(full).toHaveAttribute('src', `/api/projects/${project}/field-tasks/${task}/photos?open=${synced}`);
      await loaded(full);
      await row(page, task).getByRole('button', { name: 'Close' }).click();
      await row(page, task).getByTestId('task-photos').click();

      // Offline: a photo added now shows from the phone, marked not uploaded.
      await network.set(page, 'off');
      await row(page, task).getByTestId('task-photo-input').setInputFiles({
        name: 'cabinets.png',
        mimeType: 'image/png',
        buffer: PNG,
      });
      await expect(row(page, task).getByTestId('task-photos')).toContainText('2 photos');
      await row(page, task).getByTestId('task-photos').click();
      await expect(list.locator('li[data-kind="local"]')).toHaveCount(1);
      await loaded(list.locator('li[data-kind="local"] img'));
      await expect(row(page, task).getByTestId('task-photo-not-uploaded')).toHaveText('Photo not uploaded yet');
      await expect(row(page, task).getByTestId('task-photo-note')).toHaveText(
        "Photos already sent show when you're online.",
      );

      // Back online it syncs; opened again, both photos come from the office.
      await network.set(page, 'on');
      const count = async () =>
        (
          await harnessSql()<{ n: number }[]>`
            select jsonb_array_length(photos)::int as n from public.field_task where id = ${task}::uuid`
        )[0]!.n;
      await expect.poll(count, { timeout: 20_000 }).toBe(2);
      const [p] = await harnessSql()<{ path: string }[]>`
        select photos -> 1 ->> 'path' as path from public.field_task where id = ${task}::uuid`;
      madePaths.push(p!.path);
      await row(page, task).getByTestId('task-photos').click();
      await row(page, task).getByTestId('task-photos').click();
      await expect(list.locator('li[data-kind="server"]')).toHaveCount(2);
      await expect(list.locator('li[data-kind="local"]')).toHaveCount(0);
    },
  );

  // EZD-2171 (audit 2026-12-17 N7; AC-EZD-2171-3): the full-size photo is the shared inline dialog: opening it moves
  // focus into it, Escape closes it, and focus goes back to the thumbnail that opened it (also after Close).
  test(
    'AC-EZD-2171-3 the phone task photo takes focus on open, closes on Escape and gives focus back to its thumbnail',
    { tag: ['@desktop'] },
    async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const { tenant, project, task } = await setup();
      await syncedPhoto(tenant, project, task, 0);
      await syncedPhoto(tenant, project, task, 5);
      const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
      await setPermissions(tenant, crew.membershipId, ['view_projects', 'check_off_tasks', 'photo_notes'] as never);
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await page.getByRole('tab', { name: /Tasks/ }).click();
      await row(page, task).getByTestId('task-photos').click();
      const list = row(page, task).getByTestId('task-photo-list');
      await expect(list.locator('li')).toHaveCount(2);

      const second = list.getByRole('button', { name: 'Photo 2 of 2' });
      await second.focus();
      await page.keyboard.press('Enter');
      const dialog = row(page, task).getByRole('dialog', { name: 'Photo 2 of 2' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('data-testid', 'task-photo-full');
      // Focus moved in: to its Close button.
      await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(row(page, task).getByTestId('task-photo-full')).toHaveCount(0);
      await expect(second).toBeFocused();
      // The photos list is still open (Escape closed only the photo).
      await expect(list.locator('li')).toHaveCount(2);

      // Close gives focus back the same way.
      const first = list.getByRole('button', { name: 'Photo 1 of 2' });
      await first.click();
      await row(page, task).getByRole('button', { name: 'Close' }).click();
      await expect(row(page, task).getByTestId('task-photo-full')).toHaveCount(0);
      await expect(first).toBeFocused();
    },
  );
});
