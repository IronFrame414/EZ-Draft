// EZD-2228 (AC-EZD-2228-2; accessibility audit 2027-01-02 P1): the Elevation zone band lines and zone area outlines
// draw a visible line. Before the fix they read the undefined --ez-ink-2, so their computed stroke was none. Desktop
// 1600 x 1000, untagged. The sample kitchen is seeded as e2e/elevation-zones.spec.ts seeds it, with a band line at 36"
// and a shower tile area on both faces of wall 2 (the east wall, 96" high).
// Expected values: --ez-slate-700 is #3b424d (vault/spec/sections/04-app-shell-and-global-ui.md, tokens.test.ts
// EXPECTED), so rgb(59, 66, 77); the chosen line keeps the accent --ez-cobalt, read from a probe element styled with it.
// No import.meta or __dirname (L-017).
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Win = { __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): string[] } };
type Line = { start: { x: number; y: number }; end: { x: number; y: number } };

const id = (page: Page, testId: string) => page.getByTestId(testId);
const slow = { timeout: 30_000 };
const W = 145.5;
const D = 169.5;
const EAST_LINE = JSON.stringify({ start: { x: W, y: 0 }, end: { x: W, y: D } });
const NUMBER_OF: [Line, number][] = [
  [{ start: { x: 0, y: D }, end: { x: W, y: D } }, 1],
  [{ start: { x: W, y: 0 }, end: { x: W, y: D } }, 2],
  [{ start: { x: 90, y: 0 }, end: { x: W, y: 0 } }, 3],
  [{ start: { x: 0, y: 0 }, end: { x: 90, y: 0 } }, 4],
  [{ start: { x: 0, y: 0 }, end: { x: 0, y: D } }, 5],
];
const SLATE_700 = 'rgb(59, 66, 77)';

async function openReady(page: Page, projectId: string, query = '') {
  await page.goto(`/projects/${projectId}${query}`);
  await expectEditorReady(page);
}

// The sample kitchen's walls and room, numbered; the east wall gets a band line at 36" and a shower tile area (10" to
// 60" along the wall, up to 48") on both faces.
async function seedKitchen(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const bands = [
    { id: crypto.randomUUID(), top: 36, selectionId: null },
    { id: crypto.randomUUID(), top: null, selectionId: null },
  ];
  const area = { id: crypto.randomUUID(), kind: 'area', start: 10, end: 60, top: 48, selectionId: null };
  const changes: Change[] = [];
  const want: Record<string, number> = {};
  for (const o of sampleKitchenModel()) {
    if (o.type !== 'wall' && o.type !== 'room') continue;
    const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
    const objectId = crypto.randomUUID();
    if (o.type === 'wall') {
      const g = data.geometry as Line;
      const line = JSON.stringify({ start: g.start, end: g.end });
      const n = NUMBER_OF.find(([l]) => JSON.stringify(l) === line)![1];
      const zones =
        line === EAST_LINE ? { faces: { left: bands, right: bands }, faceAreas: { left: [area], right: [area] } } : {};
      data.attributes = { ...(data.attributes as object), number: n, ...zones };
      want[objectId] = n;
    }
    changes.push({ id: objectId, value: { type: o.type, schemaVersion: o.schema_version, data } });
  }
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);
  await expect
    .poll(
      () =>
        page.evaluate((w) => {
          const objects = (window as unknown as Win).__ezdraftEditor.objects();
          return Object.entries(w).every(([wallId, n]) => {
            const o = objects.find((x) => x.id.toLowerCase() === wallId.toLowerCase());
            return (o?.data.attributes as { number?: unknown } | undefined)?.number === n;
          });
        }, want),
      slow,
    )
    .toBe(true);
}

const strokeOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => getComputedStyle(el).stroke);

// The accent as the browser computes it: a probe element in the drawing styled with the token.
const accentStroke = (page: Page) =>
  page.evaluate(() => {
    const svg = document.querySelector('[data-testid="elevation-drawing"]')!;
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    probe.style.stroke = 'var(--ez-cobalt)';
    svg.appendChild(probe);
    const value = getComputedStyle(probe).stroke;
    probe.remove();
    return value;
  });

test.describe('EZD-2228 Elevation zone lines and outlines are drawn', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2228-2: an unchosen band line and a zone area outline have a visible stroke; the chosen line is the accent', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(1).click();
    await expect(id(page, 'elevation-title')).toHaveText('Wall 2 · Kitchen', slow);

    const bandLine = '[data-testid="elevation-band-line"][data-top="36"] line:first-child';
    const areaRect = '[data-testid="elevation-zone"][data-kind="area"] rect';
    await expect(page.locator(bandLine)).toHaveCount(1, slow);
    await expect(page.locator(areaRect)).toHaveCount(1);

    // The unchosen band line and the area outline draw in --ez-slate-700, not none.
    expect(await strokeOf(page, bandLine)).toBe(SLATE_700);
    expect(await strokeOf(page, areaRect)).toBe(SLATE_700);

    // Chosen from the Zones card, the line draws in the accent.
    await page.locator('[data-rail-tool="elevation-zones"]').click();
    await page.getByRole('button', { name: `Line at 3' 0"`, exact: true }).click();
    const accent = await accentStroke(page);
    expect(accent).not.toBe('none');
    expect(accent).not.toBe(SLATE_700);
    await expect.poll(() => strokeOf(page, bandLine), slow).toBe(accent);
  });
});
