// EZD-1104a (board S15f "If the worker goes offline, renders switch to cloud automatically and a note shows on the
// Render screen."; vault/build/assumptions/EZD-1104a.md Settled "a note shows on the Render screen": one grey note
// line in the Render setup Generate area when Use local worker first is on and a connected worker is offline; wording
// row "The local worker is offline, so renders run in the cloud."). The tiers route sends workerOffline: true only
// then; the Generate area draws the note from it. Static markup on a stubbed route (CLAUDE.md rule 5).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { chooseAngle, INITIAL_SETUP, type RenderSetupState } from './angle';
import { createGenerate } from './generate';
import { GenerateButton } from './GenerateButton';
import type { SetupData } from './setup-data';
import type { TierCard } from './tiers';

const NOTE = 'The local worker is offline, so renders run in the cloud.';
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

async function drawn(answer: Record<string, unknown>) {
  const store = createValueStore<RenderSetupState>(
    chooseAngle(INITIAL_SETUP, { kind: 'view', cameraViewId: 'v1', name: 'Kitchen' }),
  );
  const g = createGenerate({
    projectId: 'p1',
    setup: store,
    data,
    fetchImpl: (async () => Response.json(answer)) as typeof fetch,
    retryDelaysMs: [],
  });
  await g.loadTiers();
  return { g, out: html(<GenerateButton setup={store} generate={g} />) };
}

describe('EZD-1104a the Render screen note when the local worker is offline', () => {
  it('shows one note line above Generate when the route says the worker is offline; Generate stays on', async () => {
    const { g, out } = await drawn({ tiers: TIERS, workerOffline: true });
    expect(g.get().workerOffline).toBe(true);
    expect(out).toContain('data-testid="render-generate-worker-offline"');
    expect(out).toContain(NOTE);
    const button = /<button[^>]*data-testid="render-generate"[^>]*>/.exec(out)?.[0] ?? '';
    expect(button).not.toContain('disabled');
  });

  it('shows no note when the key is absent (switch off, no worker, or the worker is connected)', async () => {
    const { g, out } = await drawn({ tiers: TIERS });
    expect(g.get().workerOffline).toBe(false);
    expect(out).not.toContain(NOTE);
  });
});
