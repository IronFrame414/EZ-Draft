// EZD-2200 (AC-EZD-2200-1): Next's redirect() and notFound() / forbidden() / unauthorized() are control flow, not
// errors: they throw an error whose digest names them (next/dist/client/components/redirect-error.js
// "NEXT_REDIRECT;<type>;<url>;<status>;", http-access-fallback.js "NEXT_HTTP_ERROR_FALLBACK;<status>").
// Since EZD-2158 every office page streams behind (office)/loading.tsx, so a page that redirects after the first
// bytes (/settings to its first section, Projects to /onboarding, /onboarding to Projects) cannot answer 307: Next
// marks the page's Suspense boundary as failed with the redirect's digest ($RX) and adds a meta refresh. React then
// client-renders that boundary while hydrating and raises "Minified React error #419" with that digest, which Next
// passes to window.onerror, so every such visit sent an error report to /api/monitoring (and the owner alert).
// The browser reporter drops an event whose original error carries one of these digests; everything else is sent.
const ROUTER_DIGEST_PREFIXES = ['NEXT_REDIRECT;', 'NEXT_HTTP_ERROR_FALLBACK;'] as const;

/** True for an error Next throws to redirect or to show a not-found / forbidden / unauthorized page. */
export function isRouterControlError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('digest' in error)) return false;
  const digest = (error as { digest: unknown }).digest;
  return typeof digest === 'string' && ROUTER_DIGEST_PREFIXES.some((p) => digest.startsWith(p));
}

/** A Sentry event processor: null (not sent) for a router control-flow error, the event unchanged otherwise. */
export function dropRouterControlErrors<E>(event: E, hint: { originalException?: unknown }): E | null {
  return isRouterControlError(hint.originalException) ? null : event;
}
