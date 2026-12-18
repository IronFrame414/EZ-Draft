// EZD-2189: `node --import server-read-hold-preload.mjs` installs the server read hold (server-read-hold.mjs) in the
// app server under Playwright. Loaded after the net guard's preload, so the guard still sees every request.
import { installServerReadHold } from './server-read-hold.mjs';

installServerReadHold();
