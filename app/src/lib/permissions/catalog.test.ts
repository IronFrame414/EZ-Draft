// EZD-101 T1 (vault/plans/EZD-101.md section 4): the permission catalog. Expected keys and group sizes are
// the plan's KEYS literal and Data section (S15 Permission list; AC-EZD-101-2; Q-0234).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  isHiddenPermission,
  isPermissionKey,
  PERMISSION_GROUPS,
  PERMISSION_KEYS,
  PERMISSIONS,
  ROLE_PRESETS,
  VISIBLE_PERMISSION_KEYS,
  VISIBLE_PERMISSIONS,
  visibleKeys,
  type PermissionKey,
} from './catalog';

const KEYS = [
  'view_projects',
  'create_projects',
  'edit_model',
  'delete_projects',
  'upload_references',
  'add_markup',
  'run_code_check',
  'run_fast_renders',
  'run_standard_renders',
  'run_photoreal_renders',
  'approve_renders',
  'mark_client_ready',
  'see_company_costs',
  'see_sell_prices',
  'edit_catalog',
  'create_change_orders',
  'flag_to_supplier',
  'issue_permit_sets',
  'issue_revisions',
  'send_to_client',
  'export',
  'edit_field_tasks',
  'check_off_tasks',
  'photo_notes',
  'flag_conflict',
  'send_field_measurement',
  'approve_field_measurements',
  'settings_company',
  'settings_users',
  'settings_title_block',
  'settings_sheet_presets',
  'settings_defaults',
  'settings_catalog',
  'settings_render_models',
  'settings_code_edition',
  'settings_libraries',
  'settings_system_status',
];

describe('EZD-101 permission catalog', () => {
  it('T1 catalog: 37 keys in order, unique', () => {
    expect(KEYS).toHaveLength(37);
    expect(PERMISSIONS.map((p) => p.key)).toEqual(KEYS);
    expect([...PERMISSION_KEYS]).toEqual(KEYS);
    expect(new Set(PERMISSIONS.map((p) => p.key)).size).toBe(37);
  });

  it('T1 catalog: six groups in order with sizes 7, 5, 5, 4, 6, 10', () => {
    expect([...PERMISSION_GROUPS]).toEqual([
      'projects',
      'renders',
      'money',
      'issue_send',
      'field',
      'admin',
    ]);
    const sizes = PERMISSION_GROUPS.map((g) => PERMISSIONS.filter((p) => p.group === g).length);
    expect(sizes).toEqual([7, 5, 5, 4, 6, 10]);
    // Groups hold consecutive keys in KEYS order (Data: first 7, next 5, 5, 4, 6, last 10).
    expect(PERMISSIONS.map((p) => p.group)).toEqual(
      [7, 5, 5, 4, 6, 10].flatMap((n, i) => Array<string>(n).fill(PERMISSION_GROUPS[i])),
    );
    expect(PERMISSIONS.find((p) => p.key === 'export')?.group).toBe('issue_send');
  });

  it('T1 catalog: isPermissionKey', () => {
    expect(isPermissionKey('export')).toBe(true);
    expect(isPermissionKey('approve_translations')).toBe(false);
    expect(isPermissionKey('manage_users_and_settings')).toBe(false);
    expect(isPermissionKey(1)).toBe(false);
  });

  it('T1 catalog: role presets', () => {
    expect([...ROLE_PRESETS]).toEqual(['owner', 'designer', 'foreman', 'crew']);
  });
});

// AC-EZD-2145-1: the shown list no longer has "Create change orders"; the key and stored grants are untouched.
// AC-EZD-2145-2: bringing it back is one flag in the catalog, named in docs/architecture.md, and no other
// permission changes.
// AC-EZD-2145-4 (the gate passes): the gate's test step runs this file and lib/users/inspector.test.ts, and its
// e2e stage runs settings-users-inspector.spec.ts and settings-roles.spec.ts.
// EZD-2145 (Q-0931): "Create change orders" is hidden by one flag on its catalog row. The key
// stays in the catalog (37 keys, so checks and stored grants are untouched); the shown list is the other 36 in
// the same order, with the money group at 4.
describe('EZD-2145 hidden permission', () => {
  it('AC-EZD-2145-2 only create_change_orders carries the hidden flag', () => {
    const hidden = (PERMISSIONS as readonly { key: string; hidden?: true }[])
      .filter((p) => p.hidden === true)
      .map((p) => p.key);
    expect(hidden).toEqual(['create_change_orders']);
    expect(isHiddenPermission('create_change_orders')).toBe(true);
    expect(KEYS.filter((k) => isHiddenPermission(k as PermissionKey))).toEqual([
      'create_change_orders',
    ]);
  });

  it('the key stays a permission key', () => {
    expect(PERMISSION_KEYS).toContain('create_change_orders');
    expect(PERMISSION_KEYS).toHaveLength(37);
    expect(isPermissionKey('create_change_orders')).toBe(true);
  });

  it('the shown list is every other permission, in catalog order', () => {
    const rest = KEYS.filter((k) => k !== 'create_change_orders');
    expect(rest).toHaveLength(36);
    expect([...VISIBLE_PERMISSION_KEYS]).toEqual(rest);
    expect(VISIBLE_PERMISSIONS.map((p) => p.key)).toEqual(rest);
    expect(
      PERMISSION_GROUPS.map((g) => VISIBLE_PERMISSIONS.filter((p) => p.group === g).length),
    ).toEqual([7, 5, 4, 4, 6, 10]);
    for (const p of VISIBLE_PERMISSIONS) {
      expect(p.group).toBe(PERMISSIONS.find((q) => q.key === p.key)?.group);
    }
  });

  it('AC-EZD-2145-2 docs/architecture.md names the flag where the permission keys are described', () => {
    const doc = readFileSync(
      fileURLToPath(new URL('../../../../docs/architecture.md', import.meta.url)),
      'utf8',
    );
    const keys = doc.split('\n').findIndex((l) => l.startsWith('- **Keys.**'));
    expect(keys).toBeGreaterThan(-1);
    const line = doc.split('\n')[keys + 1];
    expect(line.startsWith('- **Hidden keys (EZD-2145, Q-0931).**')).toBe(true);
    expect(line).toContain('`hidden: true`');
    expect(line).toContain('`create_change_orders`');
    expect(line).toContain('`app/src/lib/permissions/catalog.ts`');
  });

  it('visibleKeys drops the hidden key and keeps catalog order', () => {
    expect(visibleKeys(['export', 'create_change_orders', 'view_projects'])).toEqual([
      'view_projects',
      'export',
    ]);
  });
});
