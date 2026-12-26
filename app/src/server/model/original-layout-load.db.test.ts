// EZD-3038b (AC-EZD-3038b-2 "the state survives a reload"; decision row 2, Josh 2026-12-19). Local database, real
// sign-in (harness as phase-default.db.test.ts). The editor opens from loadModel, so a reload shows what the project
// row holds: expected values from the ticket text (not set until set; set; reopened; set again points at the new
// version).
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { reopenOriginalLayout, setOriginalLayout } from '../versions/original-layout';
import { loadModel } from './model';

// set_original_layout writes model_version, whose trigger can queue a takeoff_snapshot job (EZD-2095).
holdJobQueueSharedForFile();

const ctxOf = (m: { appUserId: string; membershipId: string }): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(['view_projects', 'edit_model']),
  listedProjectIds: new Set<string>(),
});

describe('EZD-3038b loadModel answers the Original layout state', () => {
  let project = '';
  let editor: Member;
  let session: Session;

  beforeAll(async () => {
    const tenant = await createTenant();
    [project] = await createProjects(tenant, 1);
    editor = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, editor.membershipId, ['view_projects', 'edit_model']);
    session = await signIn(editor.email);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('not set on a new project; set, reopened and set again each read back on the next load', async () => {
    const db = session.serverDb as unknown as SupabaseClient<Database>;
    const load = async () => (await loadModel(db, project, ctxOf(editor)))?.project.originalLayout;

    expect(await load()).toEqual({ versionId: null, reopened: false });

    const first = await setOriginalLayout(db, project);
    if (!first.ok) throw new Error(`set answered ${first.code}`);
    const v1 = first.state.versionId;
    expect(typeof v1).toBe('string');
    expect(await load()).toEqual({ versionId: v1, reopened: false });

    const reopened = await reopenOriginalLayout(db, project);
    expect(reopened.ok).toBe(true);
    expect(await load()).toEqual({ versionId: v1, reopened: true });

    const second = await setOriginalLayout(db, project);
    if (!second.ok) throw new Error(`set again answered ${second.code}`);
    expect(second.state.versionId).not.toBe(v1);
    expect(await load()).toEqual({ versionId: second.state.versionId, reopened: false });
  });
});
