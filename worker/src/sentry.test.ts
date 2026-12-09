// EZD-1104b (docs/architecture.md "Render worker contract"; Settled "Error reporting"): the placeholder DSN, the tunnel
// <app origin>/api/monitoring, the tag ezd.source=worker and the shared scrubEvent, tested with a stubbed transport
// (CLAUDE.md rule 5: nothing leaves the test).
import * as Sentry from '@sentry/node';
import { afterAll, describe, expect, it } from 'vitest';
import { initWorkerSentry, PLACEHOLDER_DSN, reportWorkerError, workerSentryOptions } from './sentry.ts';

type Envelope = [Record<string, unknown>, Array<[{ type?: string }, unknown]>];

describe('EZD-1104b worker error reporting', () => {
  afterAll(async () => {
    await Sentry.close(100);
  });

  it('uses the placeholder DSN and the app tunnel, with no Sentry secret', () => {
    const o = workerSentryOptions('https://ezdraft.ezcontractorbinder.com', '1.0.0');
    // The DSN the app tunnel accepts (app/src/app/api/monitoring/route.ts; RFC 2606 .invalid).
    expect(PLACEHOLDER_DSN).toBe('https://public@ezdraft.invalid/1');
    expect(o.dsn).toBe('https://public@ezdraft.invalid/1');
    expect(o.tunnel).toBe('https://ezdraft.ezcontractorbinder.com/api/monitoring');
    expect(o.defaultIntegrations).toBe(false);
  });

  it('sends a scrubbed event tagged ezd.source=worker through the stubbed transport', async () => {
    const sent: Envelope[] = [];
    initWorkerSentry('http://127.0.0.1:3000', '1.0.0', () => ({
      send: async (envelope) => {
        sent.push(envelope as unknown as Envelope);
        return { statusCode: 200 };
      },
      flush: async () => true,
    }));
    // A worker key (43 base64url characters) in a message is never sent.
    const key = 'Zk3' + 'q'.repeat(38) + '_9';
    reportWorkerError(new Error(`upload refused for key ${key}`));
    await Sentry.flush(2000);

    expect(sent).toHaveLength(1);
    const [header, items] = sent[0]!;
    expect(header.dsn).toBe('https://public@ezdraft.invalid/1');
    const event = items.find(([h]) => h.type === 'event')![1] as {
      tags?: Record<string, string>;
      exception?: { values?: Array<{ value?: string }> };
    };
    expect(event.tags?.['ezd.source']).toBe('worker');
    const text = JSON.stringify(event);
    expect(text).not.toContain(key);
    expect(event.exception?.values?.[0]?.value).toContain('upload refused for key');
  });
});
