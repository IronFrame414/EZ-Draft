// EZD-1901 (AC-EZD-1901-1; vault/plans/editor-consolidation-2026-11-23.md section 2.2, 2.4, 2.6): the editor feature
// contract on a real plan, as src/editor/contract/editor-contract.test.tsx lists it. Untagged, so desktop 1600 x 1000.
// Its own company with fixture S (P1 "bravo", floor "Floor 1"), an editor member. Checks the floor rail tools, the
// bottom rail, the six plain-plan status items, the left panel tabs and the dev hooks' names and members (many e2e
// specs read them). Rail order is not pinned (section 2.2 is a list; the order is per user, EZD-230).
import type { Page } from '@playwright/test';
import { createMember, createTenant, expect, setPermissions, test } from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

// Section 2.2 floor rail, 13 top tools (Ceiling is added when the plan has a surface).
const FLOOR_RAIL = [
  'select',
  'move',
  'wall',
  'room-rect',
  'door',
  'window',
  'fixtures',
  'dimension', // EZD-216
  'text',
  'sketch',
  'revision-cloud', // EZD-232
  'measure',
  'cabinets',
  'countertops',
  'electrical',
  'ceiling',
  'detail-callout', // EZD-801
  'catalog', // EZD-1616
  'cabinet', // EZD-3057: the Plan's Cabinet tool, first of the end group
  'cased-opening', // EZD-3062: before Garage door
  'garage-door', // EZD-650: the last tool
  'reference', // EZD-922a: on every plan (S11 States "Empty")
  'devices', // EZD-3040b: the Plan's device tools, last on the rail
  'room-line', // EZD-3060: the Plan's Room line tool, next to Wall
  'ceiling-light', // EZD-3061: the Plan's Ceiling light tool, after Devices
  'floor-ceiling-items', // EZD-3061: the Plan's Floor and ceiling items tool, last on the rail
];
// Section 2.6 dev hooks and their members.
const HOOKS: Record<string, string[]> = {
  // EZD-2009 added scene3dLoaded (whether the lazy 3D scene module has loaded); the three before it are unchanged.
  __ezdraftEditor: ['checkpoint', 'edit', 'objects', 'scene3dLoaded'],
  __ezdraftPlan: ['drawn', 'drawnTexts', 'handle', 'phase', 'stats', 'underlay'],
  __ezdraftSelection: ['hoveredId', 'ids'],
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const rail = (page: Page, group: 'top' | 'bottom') =>
  page.locator(`[data-shell-region="rail"] [data-rail="${group}"] [data-rail-tool]`);

test.describe('EZD-1901 editor feature contract', () => {
  test('AC-EZD-1901-1 a plain plan keeps its rail tools, status items, left panel tabs and dev hooks', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(m.email);
    // EZD-3060: the Room line tool adds one 42 px rail slot (40 px button, 2 px gap), so 1000 + 42 keeps the layout below.
    await page.setViewportSize({ width: 1600, height: 1042 });
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    // EZD-3060: Ceiling, the last tool shown at this size, joins once the plan's surface is read; the rail is read after.
    await expect(page.locator('[data-rail="top"] [data-rail-tool="ceiling"]')).toHaveCount(1);

    // EZD-1616: plus Catalog, so at 1600 x 1000 the rail shows 16 tools and More tools (Q-0038 (b)), whose flyout holds
    // the other two; the rail's tools are the shown ones and the flyout's.
    await expect(rail(page, 'top')).toHaveCount(18); // EZD-3060: plus Room line (at 1042); EZD-216: plus Dimension, Text; EZD-232: plus Revision cloud; EZD-801: plus Detail
    const shownTop = await rail(page, 'top').evaluateAll((els) =>
      els.map((e) => e.getAttribute('data-rail-tool') ?? ''),
    );
    await page.locator('[data-rail-tool="more-tools"]').click();
    const more = await page
      .locator('[data-rail-more] [data-rail-tool]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-rail-tool') ?? ''));
    await page.keyboard.press('Escape');
    // EZD-650: and the Garage door tool, the last tool; EZD-922a: and Reference; EZD-3062: and the Cased opening tool;
    // EZD-3057: and the Cabinet tool; EZD-3040b: and the Devices tool.
    // EZD-3061: and the Ceiling light and Floor and ceiling items tools.
    expect(more).toHaveLength(9);
    const top = [...shownTop.filter((t) => t !== 'more-tools'), ...more];
    expect([...top].sort()).toEqual([...FLOOR_RAIL].sort());
    await expect(rail(page, 'bottom')).toHaveCount(2);
    const bottom = await rail(page, 'bottom').evaluateAll((els) =>
      els.map((e) => e.getAttribute('data-rail-tool') ?? ''),
    );
    expect(bottom).toEqual(['assistant', 'help']);

    // EZD-3067: plus the model counts.
    await expect(page.locator('[data-status-item]')).toHaveCount(7);
    for (const id of [
      'floor-control',
      'status-original-layout', // EZD-3038b: in the phase control's place
      'status-scale',
      'status-snap',
      'status-cursor',
      'status-zoom',
      'status-counts',
    ])
      await expect(tid(page, id), id).toHaveCount(1);

    for (const tab of ['layers', 'rooms', 'versions'])
      await expect(tid(page, `left-panel-tab-${tab}`), tab).toHaveCount(1);

    await expect
      .poll(() =>
        page.evaluate((names) => {
          const w = window as unknown as Record<string, Record<string, unknown> | undefined>;
          return Object.fromEntries(names.map((n) => [n, w[n] ? Object.keys(w[n]!).sort() : null]));
        }, Object.keys(HOOKS)),
      )
      .toEqual(HOOKS);

    // Section 2.6: the 3D hook arrives once the 3D view has opened.
    await page
      .getByRole('navigation', { name: 'Views' })
      .getByRole('button', { name: '3D', exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const h = (window as unknown as { __ezdraft3d?: Record<string, unknown> }).__ezdraft3d;
          return h ? Object.keys(h).sort() : null;
        }),
      )
      // EZD-1002: the 3D camera, for the navigation spec. EZD-1004: the section plane and the display mode.
      // EZD-1005: and the Layers rows. EZD-1015: the low-memory call and the memory reader.
      // EZD-1007: whether a surface wears its finish texture, and a model point's viewport point.
      .toEqual([
        'camera',
        // EZD-3117: the check markers shown, for the check markers spec.
        'checkMarkers',
        'displayMode',
        'finishShown',
        // EZD-1022: the floor rows.
        'floors',
        // EZD-1010: an object's drawn heights, for the design options spec.
        'heightsOf',
        'layers',
        'lowMemory',
        'memory',
        'ndcOf',
        'section',
        'stats',
      ]);
  });
});
