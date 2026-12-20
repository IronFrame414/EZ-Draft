// EZD-016a Step 6 (vault/plans/EZD-016a.md): the one import for browser specs. Fixtures: signInAs bound to
// the test's page, sessions (Step 4) and network (Step 5). Re-exports the seed ids (EZD-005b, EZD-016c),
// signInAsOwner, the session readers and EZD-006's adminDb.
import { test as base, expect } from '@playwright/test';
import { createNetwork, type Network } from './network';
import { NET_GUARD_LOG_DEFAULT, netGuardFixture } from './net-guard-fixture';
import { createSessions, type Sessions } from './sessions';
import { signInAs as signInAsPage, type SignedIn } from './sign-in-as';
import { waitForStreamedContentIn } from './streamed-page';

export const test = base.extend<{
  signInAs: (email: string) => Promise<SignedIn>;
  sessions: Sessions;
  network: Network;
  // EZD-021 Step 2: auto fixture; netGuardLog is the server guard log it watches (an option, so a spec can point
  // a test at its own file).
  netGuard: void;
  netGuardLog: string;
}>({
  netGuardLog: [NET_GUARD_LOG_DEFAULT, { option: true }],
  netGuard: netGuardFixture,
  // EZD-2158: goto and reload on every page of the test's context return once streamed content is in place
  // (streamed-page.ts).
  context: async ({ context }, provide) => {
    waitForStreamedContentIn(context);
    await provide(context);
  },
  // The fixture callback is named `provide`, not `use`, so the React hooks lint does not read it as a hook.
  signInAs: async ({ page }, provide) => {
    await provide((email: string) => signInAsPage(page, email));
  },
  // Playwright runs the code after provide() as teardown, also when the test failed.
  sessions: async ({ browser }, provide, testInfo) => {
    const { sessions, closeAll } = createSessions(browser, testInfo);
    await provide(sessions);
    await closeAll();
  },
  // Playwright requires an object pattern as the first argument, even with no dependencies.
  // eslint-disable-next-line no-empty-pattern
  network: async ({}, provide) => {
    await provide(createNetwork());
  },
});

export { expect };
export * from '../../test-utils/seed-ids';
export { signInAsOwner, type SignedIn } from './sign-in-as';
export {
  sessionAccessToken,
  sessionClaims,
  sessionDbs,
  type SessionClaims,
} from './session-claims';
export type { OpenSession, Sessions } from './sessions';
export type { Network } from './network';
export {
  captureTraffic,
  type AnswerSource,
  TRAFFIC_FETCH_TIMEOUT_MS,
  TRAFFIC_SETTLE_TIMEOUT_MS,
  type Traffic,
  type TrafficOptions,
  type TrafficRequest,
  type TrafficResponse,
  type TrafficResult,
} from './traffic';
export {
  PAGE_QUIET_TIMEOUT_MS,
  QUIET_WINDOW_MS,
  watchRequests,
  type QuietAnswers,
  type QuietOptions,
  type QuietWatch,
} from './quiet';
export { expectTouchTargets } from '../touch-targets';
export { adminDb } from '../rls/fixtures';
// Section 4: fresh tenants and users come from EZD-006 createTenant / createMember and are removed with
// cleanup() and closeHarness(); re-exported so specs still import only from this file.
export { cleanup, closeHarness, createMember, createTenant } from '../rls/fixtures';
// EZD-018 Step 9 item 3: projects and the admin SQL client for the Realtime spec's database broadcast.
export { createProjects, harnessSql } from '../rls/fixtures';
// EZD-024 Re-validation V8: the email and Sentry stub readers for the error-reporting spec.
export { linksIn, readStubOutboxDir } from '../email-outbox';
export { eventsIn, readSentryStubOutboxDir } from '../sentry-outbox';
// EZD-033 Step 8: members with passwords, the code sign-in helper and the mail catcher readers, so specs
// still import only from this file.
export {
  cleanupTestMembers,
  createPasswordMember,
  createTestMember,
  createUnconfirmedPasswordUser,
  randomPassword,
} from '../auth-users';
export { signInWithCode } from '../sign-in';
export { countAuthEmails, emailSubjects, waitForAuthEmail, waitForRawEmail } from '../mail-catcher';
// EZD-2048: the id mark that replaced the clock-based `after` option.
export { markEmails, type MailMark } from '../mail-catcher';
// EZD-102 section 4: set a membership's 37 switches directly, so specs still import only from this file.
export { setPermissions } from '../permissions/grant';
// EZD-133 section 3 (vault/plans/EZD-133.md): the money page harness and registry for e2e/money-pages.spec.ts.
export { MONEY_PAGE_CASES, type MoneyPageCase } from '../money/page-cases';
export { listPages, pageViolations, PAGE_SCAN_TYPES, uncoveredPages } from '../money/pages';
export { deniedMoneyClasses, MONEY_FIELDS } from '../../src/server/db/money-fields';
export { PERMISSION_KEYS, type PermissionKey } from '../../src/lib/permissions/catalog';
// EZD-117a E4 (vault/plans/EZD-117a.md section 3): the signed-in bundle measurements, so specs still import only
// from this file.
export { signedInJsContents, signedInJsSize, type StorageState } from './js-contents';
// EZD-2078: opening the Assistant panel waits on the rail button's busy mark.
export { ASSISTANT_LOAD_TIMEOUT_MS, openAssistant } from './assistant';
