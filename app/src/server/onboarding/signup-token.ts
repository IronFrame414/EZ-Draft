// EZD-1713 (vault/build/assumptions/EZD-1713.md Settled "Sign-up against the invite-only hook", "Abuse limits"):
// the token of a sign-up link. 32 random bytes as 43 base64url characters; the database stores only its sha-256
// (company_signup.token_sha256), so the link is in the email and nowhere else. Never logged.
import { createHash, randomBytes } from 'node:crypto';
import { appOrigin } from '../errors/app-origin';

export function newSignupToken(): string {
  return randomBytes(32).toString('base64url');
}

// Lower-case hex sha-256 of the token: the company_signup.token_sha256 lookup key.
export function signupTokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

// A link token as the page receives it: 43 base64url characters.
export function isSignupToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

// The absolute /sign-up/<token> URL the email carries.
export function signupLink(
  token: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return `${appOrigin(env)}/sign-up/${token}`;
}
