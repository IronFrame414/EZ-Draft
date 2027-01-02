// EZD-641 (AC-EZD-641-1..3; Q-0764; Q-0779): checkProject compares the project's ticked scope boxes
// (project.scope_trades) with the work drawn, both ways, and a mismatch is a warning that can be accepted with a
// note and stays accepted on the next run. Expected results: the acceptance criteria, Q-0764 ("a mismatch is a Check
// warning that can be accepted with a note") and vault/build/assumptions/EZD-641.md Settled rows. Calls go through
// the gated serverDb of `signIn`, as the routes do. Another company's project reads as null (CLAUDE.md rule 4: the
// check adds no table or policy; it reads project under the existing RLS).
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createRuleRegistry, type ModelDocument, type ModelObject } from '@ezdraft/geometry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import type { Database } from '../db/database.types';
import { acceptCodeWarning, carryAcceptances, checkProject, latestCodeCheckRun, openWarningCount } from './check-run';

const LEVEL = '00000000-0000-4000-8000-00000000a641';
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
// No code rules: only the scope of work match runs.
const registry = () => createRuleRegistry([]);

const device = (kind: string, status: 'new' | 'existing'): ModelObject =>
  ({
    id: randomUUID(),
    type: 'device',
    data: { geometry: { point: { x: 10, y: 10 } }, status, level: LEVEL, attributes: { kind } },
  }) as ModelObject;
const soffit: ModelObject = {
  id: randomUUID(),
  type: 'soffit',
  data: {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: 24, y: 0 },
        { x: 24, y: 24 },
      ],
    },
    status: 'new',
    level: LEVEL,
    attributes: { dropHeight: 12 },
  },
};
const model = (...objects: ModelObject[]): ModelDocument => ({ objects });

describe('EZD-641 scope of work match in checkProject', () => {
  let tenantA = '';
  let project = '';
  let projectB = '';
  let member: Session; // tenant A: run_code_check and edit_model
  let memberB: Session; // tenant B

  const tick = async (trades: string[]) => {
    await harnessSql()`update public.project set scope_trades = ${trades}::text[] where id = ${project}::uuid`;
  };
  const run = async (m: ModelDocument) => {
    const out = await checkProject(db(member), { projectId: project, model: m, registry: registry() });
    if (out === null) throw new Error('project not visible');
    return out;
  };
  const rules = (results: readonly { ruleId: string; status: string; severity: string }[]) =>
    results.map((r) => [r.ruleId, r.status, r.severity]);

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    [project] = (await createProjects(tenantA, 1)) as [string];
    [projectB] = (await createProjects(tenantB, 1)) as [string];
    const a = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, a.membershipId, ['view_projects', 'run_code_check', 'edit_model']);
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, b.membershipId, ['view_projects', 'run_code_check', 'edit_model']);
    member = await signIn(a.email);
    memberB = await signIn(b.email);
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('nothing ticked and nothing drawn: no result', async () => {
    await tick([]);
    expect((await run(model())).results).toEqual([]);
  });

  it('AC-EZD-641-1: Electrical ticked and no electrical drawn gives a warning', async () => {
    await tick(['electrical']);
    const out = await run(model(device('receptacle_duplex', 'existing')));
    expect(rules(out.results)).toEqual([['SW-001', 'fail', 'warning']]);
    expect(out.results[0]).toMatchObject({ objectId: project, objectType: 'project' });
    expect(openWarningCount(out.results, [])).toBe(1);
  });

  it('AC-EZD-641-2: electrical drawn with Electrical unticked gives a warning', async () => {
    await tick([]);
    const out = await run(model(device('receptacle_duplex', 'new')));
    expect(rules(out.results)).toEqual([['SW-002', 'fail', 'warning']]);
  });

  // EZD-3090b: the Reflected ceiling plan box is gone (audit decision 2), so AC-EZD-641-3's ceiling rules (SW-007,
  // SW-008) are retired: ceiling work alone gives no result and a project that still stores 'rcp' is not warned.
  it('AC-EZD-3090b-1: ceiling work unticked, or a stored rcp with nothing drawn, gives no result', async () => {
    await tick([]);
    expect((await run(model(soffit))).results).toEqual([]);
    await tick(['rcp']);
    expect((await run(model())).results).toEqual([]);
  });

  it('ticked and drawn agree: no result', async () => {
    await tick(['electrical', 'rcp']);
    expect((await run(model(device('receptacle_duplex', 'new'), soffit))).results).toEqual([]);
  });

  it('Q-0764: a mismatch is accepted with a note, and stays accepted on the next run', async () => {
    await tick(['electrical']);
    const first = await run(model());
    const accepted = await acceptCodeWarning(db(member), {
      runId: first.runId,
      ruleId: 'SW-001',
      objectId: project,
      note: 'Electrical is by the owner under a separate permit.',
    });
    expect(accepted.ok).toBe(true);
    const stored = await latestCodeCheckRun(db(member), project);
    expect(openWarningCount(stored?.results ?? [], stored?.accepted ?? [])).toBe(0);

    const second = await run(model());
    expect(await carryAcceptances(db(member), second.runId)).toBe(1);
    const latest = await latestCodeCheckRun(db(member), project);
    expect(latest?.runId).toBe(second.runId);
    expect(latest?.accepted.map((a) => [a.ruleId, a.objectId, a.note])).toEqual([
      ['SW-001', project, 'Electrical is by the owner under a separate permit.'],
    ]);
    expect(openWarningCount(latest?.results ?? [], latest?.accepted ?? [])).toBe(0);
  });

  it("another company cannot check this company's project or read its runs", async () => {
    expect(await checkProject(db(memberB), { projectId: project, model: model(), registry: registry() })).toBeNull();
    expect(await latestCodeCheckRun(db(memberB), project)).toBeNull();
    // Its own project is checked against its own boxes (none ticked).
    const own = await checkProject(db(memberB), { projectId: projectB, model: model(), registry: registry() });
    expect(own?.results).toEqual([]);
  });
});
