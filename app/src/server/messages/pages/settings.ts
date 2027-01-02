// EZD-2062: the settings page's message prefix list (PAGE_MESSAGES.settings in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { EVERY_PAGE, DEFAULTS_ANSWERS, ACCOUNT_MENU } from './shared';

// The Settings shell and every Settings page (server/settings/settings-root.tsx).
export const SETTINGS = [
  ...EVERY_PAGE,
  ...DEFAULTS_ANSWERS,
  ...ACCOUNT_MENU,
  // EZD-1413: the relative times Settings pages show on first load (lib/notifications/time.ts).
  'office.notifications.time.',
  'office.appliance_ratings.',
  // EZD-1609: Settings > Catalog's Categories, Allowance categories and Suppliers parts.
  'office.catalog_settings.',
  // EZD-1711: Settings > Billing and its nav entry.
  'office.billing.',
  'office.benchmark.',
  // EZD-1602: the appliance ratings source reads the catalog items' install specs (/api/catalog?view=specs).
  'office.catalog.category.',
  // EZD-1710: the company rules' names in the Code edition rule list (the Check panel's own, 9 keys).
  'office.check.rule.',
  // EZD-2034: the Company rules rows of Settings > Defaults.
  'office.company_rules.',
  // EZD-2034: and the names of company rules C-01 to C-10, kept with the Check list's (office.check_panel.rule.*).
  'office.check_panel.rule.',
  'office.code_edition.',
  // EZD-1710: the code rule list, rule panel and print page.
  'office.code_rules.',
  'office.company.',
  // EZD-1702: the DXF limits rows of Settings > Defaults (Integrations).
  'office.dxf_limits.',
  'office.customers.',
  'office.field_measure_request.',
  'office.left_panel.room_type.',
  'office.libraries.',
  'office.new_project.type_',
  'office.profile.email_link',
  'office.render_models.',
  // EZD-2240: Settings > Render worker.
  'office.render_worker.',
  'office.roles.',
  // EZD-2146: the key map rows of the sheet rail's Viewport, Title block and Symbol key (Settings > Defaults).
  'office.sheet_keys.',
  'office.sheet_presets.',
  'office.system_status.',
  // EZD-3106: the Diagonal tile waste and Stud spacing rows of Settings > Defaults.
  'office.takeoff_defaults.',
  'office.title_block.',
  'office.users.',
] as const;
