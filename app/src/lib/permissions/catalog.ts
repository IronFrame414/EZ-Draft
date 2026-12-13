// EZD-101 Step 9 (vault/plans/EZD-101.md): the 37 permission keys in the order of the SQL literal KEYS
// (private.permission_keys()), with their groups (S15 Permission list; Q-0210; Q-0225; Q-0234). Imported by
// browser and server.
export const PERMISSION_GROUPS = [
  'projects',
  'renders',
  'money',
  'issue_send',
  'field',
  'admin',
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

// EZD-2145 (Q-0931): `hidden: true` keeps a key out of every permission list (Users + permissions, the role
// editor, the counts) while the key, its checks and its stored grants stay as they are. "Create change orders"
// gates nothing until EZ Binder is connected (Q-0190); deleting its `hidden: true` brings the switch back.
export type PermissionEntry = { key: string; group: PermissionGroup; hidden?: true };

export const PERMISSIONS = [
  { key: 'view_projects', group: 'projects' },
  { key: 'create_projects', group: 'projects' },
  { key: 'edit_model', group: 'projects' },
  { key: 'delete_projects', group: 'projects' },
  { key: 'upload_references', group: 'projects' },
  { key: 'add_markup', group: 'projects' },
  { key: 'run_code_check', group: 'projects' },
  { key: 'run_fast_renders', group: 'renders' },
  { key: 'run_standard_renders', group: 'renders' },
  { key: 'run_photoreal_renders', group: 'renders' },
  { key: 'approve_renders', group: 'renders' },
  { key: 'mark_client_ready', group: 'renders' },
  { key: 'see_company_costs', group: 'money' },
  { key: 'see_sell_prices', group: 'money' },
  { key: 'edit_catalog', group: 'money' },
  { key: 'create_change_orders', group: 'money', hidden: true },
  { key: 'flag_to_supplier', group: 'money' },
  { key: 'issue_permit_sets', group: 'issue_send' },
  { key: 'issue_revisions', group: 'issue_send' },
  { key: 'send_to_client', group: 'issue_send' },
  { key: 'export', group: 'issue_send' },
  { key: 'edit_field_tasks', group: 'field' },
  { key: 'check_off_tasks', group: 'field' },
  { key: 'photo_notes', group: 'field' },
  { key: 'flag_conflict', group: 'field' },
  { key: 'send_field_measurement', group: 'field' },
  { key: 'approve_field_measurements', group: 'field' },
  { key: 'settings_company', group: 'admin' },
  { key: 'settings_users', group: 'admin' },
  { key: 'settings_title_block', group: 'admin' },
  { key: 'settings_sheet_presets', group: 'admin' },
  { key: 'settings_defaults', group: 'admin' },
  { key: 'settings_catalog', group: 'admin' },
  { key: 'settings_render_models', group: 'admin' },
  { key: 'settings_code_edition', group: 'admin' },
  { key: 'settings_libraries', group: 'admin' },
  { key: 'settings_system_status', group: 'admin' },
] as const satisfies readonly PermissionEntry[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map((p) => p.key);

const shown = (p: PermissionEntry): boolean => p.hidden !== true;

// The permissions a person can see and switch (EZD-2145): the catalog without the hidden ones, in catalog order.
export const VISIBLE_PERMISSIONS: readonly { key: PermissionKey; group: PermissionGroup }[] =
  PERMISSIONS.filter(shown);

export const VISIBLE_PERMISSION_KEYS: readonly PermissionKey[] = VISIBLE_PERMISSIONS.map(
  (p) => p.key,
);

const VISIBLE_KEY_SET: ReadonlySet<PermissionKey> = new Set(VISIBLE_PERMISSION_KEYS);

export function isHiddenPermission(key: PermissionKey): boolean {
  return !VISIBLE_KEY_SET.has(key);
}

// The shown keys of a granted set, in catalog order: what the counts and the "(modified)" comparison read.
export function visibleKeys(keys: Iterable<PermissionKey>): PermissionKey[] {
  const on = new Set(keys);
  return VISIBLE_PERMISSION_KEYS.filter((k) => on.has(k));
}

const KEY_SET: ReadonlySet<unknown> = new Set(PERMISSION_KEYS);

export function isPermissionKey(value: unknown): value is PermissionKey {
  return KEY_SET.has(value);
}

export const ROLE_PRESETS = ['owner', 'designer', 'foreman', 'crew'] as const;

export type RolePreset = (typeof ROLE_PRESETS)[number];
