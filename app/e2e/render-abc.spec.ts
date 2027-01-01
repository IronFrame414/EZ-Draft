// EZD-1118 (AC-EZD-1118-1 "Three renders are queued, one per option."; S07 Controls "Render A/B/C | Inspector | Opens
// Render setup (08) with all options queued from the current angle. | Render permission for chosen tier. Angle
// required. No edit lock needed."; S07 Permissions "Controls a user lacks permission for are hidden"; S07 Events
// "render.requested (new) per option on Render A/B/C"; vault/build/assumptions/EZD-1118.md Settled "Render A/B/C",
// "What Generate queues", "Numbers for tests": "A fixture project with three options; expect 3 render rows with the
// three option ids (count 1)"). Desktop 1600 x 1000, untagged. Each test makes its own company with fixture S, one
// member (with Edit model, which the editor's test hook needs) and the stub image model on the tiers (Standard at the board's $0.06; no live provider, CLAUDE.md rule 5).
// The model, put in through the editor's test hook, is EZD-1010's 120" x 96" vaulted room with one beam set and three
// options: A the working copy (beam bottom at 100"), B the beam at 90", C the south wall removed. The 3D camera starts
// south-west of the room, above it, so the south wall is among the objects options A and B show and not among those
// option C shows. No import.meta or __dirname (L-017).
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);

const ROOM = '40000000-0000-4000-8000-000000001118';
const BEAM = '50000000-0000-4000-8000-000000001118';
const GROUP = '70000000-0000-4000-8000-000000001118';
const OPT_A = '80000000-0000-4000-8000-00000000118a';
const OPT_B = '80000000-0000-4000-8000-00000000118b';
const OPT_C = '80000000-0000-4000-8000-00000000118c';
// The four walls, in ring order: west, north, east, south (from (120, 0) to (0, 0)).
const WALLS = [0, 1, 2, 3].map((i) => `60000000-0000-4000-8000-00000000118${i}`);
const SOUTH = WALLS[3]!;

function walls(): { data: Record<string, unknown> }[] {
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 0, y: 96 },
    { x: 120, y: 96 },
    { x: 120, y: 0 },
  ];
  return ring.map((start, i) => {
    const made = createWallData({ start, end: ring[(i + 1) % 4]!, level: crypto.randomUUID(), thicknessSide: 'right' });
    if (!made.ok) throw new Error('wall data');
    return { data: made.data as unknown as Record<string, unknown> };
  });
}

const beamData = (heightAff: number) => ({
  geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
  // Existing, so the project's Existing view (fixture S) draws it.
  status: 'existing',
  attributes: {
    placement: 'level_in_vault',
    heightAff,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'count', count: 1 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

async function setUp(page: Page, signInAs: (email: string) => Promise<unknown>, permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  await signInAs(user.email);
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${ids.P1}?render=ai`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  await page.evaluate(
    ({ version, wallData, room, beamA, beamB, ROOM, BEAM, GROUP, OPT_A, OPT_B, OPT_C, WALLS, SOUTH }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      const v = (type: string, data: Record<string, unknown>) => ({ type, schemaVersion: version, data });
      const option = (label: string, name: string, modelDelta: unknown[]) =>
        v('design_option', { groupId: GROUP, groupName: 'Family room · faux beams', label, name, status: 'draft', modelDelta });
      w.__ezdraftEditor.edit([
        ...wallData.map((d, i) => ({ id: WALLS[i]!, value: v('wall', { ...d.data, level: floor.id }) })),
        { id: ROOM, value: v('room', { ...room, level: floor.id }) },
        { id: BEAM, value: v('beam', { ...beamA, level: floor.id }) },
        { id: OPT_A, value: option('A', 'Ridge beam', []) },
        {
          id: OPT_B,
          value: option('B', 'Lower beam', [
            { op: 'replace', object: { id: BEAM, type: 'beam', data: { ...beamB, level: floor.id } } },
          ]),
        },
        { id: OPT_C, value: option('C', 'Open south side', [{ op: 'remove', id: SOUTH }]) },
      ]);
    },
    {
      version: CURRENT_SCHEMA_VERSION,
      wallData: walls(),
      room: {
        geometry: {
          boundary: [
            { x: 0, y: 0 },
            { x: 0, y: 96 },
            { x: 120, y: 96 },
            { x: 120, y: 0 },
          ],
        },
        status: 'existing',
        attributes: {
          ...newRoomAttributes('Family room'),
          ceilingType: 'vaulted',
          ceiling: {
            heightsBy: 'pitch',
            wallHeights: [],
            pointHeights: [],
            pitch: 4,
            ridge: { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: 112 },
          },
        },
        closureOverride: null,
      },
      beamA: beamData(100),
      beamB: beamData(90),
      ROOM,
      BEAM,
      GROUP,
      OPT_A,
      OPT_B,
      OPT_C,
      WALLS,
      SOUTH,
    },
  );
  await open3dTab(page);
  return { tenant, projectId: ids.P1 };
}

test.describe('EZD-1118 Render A/B/C from 3D', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1118-1: three renders are queued, one per option', async ({ page, signInAs }) => {
    test.setTimeout(180_000);
    const c = await setUp(page, signInAs, [
      'view_projects',
      'edit_model',
      'run_standard_renders',
      'see_company_costs',
    ]);
    const sql = harnessSql();
    // A render names its option by the saved model object, so the three options are saved first.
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
    await tid(page, 'scene-3d-option-select-B').click();
    await expect(tid(page, 'scene-3d-option-select-B')).toHaveAttribute('aria-pressed', 'true');

    await expect(tid(page, 'scene-3d-option-render')).toHaveText('Render A/B/C');
    await tid(page, 'scene-3d-option-render').click();

    // Render setup opens with the 3D camera as the angle, past Step 1, and the three options queued.
    await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'render-status-angle')).toBeVisible();
    await expect(tid(page, 'render-generate-options')).toContainText('Options A, B and C · one render each');
    await expect(tid(page, 'render-generate-options')).toContainText(
      'Each option renders separately and is charged separately.',
    );
    // EZD-3145: a model angle is a bundle render, so the button shows no dollar amount (three Standard renders).
    await expect(tid(page, 'render-generate')).toHaveText('Generate');
    await tid(page, 'render-generate').click();
    await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 60_000 });

    const rows = await sql<
      {
        id: string;
        design_option_id: string | null;
        tier: string;
        job_id: string | null;
        visible_object_ids: string[];
      }[]
    >`select id, design_option_id, tier, job_id, visible_object_ids from public.render
      where tenant_id = ${c.tenant}::uuid and project_id = ${c.projectId}::uuid order by render_no`;
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.design_option_id)).toEqual([OPT_A, OPT_B, OPT_C]);
    for (const r of rows) {
      expect(r.tier).toBe('standard');
      expect(r.job_id).not.toBeNull();
    }
    // Each was drawn with its own option's patches: the south wall shows in A and B, and is removed in C.
    const sees = (option: string) =>
      rows.find((r) => r.design_option_id === option)!.visible_object_ids.includes(SOUTH);
    expect(sees(OPT_A)).toBe(true);
    expect(sees(OPT_B)).toBe(true);
    expect(sees(OPT_C)).toBe(false);
    // Each render has its own guide image.
    const guides = await sql<{ name: string }[]>`select name from storage.objects
      where bucket_id = 'renders' and name like ${`%/${c.projectId}/%/guide.png`}`;
    expect(guides.map((g) => g.name.split('/').at(-2)).sort()).toEqual(rows.map((r) => r.id).sort());
    // The option shown in 3D before the press is shown again.
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: '3D', exact: true }).click();
    await expect(tid(page, 'scene-3d-option-select-B')).toHaveAttribute('aria-pressed', 'true');
  });

  // S08 Entry points "iPad Fast render button"; Settled "iPad Fast render button": "On the 3D toolbar, iPad only ...
  // with Run fast renders ... Opens setup with the current camera and Fast selected; the user still presses Generate.
  // Works without a keyboard" (05-screens.md#Q-0630).
  test.describe('on an iPad', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });

    test('Fast render opens Render setup with the 3D camera and Fast selected', async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const c = await setUp(page, signInAs, ['view_projects', 'edit_model', 'run_fast_renders', 'run_standard_renders']);
      await expect(tid(page, 'scene-3d-fast-render')).toHaveText('Fast render');
      await tid(page, 'scene-3d-fast-render').click();
      await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 30_000 });
      await expect(tid(page, 'render-status-angle')).toBeVisible();
      // EZD-3145: the 3D camera is a bundle render; Fast render starts it at Preview.
      await expect(tid(page, 'render-quality-preview')).toHaveAttribute('aria-checked', 'true');
      // One render of what 3D showed: no options are queued, and nothing is queued until Generate is pressed.
      await expect(tid(page, 'render-generate-options')).toHaveCount(0);
      await expect(tid(page, 'render-generate')).toBeEnabled();
      const rows = await harnessSql()<{ n: number }[]>`select count(*)::int as n from public.render
        where project_id = ${c.projectId}::uuid`;
      expect(rows[0]?.n).toBe(0);
    });

    test('without Run fast renders the button is hidden', async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      await setUp(page, signInAs, ['view_projects', 'edit_model', 'run_standard_renders']);
      await expect(tid(page, 'scene-3d-section')).toBeVisible();
      await expect(tid(page, 'scene-3d-fast-render')).toHaveCount(0);
    });
  });

  test('on a desktop the Fast render button is not shown', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model', 'run_fast_renders']);
    await expect(tid(page, 'scene-3d-section')).toBeVisible();
    // The tiers are read (Render A/B/C shows), and still no Fast render.
    await expect(tid(page, 'scene-3d-option-render')).toBeVisible();
    await expect(tid(page, 'scene-3d-fast-render')).toHaveCount(0);
  });

  test('without a render permission Render A/B/C is hidden', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model']);
    await expect(tid(page, 'scene-3d-options')).toBeVisible();
    await expect(tid(page, 'scene-3d-option-duplicate')).toBeVisible();
    await expect(tid(page, 'scene-3d-option-render')).toHaveCount(0);
  });
});
