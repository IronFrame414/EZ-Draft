// EZD-1713 (CLAUDE.md rule 11 "a page sends only its own messages"; EZD-1995's rule that a missing message can
// never crash a screen): the sign-up pages and the onboarding page send their own message lists
// (ONBOARDING_MESSAGES). This reads each page's source the way page-messages-coverage.test.ts does
// (message-usage.test-helpers.ts) and fails, naming the key and its file, when the page, anything it imports or an
// /api/ answer it reads can use a message its list leaves out. It also holds the sign-up pages to their own short
// list, and the wording to the settled row (vault/build/assumptions/EZD-1713.md "Wording for Josh to confirm").
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../messages/catalogs/en';
import { SRC, apiRoutesFor, pageGraph, usesOf } from '../messages/message-usage.test-helpers';
import { ONBOARDING_MESSAGES, onboardingMessages, type OnboardingPage } from './messages';

const KEYS = Object.keys(en);
// The list file itself names prefixes; that is not a use.
const LIST_FILE = 'server/onboarding/messages.ts';
// The signed-out sign-up pages call no /api/ route: their server code (the email sender, error alerts) reads its
// wording with getT on the server and returns codes, never message keys, so it puts nothing through the page's
// own messages. Only what renders in the browser counts for them.
const SERVER_ONLY: Record<OnboardingPage, boolean> = { sign_up: true, sign_up_finish: true, onboarding: false };

const ENTRIES: Record<OnboardingPage, string[]> = {
  sign_up: [join(SRC, 'app/sign-up/page.tsx'), join(SRC, 'app/sign-up/[token]/page.tsx')],
  // EZD-2103: the emailed link's page has its own list, without the security check's lines.
  sign_up_finish: [join(SRC, 'app/sign-up/[token]/page.tsx')],
  onboarding: [join(SRC, 'app/(office)/onboarding/page.tsx')],
};

function covered(prefixes: readonly string[], key: string): boolean {
  return prefixes.some((p) => key.startsWith(p));
}

function missingFor(page: OnboardingPage, prefixes: readonly string[] = ONBOARDING_MESSAGES[page]): string[] {
  const uses = usesOf(pageGraph(ENTRIES[page]).files, KEYS);
  const api = usesOf(pageGraph(apiRoutesFor(uses.apiUrls)).files, KEYS);
  const missing: string[] = [];
  const skip = (file: string): boolean =>
    file === LIST_FILE || (SERVER_ONLY[page] && file.startsWith('server/'));
  for (const u of [uses, api]) {
    for (const [key, file] of u.keys) {
      if (!skip(file) && !covered(prefixes, key)) missing.push(`${key} (${file})`);
    }
    for (const [prefix, file] of u.prefixes) {
      if (skip(file)) continue;
      const out = KEYS.filter((k) => k.startsWith(prefix) && !covered(prefixes, k));
      if (out.length > 0) missing.push(`${prefix}* (${file}; ${out.length} keys)`);
    }
    for (const text of u.unresolved) missing.push(`unreadable key template ${text}`);
  }
  return [...new Set(missing)].sort();
}

describe('EZD-1713 the sign-up and onboarding pages hold every message they can use', () => {
  it('sign-up pages: nothing they or their imports use is left out', () => {
    expect(missingFor('sign_up'), 'add these to ONBOARDING_MESSAGES.sign_up').toEqual([]);
  });

  it('EZD-2103 the emailed link page: nothing it or its imports use is left out of its own list', () => {
    expect(missingFor('sign_up_finish'), 'add these to ONBOARDING_MESSAGES.sign_up_finish').toEqual([]);
  });

  it('onboarding page: nothing it, its imports or the routes it calls use is left out', () => {
    expect(missingFor('onboarding'), 'add these to ONBOARDING_MESSAGES.onboarding').toEqual([]);
  });

  it('the check fails, naming the key and its file, when a list leaves out a used message', () => {
    const missing = missingFor('sign_up', ['common.disclaimer']);
    expect(missing.some((m) => /^office\.signup\.title \(app\/sign-up\/.*page\.tsx\)$/.test(m))).toBe(true);
    expect(missing.some((m) => m.startsWith('office.signup.submit ('))).toBe(true);
  });

  it('the sign-up pages send only the sign-up wording and the disclaimer line', () => {
    const keys = Object.keys(onboardingMessages('sign_up'));
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      // EZD-2103: and, on the form's page only, the security check's two lines (the ones the sign-in page shows).
      const own =
        key === 'common.disclaimer' ||
        key.startsWith('office.signup.') ||
        key === 'error.captcha_failed' ||
        key === 'error.captcha_unavailable' ||
        // EZD-2165: the form's line for the sign-up email limits.
        key === 'error.signup_email_limit';
      expect(own, key).toBe(true);
    }
    expect(keys).toContain('error.captcha_failed');
    expect(keys).toContain('error.captcha_unavailable');
    const finish = Object.keys(onboardingMessages('sign_up_finish'));
    expect(finish.length).toBeGreaterThan(0);
    for (const key of finish) {
      expect(key === 'common.disclaimer' || key.startsWith('office.signup.'), key).toBe(true);
    }
    expect(Object.keys(onboardingMessages('onboarding'))).toContain('office.onboarding.skip');
  });
});

describe('EZD-1713 wording (the settled row)', () => {
  it('uses the settled text', () => {
    const m: Record<string, unknown> = en;
    expect(m['office.signup.title']).toBe('Start your free trial');
    expect(m['office.signup.company_name']).toBe('Company name');
    expect(m['office.signup.person_name']).toBe('Your name');
    expect(m['office.signup.email']).toBe('Work email');
    expect(`${m['office.signup.terms_agree']} ${m['office.signup.terms_link']}`).toBe(
      'I agree to the Terms of service',
    );
    expect(m['office.signup.submit']).toBe('Create account');
    expect(m['office.signup.sent']).toBe('Check your email for a link to finish signing up.');
    // EZD-2103 (AC-EZD-2103-2): a fixed line, no company name (vault/build/assumptions/EZD-2103.md wording row).
    expect(m['office.signup.email_subject']).toBe('Finish signing up for EZ Draft');
    expect(m['office.signup.email_link']).toBe('Finish signing up');
    expect(m['office.signup.expired']).toBe('That link has expired. Sign up again.');
    expect(m['office.signup.closed']).toBe("Sign-up isn't open yet.");
    expect(m['office.onboarding.step_company']).toBe('Your company');
    expect(m['office.onboarding.step_team']).toBe('Invite your team');
    expect(m['office.onboarding.skip']).toBe('Skip for now');
    expect(m['office.onboarding.continue']).toBe('Continue');
  });
});
