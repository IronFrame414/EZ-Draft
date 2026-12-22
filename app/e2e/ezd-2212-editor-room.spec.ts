// EZD-2212 (AC-EZD-2212-5; CLAUDE.md rule 11; 11 Budgets "editor before its lazy parts"): the code and styles this
// ticket moved out of the editor's first download stay out, so the room it made under EZD-2080 R1's 480,000 bytes
// (e2e/ezd-2080-editor-room.spec.ts) is not lost again without a test failing. Measured as EZD-2080 R1 measures it
// (the real editor route, signed in, before any input); the modules are the source-map keys of
// scripts/perf/js-contents.mjs. Each moved part still loads on first use, as AC-EZD-2212-4 asks: the existing tests of
// those parts (editor-drawing-lazy.spec.ts A4 for a size typed before the typed bar arrives, the export menu, edit,
// version and inspector specs) run in the gate's e2e stage unchanged.
// AC-EZD-2212-1: the test measures what the editor route downloads before any input with EZD-2080 R1's own measure
// (signedInJsSize) and the per-module report of scripts/perf/js-contents.mjs, and prints the largest parts.
// AC-EZD-2212-2: the moved code is out of the first load (MOVED below) and its lazy part still loads on first use (the
// specs named above). Its 470,000-byte figure is EZD-2080 R1's measure, printed here and recorded at this ticket's
// gate (479,574 before, 467,929 after); a lasting 470,000 limit would take back the room later tickets were given,
// as EZD-423 decided for its 475,000 (vault/build/assumptions/EZD-2212.md "A size limit for the new room").
// AC-EZD-2212-6: this is the guard against the failure EZD-3024 (fix 01674fb16), EZD-3017 (480,056 bytes) and
// EZD-3154 (480,105 bytes) hit at the limit; it runs in the full check's e2e stage.
// Untagged, so desktop 1600 x 1000. Fixture S in its own company with its own member.
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  signedInJsContents,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

// What EZD-2212 moved, by the lazy module each now loads with.
const MOVED: readonly { module: string; with: string }[] = [
  // Delete, Copy, Paste and Duplicate's changes: lazy/edit-menu, fetched once something is selected.
  { module: 'app:editor/edit/edit-changes.ts', with: 'lazy/edit-menu' },
  // The wall and room edit builders, gap absorb and keep, and the room code only they use: the drawing engine.
  { module: 'app:editor/tools/model-changes.ts', with: 'lazy/drawing-engine' },
  { module: 'app:editor/tools/gap.ts', with: 'lazy/drawing-engine' },
  { module: 'app:editor/tools/chain-sides.ts', with: 'lazy/drawing-engine' },
  { module: 'geometry:rooms/absorb.ts', with: 'lazy/drawing-engine' },
  { module: 'geometry:rooms/override.ts', with: 'lazy/drawing-engine' },
  { module: 'geometry:rooms/sync.ts', with: 'lazy/drawing-engine' },
  // The typed dimension bar and its length box: lazy/typed-entry, on the first press or key.
  { module: 'app:editor/typed-entry/TypedEntryLayer.tsx', with: 'lazy/typed-entry' },
  { module: 'app:components/panel/LengthInput.tsx', with: 'lazy/typed-entry' },
  // A version's compare with the working copy: lazy/versions, when a version opens.
  { module: 'app:editor/versions/version-diff.ts', with: 'lazy/versions' },
  { module: 'app:lib/versions/version-compare.ts', with: 'lazy/versions' },
  // The open Export menu: lazy/export-menu, on the first press of Export.
  { module: 'app:components/shell/ExportMenuBody.tsx', with: 'lazy/export-menu' },
  // The paywall's buttons, which the editor layout never shows (server/billing/billing-paywall.tsx).
  { module: 'app:components/billing/BillingButton.tsx', with: 'the office layout only' },
  { module: 'app:components/auth/SignOutButton.tsx', with: 'the office layout only' },
  // The inspector panel's styles: lazy/inspector-panel (the empty inspector has its own).
  { module: 'app:editor/inspector/InspectorPanel.module.css', with: 'lazy/inspector-panel' },
];

test.describe('EZD-2212 editor first-load room', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2212-1 AC-EZD-2212-5 EZD-2212 M1 the modules moved out of the editor first load are not in it', async ({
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
    const contents = await signedInJsContents(browser, state, url, 'editor');
    expect('error' in contents).toBe(false);
    const sizes = (contents.details as { modules?: Record<string, number> }).modules ?? {};
    const modules = Object.keys(sizes);
    // AC-EZD-2212-1: the report gives each part its bytes (minified, by source map), so the largest can be listed.
    expect(sizes['app:editor/ProjectEditor.tsx']).toBeGreaterThan(0);
    const parts: Record<string, number> = {};
    for (const [key, bytes] of Object.entries(sizes)) {
      const part = key.startsWith('app:') ? key.split('/').slice(0, 2).join('/') : key.split('/')[0]!;
      parts[part] = (parts[part] ?? 0) + bytes;
    }
    const largest = Object.entries(parts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20);
    expect(largest.length).toBeGreaterThan(0);
    console.log(`EZD-2212 largest parts before any input (minified bytes): ${JSON.stringify(largest)}`);
    // The measure sees the editor's own code, so an empty list cannot pass.
    expect(modules).toContain('app:editor/ProjectEditor.tsx');
    // The small parts left in their place are there.
    expect(modules).toContain('app:editor/typed-entry/LazyTypedEntry.tsx');
    expect(modules).toContain('app:editor/tools/gap-boxes.ts');
    const back = MOVED.filter((m) => modules.some((k) => k === m.module || k.startsWith(`${m.module} `)));
    expect(back.map((m) => `${m.module} (should load with ${m.with})`)).toEqual([]);

    // AC-EZD-2212-1, -2: EZD-2080 R1's measure (compressed bytes before any input) gives a number.
    const size = await signedInJsSize(browser, state, url);
    expect('value' in size).toBe(true);
    console.log(`EZD-2212 editor route compressed download: ${'value' in size ? size.value : 'error'} bytes`);
  });
});
