// EZD-1709c (AC-EZD-1709c-1): the States rows of S17 Field pack (phone), one case each. Expected values: S17 States;
// Q-0214 (controls the user lacks are hidden; a failed load inline with Retry); vault/build/assumptions/EZD-1709c.md
// Settled "S17 Signed out" (no shared sign-on in v1: the magic-link sign-in, no Copy link; Q-0190, Q-0035); the wording
// rows of the tickets that built the pack as en.ts holds them (field.offline_icon.*, field.pack.*): EZD-1401, EZD-1404,
// EZD-1406 (tolerance 1/8", drawing 36": 36 1/4" is +1/4" amber with the notice, 36 1/8" neutral), EZD-1409, EZD-1412
// (stale-actions sheet). The crew member holds the Crew preset's switches (S17 Decision 5) unless a case says otherwise.
import { randomUUID } from 'node:crypto';
import {
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  setPermissions,
} from '../../test-harness/e2e/test';
import { measureObjects } from '../../src/field-pack/measure-test-model';
import { seedFieldPack } from '../fixtures/field-pack';
import { expect, tid, type Case, type Page } from './shared';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const TITLE = 'Kitchen remodel · Hendricks';

// A company with project "Kitchen remodel · Hendricks", its issued pack (Version 2, Kitchen and Pantry, three tasks),
// and a crew member listed on it holding `permissions`.
async function crewPack(permissions: string[] = CREW, issue = true) {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  await sql`update public.project set name = 'Kitchen remodel', client_name = 'Hendricks'
    where id = ${project}::uuid`;
  const seeded = issue
    ? await seedFieldPack(sql, {
        tenantId: tenant,
        projectId: project,
        rooms: ['Kitchen', 'Pantry'],
        versionNo: 2,
        taskCount: 3,
      })
    : null;
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, permissions as never);
  return { tenant, project, crew, seeded };
}

// A pack whose kitchen has SB36 on the back wall (front corners (15, 24) and (51, 24), 36" apart), Defaults
// tolerance 1/8" (field-pack-measure.spec.ts).
async function measurePack() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const floor = randomUUID();
  const sql = harnessSql();
  await seedFieldPack(sql, {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen'],
    floor,
    objects: measureObjects(floor),
  });
  await sql`update public.tenant set defaults = ${sql.json({ measurement_tolerance: 0.125 })}
    where id = ${tenant}::uuid`;
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, ['view_projects'] as never);
  return { project, crew };
}

const icon = (page: Page) => tid(page, 'offline-icon');
const pack = (page: Page) => tid(page, 'field-pack');
const tasksTab = async (page: Page) => {
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await expect(pack(page)).toHaveAttribute('data-tab', 'tasks');
};
const box = (page: Page, task: string) => page.getByRole('checkbox', { name: `Mark done: ${task}` });
const taskStatus = async (id: string) =>
  (await harnessSql()<{ status: string }[]>`select status from public.field_task where id = ${id}::uuid`)[0]!
    .status;

// Opens the pack and waits until it and its page are stored on the phone (green icon).
async function openCached(page: Page, project: string) {
  await page.goto(`/projects/${project}/field`);
  await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
  await expect(icon(page)).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
}

// A tap on the Measure canvas at model inches (x, y up), a little off the point (field-pack-measure.spec.ts).
async function tapAt(page: Page, x: number, y: number) {
  const at = await tid(page, 'measure-svg').evaluate(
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

async function measureSb36(page: Page, project: string, value: string) {
  await page.goto(`/projects/${project}/field`);
  await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Kitchen', exact: true }).click();
  await page.getByRole('tab', { name: 'Measure' }).click();
  await expect(tid(page, 'measure-svg')).toBeVisible();
  await tapAt(page, 15, 24);
  await expect(tid(page, 'measure-point-a')).toHaveAttribute('data-x', '15');
  await tapAt(page, 51, 24);
  await expect(tid(page, 'measure-point-b')).toHaveAttribute('data-x', '51');
  await expect(tid(page, 'measure-drawing')).toHaveText('Drawing 36"');
  await tid(page, 'measured-field').fill(value);
}

export const cases: Case[] = [
  {
    screen: 'S17',
    row: 'First load: downloads and caches the pack; offline icon shows progress',
    run: async ({ page, signInAs }) => {
      const { project, crew } = await crewPack();
      await signInAs(crew.email);
      // Every look the icon takes, in order, from the first paint.
      await page.addInitScript(() => {
        const seen: string[] = [];
        (window as unknown as { __iconStates: string[] }).__iconStates = seen;
        const note = () => {
          const s = document.querySelector('[data-testid="offline-icon"]')?.getAttribute('data-state') ?? null;
          if (s !== null && seen.at(-1) !== s) seen.push(s);
        };
        new MutationObserver(note).observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-state'],
        });
      });
      await openCached(page, project);
      await expect(icon(page)).toHaveAttribute('aria-label', 'Saved on this phone for offline use');
      const seen = await page.evaluate(() => (window as unknown as { __iconStates: string[] }).__iconStates);
      // The spinner ("Saving for offline use…") showed while the pack was stored, then the green pin.
      expect(seen[0]).toBe('caching');
      expect(seen.at(-1)).toBe('cached');
      const [stored] = await page.evaluate(async (id) => {
        const names = await caches.keys();
        const hits = await Promise.all(
          names.map(async (n) => (await caches.open(n)).match(`/api/projects/${id}/field-pack`)),
        );
        return [hits.some((h) => h !== undefined)];
      }, project);
      expect(stored).toBe(true);
    },
  },
  {
    screen: 'S17',
    row: 'Offline: fully usable after first load; actions queue and sync on reconnect',
    timeout: 120_000,
    run: async ({ page, signInAs, network }) => {
      const { project, crew, seeded } = await crewPack();
      await signInAs(crew.email);
      await openCached(page, project);
      await network.set(page, 'off');
      await page.reload();
      await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
      await tasksTab(page);
      await box(page, 'Task 1').click();
      await expect(box(page, 'Task 1')).toBeChecked();
      // Amber with the count while offline with a change queued.
      await expect(icon(page)).toHaveAttribute('data-state', 'queued');
      await expect(icon(page)).toHaveAttribute('aria-label', 'Offline. Changes waiting to sync: 1');
      expect(await taskStatus(seeded!.taskIds[0]!)).toBe('published');
      await network.set(page, 'on');
      await expect.poll(() => taskStatus(seeded!.taskIds[0]!), { timeout: 20_000 }).toBe('done');
      await expect(icon(page)).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
    },
  },
  {
    screen: 'S17',
    row: 'Revision conflict on reconnect: a sheet lists the actions with Resend against Rev N or Discard',
    timeout: 120_000,
    run: async ({ page, signInAs, network }) => {
      const { tenant, project, crew, seeded } = await crewPack();
      await signInAs(crew.email);
      await openCached(page, project);
      await network.set(page, 'off');
      await tasksTab(page);
      await box(page, 'Task 1').click();
      await expect(box(page, 'Task 1')).toBeChecked();
      // The office issues Version 3 while the phone is offline.
      await seedFieldPack(harnessSql(), { tenantId: tenant, projectId: project, rooms: ['Kitchen'], versionNo: 3 });
      await network.set(page, 'on');
      const sheet = tid(page, 'stale-actions-sheet');
      await expect(sheet).toBeVisible({ timeout: 20_000 });
      await expect(sheet.getByRole('heading')).toHaveText('Made on an older version');
      await expect(tid(page, 'stale-actions-line')).toHaveText(
        'These were saved on Version 2. The office has issued Version 3 since.',
      );
      await expect(tid(page, 'stale-action')).toHaveCount(1);
      await expect(tid(page, 'stale-action')).toContainText('Task checked');
      await expect(tid(page, 'stale-action-resend')).toHaveText('Resend against Version 3');
      await expect(tid(page, 'stale-action-discard')).toHaveText('Discard');
      // Flagged, not applied: the office sees it as a conflict.
      const changes = await harnessSql()<{ status: string }[]>`
        select status from public.offline_change where project_id = ${project}::uuid and kind = 'task_check'`;
      expect(changes.map((c) => c.status)).toEqual(['conflicted']);
      expect(await taskStatus(seeded!.taskIds[0]!)).toBe('published');
      await tid(page, 'stale-action-discard').click();
      await expect(tid(page, 'stale-action')).toHaveCount(0, { timeout: 10_000 });
    },
  },
  {
    screen: 'S17',
    row: 'Within tolerance: delta pill neutral, no notice',
    run: async ({ page, signInAs }) => {
      const { project, crew } = await measurePack();
      await signInAs(crew.email);
      await measureSb36(page, project, '36 1/8"');
      await expect(tid(page, 'measure-delta')).toHaveText('+1/8"');
      await expect(tid(page, 'measure-delta')).toHaveAttribute('data-over', 'false');
      await expect(tid(page, 'tolerance-notice')).toHaveCount(0);
    },
  },
  {
    screen: 'S17',
    row: 'Over tolerance: amber delta and notice',
    run: async ({ page, signInAs }) => {
      const { project, crew } = await measurePack();
      await signInAs(crew.email);
      await measureSb36(page, project, '36 1/4"');
      const delta = tid(page, 'measure-delta');
      await expect(delta).toHaveText('+1/4"');
      await expect(delta).toHaveAttribute('data-over', 'true');
      await expect(tid(page, 'tolerance-notice')).toHaveText(
        'Over the 1/8" tolerance. Add a filler or confirm with office before ordering.',
      );
      // Amber: the over pill's colour is not the neutral one.
      const over = await delta.evaluate((el) => getComputedStyle(el).backgroundColor);
      await tid(page, 'measured-field').fill('36 1/8"');
      await expect(delta).toHaveAttribute('data-over', 'false');
      expect(await delta.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(over);
    },
  },
  {
    screen: 'S17',
    row: 'No permission for an action: that control is hidden',
    run: async ({ page, signInAs }) => {
      // View projects only: no Photo tab, no task checkboxes, no Flag conflict or Send measurement.
      const { project, crew } = await crewPack(['view_projects']);
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(pack(page)).toHaveAttribute('data-state', 'ready');
      const tabs = page.getByRole('tablist', { name: 'Field pack tabs' }).getByRole('tab');
      await expect(tabs).toHaveText(['Plan', '3D', 'Measure', '3Tasks']);
      await tasksTab(page);
      await expect(page.getByText('Task 1')).toBeVisible();
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Add photo' })).toHaveCount(0);
      // A measurement with both points set and a value: no Flag conflict, no Send measurement, and nothing greyed
      // in their place.
      const m = await measurePack();
      await signInAs(m.crew.email);
      await measureSb36(page, m.project, '36 1/4"');
      await expect(tid(page, 'measure-delta')).toHaveText('+1/4"');
      await expect(page.getByRole('button', { name: 'Flag conflict' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Send measurement' })).toHaveCount(0);
      await expect(page.locator('button[disabled]', { hasText: /Flag|Send/ })).toHaveCount(0);
    },
  },
  {
    screen: 'S17',
    row: 'Signed out: magic-link sign-in prompt',
    run: async ({ page }) => {
      const { project } = await crewPack();
      await page.goto(`/projects/${project}/field`);
      await expect(page).toHaveURL(/\/sign-in(\?|$)/);
      const link = tid(page, 'sign-in-submit');
      await expect(link).toHaveText('Email me a sign-in link instead');
      await link.click();
      await expect(tid(page, 'sign-in-link-send')).toHaveText('Email me a sign-in link');
      await expect(tid(page, 'sign-in-email')).toBeVisible();
      // No shared sign-on and no Copy link fallback (Q-0190; Q-0035).
      await expect(page.getByText(/copy link/i)).toHaveCount(0);
      await expect(page.getByText(/EZ Binder/)).toHaveCount(0);
    },
  },
  {
    screen: 'S17',
    row: 'Error: PDF or sync failure with Retry',
    noWorker: true,
    run: async ({ page, signInAs }) => {
      // The pack's first load fails (nothing stored yet): inline message with Retry, never a blank screen. The
      // service worker is kept out so page.route sees the request (ezd-2025-field-failures.spec.ts).
      const { project, crew } = await crewPack();
      await signInAs(crew.email);
      let fail = true;
      await page.route(`**/api/projects/${project}/field-pack`, (r) =>
        fail ? r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : r.continue(),
      );
      await page.goto(`/projects/${project}/field`);
      await expect(page.getByText("Couldn't open the field pack.")).toBeVisible();
      const retry = page.getByRole('button', { name: 'Retry' });
      await expect(retry).toBeVisible();
      fail = false;
      await retry.click();
      await expect(pack(page)).toHaveAttribute('data-state', 'ready');
      await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
    },
  },
  {
    screen: 'S17',
    row: 'No set sent yet: "No field pack issued yet."',
    run: async ({ page, signInAs }) => {
      const { project, crew } = await crewPack(CREW, false);
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(pack(page)).toHaveAttribute('data-state', 'none');
      await expect(page.getByText('No field pack issued yet.')).toBeVisible();
    },
  },
];
