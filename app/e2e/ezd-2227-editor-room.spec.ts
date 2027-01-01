// EZD-2227 (AC-EZD-2227-1, AC-EZD-2227-5; CLAUDE.md rule 11; 11 Budgets "editor before its lazy parts"): the code and
// styles this ticket moved out of the editor's first download stay out, so the room it made under EZD-2080 R1's
// 480,000 bytes (e2e/ezd-2080-editor-room.spec.ts, not edited) is not lost again without a test failing. Measured as
// EZD-2080 R1 measures it (the real editor route, signed in, before any input); the modules are the source-map keys
// of scripts/perf/js-contents.mjs, as in e2e/ezd-2212-editor-room.spec.ts.
// AC-EZD-2227-1: the test measures what the editor route downloads before any input with EZD-2080 R1's own measure
// (signedInJsSize) and the per-module report (signedInJsContents), and prints the size and the largest parts.
// AC-EZD-2227-2: 470,000 bytes was this ticket's goal (468,975 at its gate), printed here and not a lasting limit, as in
// EZD-2212: the room under it is for later tickets. Josh, 2026-12-31: "480 for now"; EZD-2080 R1 enforces 480,000.
// AC-EZD-2227-4: the moved drawing layer body still draws on first use: chips.spec.ts B1 (a wall clicked right after
// the editor opens shows its chips, typed 60"), selection.spec.ts B5 and B9 (a box and a hover with no React commit),
// editor-drawing-lazy.spec.ts A4 and typed-bar.spec.ts run unchanged in the gate's e2e stage.
// AC-EZD-2227-6: this is the guard against the failure EZD-3050, EZD-3055 and EZD-3081 (480,002 bytes) hit at the
// limit; it runs in the full check's e2e stage beside EZD-2080 R1.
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

// What EZD-2227 moved, by what each now loads with. Try 2: the drawing layer's body (the overlay SVG, the
// opening and selection chips, the resize handles, the gap boxes and the tools' parts), lazy/drawing-layer, fetched
// on the first press, move or key and drawn once the drawing has something to draw (editor/tools/DrawingLayer.tsx).
// Try 4 (469,440 bytes on develop 9e0738656 with this ticket): the imported notice, the version view's open, the
// Versions feature's slots and actions, and the review list's read.
const MOVED: readonly { module: string; with: string }[] = [
  { module: 'app:editor/tools/DrawingLayerBody.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/DrawingTools.module.css', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/GapBoxes.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/index.generated.ts', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/sketch.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/measure.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/door.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/dimension.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/text.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/fixtures.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/cabinet.tsx', with: 'lazy/drawing-layer' },
  { module: 'app:editor/tools/parts/detail-callout.tsx', with: 'lazy/drawing-layer' },
  // Try 3: the reference snap index, made by the reference module (editor/plan/reference-index-slot.ts).
  { module: 'geometry:snap/reference-snap.ts', with: 'lazy/reference' },
  // The conflict list's Keep mine, Keep theirs and Remove, with the panel that calls them.
  { module: 'app:editor/conflicts/conflict-resolve.ts', with: 'lazy/conflict-panel' },
  // A beam set's and an ACT grid's pick shapes and the ceiling layout code they read, on first need.
  { module: 'app:editor/selection/ceiling-pick.ts', with: 'editor/selection/ceiling-pick.ts (first beam or ACT grid)' },
  { module: 'geometry:ceiling/act-grid.ts', with: 'editor/selection/ceiling-pick.ts (first beam or ACT grid)' },
  { module: 'geometry:ceiling/beam-layout.ts', with: 'editor/selection/ceiling-pick.ts (first beam or ACT grid)' },
  // The detail editor's rail and the callout address (the plan rail reads details/detail-link.ts).
  { module: 'app:editor/details/detail-rail.ts', with: 'the detail editor and the drawing engine' },
  // The code check's Go to steps, on the first Go to.
  { module: 'app:editor/check/check-go-to.ts', with: 'editor/check/check-go-to.ts (first Go to)' },
  // A room field's and its floor tile's changes, with the room fields.
  { module: 'app:editor/layers/room-edits.ts', with: 'lazy/room-fields' },
  // The Wall heights step's wrapper, only with ?heights=1 (ProjectEditor wallHeights).
  { module: 'app:editor/plan/WallHeightsEditor.tsx', with: 'ProjectEditor wallHeights (?heights=1)' },
  // Try 4: the Finish import notice, only with ?imported= (ProjectEditor imported, shared/editor-notices.tsx).
  { module: 'app:editor/plan/ImportedNotice.tsx', with: 'ProjectEditor imported (?imported=)' },
  // A version's read-only copy and routing, the Versions feature's slot parts and its actions, with lazy/versions.
  { module: 'app:editor/versions/version-open.ts', with: 'lazy/versions' },
  { module: 'app:editor/versions/version-slots.tsx', with: 'lazy/versions' },
  // The review list's read and its groups, with lazy/review-list (the pill's first read is review-count.ts).
  { module: 'app:editor/review/review-api.ts', with: 'lazy/review-list' },
  { module: 'app:lib/review/sources.ts', with: 'lazy/review-list' },
];

test.describe('EZD-2227 editor first-load room', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2227-1 AC-EZD-2227-2 AC-EZD-2227-5 EZD-2227 M1 the moved code is not in the editor first load', async ({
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
    // The layer's box is drawn from the first load; its body is not there before any input.
    await expect(page.getByTestId('drawing-layer')).toHaveCount(1);
    await expect(page.getByTestId('tool-overlay')).toHaveCount(0);

    const state = await page.context().storageState();
    const contents = await signedInJsContents(browser, state, url, 'editor');
    expect('error' in contents).toBe(false);
    const sizes = (contents.details as { modules?: Record<string, number> }).modules ?? {};
    const modules = Object.keys(sizes);
    // AC-EZD-2227-1: the report gives each part its bytes (minified, by source map), so the largest can be listed.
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
    console.log(`EZD-2227 largest parts before any input (minified bytes): ${JSON.stringify(largest)}`);
    // The measure sees the editor's own code, so an empty list cannot pass.
    expect(modules).toContain('app:editor/ProjectEditor.tsx');
    // The small parts left in their place are there: the layer's box, its style and the typed bar's holder.
    expect(modules).toContain('app:editor/tools/DrawingLayer.tsx');
    expect(modules.some((k) => k.startsWith('app:editor/tools/DrawingLayer.module.css'))).toBe(true);
    expect(modules).toContain('app:editor/typed-entry/LazyTypedEntry.tsx');
    const back = MOVED.filter((m) => modules.some((k) => k === m.module || k.startsWith(`${m.module} `)));
    expect(back.map((m) => `${m.module} (should load with ${m.with})`)).toEqual([]);

    // AC-EZD-2227-1, -2: EZD-2080 R1's measure (compressed bytes before any input) gives a number.
    const size = await signedInJsSize(browser, state, url);
    expect('value' in size).toBe(true);
    console.log(`EZD-2227 editor route compressed download: ${'value' in size ? size.value : 'error'} bytes`);
  });
});
