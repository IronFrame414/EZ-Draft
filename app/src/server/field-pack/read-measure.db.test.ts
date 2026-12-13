// EZD-1406 on the local stack (S17 Tolerance notice "Tolerance = the one company tolerance in 15d"; Tab: Measure
// "snaps to walls, corners and cabinets"; vault/build/assumptions/EZD-1406.md Settled "Tolerance value" (1/2" while
// Not set), "Test numbers" (Defaults tolerance 1/8")). The pack a crew member (View projects only, no settings
// switch) reads carries their company's tolerance, never another company's, and the Measure tab's snap targets: the
// wall and the three base boxes of measure-test-model.ts, SB36 with its code.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { M_SB36, M_WALL, measureObjects } from '../../field-pack/measure-test-model';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { readFieldPack } from './read';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

describe('EZD-1406 field pack measure data', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let crew: Session;
  let floor = '';

  const setTolerance = async (tenant: string, value: number | null) => {
    const defaults = value === null ? {} : { measurement_tolerance: value };
    await harnessSql()`update public.tenant set defaults = ${harnessSql().json(defaults)} where id = ${tenant}::uuid`;
  };

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    const m = await createMember({ tenantId: tA, scope: 'listed', listed: [pA!] });
    await setPermissions(tA, m.membershipId, ['view_projects'] as never);
    crew = await signIn(m.email);
    floor = crypto.randomUUID();
    await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: pA!,
      rooms: ['Kitchen'],
      floor,
      objects: measureObjects(floor),
    });
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it("carries the company's tolerance: 1/8\" when set, never another company's", async () => {
    await setTolerance(tA, 0.125);
    await setTolerance(tB, 3);
    const view = await readFieldPack(crew.serverDb as never, pA);
    expect(view?.pack?.tolerance).toBe(0.125);
  });

  it('1/2" while the company has it Not set', async () => {
    await setTolerance(tA, null);
    const view = await readFieldPack(crew.serverDb as never, pA);
    expect(view?.pack?.tolerance).toBe(0.5);
  });

  it("carries the floor's snap targets: the wall and the base boxes, SB36 x 15 to 51, y 0 to 24", async () => {
    const view = await readFieldPack(crew.serverDb as never, pA);
    const targets = view?.pack?.model?.measure?.[floor.toLowerCase()] ?? [];
    expect(targets.map((t) => t.id)).toContain(M_WALL);
    const sb = targets.find((t) => t.id === M_SB36);
    expect(sb).toMatchObject({ name: 'sink_base', code: 'SB36' });
    expect(sb!.outline).toEqual([15, 0, 51, 0, 51, 24, 15, 24]);
  });
});
