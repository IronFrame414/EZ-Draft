// EZD-2119 on the local stack (AC-EZD-2119-2 "With acknowledged: true the job is queued and
// export.responsibility_acknowledged is in the event log with the member and time"; Q-0209 "Name and time are saved
// in the project history"). route.test.ts proves the route's half: with the tick the job is queued and the event is
// emitted with the member as actor. This file proves the other half: that event, as the route emits it for a Permit
// set export, is written by the event log sink under the member's session as one event_log row carrying the member
// and the time of the write. Expected values come from what is emitted: the member's id and name, the project, the
// output and job, and a time between the database clock read before and after the emit.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../../../test-harness/rls/fixtures';
import type { Database } from '../../../../../server/db/database.types';
import { createEmitter } from '../../../../../server/events/emit';
import { createEventLogSink } from '../../../../../server/events/event-log';

const NAME = 'Dana Ortiz';
const JOB = '44444444-4444-4444-8444-444444442119';

type LogRow = {
  actor_app_user_id: string | null;
  actor_name: string | null;
  object_type: string;
  object_id: string;
  details: Record<string, unknown>;
  at: Date;
};

const dbNow = async () => (await harnessSql()<{ now: Date }[]>`select clock_timestamp() as now`)[0]!.now;

describe('EZD-2119 the export tick in the event log (database)', () => {
  let tenant = '';
  let member: Session;
  let memberUser = '';
  let project = '';

  beforeAll(async () => {
    tenant = await createTenant();
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, ['view_projects', 'create_projects', 'export']);
    memberUser = a.appUserId;
    await harnessSql()`update public.app_user set name = ${NAME} where id = ${memberUser}::uuid`;
    member = await signIn(a.email);
    const r = await member.serverDb.rpc('create_project', {
      p_name: 'Exported set',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (r.error) throw new Error(r.error.message);
    project = (r.data as { project_id: string }[])[0]!.project_id;
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-2119-2 a ticked Permit set export is one event log row with the member and the time', async () => {
    const { emit } = createEmitter({
      sinks: [
        createEventLogSink({
          client: () => member.serverDb as unknown as SupabaseClient<Database>,
          requestIp: async () => null,
        }),
      ],
    });
    const before = await dbNow();
    // As the exports route emits it once the job is queued (route.ts; route.test.ts).
    await emit(
      'export.responsibility_acknowledged',
      { action: 'export', output: 'permit_set', jobId: JOB },
      { tenantId: tenant, projectId: project, actorId: memberUser },
    );
    const after = await dbNow();
    const logged = await harnessSql()<LogRow[]>`
      select actor_app_user_id, actor_name, object_type, object_id, details, at
      from public.event_log
      where object_id = ${project}::uuid and action = 'export.responsibility_acknowledged'`;
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      actor_app_user_id: memberUser,
      actor_name: NAME,
      object_type: 'project',
      object_id: project,
      details: { action: 'export', output: 'permit_set', jobId: JOB },
    });
    const at = logged[0]!.at.getTime();
    expect(at).toBeGreaterThanOrEqual(before.getTime());
    expect(at).toBeLessThanOrEqual(after.getTime());
  });
});
