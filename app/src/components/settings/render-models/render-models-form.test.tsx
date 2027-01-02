// EZD-1102 (S15f; board S15fRender; AC-EZD-1102-1). Renders the Render models page inside MessagesProvider >
// StateHost > UnsavedChangesProvider as code-edition-form.test.tsx does. Expected values: board S15fRender (Tiers
// Fast / Standard / Photoreal with "Run fast renders" etc., Model, Output, Cost per render, Runs on; Render
// allowance with "No hard limit", Allowance amount, Auto-refill amount; footer note "Dollar figures shown with See
// company costs only"; the pending note), S15f Controls (Save disabled with no edits), S15f Validation (each tier
// must have a model) and 13b R2 (no dollar figure without See company costs).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/render-models',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import { MessagesProvider } from '../../../lib/messages';
import {
  availableModels,
  runsLocalFirst,
  type RenderModelsSettings,
  type WorkerSummary,
} from '../../../lib/render-settings/models';
import { catalogFor } from '../../../server/messages/catalog';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import {
  RenderModelsLoadError,
  RenderModelsPage,
  changedKeys,
  formOf,
  parseDollarsText,
  patchOf,
} from './RenderModelsForm';
import Loading from '../../../app/(office)/settings/render-models/loading';
import { WorkerCard, workerStatus } from './WorkerCard';

const render = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>
        <UnsavedChangesProvider draftScope="m1">{el}</UnsavedChangesProvider>
      </StateHost>
    </MessagesProvider>,
  );
const openTag = (html: string, testId: string) =>
  new RegExp(`<[a-z]+\\b[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? null;
const isDisabled = (tag: string | null) => /\sdisabled(=""|\s|>|\/)/.test(tag ?? '');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

const MODELS = availableModels(true);
const EMPTY: RenderModelsSettings = {
  tiers: [
    { tier: 'fast', model: null, costUsdPerRender: null },
    { tier: 'standard', model: null, costUsdPerRender: null },
    { tier: 'photoreal', model: null, costUsdPerRender: null },
  ],
  models: MODELS,
  costs: true,
  allowance: null,
};
const SET: RenderModelsSettings = {
  tiers: [
    { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k', costUsdPerRender: 0.03 },
    { tier: 'standard', model: 'gemini-3.1-flash-image-1k', costUsdPerRender: 0.06 },
    { tier: 'photoreal', model: 'gemini-3.1-flash-image-4k', costUsdPerRender: 0.14 },
  ],
  models: MODELS,
  costs: true,
  // The board's example: $7.50 used of $50.00, refilled Oct 9.
  allowance: { amountUsd: 50, balanceUsd: 42.5, refillAmountUsd: 50, lastRefilledAt: '2026-10-09T15:00:00Z' },
};
const NO_COSTS: RenderModelsSettings = {
  tiers: SET.tiers.map(({ tier, model }) => ({ tier, model })),
  models: MODELS,
  costs: false,
};

describe('EZD-1102 Render models page markup', () => {
  it('shows the board tiers, columns, allowance card and notes; Save is off with no edits', () => {
    const html = render(<RenderModelsPage initial={SET} />);
    const plain = text(html);
    expect(html).toContain('data-settings-page="render_models"');
    for (const s of [
      'Render models',
      'Tiers',
      'Who can run each tier is set per role in Users + permissions',
      'Fast',
      'Run fast renders',
      'Standard',
      'Run standard renders',
      'Photoreal',
      'Run photoreal renders',
      'Model',
      'Output',
      'Cost per render',
      'Runs on',
      'Default models per tier are pending the render test (3 past jobs through 3 to 4 models). Target under $0.25 per render on every tier.',
      'Render allowance',
      'No hard limit',
      'Used since refill on Oct 9',
      '$7.50',
      '$50.00',
      '$42.50 left',
      'Allowance amount',
      'Auto-refill amount',
      'Dollar figures shown with See company costs only',
    ]) {
      expect(plain, s).toContain(s);
    }
    const tiers = [...html.matchAll(/data-tier="([a-z]+)"/g)].map((m) => m[1]);
    expect(tiers).toEqual(['fast', 'standard', 'photoreal']);
    expect(openTag(html, 'render-models-fast-cost')).toContain('value="0.03"');
    expect(openTag(html, 'render-models-amount')).toContain('value="50.00"');
    expect(/data-testid="render-models-photoreal-output"[^>]*>([^<]*)</.exec(html)?.[1]).toBe('4K');
    expect(/data-testid="render-models-fast-output"[^>]*>([^<]*)</.exec(html)?.[1]).toBe('1K');
    expect(isDisabled(openTag(html, 'render-models-save'))).toBe(true);
    expect(isDisabled(openTag(html, 'render-models-discard'))).toBe(true);
  });

  it('with no models chosen every select starts on "Choose a model"; the model list is the offered list', () => {
    const html = render(<RenderModelsPage initial={EMPTY} />);
    const select = /<select[^>]*data-testid="render-models-fast-model"[^>]*>([\s\S]*?)<\/select>/.exec(html)![1];
    const options = [...select.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
    expect(options[0]).toEqual(['', 'Choose a model']);
    expect(options.slice(1).map((o) => o[0])).toEqual(MODELS.map((m) => m.key));
    expect(text(html)).toContain('No allowance set yet. Renders still run.');
  });

  it('without See company costs no dollar figure or allowance card is drawn', () => {
    const html = render(<RenderModelsPage initial={NO_COSTS} />);
    const plain = text(html);
    expect(plain).not.toContain('Cost per render');
    expect(plain).not.toContain('Render allowance');
    expect(html).not.toContain('data-testid="render-models-fast-cost"');
    expect(html).not.toContain('data-testid="render-models-amount"');
    expect(plain).toContain('Dollar figures shown with See company costs only');
  });

  it('AC-EZD-1102-1: Save is refused until every tier has a model', () => {
    const form = formOf(EMPTY);
    form.tiers.fast.model = 'gemini-3.1-flash-lite-image-1k';
    form.tiers.standard.model = 'gemini-3.1-flash-image-1k';
    expect(changedKeys(formOf(EMPTY), form)).toEqual(['fast_model', 'standard_model']);
    expect(patchOf(form, true, false)).toEqual({ ok: false, problem: 'tier_model_required' });
    form.tiers.photoreal.model = 'gemini-3.1-flash-image-4k';
    expect(patchOf(form, true, false)).toEqual({
      ok: true,
      patch: {
        tiers: [
          { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k', costUsdPerRender: null },
          { tier: 'standard', model: 'gemini-3.1-flash-image-1k', costUsdPerRender: null },
          { tier: 'photoreal', model: 'gemini-3.1-flash-image-4k', costUsdPerRender: null },
        ],
      },
    });
  });

  it('dollars: costs and the allowance are sent only with See company costs; amounts must be positive', () => {
    const form = formOf(SET);
    expect(patchOf(form, false, false)).toEqual({
      ok: true,
      patch: { tiers: NO_COSTS.tiers.map((t) => ({ ...t, model: t.model! })) },
    });
    form.amount = '60';
    expect(changedKeys(formOf(SET), form)).toEqual(['amount']);
    const p = patchOf(form, true, true);
    expect(p.ok && p.patch.allowance).toEqual({ amountUsd: 60, refillAmountUsd: 50 });
    form.refill = '0';
    expect(patchOf(form, true, true)).toEqual({ ok: false, problem: 'allowance_invalid' });
    form.refill = '50';
    form.tiers.fast.cost = '0.035';
    expect(patchOf(form, true, true)).toEqual({ ok: false, problem: 'cost_invalid' });
    expect(parseDollarsText('$1,250.50')).toBe(1250.5);
    expect(parseDollarsText('')).toBeNull();
    expect(parseDollarsText('abc')).toBe('invalid');
  });

  it('loading shows skeletons; a failed load shows the error with Retry', () => {
    expect(render(<Loading />)).toContain('data-testid="render-models-loading"');
    const err = render(<RenderModelsLoadError />);
    expect(err).toContain('data-testid="render-models-load-error"');
    expect(text(err)).toContain("Couldn't load render model settings.");
  });
});

// EZD-2038 (AC-EZD-2038-2; Q-0917; S15f Controls "Standard: Gemini 3.1 Flash Image 1K, Flux Kontext pro; about $0.04 to
// $0.07" and "Photoreal: ... Flux Kontext max ...; about $0.08 to $0.15+"; board S15fRender shows "Flux Kontext max" in
// the Photoreal select). The costs are the low ends of the S15f ranges.
describe('EZD-2038 Flux Kontext in the tier selects', () => {
  const FLUX: RenderModelsSettings = {
    ...SET,
    tiers: [
      { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k', costUsdPerRender: 0.03 },
      { tier: 'standard', model: 'flux-kontext-pro-1k', costUsdPerRender: 0.04 },
      { tier: 'photoreal', model: 'flux-kontext-max-1k', costUsdPerRender: 0.08 },
    ],
  };
  const options = (html: string, tier: string) => {
    const select = new RegExp(`<select[^>]*data-testid="render-models-${tier}-model"[^>]*>([\\s\\S]*?)</select>`).exec(
      html,
    )![1];
    return [...select.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)<\/option>/g)].map((m) => ({
      value: m[1],
      selected: /selected/.test(m[2]),
      label: m[3],
    }));
  };

  it('AC-EZD-2038-2: Standard and Photoreal offer Flux Kontext pro and max with their cost per render', () => {
    const html = render(<RenderModelsPage initial={FLUX} />);
    for (const tier of ['standard', 'photoreal']) {
      const labels = options(html, tier).map((o) => o.label);
      expect(labels, tier).toContain('Flux Kontext pro');
      expect(labels, tier).toContain('Flux Kontext max');
    }
    expect(options(html, 'standard').find((o) => o.selected)?.label).toBe('Flux Kontext pro');
    expect(options(html, 'photoreal').find((o) => o.selected)?.label).toBe('Flux Kontext max');
    expect(openTag(html, 'render-models-standard-cost')).toContain('value="0.04"');
    expect(openTag(html, 'render-models-photoreal-cost')).toContain('value="0.08"');
    expect(/data-testid="render-models-photoreal-output"[^>]*>([^<]*)</.exec(html)?.[1]).toBe('1K');

    const form = formOf(FLUX);
    expect(patchOf(form, true, false)).toEqual({
      ok: true,
      patch: {
        tiers: [
          { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k', costUsdPerRender: 0.03 },
          { tier: 'standard', model: 'flux-kontext-pro-1k', costUsdPerRender: 0.04 },
          { tier: 'photoreal', model: 'flux-kontext-max-1k', costUsdPerRender: 0.08 },
        ],
      },
    });
  });
});

// EZD-1117 (board S15f: banner "Allowance refilled Oct 9, 2026 · +$50.00 added when the balance reached $0.00. Josh
// Bishop notified in app and by email.", Tiers column "This period" "41 · $0.42", "160 renders · $7.50" under the bar,
// "Refill history" "Oct 9, 2026 +$50.00", "Sep 22, 2026 +$50.00"; vault/build/assumptions/EZD-1117.md Settled "Used
// this period, per-tier This period, Refill history").
describe('EZD-1117 Render models spend', () => {
  const SPENT: RenderModelsSettings = {
    ...SET,
    spend: {
      tiers: {
        fast: { count: 41, spentUsd: 0.42 },
        standard: { count: 100, spentUsd: 5.2 },
        photoreal: { count: 19, spentUsd: 1.88 },
      },
      used: { count: 160, spentUsd: 7.5 },
      refills: [
        { at: '2026-10-09T15:00:00Z', refillUsd: 50, notified: ['Josh Bishop'] },
        { at: '2026-09-22T15:00:00Z', refillUsd: 50, notified: ['Josh Bishop'] },
      ],
    },
  };

  it('the refilled banner, This period per tier, the period total and the refill history', () => {
    const html = render(<RenderModelsPage initial={SPENT} />);
    const plain = text(html);
    expect(html).toContain('data-testid="render-models-refilled"');
    expect(plain).toContain(
      'Allowance refilled Oct 9, 2026 · +$50.00 added when the balance reached $0.00. Josh Bishop notified in app and by email.',
    );
    expect(plain).toContain('This period');
    expect(text(html.slice(html.indexOf('render-models-fast-period')))).toMatch(/^[^<]*?41 · \$0\.42/);
    expect(plain).toContain('41 · $0.42');
    expect(plain).toContain('100 · $5.20');
    expect(plain).toContain('19 · $1.88');
    expect(plain).toContain('160 renders · $7.50');
    expect(html).toContain('data-testid="render-models-refill-history"');
    expect(plain).toContain('Refill history Oct 9, 2026 +$50.00 Sep 22, 2026 +$50.00');
  });

  it('no banner and no history before the first refill; one render reads "1 render"', () => {
    const html = render(
      <RenderModelsPage
        initial={{
          ...SPENT,
          spend: { ...SPENT.spend!, used: { count: 1, spentUsd: 0.06 }, refills: [] },
        }}
      />,
    );
    expect(html).not.toContain('render-models-refilled');
    expect(html).not.toContain('render-models-refill-history');
    expect(text(html)).toContain('1 render · $0.06');
  });

  it('right after the worked-example refill the bar reads this period: $0.00 / $50.00, $49.98 left', () => {
    const html = render(
      <RenderModelsPage
        initial={{
          ...SPENT,
          allowance: { amountUsd: 50, balanceUsd: 49.98, refillAmountUsd: 50, lastRefilledAt: '2026-10-09T15:00:00Z' },
          spend: { ...SPENT.spend!, used: { count: 0, spentUsd: 0 } },
        }}
      />,
    );
    const plain = text(html);
    expect(plain).toContain('$0.00 / $50.00');
    expect(plain).toContain('$49.98 left');
    expect(plain).toContain('0 renders · $0.00');
  });

  it('without See company costs: no banner, no This period, no history', () => {
    const html = render(<RenderModelsPage initial={NO_COSTS} />);
    expect(html).not.toContain('render-models-refilled');
    expect(text(html)).not.toContain('This period');
    expect(html).not.toContain('render-models-refill-history');
  });
});

// EZD-1104a (board S15fRender Local render worker; vault/build/assumptions/EZD-1104a.md Settled "The S15f Local
// render worker card", "Card numbers", "Runs on per tier", "A stub runner must never take production renders" and the
// wording rows). Expected text: the board ("Local render worker", "Connected", "Last job", "Queue", "1 waiting",
// "Local jobs this period", "60 of 160", "Cloud fallback this period", "100 · $7.50", "Use local worker first",
// "Connect worker", "Copy token", "Local first", the subtitle's worker clause) and the Settled wording.
describe('EZD-1104a Local render worker card', () => {
  const NOW = new Date('2026-10-20T12:00:00Z');
  const CONNECTED: WorkerSummary = {
    worker: {
      name: 'Office workstation',
      gpuLabel: 'RTX 4090',
      gpuMemoryGb: 24,
      workerVersion: '1.0',
      runner: 'comfyui',
      tiers: ['fast', 'standard'],
      routable: true,
      lastHeartbeatAt: '2026-10-20T11:59:40Z',
      connected: true,
    },
    company: 'Worth Properties',
    localFirst: true,
    timeoutMinutes: 2,
    lastJob: { finishedAt: '2026-10-20T11:56:00Z', tier: 'standard' },
    queue: 1,
    localJobs: 60,
    periodRenders: 160,
    cloudRuns: 100,
    cloudUsd: 7.5,
  };

  it('the board card: status, worker row, numbers, switch, note, buttons and the shown-once line', () => {
    const html = render(<WorkerCard initial={CONNECTED} costs readOnly={false} now={NOW} />);
    const plain = text(html);
    for (const s of [
      'Local render worker',
      'Connected',
      'Office workstation',
      'RTX 4090 · 24 GB · worker v1.0',
      'Last job',
      '4 min ago · Standard',
      'Queue',
      '1 waiting',
      'Local jobs this period',
      '60 of 160',
      'Cloud fallback this period',
      '100 · $7.50',
      'Use local worker first',
      'Jobs go to the worker; cloud API runs them when it is offline or busy',
      'If the worker goes offline, renders switch to cloud automatically and a note shows on the Render screen.',
      'Connect worker',
      'Copy token',
      'The token is shown once. Paste it into the worker app on the office PC to link it to Worth Properties.',
    ]) {
      expect(plain, s).toContain(s);
    }
    expect(openTag(html, 'render-worker-status')).toContain('data-status="connected"');
    expect(openTag(html, 'render-worker-local-first')).toContain('aria-checked="true"');
    // No token yet: Copy token is off until Connect worker made one.
    expect(isDisabled(openTag(html, 'render-worker-copy'))).toBe(true);
    expect(isDisabled(openTag(html, 'render-worker-connect'))).toBe(false);
  });

  it('without See company costs the Cloud fallback line has no dollars', () => {
    const noCosts: WorkerSummary = { ...CONNECTED };
    delete noCosts.cloudUsd;
    const html = render(<WorkerCard initial={noCosts} costs={false} readOnly={false} now={NOW} />);
    expect(text(html)).toContain('Cloud fallback this period 100 ');
    expect(html).not.toContain('$');
  });

  it('status: Offline past the timeout, Not connected with no worker, Connected · stub runner when unroutable', () => {
    const offline = { ...CONNECTED, worker: { ...CONNECTED.worker!, connected: false } };
    expect(workerStatus(offline)).toBe('offline');
    expect(text(render(<WorkerCard initial={offline} costs readOnly={false} now={NOW} />))).toContain(
      'Offline',
    );
    const none = { ...CONNECTED, worker: null, lastJob: null };
    const noneHtml = text(render(<WorkerCard initial={none} costs readOnly={false} now={NOW} />));
    expect(noneHtml).toContain('Not connected');
    expect(noneHtml).toContain('No worker connected yet. Connect one to render on the office PC.');
    const stub = { ...CONNECTED, worker: { ...CONNECTED.worker!, runner: 'stub', routable: false } };
    expect(workerStatus(stub)).toBe('connected_stub');
    expect(text(render(<WorkerCard initial={stub} costs readOnly={false} now={NOW} />))).toContain(
      'Connected · stub runner',
    );
  });

  it('Runs on: Local first for the tiers a connected worker serves with the switch on; else Cloud', () => {
    const html = render(<RenderModelsPage initial={{ ...SET, worker: CONNECTED }} />);
    const cell = (tier: string) =>
      text(new RegExp(`data-testid="render-models-${tier}-runs-on"[^>]*>(.*?)</td>`).exec(html)?.[1] ?? '');
    expect(cell('fast').trim()).toBe('Local first');
    expect(cell('standard').trim()).toBe('Local first');
    expect(cell('photoreal').trim()).toBe('Cloud');
    // EZD-2240 (AC-EZD-2240-2): the worker card is shown in one place only, Settings > Render worker, so this page has
    // neither the card nor the subtitle's worker clause.
    expect(text(html)).toContain(
      'Pick the model behind each tier and set the company render allowance. All costs in dollars.',
    );
    expect(html).not.toContain('data-testid="render-worker-card"');

    for (const s of [
      { ...CONNECTED, localFirst: false },
      { ...CONNECTED, worker: { ...CONNECTED.worker!, connected: false } },
      { ...CONNECTED, worker: { ...CONNECTED.worker!, routable: false } },
    ]) {
      expect(runsLocalFirst(s, 'fast')).toBe(false);
    }
    expect(runsLocalFirst(undefined, 'fast')).toBe(false);
  });
});

// EZD-1714 (Q-0372 "Settings Render models shows credits used, carried over and left, and extras this month in dollars";
// "provider cost is shown only to the operator"; AC-EZD-1714-4, -5): a company on credits sees its credits and no
// provider cost; a trialing company the notice; Worth Properties (no `credits`) the page as before.
describe('EZD-1714 Render models credits', () => {
  const ON_CREDITS: RenderModelsSettings = {
    ...NO_COSTS,
    credits: {
      mode: 'credits',
      granted: 100,
      carriedOver: 30,
      used: 42,
      left: 88,
      held: 2,
      extraCount: 3,
      extraUsd: 7,
    },
  };

  it('AC-EZD-1714-5 credits used, carried over and left, and extras this month in dollars; no cost per render', () => {
    const html = render(<RenderModelsPage initial={ON_CREDITS} />);
    const plain = text(html);
    expect(html).toContain('data-testid="render-models-credits"');
    for (const s of [
      'Render credits',
      '100 credits a month',
      'Used this month',
      '42 / 130',
      '88 left',
      'Carried over from last month: 30',
      'Extras this month: 3 renders · $7.00',
    ])
      expect(plain).toContain(s);
    expect(html).not.toContain('data-testid="render-models-allowance"');
    expect(plain).not.toContain('Cost per render');
  });

  it('AC-EZD-1714-5 without See company costs the extras show as a count only', () => {
    const noUsd = { ...ON_CREDITS.credits } as Record<string, unknown>;
    delete noUsd.extraUsd;
    const plain = text(render(<RenderModelsPage initial={{ ...ON_CREDITS, credits: noUsd as RenderModelsSettings['credits'] }} />));
    expect(plain).toContain('Extras this month: 3 renders');
    expect(plain).not.toContain('$7.00');
  });

  it('AC-EZD-1714-4 the trial shows the notice; Worth Properties shows no credits', () => {
    const trial = text(render(<RenderModelsPage initial={{ ...NO_COSTS, credits: { mode: 'trial' } }} />));
    expect(trial).toContain(
      "Renders aren't included in the free trial. They start when your paid plan begins.",
    );
    expect(render(<RenderModelsPage initial={SET} />)).not.toContain('render-models-credits');
  });
});
