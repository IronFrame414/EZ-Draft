// EZD-2159 (hand-test 2026-12-13; AC-EZD-2159-1): a hop to a page inside the app goes through the Next.js router, so
// the app is not loaded again and only the new page's server reads run. Code outside React (tool controllers, lazy
// modules) cannot call useRouter, so the root layout's AppRouterBridge hands the router to this module once.
// External addresses (Stripe, the client page's payment link) and the sign-out redirect do not come through here.

/** The part of the Next.js router the app's hops use. */
export type AppRouter = { push(href: string): void; refresh(): void };

let router: AppRouter | null = null;

/** Called by AppRouterBridge when the app's router mounts (null when it unmounts). */
export function setAppRouter(next: AppRouter | null): void {
  router = next;
}

/**
 * Go to a page inside the app (a path, with its query and hash) without a full page reload.
 * `refresh` also reads the server data again, for a hop made right after a change the shared layout shows.
 * Before the router is mounted the browser's own navigation is used, so a hop is never lost.
 */
export function appNavigate(href: string, options: { refresh?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  if (router === null) {
    window.location.assign(href);
    return;
  }
  router.push(href);
  if (options.refresh === true) router.refresh();
}
