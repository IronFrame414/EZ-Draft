// EZD-816 (AC-EZD-816-1 "A roughly drawn rectangle stroke becomes four straight lines at right angles"; AC-EZD-816-2
// "with the toggle on, the raw stroke is kept."; S10 Tool: Freehand pen; vault/build/assumptions/EZD-816.md Settled
// rows: EZD-223's recognizer, a "Keep raw" switch on the tool bar). Local stack, real sign-in. A member with Edit model
// makes a blank detail, draws a rough rectangle with the Pen by mouse, and the shape is read back as saved (`detail`
// model object, service role).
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
import type { Page } from '@playwright/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

const EDITOR = ['view_projects', 'edit_model'];
type Pt = { x: number; y: number };
type Shape = { id: string; kind: string; role: string } & Record<string, unknown>;

async function savedShapes(projectId: string): Promise<Shape[] | null> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  const rows = data as { data: { shapes: Shape[] } }[];
  return rows[0]?.data.shapes ?? null;
}

const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Detail tools' }).getByRole('button', { name, exact: true });

// A fixed hand wobble in screen px (EZD-223's worked example: wobble well inside the shares).
const WOBBLE = [0.6, -0.4, 0.9, -0.8, 0.2, -0.5, 1, -0.3, 0.1, -0.9, 0.7, -0.6, 0.4, -1, 0.8, -0.2];

// A rough 300 x 200 px rectangle from (x, y): starts part way along the top, goes round and overshoots its start.
function roughRectangle(x: number, y: number): Pt[] {
  const path: Pt[] = [
    { x: x + 120, y },
    { x: x + 300, y },
    { x: x + 300, y: y + 200 },
    { x, y: y + 200 },
    { x, y },
    { x: x + 135, y: y + 2 },
  ];
  const out: Pt[] = [];
  let k = 0;
  for (let s = 1; s < path.length; s++) {
    const a = path[s - 1]!;
    const b = path[s]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(len / 10));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const w = WOBBLE[k++ % WOBBLE.length]! * 3;
      out.push({
        x: a.x + (b.x - a.x) * t - ((b.y - a.y) / len) * w,
        y: a.y + (b.y - a.y) * t + ((b.x - a.x) / len) * w,
      });
    }
  }
  out.push(path[path.length - 1]!);
  return out;
}

async function drawStroke(page: Page, points: readonly Pt[]): Promise<void> {
  const box = (await page.getByTestId('detail-drawing').boundingBox())!;
  const [first, ...rest] = points;
  await page.mouse.move(box.x + first!.x, box.y + first!.y);
  await page.mouse.down();
  for (const p of rest) await page.mouse.move(box.x + p.x, box.y + p.y);
  await page.mouse.up();
}

const degBetween = (u: Pt, v: Pt) =>
  (Math.acos((u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y))) * 180) /
  Math.PI;

test.describe('EZD-816 Freehand pen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function setUp(page: Page, signInAs: (email: string) => Promise<unknown>) {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}/details/new`);
    await page.getByTestId('detail-empty').getByRole('button', { name: '+ New detail' }).click();
    await page.getByTestId('new-detail-title').fill('Pen sketch');
    await page
      .getByRole('dialog', { name: 'New detail' })
      .getByRole('button', { name: 'Create' })
      .click();
    await expect(page.getByTestId('detail-drawing')).toHaveAttribute('data-ready', '');
    return ids.P1;
  }

  test('AC-EZD-816-1 a rough rectangle stroke becomes four straight lines at right angles', async ({
    page,
    signInAs,
  }) => {
    const project = await setUp(page, signInAs);
    await tool(page, 'Pen').click();
    await expect(page.getByTestId('detail-drawing')).toHaveAttribute('data-tool', 'pen');
    await drawStroke(page, roughRectangle(80, 80));

    await expect
      .poll(async () => (await savedShapes(project))?.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const [shape] = (await savedShapes(project))!;
    expect(shape).toMatchObject({ kind: 'polyline', closed: true, role: 'cut' });
    const pts = shape!.points as Pt[];
    expect(pts).toHaveLength(4);
    // Right angles, to the 1/16" grain: at 1 1/2" = 1'-0" and 100% (12 px an inch) the short side is about 16"; the
    // grain moves each coordinate at most 1/32", turning a corner's two sides at most 2 × atan(2 × √2/32 / 16).
    const grainTurn = 2 * ((Math.atan((2 * Math.SQRT2) / 32 / 16) * 180) / Math.PI);
    for (let i = 0; i < 4; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % 4]!;
      const c = pts[(i + 2) % 4]!;
      const angle = degBetween({ x: a.x - b.x, y: a.y - b.y }, { x: c.x - b.x, y: c.y - b.y });
      expect(Math.abs(angle - 90)).toBeLessThanOrEqual(grainTurn);
    }
  });

  test('AC-EZD-816-2 with the Keep raw toggle on, the raw stroke is kept', async ({
    page,
    signInAs,
  }) => {
    const project = await setUp(page, signInAs);
    await tool(page, 'Pen').click();
    const keepRaw = page.getByRole('switch', { name: 'Keep raw' });
    await expect(keepRaw).toHaveAttribute('aria-checked', 'false');
    await keepRaw.click();
    await expect(keepRaw).toHaveAttribute('aria-checked', 'true');
    const stroke = roughRectangle(80, 80);
    await drawStroke(page, stroke);

    await expect
      .poll(async () => (await savedShapes(project))?.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    const [shape] = (await savedShapes(project))!;
    expect(shape).toMatchObject({ kind: 'stroke', role: 'cut' });
    // The stroke as drawn, not cleaned: far more than a rectangle's four corners (the browser may merge a few moves).
    expect((shape!.points as Pt[]).length).toBeGreaterThan(stroke.length / 2);
  });
});
