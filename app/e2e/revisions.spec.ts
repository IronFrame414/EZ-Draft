// EZD-718 (AC-EZD-718-1; 12 Acceptance tests "Revisions | Edit after Rev 0, send to client → Rev 1 with clouds on
// exactly the changed objects"; 09h Revision rules; S13 Controls "Revision log row"; board S13Sheets "Δ1", "Clouds
// {n}", "Rev 1 | A3.0 ... | Draft"; vault/build/assumptions/EZD-718.md Settled rows). Desktop 1600 x 1000, untagged.
// Its own company: three existing walls are saved and Rev 0 issued through the database functions, then two of the
// walls are edited. In the browser the Sheets screen clouds exactly those two on A3.0 with Δ1, marks the sheet row Δ1
// and shows the draft row for Rev 1. The set is then sent to the client (send_to_client): Rev 1 holds exactly the two
// walls and the log lists it as Sent.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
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
import { signIn, type Session } from '../test-harness/rls/fixtures';

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

type Saved = { project: string; walls: string[] };

async function editedAfterRev0(s: Session, tenant: string): Promise<Saved> {
  const made = await s.serverDb.rpc('create_project', {
    p_name: 'Revisions e2e',
    p_address: '336 Golfview Rd',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (made.error) throw new Error(made.error.message);
  const project = (made.data as { project_id: string }[])[0]!.project_id;
  const sql = harnessSql();
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email)
    values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
  await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${project}::uuid`;
  const [floor] = await sql<{ object_id: string }[]>`
    select object_id::text from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
  const lock = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-718e' });
  if (lock.error) throw new Error(lock.error.message);
  const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
  const walls = [randomUUID(), randomUUID(), randomUUID()];
  const save = async (changes: { id: string; base: number; y: number; length: number }[]) => {
    const r = await s.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: changes.map((c) => {
        const w = createWallData({ start: { x: 0, y: c.y }, end: { x: c.length, y: c.y }, level: floor!.object_id });
        if (!w.ok) throw new Error(w.reason);
        return {
          id: c.id,
          base_seq: c.base,
          deleted: false,
          type: 'wall',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: w.data,
        };
      }),
    });
    if (r.error) throw new Error(r.error.message);
  };
  await save(walls.map((w, i) => ({ id: w, base: 0, y: i * 96, length: 144 })));
  const issued = await s.serverDb.rpc('issue_permit_set', {
    p_project: project,
    p_description: null as never,
    p_electrical: null as never,
    p_ip: null as never,
  });
  if (issued.error) throw new Error(issued.error.message);
  // After Rev 0: the first two walls are lengthened; the third is left as issued.
  await save([
    { id: walls[0]!, base: 1, y: 0, length: 168 },
    { id: walls[1]!, base: 1, y: 96, length: 180 },
  ]);
  return { project, walls };
}

test.describe('EZD-718 Revision clouds and log', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-718 AC-1 edit after Rev 0, send to client: Rev 1 clouds exactly the changed objects', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'send_to_client',
      'issue_permit_sets',
      'issue_revisions',
    ]);
    const session = await signIn(member.email);
    const { project, walls } = await editedAfterRev0(session, tenant);

    await signInAs(member.email);
    await page.goto(`/projects/${project}`);
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await tab(page, 'Sheets').click();
    await id(page, 'sheet-row-A3.0').click();
    await expect(id(page, 'sheet-drawing')).toBeVisible();
    const clouds = page.locator('[data-testid="sheet-revision-cloud"][data-source="auto"]');
    await expect(clouds).toHaveCount(2);
    const clouded = await clouds.evaluateAll((els) => els.map((e) => e.getAttribute('data-object-id')).sort());
    expect(clouded).toEqual([walls[0], walls[1]].map((w) => w!.toLowerCase()).sort());
    await expect(clouds.first()).toHaveAttribute('data-rev', '1');
    await expect(id(page, 'sheet-clouds-tool')).toHaveText('Clouds 2');
    await expect(id(page, 'sheet-row-A3.0')).toContainText('Δ1');
    await expect(id(page, 'revision-draft')).toContainText('Rev 1');
    await expect(id(page, 'revision-draft-sheets')).toContainText('A3.0');
    await expect(id(page, 'revision-draft')).toContainText('Draft');

    const sent = await session.serverDb.rpc('send_to_client', {
      p_project: project,
      p_token_hash: 'b'.repeat(64),
      p_note: null as never,
      p_expiry_days: 30,
    });
    if (sent.error) throw new Error(sent.error.message);
    const [rev1] = await harnessSql()<{ delta: string[]; sent_to: string }[]>`
      select delta_object_ids::text[] as delta, sent_to from public.permit_revision
      where project_id = ${project}::uuid and rev_no = 1`;
    expect(rev1!.sent_to).toBe('client');
    expect([...rev1!.delta].sort()).toEqual([walls[0], walls[1]].map((w) => w!.toLowerCase()).sort());

    await page.reload();
    await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
    await tab(page, 'Sheets').click();
    await expect(id(page, 'revision-1')).toContainText('Rev 1');
    await expect(id(page, 'revision-1')).toContainText('A3.0');
    await expect(id(page, 'revision-1')).toContainText('Sent');
    await expect(id(page, 'revision-draft')).toContainText('Rev 2');
    await id(page, 'sheet-row-A3.0').click();
    await expect(page.locator('[data-testid="sheet-revision-cloud"][data-source="auto"]')).toHaveCount(0);
  });
});
