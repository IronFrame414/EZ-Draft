// EZD-2107 (external security audit 2026-12-11 X6; AC-EZD-2107-1, -2; spec 11 Security): the script policy of the
// signed-out pages that show text typed by others or take a password: the client link page (/c, /c/<token>),
// /sign-in and the sign-up pages (/sign-up, /sign-up/<token>). The request gate (app/src/proxy.ts) makes one nonce
// per request, names the policy on the request (Next reads the nonce from it and writes it on every script tag it
// renders) and on the answer. A script runs only with the request's nonce, or when a nonced script inserted it
// ('strict-dynamic': host allowlists are ignored, so the security check's script tag carries the nonce itself,
// components/auth/Captcha.tsx). No 'unsafe-inline', no 'unsafe-eval'. There is no default-src or frame-src, so the
// security check's challenge frame needs no allowance. The three older parts stay (next.config.ts SECURITY_HEADERS).
// Pure, no imports (the gate reads it).

export const CSP_HEADER = 'Content-Security-Policy';

/** The request header a page reads its nonce from (the sign-in and sign-up pages, for the security check). */
export const NONCE_HEADER = 'x-nonce';

/** The policy parts every answer carries (EZD-1930, EZD-2022). */
export const BASE_POLICY = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";

// EZD-2166 (audit 2026-12-17 X19): the other signed-out pages, the invite link page (/invite/<token>), the emailed
// link's page (/auth/confirm) and /terms, get the same policy (they load no outside script).
const EXACT = ['/c', '/sign-in', '/sign-up', '/invite', '/auth/confirm', '/terms'] as const;
const UNDER = ['/c/', '/sign-up/', '/invite/'] as const;

function matches(pathname: string): boolean {
  return (
    (EXACT as readonly string[]).includes(pathname) || UNDER.some((p) => pathname.startsWith(p))
  );
}

/**
 * True for /c, /c/..., /sign-in, /sign-up, /sign-up/..., /invite, /invite/..., /auth/confirm and /terms. The request path keeps its percent-escapes and Next's
 * router matches the decoded path (/%73ign-in is the sign-in page), so the raw and the decoded form are both tested.
 * A trailing slash counts (the router answers it with a redirect to the page).
 */
export function hasScriptPolicy(pathname: string): boolean {
  const forms = [pathname];
  if (pathname.includes('%')) {
    try {
      forms.push(decodeURIComponent(pathname));
    } catch {
      // A path that does not decode is tested raw.
    }
  }
  return forms.some((p) => matches(p) || (p.endsWith('/') && matches(p.slice(0, -1))));
}

/** A new nonce: 16 random bytes, base64. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The whole policy of a script-policy page for one request's nonce. */
export function scriptPolicy(nonce: string): string {
  return `script-src 'nonce-${nonce}' 'strict-dynamic'; ${BASE_POLICY}`;
}
