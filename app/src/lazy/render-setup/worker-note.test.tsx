// EZD-1104a (board S15f "If the worker goes offline, renders switch to cloud automatically and a note shows on the
// Render screen."; vault/build/assumptions/EZD-1104a.md Settled "a note shows on the Render screen": one grey note
// line in the Render setup Generate area when Use local worker first is on and a connected worker is offline; wording
// row "The local worker is offline, so renders run in the cloud."). The tiers route sends workerOffline: true only
// then; the Generate area draws the note from it. Static markup on a stubbed route (CLAUDE.md rule 5).
// EZD-3144 (2.5D build spec "Render worker": "When no worker is online, jobs wait in the queue and the UI says so.";
// AC-EZD-3144-3): the route sends workerWaiting: true while the project has a Queued bundle render and no worker is
// online; the waiting note then shows in place of the cloud note, and goes when a later read says a worker is online.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { chooseAngle, INITIAL_SETUP, type RenderSetupState } from './angle';
import { createGenerate } from './generate';
import { GenerateButton } from './GenerateButton';
import type { SetupData } from './setup-data';
import type { TierCard } from './tiers';

const NOTE = 'The local worker is offline, so renders run in the cloud.';
// EZD-3144: wording for Josh (vault/build/assumptions/EZD-3144.md).
const WAITING = 'No render worker is online. Queued renders wait and start when one connects.';
const TIERS: TierCard[] = [{ tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06 }];

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const data: SetupData = {
  get: () => ({
    views: { status: 'ready', list: [] },
    photos: { status: 'ready', list: [], canUpload: false },
    upload: { status: 'idle' },
  }),
  subscribe: () => () => {},
  loadViews: async () => {},
  loadPhotos: async () => {},
  upload: async () => {},
  refreshPhoto: async () => {},
};

async function drawn(answer: Record<string, unknown> | (() => Record<string, unknown>), waitPollMs?: number) {
  const store = createValueStore<RenderSetupState>(
    chooseAngle(INITIAL_SETUP, { kind: 'view', cameraViewId: 'v1', name: 'Kitchen' }),
  );
  const g = createGenerate({
    projectId: 'p1',
    setup: store,
    data,
    fetchImpl: (async () => Response.json(typeof answer === 'function' ? answer() : answer)) as typeof fetch,
    retryDelaysMs: [],
    ...(waitPollMs === undefined ? {} : { waitPollMs }),
  });
  await g.loadTiers();
  const draw = () => html(<GenerateButton setup={store} generate={g} />);
  return { g, out: draw(), draw };
}

describe('EZD-1104a the Render screen note when the local worker is offline', () => {
  it('shows one note line above Generate when the route says the worker is offline; Generate stays on', async () => {
    const { g, out } = await drawn({ tiers: TIERS, workerOffline: true });
    expect(g.get().workerOffline).toBe(true);
    expect(out).toContain('data-testid="render-generate-worker-offline"');
    expect(out).toContain(NOTE);
    expect(out).not.toContain(WAITING);
    const button = /<button[^>]*data-testid="render-generate"[^>]*>/.exec(out)?.[0] ?? '';
    expect(button).not.toContain('disabled');
  });

  it('shows no note when the key is absent (switch off, no worker, or the worker is connected)', async () => {
    const { g, out } = await drawn({ tiers: TIERS });
    expect(g.get().workerOffline).toBe(false);
    expect(out).not.toContain(NOTE);
    expect(out).not.toContain(WAITING);
  });
});

describe('EZD-3144 AC-EZD-3144-3 the waiting note while a render is Queued and no worker is online', () => {
  it('shows the waiting note and not the cloud note; Generate stays on', async () => {
    const { g, out } = await drawn({ tiers: TIERS, workerOffline: true, workerWaiting: true });
    expect(g.get().workerWaiting).toBe(true);
    expect(out).toContain('data-testid="render-generate-worker-waiting"');
    expect(out).toContain(WAITING);
    expect(out).not.toContain(NOTE);
    expect(out).not.toContain('data-testid="render-generate-worker-offline"');
    const button = /<button[^>]*data-testid="render-generate"[^>]*>/.exec(out)?.[0] ?? '';
    expect(button).not.toContain('disabled');
  });

  it('shows the waiting note when no worker was ever connected (no cloud-note key)', async () => {
    const { out } = await drawn({ tiers: TIERS, workerWaiting: true });
    expect(out).toContain(WAITING);
    expect(out).not.toContain(NOTE);
  });

  it('the note goes when a later read says a worker is online', async () => {
    let online = false;
    const { g, out, draw } = await drawn(
      () => (online ? { tiers: TIERS } : { tiers: TIERS, workerWaiting: true }),
      5,
    );
    expect(out).toContain(WAITING);
    const off = g.subscribe(() => {});
    try {
      online = true;
      await vi.waitFor(() => expect(g.get().workerWaiting).toBe(false), { timeout: 2000, interval: 5 });
      const after = draw();
      expect(after).not.toContain(WAITING);
      expect(after).not.toContain(NOTE);
    } finally {
      off();
    }
  });

  it('reads again only while the note shows and the Generate area is subscribed', async () => {
    let reads = 0;
    const { g } = await drawn(() => {
      reads += 1;
      return { tiers: TIERS, workerWaiting: true };
    }, 5);
    expect(reads).toBe(1);
    // Nobody subscribed: no re-read.
    await new Promise((r) => setTimeout(r, 30));
    expect(reads).toBe(1);
    const off = g.subscribe(() => {});
    await vi.waitFor(() => expect(reads).toBeGreaterThan(1), { timeout: 2000, interval: 5 });
    off();
    const stopped = reads;
    await new Promise((r) => setTimeout(r, 30));
    expect(reads).toBeLessThanOrEqual(stopped + 1);
  });
});

// EZD-2240 (AC-EZD-2240-3): where the waiting note shows, a member with Settings > Render worker's switch (the route's
// workerSetupLink) has a link there; others see the note as today.
describe('EZD-2240 AC-EZD-2240-3 the waiting note links to Settings > Render worker', () => {
  // EZD-2240: wording for Josh (vault/build/assumptions/EZD-2240.md).
  const LINK = 'Connect a render worker';

  it('with workerSetupLink the note has the link to /settings/render-worker', async () => {
    const { g, out } = await drawn({ tiers: TIERS, workerWaiting: true, workerSetupLink: true });
    expect(g.get().workerSetupLink).toBe(true);
    expect(out).toContain(WAITING);
    const link = /<a[^>]*data-testid="render-generate-worker-link"[^>]*>([^<]*)<\/a>/.exec(out);
    expect(link?.[0]).toContain('href="/settings/render-worker"');
    expect(link?.[1]).toBe(LINK);
  });

  it('without it the note is as today, with no link', async () => {
    const { out } = await drawn({ tiers: TIERS, workerWaiting: true });
    expect(out).toContain(WAITING);
    expect(out).not.toContain('render-generate-worker-link');
    expect(out).not.toContain(LINK);
  });

  it('the link never shows without the waiting note', async () => {
    const { out } = await drawn({ tiers: TIERS, workerOffline: true, workerSetupLink: true });
    expect(out).not.toContain('render-generate-worker-link');
  });
});
