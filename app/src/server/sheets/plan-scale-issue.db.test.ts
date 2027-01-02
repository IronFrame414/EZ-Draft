// EZD-2246 (AC-EZD-2246-2; S15c Minimum scale check "The issue checklist warns when a viewport is below it", Broward
// 3/16" = 1'-0"; spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit spec Q1): the issue
// checklist read from the saved model under the member's session warns on a default plan that its sheet prints below
// the profile's minimum. Expected values (plan-scale-shown.test.ts works them out from the sheet frame): a 32' x 24'
// plan fits a letter sheet's 5.62" drawing area only at 1/8" = 1'-0" (6" wide at 3/16"), and a 24x36 sheet's 18.7" area
// at 1/4" (8" wide). No new table: the checklist reads model_object, project and submittal_profile under their RLS.
import { CURRENT_SCHEMA_VERSION, createWallData, type SheetSize } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { defaultSheetSetData } from '../../lib/sheets/sheet-set';
import { loadIssueChecklist } from './issue-checklist';

type Person = { appUserId: string; membershipId: string; email: string };
const ctxOf = (m: Person): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(['view_projects', 'edit_model']),
  listedProjectIds: new Set<string>(),
});

describe('EZD-2246 the issue checklist checks the scale a plan is printed at', () => {
  let member: Person;
  let s: Session;
  let tenant: string;
  let profileId: string;

  // A project with a 32' x 24' house of new walls and its permit set on `size`, under the Broward profile.
  const projectOn = async (size: SheetSize) => {
    const made = await s.serverDb.rpc('create_project', {
      p_name: `Plan scale ${size}`,
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(made.error).toBeNull();
    const project = (made.data as { project_id: string }[])[0]!.project_id;
    const lock = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-2246' });
    expect(lock.error).toBeNull();
    const floor = await s.serverDb
      .from('model_object')
      .select('object_id')
      .eq('project_id', project)
      .eq('type', 'floor')
      .limit(1)
      .single();
    expect(floor.error).toBeNull();
    const level = (floor.data as { object_id: string }).object_id;
    const corners = [
      { x: 0, y: 0 },
      { x: 384, y: 0 },
      { x: 384, y: 288 },
      { x: 0, y: 288 },
    ];
    const change = (type: string, data: unknown) => ({
      id: randomUUID(),
      base_seq: 0,
      deleted: false,
      type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data,
    });
    const walls = corners.map((start, i) => {
      const w = createWallData({ start, end: corners[(i + 1) % 4]!, level });
      if (!w.ok) throw new Error(w.reason);
      return change('wall', { ...w.data, status: 'new' });
    });
    const saved = await s.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
      p_changes: [...walls, change('sheet_set', { ...defaultSheetSetData('permit'), size })],
    });
    expect(saved.error).toBeNull();
    const linked = await adminDb().from('project').update({ submittal_profile_id: profileId }).eq('id', project);
    expect(linked.error).toBeNull();
    return project;
  };

  const read = (project: string) =>
    loadIssueChecklist(s.serverDb as unknown as SupabaseClient<Database>, project, ctxOf(member), {
      appUserId: member.appUserId,
      email: member.email,
    });

  beforeAll(async () => {
    tenant = await createTenant();
    member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'create_projects', 'edit_model']);
    s = await signIn(member.email);
    const p = await adminDb()
      .from('submittal_profile')
      .insert({
        tenant_id: tenant,
        is_default: false,
        department: 'Broward County',
        file_split: 'per_discipline',
        naming_template: '{address} {discipline}',
        min_scale_in_per_ft: 0.1875,
      })
      .select('id')
      .single();
    if (p.error) throw p.error;
    profileId = (p.data as { id: string }).id;
  }, 180000);

  afterAll(async () => {
    try {
      await adminDb().from('project').update({ submittal_profile_id: null }).eq('tenant_id', tenant);
      await adminDb().from('submittal_profile').delete().eq('id', profileId);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2246-2: on letter the default A-2 plan, fitted to 1/8", shows the Plan scale warning', async () => {
    const out = await read(await projectOn('8.5x11'));
    expect(out).not.toBeNull();
    const row = out!.checklist.rows.find((r) => r.id === 'plan_scale');
    expect(row?.status).toBe('warning');
    const detail = row!.detail as { profile: string; minimum: number; sheets: string[]; scales: string[] };
    expect(detail.profile).toBe('Broward County');
    expect(detail.minimum).toBe(0.1875);
    expect(detail.sheets).toContain('A-2');
    expect(detail.scales[detail.sheets.indexOf('A-2')]).toBe('1/8');
    expect(out!.facts.scale?.fitted).toContainEqual(expect.objectContaining({ sheet: 'A-2', scale: '1/8' }));
    // A warning, not a gate (S15c "warns").
    expect(out!.checklist.gates).not.toContain('plan_scale');
  }, 120000);

  it('AC-EZD-2246-2: the same plan on 24x36 shows no Plan scale warning', async () => {
    const out = await read(await projectOn('24x36'));
    expect(out).not.toBeNull();
    expect(out!.facts.scale?.below).toEqual([]);
    expect(out!.checklist.rows.some((r) => r.id === 'plan_scale')).toBe(false);
  }, 120000);
});
