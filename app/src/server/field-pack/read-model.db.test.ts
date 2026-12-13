// EZD-1405 on the local stack (S17 Tab: Plan, Tab: 3D; Data shown "Selected finishes (no prices)"; S17 Permissions
// "Company costs never shown without See company costs, nor sell prices without See sell prices"; vault/build/
// assumptions/EZD-1405.md Settled "What the Plan tab draws", "Selected finishes"). The field pack carries the issue's
// version objects for the phone to draw, and the names of the catalog finishes they name: the caller's company's
// items only (RLS), names only, no cost or price.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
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

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'] as const;

async function catalogItem(tenantId: string, name: string): Promise<string> {
  const [item] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, subcategory, name, unit_cost, markup_pct, sell_price)
    values (${tenantId}::uuid, 'tile', 'floor', ${name}, 200, 35, 270)
    returning id`;
  return item!.id;
}

describe('EZD-1405 field pack drawing', () => {
  let pA = '';
  let crew: Session;
  const floor = randomUUID();
  const wallId = randomUUID();
  let mine = '';
  let theirs = '';

  beforeAll(async () => {
    const tA = await createTenant();
    const tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    const m = await createMember({ tenantId: tA, scope: 'listed', listed: [pA!] });
    await setPermissions(tA, m.membershipId, [...CREW] as never);
    crew = await signIn(m.email);
    mine = await catalogItem(tA, 'Porcelain 12x24, Ash');
    theirs = await catalogItem(tB, 'Other company tile');
    await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: pA!,
      rooms: ['Kitchen'],
      floor,
      objects: [
        {
          id: wallId,
          type: 'wall',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { start: { x: 0, y: 0 }, end: { x: 150, y: 0 } },
            status: 'new',
            level: floor,
            attributes: {
              thickness: 4.5,
              thicknessSide: 'right',
              height: 96,
              topCutToCeiling: false,
              bearing: false,
              layers: [{ material: 'stud', thickness: 4.5 }],
              finishItemId: { left: mine, right: theirs },
            },
          },
        },
      ],
    });
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('the pack holds the version objects the phone draws', async () => {
    const view = await readFieldPack(crew.serverDb as never, pA);
    const objects = view?.pack?.model?.objects ?? [];
    expect(objects.map((o) => o.type).sort()).toEqual(['floor', 'room', 'wall']);
    const wall = objects.find((o) => o.id === wallId);
    expect(wall).toMatchObject({ type: 'wall', schema_version: CURRENT_SCHEMA_VERSION });
    expect((wall!.data as { geometry: unknown }).geometry).toEqual({ start: { x: 0, y: 0 }, end: { x: 150, y: 0 } });
    // The Plan tab's drawing, built here: the floor with the wall drawn on it and the Kitchen.
    const plan = view?.pack?.model?.plan;
    expect(plan?.firstLevel).toBe(floor);
    expect(plan?.floors[0]?.items.some((m) => m.id === wallId && m.g === 'new')).toBe(true);
    expect(plan?.rooms.map((r) => r.level)).toEqual([floor]);
  });

  it("names the finishes from the caller's catalog only, and carries no cost or price", async () => {
    const view = await readFieldPack(crew.serverDb as never, pA);
    expect(view?.pack?.model?.finishNames).toEqual({ [mine.toLowerCase()]: 'Porcelain 12x24, Ash' });
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/unit_cost|sell_price|markup|"price"|"cost"/i);
    expect(json).not.toContain('Other company tile');
    expect(json).not.toContain('"270"');
  });
});
