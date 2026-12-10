// EZD-024 Step 6 (vault/plans/EZD-024.md): browser error reporting, always on. Envelopes go to the app's own
// tunnel /api/monitoring, which scrubs, forwards and alerts (Step 7). EZD-341: started with initAndBind
// (lib/errors/browser-client.ts), not Sentry.init, so the default integrations it references are not shipped.
// EZD-2080 (11 Budgets download size): the SDK itself is downloaded at the first error or the first input, not with
// the page; until then lib/errors/browser-start.ts keeps what the window reports and hands it over.
import { startBrowserErrorReporting } from './lib/errors/browser-start';

startBrowserErrorReporting();
