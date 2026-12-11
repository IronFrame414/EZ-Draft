// EZD-1503 (AC-EZD-1503-1 "A Spanish user sees a task's AI Spanish text, not English, in the field pack Tasks tab,
// and a keynote's Spanish in a detail opened on the phone"; AC-EZD-1503-2 "A Spanish user's field pack (every tab, the
// Layers, Measure and stale-actions sheets, and an opened detail) and the field measure screens show no English button
// label"; vault/build/assumptions/EZD-1503.md Settled "Ticket row text", "AC-EZD-1503-2 test method", "Test numbers").
// A Crew-preset member reading Spanish, of a company of its own (never tenant 1), at phone size, on a seeded issue of
// the kitchen with detail 3 (field-pack/plan/test-model.ts). The task and keynote Spanish come from seeded snapshot
// and translation rows. On every field pack tab, the Layers sheet, the opened detail, the Measure sheet, the
// stale-actions sheet and the field measure screens, every button, tab, switch, menu item and link is named by an
// es.ts value (a name with no letters, such as a keypad key, and the seeded room and task names are data).
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { es } from '../src/server/messages/catalogs/es';
import { DETAIL, F1, seededStored } from '../src/field-pack/plan/test-model';
import {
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

// The Crew preset's switches (S17 Decision 5), with Edit field tasks for the task edit controls (Settled "A Spanish
// user edits a task on the phone") and Send field measurement for the field measure screens.
const CREW = [
  'view_projects',
  'check_off_tasks',
  'photo_notes',
  'flag_conflict',
  'edit_field_tasks',
  'send_field_measurement',
];

const TASK_EN = 'Install sink base blocking';
const TASK_ES = 'Instalar el bloqueo de la base del fregadero';
const KEYNOTE_EN = 'Blocking at sink base';
const KEYNOTE_ES = 'Bloqueo en la base del fregadero';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Every es.ts value as a whole-name pattern, a {param} matching any text.
const SPANISH: RegExp[] = Object.values(es as Record<string, unknown>)
  .flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v as Record<string, string>)))
  .map((v) => new RegExp(`^${escape(v).replace(/\\\{[a-zA-Z_]+\\\}/g, '[\\s\\S]+')}$`));

const CONTROL = /^\s*- (button|tab|switch|menuitem|link)(?: "((?:[^"\\]|\\.)*)")?/;

// A real JPEG (a 64 x 48 orange picture), made by the browser, as field-pack-photo.spec.ts.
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

// The names of the controls shown in `scope` that are neither Spanish messages nor data.
async function notSpanish(
  page: Page,
  data: readonly string[],
  scope = page.locator('body'),
): Promise<string[]> {
  const yaml = await scope.ariaSnapshot();
  const out: string[] = [];
  for (const line of yaml.split('\n')) {
    const m = CONTROL.exec(line);
    if (m === null || m[2] === undefined) continue;
    const name = m[2].replace(/\\"/g, '"').trim();
    if (name === '' || !/\p{L}/u.test(name) || data.includes(name)) continue;
    if (!SPANISH.some((re) => re.test(name))) out.push(`${m[1]} "${name}"`);
  }
  return out;
}

// A tap on a canvas at model inches (x, y up), as field-pack-measure.spec.ts.
async function tapAt(page: Page, x: number, y: number, testId = 'measure-svg') {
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
  await page.mouse.click(at.x + 2, at.y - 2);
}

async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  // The company's translation of the keynote, drafted before the issue (EZD-1502 fills it from the store).
  await harnessSql()`
    insert into public.translation (tenant_id, phrase_en, text_es)
    values (${tenant}::uuid, ${KEYNOTE_EN}, ${KEYNOTE_ES})`;
  const objects = seededStored()
    .filter((o) => o.id !== F1)
    .map((o) =>
      o.id === DETAIL
        ? {
            ...o,
            data: {
              ...(o.data as object),
              keynotes: [{ id: randomUUID(), number: 1, text: KEYNOTE_EN, bubble: null }],
            },
          }
        : o,
    );
  const seeded = await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId: project,
    rooms: [],
    floor: F1,
    objects,
    tasks: [
      {
        text: TASK_EN,
        textEs: TASK_ES,
        phase: 'Demo',
        phasePosition: 0,
        position: 0,
        room: 'Kitchen',
      },
    ],
  });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  await harnessSql()`update public.app_user set language = 'es' where id = ${crew.appUserId}::uuid`;
  return { tenant, project, crew, seeded };
}

// Seeded names and the chosen photo's file name (the file input); the task's English is not data: it must not show.
const DATA = ['Kitchen', TASK_ES, 'IMG_0042.jpg'];

test.describe('EZD-1503 Spanish display', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    "AC-EZD-1503-1 a Spanish user sees a task's Spanish on the Tasks tab and a keynote's Spanish in an opened detail",
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(page.getByTestId('field-pack')).toBeVisible();

      await page.getByRole('tab', { name: /Tareas/ }).click();
      const tasks = page.getByTestId('tasks');
      await expect(tasks.getByText(TASK_ES)).toBeVisible();
      await expect(tasks.getByText(TASK_EN)).toHaveCount(0);

      await page.getByRole('tab', { name: 'Plano' }).click();
      await page.getByRole('button', { name: 'Detalle 3' }).click();
      const view = page.getByTestId('detail-view');
      await expect(view.getByText(`1. ${KEYNOTE_ES}`)).toBeAttached();
      await expect(view.getByText(KEYNOTE_EN)).toHaveCount(0);
    },
  );

  test(
    "AC-EZD-1503-2 a Spanish user's field pack and field measure screens show no English button label",
    { tag: ['@phone'] },
    async ({ page, signInAs, network }) => {
      const { tenant, project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(page.getByTestId('field-pack')).toBeVisible();
      await expect(page.getByTestId('offline-icon')).toHaveAttribute('data-state', 'cached', {
        timeout: 30_000,
      });

      // Plan tab, then the Layers sheet, then an opened detail.
      await page.getByRole('tab', { name: 'Plano' }).click();
      await expect(page.getByTestId('field-plan-svg')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByTestId('layers-button').click();
      await expect(page.getByTestId('layers-sheet')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByTestId('layers-close').click();
      await page.getByRole('button', { name: 'Detalle 3' }).click();
      await expect(page.getByTestId('detail-view')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByTestId('detail-view').getByRole('button', { name: 'Cerrar' }).click();

      // 3D tab.
      await page.getByRole('tab', { name: /3D/ }).click();
      await expect(page.getByTestId('phone-3d')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);

      // Measure tab and its bottom sheet with two points tapped.
      await page
        .getByRole('group', { name: es['field.pack.rooms'] })
        .getByRole('button', { name: 'Kitchen', exact: true })
        .click();
      await page.getByRole('tab', { name: /Medir/ }).click();
      await expect(page.getByTestId('measure-svg')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await tapAt(page, 15, 24);
      await tapAt(page, 51, 24);
      await expect(page.getByTestId('measure-sheet')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);

      // Photo tab, then a photo chosen and its pin placed (the note and Save pin).
      await page.getByRole('tab', { name: /Foto/ }).click();
      await expect(page.getByTestId('photo-panel')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page
        .getByTestId('photo-input')
        .setInputFiles({ name: 'IMG_0042.jpg', mimeType: 'image/jpeg', buffer: await jpegFrom(page) });
      await expect(page.getByText(es['field.pack.photo.place_hint'])).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await tapAt(page, 60, 90, 'photo-svg');
      await expect(page.getByTestId('photo-pin-draft')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);

      // Tasks tab; a check made offline on this version, then the office issues a newer one: the stale-actions sheet.
      await page
        .getByRole('group', { name: es['field.pack.rooms'] })
        .getByRole('button', { name: es['field.pack.all_rooms'] })
        .click();
      await page.getByRole('tab', { name: /Tareas/ }).click();
      await expect(page.getByTestId('tasks')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      // Edit holds the Spanish (Settled "A Spanish user edits a task on the phone"); its controls are Spanish.
      await page.getByTestId('tasks').getByRole('button', { name: es['field.tasks.edit'] }).click();
      await expect(page.getByTestId('tasks').getByRole('textbox')).toHaveValue(TASK_ES);
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByTestId('tasks').getByRole('button', { name: es['field.tasks.cancel'] }).click();
      await network.set(page, 'off');
      await page.getByTestId('tasks').getByRole('checkbox').first().click();
      await seedFieldPack(harnessSql(), {
        tenantId: tenant,
        projectId: project,
        rooms: ['Kitchen'],
        versionNo: 2,
      });
      await network.set(page, 'on');
      const sheet = page.getByTestId('stale-actions-sheet');
      await expect(sheet).toBeVisible({ timeout: 30_000 });
      await expect(sheet.getByTestId('stale-action-resend')).toHaveText(
        es['field.pack.stale.resend'].replace(
          '{current}',
          es['field.pack.version'].replace('{n}', '2'),
        ),
      );
      expect(await notSpanish(page, DATA, sheet)).toEqual([]);

      // The field measure screens: the shape picker, a room being measured, and its menu.
      await page.goto(`/projects/${project}/field-measure`);
      await expect(page.getByTestId('field-measure')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByRole('button', { name: es['field.measure.shape.rectangle'] }).click();
      await expect(page.getByTestId('keypad')).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByRole('button', { name: es['field.measure.menu'] }).click();
      await expect(page.getByRole('menuitem').first()).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
      await page.getByRole('button', { name: es['field.measure.menu'] }).click();
      // 250' asks to confirm (S17b Validation & warnings): the dialog's buttons.
      for (const k of ['2', '5', '0', "'"]) {
        await page.getByTestId('keypad').locator(`[data-key=${JSON.stringify(k)}]`).tap();
      }
      await page.getByRole('button', { name: es['field.measure.next_wall'] }).tap();
      const dialog = page.locator('[data-confirm]');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: es['field.measure.confirm_long.change'] })).toBeVisible();
      expect(await notSpanish(page, DATA)).toEqual([]);
    },
  );
});
