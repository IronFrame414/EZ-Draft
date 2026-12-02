// EZD-1713 (Settled "Sign-up against the invite-only hook", "Terms"): the sign-up form's fields, checked on the
// server. Company name and your name: 1 to 100 characters after trimming (the company_signup checks). Email: one
// address of at most 320 characters, stored lower-case. The Terms of service tick is required. No dependency, so
// the same check can run anywhere.
export const SIGNUP_NAME_MAX = 100;
export const SIGNUP_EMAIL_MAX = 320;

export type SignupInput = { companyName: string; personName: string; email: string };
export type SignupField = 'companyName' | 'personName' | 'email' | 'terms';
export type SignupInputResult =
  | { ok: true; value: SignupInput }
  | { ok: false; fields: SignupField[] };

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseSignupInput(raw: {
  companyName: unknown;
  personName: unknown;
  email: unknown;
  terms: unknown;
}): SignupInputResult {
  const companyName = text(raw.companyName);
  const personName = text(raw.personName);
  const email = text(raw.email).toLowerCase();
  const fields: SignupField[] = [];
  if (companyName === '' || companyName.length > SIGNUP_NAME_MAX) fields.push('companyName');
  if (personName === '' || personName.length > SIGNUP_NAME_MAX) fields.push('personName');
  if (email.length > SIGNUP_EMAIL_MAX || !EMAIL_PATTERN.test(email)) fields.push('email');
  if (raw.terms !== true && raw.terms !== 'on') fields.push('terms');
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { companyName, personName, email } };
}
