// EZD-2189: the spec side of the server read hold (server-read-hold.mjs). Holds one company's server read of
// `table`.`column` in the app server under Playwright until the returned release is called, so a server-loaded page's
// loading.tsx streams first and the page follows on release, as a person sees it on a slow read. The folder comes
// from app/playwright.config.ts (EZD_SERVER_READ_HOLD_DIR), which the app server's preload watches.
import { HOLD_DIR_ENV, holdServerRead } from './server-read-hold.mjs';

export type ServerReadHold = { tenantId: string; table: string; column: string };

export function holdPageRead(hold: ServerReadHold): () => void {
  const dir = process.env[HOLD_DIR_ENV];
  if (!dir) throw new Error(`${HOLD_DIR_ENV} is not set (app/playwright.config.ts sets it)`);
  return holdServerRead(dir, hold);
}
