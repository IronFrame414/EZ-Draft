// EZD-2241 (AC-EZD-2241-5 "The editor first load stays at or under 480,000 compressed bytes and no budget is raised";
// CLAUDE.md rule 11): with the appliance-space code this ticket adds to the Cabinet tool (editor/cabinets/
// appliance-space.ts, read by cabinets/cabinet-tool.ts and the move and inspector paths), the real editor route,
// signed in, before any input, downloads at most 480,000 compressed bytes, measured as EZD-2080 R1 measures it
// (signedInJsSize; e2e/ezd-2080-editor-room.spec.ts, not edited). The limit is written here as the AC states it, not
// read from a budget file, so raising a budget cannot make this pass.
// Untagged, so desktop 1600 x 1000. Fixture S in its own company with its own member.
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

// AC-EZD-2241-5: "at or under 480,000 compressed bytes".
const EDITOR_FIRST_LOAD_LIMIT = 480_000;

test.describe('EZD-2241 editor first load', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2241-5: the editor route downloads at most 480,000 compressed bytes before any input', async ({
    page,
    browser,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    const url = `/projects/${ids.P1}`;
    await page.goto(url);
    await expectEditorReady(page);
    await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready');

    const state = await page.context().storageState();
    const size = await signedInJsSize(browser, state, url);
    expect('error' in size).toBe(false);
    console.log(`EZD-2241 editor route compressed download: ${'value' in size ? size.value : 'error'} bytes`);
    expect('value' in size ? size.value : Infinity).toBeLessThanOrEqual(EDITOR_FIRST_LOAD_LIMIT);
  });
});
