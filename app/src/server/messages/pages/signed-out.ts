// EZD-2108 (audit 2026-12-11 X15; Q-0814; CLAUDE.md rule 11): the message lists of the signed-out pages (the
// not-found fallback, /sign-in, /c/<token>). An entry that ends in "." is a prefix; any other entry is one whole key.
// ../signed-out-messages.ts builds each page's messages from its list; ../signed-out-messages.test.ts fails, naming
// the key and its file, when a page can show a message its list leaves out. The lists live in this folder so the
// page readers (message-usage.test-helpers.ts NOT_USES) do not take a list for a use.
export const SIGNED_OUT_MESSAGES = {
  // app/not-found.tsx, which Next.js sends with every page as the root not-found fallback: the message, the
  // signed-in page's "Back to Projects" button and the disclaimer line.
  not_found: ['common.back_to_projects', 'common.disclaimer', 'error.page_not_found'],
  // /sign-in: the form, the Terms link, the disclaimer line and the answers its actions can give (SignInError in
  // app/sign-in/SignInForm.tsx, InviteCodeError in components/auth/InviteCodeForm.tsx; "unavailable" shows
  // error.db_unavailable), and the security check's own line.
  sign_in: [
    'common.disclaimer',
    'common.sign_in.',
    'common.terms.title',
    'error.captcha_failed',
    'error.captcha_unavailable',
    'error.code_invalid',
    'error.code_throttled',
    'error.db_unavailable',
    'error.email_throttled',
    'error.invalid_email',
    'error.invite_code_invalid',
    'error.ip_throttled',
    'error.no_access',
    'error.password_throttled',
    'error.password_wrong',
    'error.sign_in_failed',
    'error.too_many_requests',
  ],
  // /c/<token> (English only): the client page's own words, the shared state parts (toast, confirm, offline banner,
  // inline error) and the refusals the page names.
  client: [
    'client.',
    'common.cancel',
    'common.close',
    'common.disclaimer',
    'common.offline',
    'common.retry',
    'error.client_email_mismatch',
    'error.client_verify_throttled',
    'error.selection_locked',
    'error.share_link_expired',
    'error.share_link_unavailable',
  ],
} as const satisfies Record<string, readonly string[]>;
