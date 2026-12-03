// EZD-907 (AC-EZD-907-1 "A comment can be added while another user holds the lock"; AC-EZD-907-3 "every tool's markup
// is listed in the Markup tab"; S11 Markup tools, Decisions 4 and 6; vault/build/assumptions/EZD-907.md Settled "Tool
// geometry", "Markup tab and This project row", "AC tests" (one of each of the six kinds), "Delete and edit" (Edit and
// Pick on a reference entity)).
// Untagged, so desktop 1600 x 1000. Fixture S in its own company; P1 gets the fixture architect DXF as a ready
// reference (test-harness/reference/seed.ts).
// - AC-3: an editor (Edit model, Add markup; the editor takes the free lock at open) places one markup with each tool
//   through the canvas tool bar: Cloud (two corners), Comment, Arrow, Text, Dimension (between A-WALL LINE 102's
//   ends, the fixture's expected `measures` entry, so it reads the measure's length). Each is listed under its group
//   in the Markup tab and the This project row reads "1 cloud · 1 pin". The sixth kind, a cabinet tag, has no tool
//   until EZD-917, so its row is written to the table before the mode opens; it is listed under Cabinet tags. The
//   author then edits the comment's text in its bubble.
// - AC-1 in the browser: a second member (Add markup, no Edit model, so no lock) sees Cloud, Arrow, Text and Dimension
//   off with the lock note, and Comment on; their comment saves as pin 2.
// AC-2 (a cloud refused without the lock, saved with it) is proven against the database in
// app/src/server/markup/markup.db.test.ts and through the route in app/src/app/api/projects/[id]/markups/route.test.ts.
// No import.meta or __dirname (L-017).
import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  adminDb,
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
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';

type Win = {
  __ezdraftPlan: {
    handle: {
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

const id = (page: Page, testId: string) => page.getByTestId(testId);
// A write ends when the list is read again; the tools wait for it.
const idle = (page: Page) => expect(id(page, 'markup-layer')).toHaveAttribute('data-busy', 'false');

async function openReferenceMode(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
  await expect(
    page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
  ).toBeAttached({ timeout: 60_000 });
  // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing (x -24 to 240, y -24 to 180) is in view.
  await page.evaluate(() =>
    (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
  );
  // Shift+R (the rail button may sit in the rail's overflow for an editor's longer rail).
  await page.keyboard.press('Shift+R');
  await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
  await expect(id(page, 'markup-layer')).toBeVisible();
}

async function pageAt(page: Page, x: number, y: number) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const p = await page.evaluate(
    (m) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(m),
    { x, y },
  );
  return { x: box.x + p.x, y: box.y + p.y };
}

function clicker(page: Page) {
  return async (x: number, y: number) => {
    const p = await pageAt(page, x, y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
  };
}

test.describe('EZD-907 Markup layer', () => {
  let seeded: SeededReference | null = null;
  let tenant = '';
  let project = '';

  test.afterAll(async () => {
    try {
      if (project)
        await harnessSql()`delete from public.markup where project_id = ${project}::uuid`;
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test("AC-EZD-907-3 every tool's markup is listed in the Markup tab", async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    project = ids.P1;
    const editor = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, editor.membershipId, [
      'view_projects',
      'edit_model',
      'add_markup',
    ]);
    seeded = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });

    const expected = JSON.parse(
      readFileSync(
        path.join(repoRoot(), 'fixtures/synthetic/architect-plan.dxf.expected.json'),
        'utf8',
      ),
    ) as { measures: Array<{ from: [number, number]; to: [number, number]; reads: string }> };
    const measure = expected.measures[0]!;

    // The sixth kind (EZD-917's tool): one cabinet tag on the reference, in the DXF's units.
    await harnessSql()`
      insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, text, author_app_user_id)
      select r.tenant_id, r.project_id, 'reference', r.reference_id, 'cabinet_tag', '{"at":{"x":200,"y":20}}'::jsonb,
        'B1', ${editor.appUserId}::uuid
      from public.reference_drawing r where r.id = ${seeded.referenceId}::uuid`;

    await signInAs(editor.email);
    await openReferenceMode(page, ids.P1);
    const clickAt = clicker(page);
    const posted = () =>
      page.waitForResponse(
        (r) => r.request().method() === 'POST' && /\/markups$/.test(new URL(r.url()).pathname),
      );

    // The editor holds the lock: every tool is on.
    for (const k of ['pick', 'cloud', 'comment', 'arrow', 'text', 'dim'])
      await expect(id(page, `markup-tool-${k}`)).toBeEnabled({ timeout: 15_000 });

    // Cloud: a two-corner drag (press, drag, lift).
    await id(page, 'markup-tool-cloud').click();
    const a = await pageAt(page, 40, 40);
    const b = await pageAt(page, 120, 100);
    let saved = posted();
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    expect((await saved).status()).toBe(201);
    await idle(page);
    await expect(id(page, 'markup-first-point')).toHaveCount(0);

    // Comment: one point, then the text.
    await id(page, 'markup-tool-comment').click();
    await clickAt(150, 60);
    await id(page, 'markup-input').fill('Hold 42" aisle to range run');
    saved = posted();
    await id(page, 'markup-post').click();
    expect((await saved).status()).toBe(201);
    await idle(page);

    // Arrow: tail, then head.
    await id(page, 'markup-tool-arrow').click();
    await clickAt(20, 140);
    saved = posted();
    await clickAt(70, 120);
    expect((await saved).status()).toBe(201);
    await idle(page);

    // Text: one point, then the text.
    await id(page, 'markup-tool-text').click();
    await clickAt(190, 120);
    await id(page, 'markup-input').fill('Verify in field');
    saved = posted();
    await id(page, 'markup-post').click();
    expect((await saved).status()).toBe(201);
    await idle(page);

    // Dimension: the measure's two reference ends, each pressed about a pixel off (snapped to the reference).
    await id(page, 'markup-tool-dim').click();
    await clickAt(measure.from[0] + 0.4, measure.from[1] - 0.3);
    saved = posted();
    await clickAt(measure.to[0] - 0.3, measure.to[1] + 0.4);
    expect((await saved).status()).toBe(201);
    await idle(page);

    // The Markup tab lists each under its group; the This project row counts them.
    await expect(id(page, 'reference-markup-count')).toHaveText('1 cloud · 1 pin');
    await id(page, 'reference-tab-markup').click();
    for (const kind of ['cloud', 'comment', 'arrow', 'text', 'dim', 'cabinet_tag'])
      await expect(
        id(page, `reference-markup-group-${kind}`).locator('[data-kind]'),
        kind,
      ).toHaveCount(1);
    await expect(id(page, 'reference-markup-group-comment')).toContainText(
      'Hold 42" aisle to range run',
    );
    await expect(id(page, 'reference-markup-group-text')).toContainText('Verify in field');
    await expect(id(page, 'reference-markup-group-dim')).toContainText(
      `Dimension ${measure.reads}`,
    );
    await expect(id(page, 'reference-markup-group-cabinet_tag')).toContainText('Cabinet tag B1');
    const rows = await harnessSql()<
      { kind: string; target: string; geometry: Record<string, unknown> }[]
    >`
      select kind, target, geometry from public.markup where project_id = ${ids.P1}::uuid order by created_at`;
    expect(rows.map((r) => r.kind)).toEqual([
      'cabinet_tag',
      'cloud',
      'comment',
      'arrow',
      'text',
      'dim',
    ]);
    expect(new Set(rows.map((r) => r.target))).toEqual(new Set(['reference']));
    // The drag's corners, in the fixture's units (inches): within the snap capture (SNAP_CAPTURE_PX 10 px at 8/3 px
    // per inch, 3.75") of the press and lift.
    const cloud = rows[1]!.geometry as { a: { x: number; y: number }; b: { x: number; y: number } };
    for (const [got, want] of [
      [cloud.a, { x: 40, y: 40 }],
      [cloud.b, { x: 120, y: 100 }],
    ] as const) {
      expect(Math.abs(got.x - want.x)).toBeLessThanOrEqual(3.75);
      expect(Math.abs(got.y - want.y)).toBeLessThanOrEqual(3.75);
    }

    // The author edits the comment in its bubble (Settled "Delete and edit": author or Edit model, no lock).
    const [pin] = await harnessSql()<{ id: string }[]>`
      select id from public.markup where project_id = ${ids.P1}::uuid and kind = 'comment'`;
    await id(page, 'markup-tool-pick').click();
    await id(page, `markup-pin-${pin!.id}`).click();
    await id(page, 'markup-edit').click();
    await expect(id(page, 'markup-input')).toHaveValue('Hold 42" aisle to range run');
    await id(page, 'markup-input').fill('Hold 48" aisle to range run');
    const edited = page.waitForResponse((r) => r.request().method() === 'PATCH');
    await id(page, 'markup-post').click();
    expect((await edited).status()).toBe(200);
    await expect(id(page, 'reference-markup-group-comment')).toContainText(
      'Hold 48" aisle to range run',
    );

    // Pick on a reference entity (Settled "Delete and edit"): a click by A-WALL LINE 101 (240, 0)-(240, 180) highlights
    // it with "{layer} · {type}"; a click on empty paper clears it.
    await expect(id(page, 'markup-tool-pick')).toHaveAttribute('aria-pressed', 'true');
    await clickAt(240.3, 60);
    await expect(id(page, 'markup-entity')).toHaveText('A-WALL · LINE');
    await expect(id(page, 'markup-entity-path')).toBeAttached();
    await clickAt(60, 160);
    await expect(id(page, 'markup-entity')).toHaveCount(0);
  });

  test('AC-EZD-907-1 without the lock only comments are on, and a comment saves', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    test.skip(project === '', 'needs the first test');
    const marker = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, marker.membershipId, ['view_projects', 'add_markup']);
    // Someone else holds the edit lock.
    const holder = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${project}::uuid, ${tenant}::uuid, ${holder.appUserId}::uuid, 9, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;

    await signInAs(marker.email);
    await openReferenceMode(page, project);
    await expect(id(page, 'markup-tool-comment')).toBeEnabled({ timeout: 15_000 });
    for (const k of ['cloud', 'arrow', 'text', 'dim'])
      await expect(id(page, `markup-tool-${k}`)).toBeDisabled();
    await expect(id(page, 'markup-lock-note')).toHaveText(
      'Take the edit lock to add clouds, arrows, text and dimensions.',
    );

    await id(page, 'markup-tool-comment').click();
    await clicker(page)(100, 20);
    await id(page, 'markup-input').fill('Check the header size');
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'POST' && /\/markups$/.test(new URL(r.url()).pathname),
    );
    await id(page, 'markup-post').click();
    expect((await saved).status()).toBe(201);
    await idle(page);
    await expect(id(page, 'reference-markup-count')).toHaveText('1 cloud · 2 pins');
    const [row] = await harnessSql()<{ number: number; text: string }[]>`
      select number, text from public.markup
      where project_id = ${project}::uuid and author_app_user_id = ${marker.appUserId}::uuid`;
    expect(row).toEqual({ number: 2, text: 'Check the header size' });
  });
});
