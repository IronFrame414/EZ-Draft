# Browser test harness (EZD-016a)

Plan: `vault/plans/EZD-016a.md` Steps 1–6. Specs import only from `app/test-harness/e2e/test.ts`:

```ts
import { test, expect, signInAsOwner } from '../test-harness/e2e/test';
```

## Projects and tags

`app/playwright.config.ts` runs four device projects: `desktop`, `ipad-landscape`, `surface` and `phone`. A test with no device tag runs in `desktop` only; a test tagged `@desktop`, `@ipad`, `@surface` or `@phone` runs in exactly those projects. Sizes, browsers and the gate scope are in `docs/architecture.md` `### Browser tests (EZD-016a)` (EZD-016d).

## Signing in

- `signInAs(email)` (fixture, bound to the test's `page`) and `signInAsOwner(page)` (Josh, the seeded owner) sign in through the app's real `/auth/confirm` page with an admin `generateLink` token, so no email is sent. The person needs an `app_user` row with an `active` membership; otherwise the helper throws `no active membership for <email>` before the browser is touched.
- Each email is signed in by one worker at a time (`email-lock.ts`), because a new `generateLink` replaces the earlier token for that user and four projects sign Josh in at once. A lock file older than 60 s is taken over; a wait over 30 s throws `email lock timeout for <email>`.
- `signInWithCode` (`app/test-harness/sign-in.ts`, EZD-007f) stays for tests that need the email path.

## Server path and browser path

`signInAs` returns the session claims plus `accessToken`, `serverDb` and `browserDb`:

- `serverDb` sends the `x-ezd-api-gate` header, as a server route does.
- `browserDb` does not, so PostgREST refuses it.

Both exist only in the Node test process. The gate secret and the gated client never go to `page.evaluate`, `addInitScript`, `setExtraHTTPHeaders`, `route` handlers or a storage state.

`sessionAccessToken`, `sessionClaims` and `sessionDbs` read the same from any signed-in `BrowserContext`.

## Several people, and the network

- `sessions.open(emails)` opens one signed-in context per email, in order, each at the current project's size. Every context is closed when the test ends, also after a failure.
- `network.set(pageOrContext, 'off' | 'on')` switches a context offline or online and waits until every page reports it; otherwise it throws `network state not reached`.

## Traffic checks

(EZD-163; Q-0337 (b)): EZD-016a T12 and EZD-007f T21 and T23 call `await captureTraffic(context)` (`app/test-harness/e2e/traffic.ts`, exported by `test.ts`) before the page loads and never read `Request` or `Response` objects. Its route fetches each loopback request in Node (`route.fetch`), keeps the body, then fulfills it, so the page gets only what the test read; a navigation redirect goes back through Playwright's internal `_redirectNavigationRequest` (guarded by `traffic.spec.ts` R4) so the next request is routed too; a non-loopback request falls through to the net guard and counts as `external`; `settle()` fails after 20,000 ms naming what is pending. On Chromium it first grants `local-network-access` to the context (EZD-353): a document fulfilled from Node has no IP address, so Chromium's Local Network Access check would refuse the page's loopback Realtime websocket; WebKit has no such check and refuses the permission name. Every other test and the app run unrouted.

## React commit checks

(EZD-2052): a test that proves an input makes no React commit imports `traceCommits`, `stableCommits`, `commitCount` and `commitsAfter` from `commits.ts`. `traceCommits(page)` goes before the page loads: it installs the commit hook of `scripts/perf/page-hooks.browser.js` with its commit trace on and follows the page's requests. `stableCommits(page)` returns the count once two reads 100 ms apart are equal with no request in flight at either read and none started between them (every 100 ms, up to 5000 ms; on the limit it names what is in flight), so a download started before the measured window commits before the count is taken. A request the test holds on purpose is left out with `{ except }`. Assert `commitsAfter(page, before)` is `[]` before comparing counts, so a failure names the component that committed.

## Waiting for the editor (EZD-2089)

A spec that opens a project waits for the editor with `expectEditorReady(page)` from `app/test-harness/e2e/editor-ready.ts`. It waits for `data-editor-state` `ready` for 30 s (EZD-2079: the model read took 4.6 s on the GitHub runner, over Playwright's default 5 s with the page load before it). A spec that needs longer passes `{ timeout }` (the benchmark project); a limit under 30 s is not taken. `editor-ready.test.ts` fails when a file under `app/e2e` waits for `ready` any other way.

## Holding a server read (EZD-2189)

A test that needs a server-loaded page's loading screen holds the page's own read, not the navigation. `holdPageRead({ tenantId, table, column })` from `server-read-hold.ts` writes a hold file in `app/.e2e/server-read-hold` (`EZD_SERVER_READ_HOLD_DIR`, set by `app/playwright.config.ts`) and returns `release`. The app server preloads `server-read-hold-preload.mjs`; its fetch waits before a GET of `/rest/v1/<table>` whose `select` lists `column` and whose session token names that company, until the file is gone (20 s at most). Every other request passes. The navigation is then answered at once with the page's `loading.tsx` and the page follows on release, as on a slow read. Release in `finally`. Holding the navigation request instead leaves the old page up when the click comes before the router has the prefetched loading screen.

## Seed rule

Tests never change seeded rows. A test that changes data creates its own rows with the EZD-006 (`createTenant`, `createMember`, re-exported by `test.ts`) or EZD-007a fixtures and removes them in `afterAll` with `cleanup()` and `closeHarness()`.

The global teardown (`global-teardown.ts`, EZD-180) deletes the auth users of `SEEDED_USERS` (`seeded-users.ts`) and fails the run when one is still linked, so a browser sign-in leaves the seeded rows as `pnpm db:up` made them. A ticket that adds a seeded person adds it to `app/test-utils/seed-ids.ts` and to `SEEDED_USERS` (EZD-180 T5 fails otherwise).

## Running

Run `pnpm build`, then `pnpm test:e2e`. Install WebKit once with `pnpm --filter @ezdraft/app exec playwright install webkit`.
