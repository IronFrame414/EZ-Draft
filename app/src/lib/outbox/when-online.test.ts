// EZD-1403 (vault/build/assumptions/EZD-1403.md Settled "Finish import ... queue"): the offline Finish import waits
// for the connection. Expected: online answers at once; offline waits for the online event (an offline event is not
// enough) and then stops listening; stop gives up without answering.
import { describe, expect, it } from 'vitest';
import { createOnline } from '../../../test-harness/outbox/sync-support';
import { whenOnline } from './when-online';

const settled = async (p: Promise<void>) => {
  let done = false;
  void p.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 0));
  return done;
};

describe('EZD-1403 whenOnline', () => {
  it('online: answers at once', async () => {
    expect(await settled(whenOnline(createOnline(true).source).ready)).toBe(true);
  });

  it('offline: waits for the connection, then answers', async () => {
    const online = createOnline(false);
    const w = whenOnline(online.source);
    expect(await settled(w.ready)).toBe(false);
    online.set(false);
    expect(await settled(w.ready)).toBe(false);
    online.set(true);
    expect(await settled(w.ready)).toBe(true);
  });

  it('stop gives up: a later connection does not answer', async () => {
    const online = createOnline(false);
    const w = whenOnline(online.source);
    w.stop();
    online.set(true);
    expect(await settled(w.ready)).toBe(false);
  });
});
