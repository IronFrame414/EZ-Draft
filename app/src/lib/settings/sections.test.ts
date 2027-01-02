// EZD-103a U1, U2 (vault/plans/EZD-103a.md sections 3, 4; AC-EZD-103-1, AC-EZD-103-2).
// Expected values: plan Decided "Sections" (Q-0210, Q-0225, Q-0228, Q-0234; B15x), Decided "Initials"
// (B15 "JB"), the preset arrays of supabase/migrations/20261024100001_create_permission_catalog.sql
// (AC-EZD-101-3; Q-0223).
import { describe, expect, it } from 'vitest';
import { PERMISSION_KEYS, type PermissionKey } from '../permissions/catalog';
import { en } from '../../server/messages/catalogs/en';
import { initialsFor } from '../users/initials';
import {
  SETTINGS_SECTIONS,
  allowedSections,
  mayOpenSettings,
  sectionBySlug,
  sectionForPath,
  settingsHref,
} from './sections';

const E = en as unknown as Record<string, unknown>;

const FOREMAN: PermissionKey[] = [
  'view_projects',
  'create_projects',
  'add_markup',
  'run_fast_renders',
  'export',
  'edit_field_tasks',
  'check_off_tasks',
  'photo_notes',
  'flag_conflict',
  'send_field_measurement',
  'settings_libraries',
];
const DESIGNER: PermissionKey[] = [
  'view_projects',
  'create_projects',
  'edit_model',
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
  'send_to_client',
  'export',
  'edit_field_tasks',
  'check_off_tasks',
  'photo_notes',
  'flag_conflict',
  'send_field_measurement',
  'approve_field_measurements',
  'settings_catalog',
  'settings_libraries',
];
const CREW: PermissionKey[] = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

const ALL = [
  'company',
  'users',
  'title_block',
  'sheet_presets',
  'defaults',
  'catalog',
  'render_models',
  // EZD-2240: Settings > Render worker, after Render models.
  'render_worker',
  'code_edition',
  'libraries',
  'system_status',
];

const DOT = '·';
// [id, slug, permission, en label, en location, icon, badge], Decided "Sections".
const ROWS = [
  ['company', 'company', 'settings_company', 'Company', `Settings ${DOT} Company`, 'domain', null],
  [
    'users',
    'users',
    'settings_users',
    'Users + permissions',
    `Settings ${DOT} Users`,
    'group',
    'users',
  ],
  [
    'title_block',
    'title-block',
    'settings_title_block',
    'Title block',
    `Settings ${DOT} Title block`,
    'view_quilt',
    null,
  ],
  [
    'sheet_presets',
    'sheet-presets',
    'settings_sheet_presets',
    'Sheet presets',
    `Settings ${DOT} Sheet presets`,
    'description',
    null,
  ],
  [
    'defaults',
    'defaults',
    'settings_defaults',
    'Defaults',
    `Settings ${DOT} Defaults`,
    'tune',
    'units',
  ],
  [
    'catalog',
    'catalog',
    'settings_catalog',
    'Catalog',
    `Settings ${DOT} Catalog`,
    'inventory_2',
    // EZD-1609 (S15e Entry points "Settings nav Catalog (badge = item count)").
    'items',
  ],
  [
    'render_models',
    'render-models',
    'settings_render_models',
    'Render models',
    `Settings ${DOT} Render models`,
    'auto_awesome',
    null,
  ],
  // EZD-2240 (AC-EZD-2240-1): the worker card's section, under the same switch as the card had on Render models.
  [
    'render_worker',
    'render-worker',
    'settings_render_models',
    'Render worker',
    `Settings ${DOT} Render worker`,
    'key',
    null,
  ],
  [
    'code_edition',
    'code-edition',
    'settings_code_edition',
    'Code edition',
    `Settings ${DOT} Code edition`,
    'gavel',
    null,
  ],
  [
    'libraries',
    'libraries',
    'settings_libraries',
    'Libraries',
    `Settings ${DOT} Libraries`,
    'library_books',
    null,
  ],
  [
    'system_status',
    'system-status',
    'settings_system_status',
    'System status',
    `Settings ${DOT} System status`,
    'monitor_heart',
    null,
  ],
];

const allowedIds = (keys: readonly PermissionKey[]) => {
  const on = new Set<PermissionKey>(keys);
  return allowedSections((p) => on.has(p)).map((s) => s.id);
};

describe('EZD-103a settings sections', () => {
  it('U1 sections: the 11 rows of Decided "Sections" in order, no Translations or Billing', () => {
    // EZD-1711: Billing (billed companies only) is checked in its own test below.
    const unbilled = SETTINGS_SECTIONS.filter((s) => s.billedOnly !== true);
    const mapped = unbilled.map((s) => [
      s.id,
      s.slug,
      s.permission,
      E[s.label],
      E[s.location],
      s.icon,
      s.badge,
    ]);
    expect(mapped).toEqual(ROWS);
    for (const s of unbilled) {
      for (const v of [s.id, s.slug, String(E[s.label])]) {
        expect(v.toLowerCase(), v).not.toContain('translat');
        expect(v.toLowerCase(), v).not.toContain('billing');
      }
    }
  });

  it('U2 helpers: href, slug and path lookup, nav filtering, initials', () => {
    const users = SETTINGS_SECTIONS.find((s) => s.id === 'users');
    expect(users).toBeDefined();
    expect(settingsHref(users!)).toBe('/settings/users');

    expect(sectionBySlug('title-block')?.id).toBe('title_block');
    expect(sectionBySlug('translations')).toBeNull();
    // EZD-1711: Billing is a section now, shown only for billed companies.
    expect(sectionBySlug('billing')?.id).toBe('billing');

    expect(sectionForPath('/settings/users')?.id).toBe('users');
    expect(sectionForPath('/settings/users/x')?.id).toBe('users');
    expect(sectionForPath('/settings')).toBeNull();
    expect(sectionForPath('/settingsx/users')).toBeNull();
    expect(sectionForPath(null)).toBeNull();

    expect(allowedIds(FOREMAN)).toEqual(['libraries']);
    expect(allowedIds(DESIGNER)).toEqual(['catalog', 'libraries']);
    expect(allowedIds(CREW)).toEqual([]);
    // EZD-1408 (S15h Permissions): Edit field tasks alone opens Libraries.
    expect(allowedIds(['edit_field_tasks'])).toEqual(['libraries']);
    expect(allowedIds(PERMISSION_KEYS)).toEqual(ALL);

    expect(initialsFor('Josh Bishop', 'josh@example.com')).toBe('JB');
    expect(initialsFor(' ana  maria lopez ', 'a@x.test')).toBe('AL');
    expect(initialsFor('cher', 'c@x.test')).toBe('C');
    expect(initialsFor(null, 'josh@example.com')).toBe('J');
    expect(initialsFor('', 'z@x.test')).toBe('Z');
    expect(initialsFor('élan vital', 'e@x.test')).toBe('ÉV');
  });
});

// EZD-289 S1 (vault/plans/EZD-289.md sections 1, 3, 4; AC-EZD-289-1, -2). Expected values: plan Decided
// "Who sees the link" (a user for whom at least one Settings section's switch is on, over can(ctx, p));
// Q-0210 (one permission switch per Settings page); Q-0234 (no Translations page, so ten sections, the
// SETTINGS_SECTIONS rows above). Switch keys: PERMISSION_KEYS (app/src/lib/permissions/catalog.ts).
describe('EZD-289 mayOpenSettings', () => {
  it('S1 the link shows only when at least one Settings section switch is on', () => {
    // (a) no switch on
    expect(mayOpenSettings(() => false)).toBe(false);

    // (b) every key that is not a Settings switch on. EZD-1408 (S15h Permissions): Edit field tasks also opens
    // Libraries (its Field task templates tab), so it counts as a Settings switch here.
    const notSettings = PERMISSION_KEYS.filter(
      (k) => !k.startsWith('settings_') && k !== 'edit_field_tasks',
    );
    expect(notSettings.length).toBeGreaterThan(0);
    const onB = new Set<PermissionKey>(notSettings);
    expect(mayOpenSettings((p) => onB.has(p))).toBe(false);

    // (c) each Settings section's switch alone
    // EZD-1711: ten sections plus Billing, which shows only for a billed company; EZD-2240 adds Render worker.
    expect(SETTINGS_SECTIONS).toHaveLength(12);
    for (const s of SETTINGS_SECTIONS) {
      const onC = new Set<PermissionKey>([s.permission]);
      const got = mayOpenSettings((p) => onC.has(p));
      expect(got, s.id).toBe(true);
    }

    // (d) all keys on
    expect(mayOpenSettings(() => true)).toBe(true);
  });
});

// EZD-1711 (AC-EZD-1711-2; Q-0220; vault/build/assumptions/EZD-1711.md Settled "Who manages billing", wording row
// "Settings nav 'Billing'"): Billing sits right after Company under the Company settings switch and is allowed
// only for a billed company, so Worth Properties (billing exempt) never has the entry.
describe('EZD-1711 Billing section', () => {
  it('B1 the Billing row: after Company, Company settings switch, only when billed', () => {
    const ids = SETTINGS_SECTIONS.map((s) => s.id);
    expect(ids.indexOf('billing')).toBe(ids.indexOf('company') + 1);
    const billing = SETTINGS_SECTIONS.find((s) => s.id === 'billing');
    expect(billing).toBeDefined();
    expect(billing!.permission).toBe('settings_company');
    expect(E[billing!.label]).toBe('Billing');
    expect(E[billing!.location]).toBe(`Settings ${DOT} Billing`);
    expect(settingsHref(billing!)).toBe('/settings/billing');
    expect(sectionForPath('/settings/billing')?.id).toBe('billing');

    const all = (p: PermissionKey) => PERMISSION_KEYS.includes(p);
    expect(allowedSections(all).map((s) => s.id)).not.toContain('billing');
    expect(allowedSections(all, false).map((s) => s.id)).not.toContain('billing');
    expect(allowedSections(all, true).map((s) => s.id)).toEqual([
      'company',
      'billing',
      ...ALL.slice(1),
    ]);
    const companyOnly = (p: PermissionKey) => p === 'settings_company';
    expect(allowedSections(companyOnly, true).map((s) => s.id)).toEqual(['company', 'billing']);
    const noCompany = (p: PermissionKey) => p !== 'settings_company';
    expect(allowedSections(noCompany, true).map((s) => s.id)).not.toContain('billing');
  });
});

describe('EZD-2240 Render worker section', () => {
  const all = (p: PermissionKey) => PERMISSION_KEYS.includes(p);
  const renderOnly = (p: PermissionKey) => p === 'settings_render_models';

  it('AC-EZD-2240-1 with AI client renders off, Render worker stays and only Render models goes', () => {
    expect(allowedSections(renderOnly, false, false).map((s) => s.id)).toEqual(['render_worker']);
    expect(allowedSections(all, false, false).map((s) => s.id)).toEqual(
      ALL.filter((id) => id !== 'render_models'),
    );
    expect(sectionForPath('/settings/render-worker')?.id).toBe('render_worker');
  });

  it('AC-EZD-2240-2 with AI client renders on, both sections show; without the switch, neither', () => {
    expect(allowedSections(renderOnly, false, true).map((s) => s.id)).toEqual([
      'render_models',
      'render_worker',
    ]);
    expect(allowedSections((p) => p === 'settings_company', false, false).map((s) => s.id)).toEqual([
      'company',
    ]);
  });
});
