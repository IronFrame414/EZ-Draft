// EZD-1410 (AC-EZD-1410-1 "A pin placed offline syncs with its photo"; S17 Tab: Photo "Camera capture, then tap the
// plan to pin, then add a note. Hidden without Photo notes"; Photo pin "Tap opens photo + note"; States "Offline: ...
// photos ... queue as offline_change and sync on reconnect"; Events "field_photo.added (new)"; vault/build/assumptions/
// EZD-1410.md Settled "Capture and pin", "Photo pins layer", "Wording for Josh"). A crew member of a company of its own
// (never tenant 1) opens a pack whose Kitchen is 156" square (e2e/fixtures/field-pack.ts), goes offline, takes a photo,
// taps the plan at (60, 90) model inches, adds a note and saves the pin; back online the pin is stored as a note pin with
// its photo at <tenant>/<project>/field-photos/<action id>.jpg (EZD-1402 path), and a tap on it opens photo and note.
import type { Page } from '@playwright/test';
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
import { seedFieldPack } from './fixtures/field-pack';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const madePaths: string[] = [];

async function setup(permissions: string[]) {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const seeded = await seedFieldPack(harnessSql(), { tenantId: tenant, projectId: project, rooms: ['Kitchen'] });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, permissions as never);
  return { tenant, project, crew, issueId: seeded.issueId, room: seeded.rooms[0]!.id };
}

// A real JPEG (a 64 x 48 orange picture), made by the browser so the sheet can show it.
async function jpegFrom(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = '#e07020';
    g.fillRect(0, 0, 64, 48);
    return c.toDataURL('image/jpeg', 0.9);
  });
  return Buffer.from(url.split(',')[1]!, 'base64');
}

// A tap on the canvas at model inches (x, y up).
async function tapAt(page: Page, testId: string, x: number, y: number) {
  const at = await page.getByTestId(testId).evaluate(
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
  await page.mouse.click(at.x, at.y);
}

const loaded = (page: Page) =>
  page.getByTestId('photo-pin-photo').evaluate((img) => (img as HTMLImageElement).naturalWidth);

test.describe('EZD-1410 Photo tab and pins', () => {
  test.afterAll(async () => {
    try {
      if (madePaths.length > 0) await adminDb().storage.from('media').remove(madePaths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  // Desktop Chromium, as e2e/offline-queue.spec.ts and field-pack-tasks.spec.ts: Playwright's WebKit (the phone
  // project's iPhone) refuses to keep a photo in IndexedDB ("Error preparing Blob/File data to be stored in object
  // store").
  test('AC-EZD-1410-1 a pin placed offline syncs with its photo', { tag: ['@desktop'] }, async ({
    page,
    signInAs,
    network,
  }) => {
    test.setTimeout(120_000);
    const s = await setup(CREW);
    await signInAs(s.crew.email);
    await page.goto(`/projects/${s.project}/field`);
    await expect(page.getByTestId('offline-icon')).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
    const jpeg = await jpegFrom(page);
    // Offline before the Photo tab is first opened: its part comes from the phone's stored copy.
    await network.set(page, 'off');
    await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Kitchen', exact: true }).click();
    await page.getByRole('tab', { name: 'Photo' }).click();
    await expect(page.getByTestId('photo-panel')).toHaveAttribute('data-step', 'take');

    const pins = () =>
      harnessSql()<
        {
          id: string;
          kind: string;
          note: string | null;
          room_id: string | null;
          photo_path: string | null;
          created_by: string;
          field_pack_issue_id: string | null;
          change_id: string;
          xy: { x: number; y: number };
        }[]
      >`select id, kind, note, room_id, photo_path, created_by, field_pack_issue_id, change_id, xy
        from public.field_pin where project_id = ${s.project}::uuid`;

    // Camera capture: the phone's camera hands the input a picture.
    await page.getByTestId('photo-input').setInputFiles({ name: 'IMG_0042.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(page.getByText('Tap the plan to place the pin')).toBeVisible();
    await tapAt(page, 'photo-svg', 60, 90);
    const draft = page.getByTestId('photo-pin-draft');
    await expect(draft).toBeVisible();
    await page.getByLabel('Add a note').fill('Outlet behind the fridge');
    await page.getByRole('button', { name: 'Save pin' }).click();
    await expect(page.getByText("Saved on this phone. It will send when you're back online.")).toBeVisible();
    await expect(page.getByTestId('photo-panel')).toHaveAttribute('data-step', 'take');
    expect(await pins()).toEqual([]);

    // Offline, the Plan tab already shows the pin; a tap opens its photo and note, not uploaded yet.
    await page.getByRole('tab', { name: 'Plan' }).click();
    const pin = page.getByTestId('photo-pin');
    await expect(pin).toHaveCount(1);
    await expect(pin).toHaveAttribute('data-state', 'queued');
    const changeId = (await pin.getAttribute('data-pin'))!;
    madePaths.push(`${s.tenant}/${s.project}/field-photos/${changeId}.jpg`);
    await pin.click();
    await expect(page.getByTestId('photo-pin-sheet')).toBeVisible();
    await expect(page.getByTestId('photo-pin-note')).toHaveText('Outlet behind the fridge');
    await expect(page.getByText('Photo not uploaded yet')).toBeVisible();
    await expect.poll(() => loaded(page)).toBe(64);
    await page.getByTestId('photo-pin-close').click();

    await network.set(page, 'on');
    await expect.poll(async () => (await pins()).length, { timeout: 30_000 }).toBe(1);
    const [row] = await pins();
    expect(row).toMatchObject({
      kind: 'note',
      note: 'Outlet behind the fridge',
      room_id: s.room,
      photo_path: `${s.tenant}/${s.project}/field-photos/${changeId}.jpg`,
      created_by: s.crew.appUserId,
      field_pack_issue_id: s.issueId,
      change_id: changeId,
    });
    // Where it was tapped, within a screen pixel (under an inch at this zoom).
    expect(Math.abs(row!.xy.x - 60)).toBeLessThan(1);
    expect(Math.abs(row!.xy.y - 90)).toBeLessThan(1);
    // The photo is stored as taken.
    const [stored] = await harnessSql()<{ size: string; mimetype: string }[]>`
      select metadata ->> 'size' as size, metadata ->> 'mimetype' as mimetype
      from storage.objects where bucket_id = 'media' and name = ${row!.photo_path}`;
    expect(stored).toEqual({ size: String(jpeg.length), mimetype: 'image/jpeg' });
    // field_photo.added once. The route writes it after the pin row commits, so wait for it.
    await expect
      .poll(
        async () => {
          const logged = await harnessSql()<{ details: Record<string, unknown> }[]>`
            select details from public.event_log where tenant_id = ${s.tenant}::uuid and action = 'field_photo.added'`;
          return logged.map((l) => l.details);
        },
        { timeout: 10_000 },
      )
      .toEqual([
        expect.objectContaining({ pinId: row!.id, changeId, photo: row!.photo_path, by: s.crew.appUserId }),
      ]);

    // Synced: the pack carries the pin; a tap opens the stored photo and the note.
    await expect(pin).toHaveAttribute('data-state', 'synced', { timeout: 20_000 });
    await pin.click();
    await expect(page.getByTestId('photo-pin-photo')).toHaveAttribute(
      'src',
      `/api/projects/${s.project}/field-pins/${row!.id}/photo`,
    );
    await expect.poll(() => loaded(page), { timeout: 20_000 }).toBe(64);
    await expect(page.getByTestId('photo-pin-note')).toHaveText('Outlet behind the fridge');
    await expect(page.getByText('Photo not uploaded yet')).toHaveCount(0);

    // The Photo pins switch hides it.
    await page.getByTestId('photo-pin-close').click();
    await page.getByTestId('layers-button').click();
    await page.getByRole('switch', { name: 'Photo pins' }).click();
    await expect(pin).toHaveCount(0);
  });

  // EZD-2124 (A11y audit 2026-12-11 A3; spec 11 "touch targets at least 44 px"; AC-EZD-2124-1, AC-EZD-2124-3): on the
  // phone, at the opening zoom, a pin's invisible tap circle is at least 44 px across and a tap 20 px from the pin's
  // centre opens it. The pin is a stored one (the phone project's WebKit cannot queue a photo, see above).
  // AC-EZD-2124-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its e2e step runs this file (the
  // photo pin browser tests of AC-EZD-2124-3, unchanged, with this one) and its test step runs plan/pin-tap.test.tsx.
  test('AC-EZD-2124-3 a tap 20 px from a pin opens it on a phone', { tag: ['@phone'] }, async ({ page, signInAs }) => {
    const s = await setup(CREW);
    const sql = harnessSql();
    await sql`
      insert into public.field_pin (tenant_id, project_id, xy, room_id, kind, note, created_by, created_at)
      values (${s.tenant}::uuid, ${s.project}::uuid, ${sql.json({ x: 60, y: 90 })}, ${s.room}::uuid, 'note',
        'Outlet behind the fridge', ${s.crew.appUserId}::uuid, now())`;
    await signInAs(s.crew.email);
    await page.goto(`/projects/${s.project}/field`);
    await page.getByRole('tab', { name: 'Plan' }).click();
    const pin = page.getByTestId('photo-pin');
    await expect(pin).toHaveCount(1);

    // The tap circle is at least 44 px across; the drawn marker stays a third of it.
    const tap = (await pin.getByTestId('photo-pin-tap').boundingBox())!;
    expect(tap.width).toBeGreaterThanOrEqual(44);
    expect(tap.height).toBeGreaterThanOrEqual(44);
    const marker = (await pin.locator('circle').last().boundingBox())!;
    expect(marker.width).toBeLessThan(tap.width / 2);

    // 20 px to the right of the pin's centre: outside the drawn marker, inside the tap circle.
    const centre = { x: tap.x + tap.width / 2, y: tap.y + tap.height / 2 };
    expect(marker.width / 2).toBeLessThan(20);
    await expect(page.getByTestId('photo-pin-sheet')).toHaveCount(0);
    await page.mouse.click(centre.x + 20, centre.y);
    await expect(page.getByTestId('photo-pin-sheet')).toBeVisible();
    await expect(page.getByTestId('photo-pin-note')).toHaveText('Outlet behind the fridge');
  });

  test('the Photo tab is hidden without Photo notes', { tag: ['@phone'] }, async ({ page, signInAs }) => {
    const s = await setup(['view_projects', 'check_off_tasks']);
    await signInAs(s.crew.email);
    await page.goto(`/projects/${s.project}/field`);
    await expect(page.getByRole('tab', { name: 'Plan' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Photo' })).toHaveCount(0);
  });
});
