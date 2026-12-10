// EZD-2062 (AC-EZD-2062-1, AC-EZD-2062-2, AC-EZD-2062-3): each page's prefix list lives in its own file under
// pages/, and the split changed nothing a page sends. DEVELOP is every page's list as it was on develop when
// EZD-2062 started (commit 17d1392e7), written out with the shared lists expanded. A later ticket may add a prefix to
// a page's file (AC-EZD-2062-1) without editing this test, so the check is that every one of these prefixes and the
// messages under them are still sent; the exact match at the split was checked once by hand (assumptions file).
// This file imports only page-messages.ts, never pages/*.ts, so a ticket that edits one page file holds no test.
// AC-EZD-2062-4 (the gate passes): the gate's unit step runs this file with page-messages.test.ts and
// page-messages-coverage.test.ts, and its build and e2e steps measure the pages' download budgets unchanged.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogFor } from './catalog';
import { PAGE_MESSAGES, SHARED_PREFIXES, pageMessages } from './page-messages';
import type { MessagePage } from './page-messages';
import { SCREEN_MESSAGES } from './screen-prefixes';

const DIR = import.meta.dirname;
const OFFICE = catalogFor('office', 'en');

const DEVELOP: Record<MessagePage, readonly string[]> = {
  projects: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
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
    'office.title_block.field.',
    'office.title_block.sample.rev_client',
    'office.title_block.sample.rev_permit',
    'office.beam.',
    'office.ceiling.tool.',
    'office.conflicts.object.',
    'office.defaults.',
    'office.device.',
    'office.length.',
    'office.shortcuts.',
    'office.account.',
    'office.billing.location',
    'office.billing.section',
    'office.notifications.',
    'office.outbox.',
    'office.profile.load_failed',
    'office.settings.',
    'office.code_edition.',
    'office.field_measure_request.',
    'office.new_project.load_failed',
    'office.projects.',
  ],
  office_entry: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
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
    'office.title_block.field.',
    'office.title_block.sample.rev_client',
    'office.title_block.sample.rev_permit',
    'office.beam.',
    'office.ceiling.tool.',
    'office.conflicts.object.',
    'office.defaults.',
    'office.device.',
    'office.length.',
    'office.shortcuts.',
    'office.account.',
    'office.billing.location',
    'office.billing.section',
    'office.notifications.',
    'office.outbox.',
    'office.profile.load_failed',
    'office.settings.',
    'office.code_edition.',
    'office.field_measure_request.',
    'office.projects.card.',
    'office.projects.status.',
  ],
  settings: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.beam.',
    'office.ceiling.tool.',
    'office.conflicts.object.',
    'office.defaults.',
    'office.device.',
    'office.length.',
    'office.shortcuts.',
    'office.account.',
    'office.billing.location',
    'office.billing.section',
    'office.notifications.',
    'office.outbox.',
    'office.profile.load_failed',
    'office.settings.',
    'office.appliance_ratings.',
    'office.billing.',
    'office.benchmark.',
    'office.code_edition.',
    'office.company.',
    'office.customers.',
    'office.field_measure_request.',
    'office.left_panel.room_type.',
    'office.libraries.',
    'office.new_project.type_',
    'office.profile.email_link',
    'office.render_models.',
    'office.roles.',
    'office.sheet_presets.',
    'office.system_status.',
    'office.title_block.',
    'office.users.',
  ],
  editor: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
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
    'office.title_block.field.',
    'office.title_block.sample.rev_client',
    'office.title_block.sample.rev_permit',
    'office.beam.',
    'office.ceiling.tool.',
    'office.conflicts.object.',
    'office.defaults.',
    'office.device.',
    'office.length.',
    'office.shortcuts.',
    'field.device.',
    'office.assistant.title',
    'office.cabinets.tile.pattern.',
    'office.catalog.',
    'office.ceiling.',
    'office.check.',
    'office.code_edition.',
    'office.company.',
    'office.conflicts.banner.',
    'office.dxf.',
    'office.edit.',
    'office.editor.',
    'office.electrical.',
    'office.engineer.',
    'field.offline_icon.',
    'office.offline_icon.',
    'office.fixtures.blocking_invalid',
    'office.fixtures.detail.',
    'office.fixtures.invalid',
    'office.fixtures.mount_height',
    'office.fixtures.wall_fixture_invalid',
    'office.floors.',
    'office.inspector.',
    'office.left_panel.',
    'office.libraries.empty.',
    'office.libraries.search.',
    'office.libraries.tab.',
    'office.lock.',
    'office.new_project.continue_review',
    'office.notifications.',
    'office.pdf_scale.',
    'office.phase.',
    'office.pin.',
    'office.plan.',
    'office.rail.',
    'office.review.gap_back',
    'office.review_list.',
    'office.saved_groups.',
    'office.scene3d.',
    'office.selection.',
    'office.shell.',
    'office.status.',
    'office.supplier.',
    'office.tools.',
    'office.typed.',
    'office.upload.',
    'office.versions.',
  ],
  import_review: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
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
    'office.title_block.field.',
    'office.title_block.sample.rev_client',
    'office.title_block.sample.rev_permit',
    'office.beam.',
    'office.catalog.',
    'office.ceiling.tool.',
    'office.code_edition.',
    'office.company.',
    'office.customers.',
    'office.defaults.',
    'office.device.',
    'office.editor.',
    'office.field_measure_request.',
    'office.length.',
    'office.lock.',
    'office.new_project.address',
    'office.new_project.customer',
    'office.new_project.customer_line',
    'office.new_project.customer_more',
    'office.new_project.customer_none',
    'office.new_project.customer_placeholder',
    'office.new_project.name',
    'office.new_project.scope',
    'office.new_project.type',
    'office.new_project.type_',
    'office.notifications.',
    'office.plan.',
    'office.project_settings.',
    'office.projects.load_error',
    'office.projects.no_match',
    'office.projects.search_label',
    'office.projects.search_placeholder',
    'office.review.',
    'office.scope_trades.',
    'office.shortcuts.',
    'office.switcher.',
    'office.tools.',
  ],
  supplier: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
    'office.ceiling.status.view',
    'office.length.refused',
    'office.rail.',
    'office.shell.',
    'office.supplier.',
    'office.upload.',
  ],
  detail: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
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
    'office.title_block.field.',
    'office.title_block.sample.rev_client',
    'office.title_block.sample.rev_permit',
    'office.beam.',
    'office.ceiling.tool.',
    'office.conflicts.object.',
    'office.defaults.',
    'office.device.',
    'office.length.',
    'office.shortcuts.',
    'office.conflicts.object.',
    'office.detail.',
    'office.edit.align',
    'office.edit.menu',
    'office.edit.mirror',
    'office.editor.',
    'office.length.refused',
    'office.notifications.',
    'office.rail.',
    'office.selection.copy',
    'office.selection.delete',
    'office.selection.paste',
    'office.shell.',
    'office.typed.',
  ],
  not_found: [
    'office.alert.',
    'office.email.',
    'office.header.',
    'office.tool.',
    'office.typed.angle_refused',
    'office.users.date',
    'office.users.date_year',
    'office.users.last_active.',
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
    'office.title_block.field.',
    'office.title_block.sample.rev_client',
    'office.title_block.sample.rev_permit',
    'office.beam.',
    'office.ceiling.tool.',
    'office.conflicts.object.',
    'office.defaults.',
    'office.device.',
    'office.length.',
    'office.shortcuts.',
    'office.account.',
    'office.billing.location',
    'office.billing.section',
    'office.notifications.',
    'office.outbox.',
    'office.profile.load_failed',
    'office.settings.',
    'office.projects.search_label',
    'office.projects.search_placeholder',
    'office.projects.title',
    'office.projects.unsynced',
  ],
  // EZD-2036: the Project history page came after the split, so it held nothing on develop.
  history: [],
  // EZD-1111: the Render view page came after the split, so it held nothing on develop.
  render_view: [],
};

const PAGES = Object.keys(DEVELOP) as MessagePage[];

// EZD-2065 (AC-EZD-2065-1): the editor prefixes whose lazy-only messages moved to a screen's own list
// (screen-prefixes.ts). The editor may hold a narrower part of these, and each of their messages it no longer sends
// is in a screen's list instead.
const EDITOR_MOVED = [
  'office.beam.',
  'office.cabinets.tile.pattern.',
  'office.catalog.',
  'office.ceiling.',
  'office.check.',
  'office.device.',
  'office.engineer.',
  'office.fixtures.mount_height',
  'office.inspector.',
  'office.left_panel.',
  'office.lock.',
  'office.pin.',
  'office.review.gap_back',
  'office.tools.',
  'office.versions.',
];
// EZD-1413: on every page the bell list's own lines moved to the lazy screen "notification-panel"; pages/shared.ts
// BELL keeps the bell's other messages, and the last test below still holds each one to its screen or its page.
const BELL_MOVED = 'office.notifications.';
const moved = (page: MessagePage, prefix: string): boolean =>
  prefix === BELL_MOVED || (page === 'editor' && EDITOR_MOVED.includes(prefix));
const SCREEN_PREFIXES: readonly string[] = Object.values(SCREEN_MESSAGES).flat();

describe('EZD-2062 AC-1: each page list in its own file', () => {
  it('every page has its own file under pages/, named after the page', () => {
    expect(Object.keys(PAGE_MESSAGES).sort()).toEqual([...PAGES].sort());
    for (const page of PAGES) {
      const file = join(DIR, 'pages', `${page.replace(/_/g, '-')}.ts`);
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file, 'utf8'), file).toMatch(/^export const [A-Z_]+ = \[$/m);
    }
    expect(existsSync(join(DIR, 'pages', 'shared.ts'))).toBe(true);
  });

  it('page-messages.ts writes out no prefix itself, so adding one never edits it', () => {
    const text = readFileSync(join(DIR, 'page-messages.ts'), 'utf8');
    expect(text).not.toMatch(/'(common|error|office|field|client|dev)\.[a-z0-9_.]*'/);
  });

  it('the shared lists live in pages/shared.ts, which every page file imports', () => {
    const shared = readFileSync(join(DIR, 'pages', 'shared.ts'), 'utf8');
    for (const name of [
      'SHARED_PREFIXES',
      'EVERY_PAGE',
      'USER_DATES',
      'SUBMITTAL_CHECKS',
      'TITLE_BLOCK_FIELDS',
      'DEFAULTS_ANSWERS',
      'ACCOUNT_MENU',
    ]) {
      expect(shared, name).toMatch(new RegExp(`^export const ${name} = \\[`, 'm'));
    }
    for (const page of PAGES) {
      const text = readFileSync(join(DIR, 'pages', `${page.replace(/_/g, '-')}.ts`), 'utf8');
      expect(text, page).toMatch(/from '\.\/shared';/);
    }
  });
});

describe('EZD-2062 AC-2 and AC-3: the split changed nothing a page sends', () => {
  it('every page still has common. and error. first', () => {
    expect([...SHARED_PREFIXES]).toEqual(['common.', 'error.']);
  });

  it("every page's list still holds every prefix it held on develop", () => {
    for (const page of PAGES) {
      const now: readonly string[] = PAGE_MESSAGES[page];
      for (const prefix of DEVELOP[page]) {
        if (!moved(page, prefix)) expect(now, `${page}: ${prefix}`).toContain(prefix);
      }
    }
  });

  it("every page's catalog still sends each message under its develop prefixes, unchanged", () => {
    for (const page of PAGES) {
      const prefixes = [...SHARED_PREFIXES, ...DEVELOP[page]];
      const slice = pageMessages(page);
      for (const [key, value] of Object.entries(OFFICE)) {
        if (!prefixes.some((p) => key.startsWith(p))) continue;
        const keptBy = prefixes.filter((p) => key.startsWith(p) && !moved(page, p));
        if (keptBy.length === 0 && !Object.hasOwn(slice, key)) {
          expect(SCREEN_PREFIXES.some((p) => key.startsWith(p)), `${page} ${key} (moved by EZD-2065)`).toBe(true);
          continue;
        }
        expect(slice[key as keyof typeof slice], `${page} ${key}`).toEqual(value);
      }
    }
  });
});
