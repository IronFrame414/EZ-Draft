// EZD-2050 (AC-EZD-2050-2, AC-EZD-2050-3, AC-EZD-2050-4): the Plan's reference listing (EZD-901b, /api/projects/<id>/references)
// answering late draws no extra Plan frame when the project has no reference. The listing response is held back
// until after a checkpoint (the EZD-224b T-B1 frames = framesBefore + 1 case), then let through; the Plan's frame
// count must not move once it lands. Untagged, so desktop 1600 x 1000. Fixture S in its own company with an editor
// member; P1 has no reference. The benchmark project (EZD-901a gives it the 150,000-entity reference) is answered by
// /api/benchmark/project only once that reference is converted, so the Plan draws it as it loads, not mid-session.
// AC-EZD-2050-4: these tests run in the gate's e2e step with the unchanged plan-thumbnail-capture and benchmark-run
// specs; the gate passing is the proof. Storage objects the test makes are removed in afterAll before cleanup (L-051).
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Page, Route } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const madePaths: string[] = [];

type Pt = { x: number; y: number };
type Outcome =
  | { status: 'saved'; versionId: string }
  | { status: 'empty' | 'too_large'; versionId: string }
  | { status: 'failed'; versionId?: string; code: string };
type Win = {
  __ezdraftPlan: { stats(): { frames: number } };
  __ezdraftEditor: {
    objects(): Array<{ id: string; type: string }>;
    edit(changes: unknown[]): string[];
    checkpoint(): Promise<Outcome>;
  };
};

const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraftPlan.stats().frames);

// Idle wait: two equal `frames` reads 500 ms apart (copy of plan-thumbnail-capture.spec.ts).
async function waitIdle(page: Page) {
  await expect
    .poll(
      async () => {
        const a = await frames(page);
        await page.waitForTimeout(500);
        return (await frames(page)) === a;
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBe(true);
}

async function addWall(page: Page, start: Pt, end: Pt) {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start, end, level });
  if (!made.ok) throw new Error('wall data');
  const change = {
    id: crypto.randomUUID(),
    value: {
      type: 'wall',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: { ...made.data, status: 'existing' },
    },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit([c]), change);
}

test.describe('EZD-2050 late reference listing', () => {
  test.afterAll(async () => {
    try {
      if (madePaths.length > 0) await adminDb().storage.from('media').remove(madePaths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-2050 the benchmark project opens with its reference converted', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ] as never);
    await signInAs(m.email);
    const made = await page.request.post('/api/benchmark/project', { headers: appOriginHeaders() });
    expect(made.status()).toBe(201);
    const id = ((await made.json()) as { project: { id: string } }).project.id;
    // The route answered after the conversion: nothing is converting and the one reference is ready.
    const listed = await page.request.get(`/api/projects/${id}/references`);
    expect(listed.status()).toBe(200);
    const body = (await listed.json()) as {
      references: Array<{ status: string }>;
      converting: unknown[];
    };
    expect(body.converting).toEqual([]);
    expect(body.references.map((r) => r.status)).toEqual(['ready']);
  });

  test('EZD-2050 a reference listing that answers after the checkpoint adds no Plan frame', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(m.email);

    // Hold the listing until the test lets it go.
    const listing = `/api/projects/${ids.P1}/references`;
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let held: Route | null = null;
    await page.route(
      (u) => u.pathname === listing,
      async (route) => {
        held = route;
        await released;
        await route.continue();
      },
    );
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname === listing);

    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await addWall(page, { x: 0, y: 0 }, { x: 120, y: 0 });
    await waitIdle(page);
    await expect.poll(() => held !== null, { timeout: 15_000 }).toBe(true);

    const framesBefore = await frames(page);
    const out = await page.evaluate(() => (window as unknown as Win).__ezdraftEditor.checkpoint());
    expect(out.status).toBe('saved');
    if (out.status === 'saved') madePaths.push(`${tenant}/${ids.P1}/thumb/${out.versionId}.webp`);
    const framesAtCheckpoint = await frames(page);
    expect(framesAtCheckpoint).toBe(framesBefore + 1);

    // The listing lands after the checkpoint: no reference, so nothing on screen changes and no frame is drawn.
    release();
    expect((await answered).status()).toBe(200);
    await waitIdle(page);
    expect(await frames(page)).toBe(framesAtCheckpoint);
    await page.waitForLoadState('networkidle');
  });
});
