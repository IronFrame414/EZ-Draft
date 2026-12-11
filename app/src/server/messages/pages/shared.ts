// EZD-2062: the prefix lists more than one page shares (EZD-1995). The page files in this folder import them;
// page-messages.ts builds PAGE_MESSAGES from the page files.

/** Every page gets these: route answers name error.* keys (message_key), and common.* is shared wording. */
export const SHARED_PREFIXES = ['common.', 'error.'] as const;

/** The page header, error alerts and the tool names every office and editor page shows. */
export const EVERY_PAGE = [
  'office.alert.',
  'office.email.',
  'office.header.',
  'office.tool.',
  // EZD-1995: the geometry package's typed-angle refusal (packages/geometry/src/turn.ts).
  'office.typed.angle_refused',
] as const;
/** Dates and last-active times (lib/users/users.ts), read through the signed-in account. */
export const USER_DATES = [
  'office.users.date',
  'office.users.date_year',
  'office.users.last_active.',
] as const;
/** Submittal profile checks (lib/submittal-profiles/profiles.ts) that settings answers can name. */
export const SUBMITTAL_CHECKS = [
  'office.sheet_presets.max_file_invalid',
  'office.sheet_presets.name_required',
  'office.sheet_presets.naming_bad_chars',
  'office.sheet_presets.naming_max_invalid',
  'office.sheet_presets.naming_needs_address',
  'office.sheet_presets.naming_required',
  'office.sheet_presets.naming_unknown_token',
  'office.sheet_presets.resubmittal.',
  'office.sheet_presets.revision.',
  'office.sheet_presets.signer.',
  'office.sheet_presets.split.',
  'office.sheet_presets.stamp_invalid',
  'office.sheet_presets.stamp_position.',
  'office.sheet_presets.type.',
] as const;
/** Title block field names and sample revisions (lib/title-block/title-block.ts). */
export const TITLE_BLOCK_FIELDS = [
  'office.title_block.field.',
  'office.title_block.sample.rev_client',
  'office.title_block.sample.rev_permit',
] as const;
/** Defaults, shortcuts and edit refusals that the defaults and model answers can name. */
export const DEFAULTS_ANSWERS = [
  'office.beam.',
  // EZD-516: the ceiling tools' rows in the Keyboard shortcuts table.
  'office.ceiling.tool.',
  'office.conflicts.object.',
  'office.defaults.',
  'office.device.',
  'office.length.',
  'office.shortcuts.',
] as const;
/** EZD-1413 (Q-0814): the notification bell's first messages: the bell itself, and the titles a page or an answer
 * can carry. The list's own lines (empty, Mark all read, Show older, read and unread, times, the note line) load with
 * the list when the bell is first opened (screen "notification-panel", ../screen-prefixes.ts). */
export const BELL = [
  'office.notifications.bell',
  'office.notifications.email_link',
  'office.notifications.kind.',
  'office.notifications.load_failed',
  'office.notifications.project_line',
  'office.notifications.title',
] as const;
/** The avatar menu, the notification bell and the sign-out guard of the page header. */
export const ACCOUNT_MENU = [
  'office.account.',
  // EZD-1711: the Billing section's nav label and location (lib/settings/sections.ts).
  'office.billing.location',
  'office.billing.section',
  ...BELL,
  'office.outbox.',
  'office.profile.load_failed',
  'office.settings.',
] as const;
