// EZD-1709c (AC-EZD-1709c-1): the States rows of S17b Field measure (phone), one case each: empty room (pick a
// shape); measuring; closed; off by X; offline (saved on phone); sent (read-only until reopened by office). Expected
// values: S17b States, Closure check ("Closes" or "Off by X"; over the tolerance amber), Auto-fill wall; the wording
// rows of EZD-1416, EZD-1417 and EZD-1419 as en.ts holds them. Lengths: the board's L-shaped Family room
// (field-measure-keypad.spec.ts): A 18' 2", B 9' 0 1/2", C 10' 4 1/2", D 7' 3", F 16' 3 1/2"; E = A - C = 7' 9 1/2"
// fills itself and the room closes; F typed 1" long (16' 4 1/2") is "Off by 1"", over the Not set tolerance 1/2".
// Rectangle 12' x 10': D fills itself. The measurer holds Send field measurement; the office Approve field measurements.
import {
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  setPermissions,
} from '../../test-harness/e2e/test';
import { expect, tid, type Case, type Page } from './shared';

async function measurer() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'send_field_measurement']);
  return { tenant, project, m };
}

const screen = (page: Page) => tid(page, 'field-measure');
const closure = (page: Page) => tid(page, 'closure');
// EZD-2004 (audit A11): a measured wall's name goes on with its length ("Wall A, 12 feet"), so match the start.
const wall = (page: Page, letter: string) =>
  page.getByRole('button', { name: new RegExp(`^Wall ${letter}(, |$)`) });
async function keys(page: Page, ...ks: string[]) {
  for (const k of ks) await tid(page, 'keypad').locator(`[data-key=${JSON.stringify(k)}]`).tap();
}
const next = (page: Page) => page.getByRole('button', { name: 'Next wall' }).tap();

async function open(page: Page, project: string) {
  await page.goto(`/projects/${project}/field-measure`);
  await expect(screen(page)).toBeVisible();
}

// The board's L-shaped room with A to D typed and F typed as `f`; E is left for the closure.
async function familyRoom(page: Page, f: string[]) {
  await page.getByRole('button', { name: 'L-shape' }).click();
  await expect(wall(page, 'A')).toHaveAttribute('aria-pressed', 'true');
  await keys(page, '1', '8', "'", '2', '"');
  await next(page);
  await keys(page, '9', "'", '0', '1/2');
  await next(page);
  await keys(page, '1', '0', "'", '4', '1/2');
  await next(page);
  await keys(page, '7', "'", '3');
  await next(page);
  await wall(page, 'F').tap();
  await keys(page, ...f);
  await next(page);
}

async function rectangle(page: Page) {
  await page.getByRole('button', { name: 'Rectangle' }).click();
  await expect(wall(page, 'A')).toHaveAttribute('aria-pressed', 'true');
  await keys(page, '1', '2', "'");
  await next(page);
  await keys(page, '1', '0', "'");
  await next(page);
  await keys(page, '1', '2', "'");
  await next(page);
}

export const cases: Case[] = [
  {
    screen: 'S17b',
    row: 'empty room (pick a shape)',
    run: async ({ page, signInAs }) => {
      const { project, m } = await measurer();
      await signInAs(m.email);
      await open(page, project);
      await expect(screen(page)).toHaveAttribute('data-state', 'empty');
      await expect(page.getByText('Pick a shape')).toBeVisible();
      for (const shape of ['Rectangle', 'L-shape', 'T-shape', 'U-shape', 'Walls']) {
        await expect(page.getByRole('button', { name: shape, exact: true })).toBeVisible();
      }
      await expect(page.locator('[data-wall]')).toHaveCount(0);
    },
  },
  {
    screen: 'S17b',
    row: 'measuring',
    run: async ({ page, signInAs }) => {
      const { project, m } = await measurer();
      await signInAs(m.email);
      await open(page, project);
      await page.getByRole('button', { name: 'L-shape' }).click();
      await expect(page.locator('[data-wall]')).toHaveCount(6);
      await keys(page, '1', '8', "'", '2', '"');
      await next(page);
      await expect(screen(page)).toHaveAttribute('data-state', 'measuring');
      await expect(page.locator('[data-length="A"]')).toHaveText(`18' 2"`);
      await expect(wall(page, 'B')).toHaveAttribute('aria-pressed', 'true');
      await expect(tid(page, 'walls-done')).toHaveText('1 / 6');
      await expect(tid(page, 'keypad')).toBeVisible();
    },
  },
  {
    screen: 'S17b',
    row: 'closed',
    run: async ({ page, signInAs }) => {
      const { project, m } = await measurer();
      await signInAs(m.email);
      await open(page, project);
      await familyRoom(page, ['1', '6', "'", '3', '1/2']);
      const e = page.locator('[data-length="E"]');
      await expect(e).toHaveText(`7' 9 1/2"`);
      await expect(e).toHaveAttribute('data-auto', '');
      await expect(closure(page)).toHaveAttribute('data-closure', 'closes');
      await expect(closure(page)).toHaveText('Closes');
      await expect(screen(page)).toHaveAttribute('data-state', 'closed');
    },
  },
  {
    screen: 'S17b',
    row: 'off by X',
    run: async ({ page, signInAs }) => {
      const { project, m } = await measurer();
      await signInAs(m.email);
      await open(page, project);
      await familyRoom(page, ['1', '6', "'", '4', '1/2']);
      await expect(closure(page)).toHaveAttribute('data-closure', 'off');
      await expect(closure(page)).toHaveText('Off by 1"');
      await expect(closure(page)).toHaveAttribute('data-over-tolerance', 'true');
      const color = await closure(page).evaluate((el) => getComputedStyle(el).color);
      const amber = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ez-amber-text)';
        document.body.append(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      });
      expect(color).toBe(amber);
      await expect(screen(page)).toHaveAttribute('data-state', 'off');
    },
  },
  {
    screen: 'S17b',
    row: 'offline (saved on phone)',
    timeout: 120_000,
    run: async ({ page, signInAs, network }) => {
      const { project, m } = await measurer();
      await signInAs(m.email);
      await open(page, project);
      // The page's field sender has started: Send to office is offered.
      await page.getByRole('button', { name: 'Menu' }).click();
      await expect(page.getByRole('menuitem', { name: 'Send to office' })).toBeEnabled();
      await page.getByRole('button', { name: 'Menu' }).click();
      await network.set(page, 'off');
      await rectangle(page);
      await expect(page.locator('[data-length="D"]')).toHaveText(`10' 0"`);
      await expect(tid(page, 'measure-status')).toHaveText('Saved on phone');
      const rows = async () =>
        (
          await harnessSql()<{ n: number }[]>`
            select count(*)::int as n from public.field_measure_session where project_id = ${project}::uuid
              and rooms @> '[{"lengths": [144, 120, 144]}]'::jsonb`
        )[0]!.n;
      expect(await rows()).toBe(0);
      // On reconnect the phone's copy is saved to the office.
      await network.set(page, 'on');
      await expect.poll(rows, { timeout: 20_000 }).toBe(1);
    },
  },
  {
    screen: 'S17b',
    row: 'sent (read-only until reopened by office)',
    run: async ({ page, signInAs }) => {
      const { tenant, project, m } = await measurer();
      const office = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
      await setPermissions(tenant, office.membershipId, ['view_projects', 'approve_field_measurements']);
      const rooms = [
        {
          id: 'building',
          kind: 'building',
          name: 'Building',
          shape: 'rectangle',
          corners: [],
          closed: true,
          lengths: [144, 120, 144, 120],
          ceiling: null,
        },
      ];
      const sql = harnessSql();
      await sql`
        insert into public.field_measure_session (tenant_id, project_id, rooms, sent_at, sent_by)
        values (${tenant}::uuid, ${project}::uuid, ${sql.json(rooms as never)}, now(), ${m.appUserId}::uuid)`;
      await signInAs(m.email);
      await open(page, project);
      await expect(screen(page)).toHaveAttribute('data-state', 'sent');
      await expect(tid(page, 'measure-read-only')).toHaveText(
        'Sent to the office. Read-only until the office reopens it.',
      );
      await expect(tid(page, 'keypad')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'L-shape' })).toBeDisabled();
      await page.getByRole('button', { name: 'Menu' }).click();
      await expect(tid(page, 'measure-reopen')).toHaveCount(0);

      // The office reopens them; the measurer's phone can change them again.
      await signInAs(office.email);
      await open(page, project);
      await page.getByRole('button', { name: 'Menu' }).click();
      await tid(page, 'measure-reopen').click();
      await expect(screen(page)).toHaveAttribute('data-state', 'closed');
      await signInAs(m.email);
      await open(page, project);
      await expect(screen(page)).toHaveAttribute('data-state', 'closed');
      await expect(tid(page, 'keypad')).toBeVisible();
    },
  },
];
