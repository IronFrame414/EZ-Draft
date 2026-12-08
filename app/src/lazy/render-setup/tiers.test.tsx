// EZD-1109 (AC-EZD-1109-1 "Without Run photoreal renders the Photoreal card is absent"; S08 Controls "Quality: Fast |
// 'Quick check · ~30 s', estimated $ cost.", "Quality: Standard | 'Client review · 2K · ~2 min' ... Selected in
// mockup.", "Quality: Photoreal | 'Sheets R1.0 · 4K · ~6 min'"; S08 Permissions "Controls a user lacks permission for
// are hidden"; board S08Render "$0.03", "$0.06", "$0.14", "Generate · $0.06"; vault/build/assumptions/EZD-1109.md Settled
// "Dollars without See company costs", "Tier with no model set"; EZD-1103 Open "Cost when the owner has not entered a
// price": $0). The tiers read for one member, the selected tier, the estimate and the cards as drawn (static markup: the
// unit project has no DOM).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { loadTierCards } from '../../server/renders/tier-estimate';
import { INITIAL_SETUP, type RenderSetupState } from './angle';
import { createGenerate } from './generate';
import { QualityPanel } from './QualityPanel';
import type { SetupData } from './setup-data';
import { estimateUsd, formatUsd, selectedTier, type TierCard } from './tiers';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

// The board's prices (sample data used as test numbers): Fast $0.03, Standard $0.06, Photoreal $0.14.
const ALL: TierCard[] = [
  { tier: 'fast', hasModel: true, outputSize: '1k', costUsd: 0.03 },
  { tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06 },
  { tier: 'photoreal', hasModel: true, outputSize: '4k', costUsd: 0.14 },
];

// A fake session client answering render_tier_model rows (the stub registry's models, EZD-1102).
function client(rows: Record<string, unknown>[]) {
  const asked: string[][] = [];
  const c = {
    from: () => ({
      select: () => ({
        in: async (_col: string, tiers: string[]) => {
          asked.push(tiers);
          return { data: rows.filter((r) => tiers.includes(r.tier as string)), error: null };
        },
      }),
    }),
  };
  return { c: c as never, asked };
}

const ROWS = [
  {
    tier: 'fast',
    provider: 'gemini',
    model_id: 'gemini-3.1-flash-lite-image',
    output_size: '1k',
    cost_usd_per_render: '0.03',
  },
  {
    tier: 'standard',
    provider: 'gemini',
    model_id: 'gemini-3.1-flash-image',
    output_size: '2k',
    cost_usd_per_render: '0.06',
  },
  {
    tier: 'photoreal',
    provider: 'gemini',
    model_id: 'gemini-3.1-flash-image',
    output_size: '4k',
    cost_usd_per_render: null,
  },
];

async function generateWith(cards: TierCard[]) {
  const fetchImpl = (async () => Response.json({ tiers: cards })) as typeof fetch;
  const g = createGenerate({
    projectId: 'p1',
    setup: createValueStore<RenderSetupState>(INITIAL_SETUP),
    data: {} as SetupData,
    fetchImpl,
  });
  await g.loadTiers();
  return g;
}

describe('EZD-1109 the tiers a member may run', () => {
  it('AC-EZD-1109-1 without Run photoreal renders no Photoreal tier is read or sent', async () => {
    const { c, asked } = client(ROWS);
    const cards = await loadTierCards(c, {
      canRun: (t) => t !== 'photoreal',
      costs: true,
      production: false,
    });
    expect(cards.map((x) => x.tier)).toEqual(['fast', 'standard']);
    expect(asked).toEqual([['fast', 'standard']]);
  });

  it('a member with no render switch gets no tiers and reads nothing', async () => {
    const { c, asked } = client(ROWS);
    expect(await loadTierCards(c, { canRun: () => false, costs: true, production: false })).toEqual(
      [],
    );
    expect(asked).toEqual([]);
  });

  it('Settled "Dollars without See company costs": no price key at all without it; a price not entered is $0', async () => {
    const { c } = client(ROWS);
    const without = await loadTierCards(c, { canRun: () => true, costs: false, production: false });
    for (const card of without) expect('costUsd' in card).toBe(false);
    const withCosts = await loadTierCards(c, {
      canRun: () => true,
      costs: true,
      production: false,
    });
    expect(withCosts.map((x) => x.costUsd)).toEqual([0.03, 0.06, 0]);
    expect(withCosts.map((x) => x.outputSize)).toEqual(['1k', '2k', '4k']);
  });

  it('Settled "Tier with no model set": the card is kept with no model', async () => {
    const { c } = client([ROWS[0]]);
    const cards = await loadTierCards(c, { canRun: () => true, costs: false, production: false });
    expect(cards).toEqual([
      { tier: 'fast', hasModel: true, outputSize: '1k' },
      { tier: 'standard', hasModel: false, outputSize: null },
      { tier: 'photoreal', hasModel: false, outputSize: null },
    ]);
  });
});

describe('EZD-1109 selected tier and estimate', () => {
  it('Standard is selected first (board), else the first tier offered; a pick wins while offered', () => {
    expect(selectedTier(ALL, null)?.tier).toBe('standard');
    expect(selectedTier([ALL[0], ALL[2]], null)?.tier).toBe('fast');
    expect(selectedTier(ALL, 'photoreal')?.tier).toBe('photoreal');
    expect(selectedTier([ALL[0]], 'photoreal')?.tier).toBe('fast');
    expect(selectedTier([], null)).toBeNull();
  });

  it('the estimate is the price per render times the image count, shown as the board writes it', () => {
    expect(formatUsd(estimateUsd(ALL[1], 1) as number)).toBe('$0.06');
    expect(formatUsd(estimateUsd(ALL[0], 3) as number)).toBe('$0.09');
    expect(formatUsd(estimateUsd(ALL[2], 4) as number)).toBe('$0.56');
    expect(estimateUsd({ tier: 'fast', hasModel: true, outputSize: '1k' }, 2)).toBeNull();
  });
});

describe('EZD-1109 the Quality cards', () => {
  it('AC-EZD-1109-1 with Fast and Standard only, the Photoreal card is absent', async () => {
    const out = html(<QualityPanel generate={await generateWith([ALL[0], ALL[1]])} />);
    expect(out).toContain('data-testid="render-tier-fast"');
    expect(out).toContain('data-testid="render-tier-standard"');
    expect(out).not.toContain('render-tier-photoreal');
    expect(out).not.toContain('Photoreal');
  });

  it('all three cards with the board text, time, resolution and price; Standard checked', async () => {
    const out = html(<QualityPanel generate={await generateWith(ALL)} />);
    expect(out).toContain('Quality');
    expect(out).toContain('Quick check · ~30 s');
    expect(out).toContain('Client review · 2K · ~2 min');
    expect(out).toContain('Sheets R1.0 · 4K · ~6 min');
    expect(out).toContain('$0.03');
    expect(out).toContain('$0.06');
    expect(out).toContain('$0.14');
    expect(out).toMatch(/aria-checked="true"[^>]*data-testid="render-tier-standard"/);
  });

  it('without See company costs no dollar figure is drawn', async () => {
    const cards = ALL.map(({ costUsd: _c, ...rest }) => rest);
    const out = html(<QualityPanel generate={await generateWith(cards)} />);
    expect(out).not.toContain('$');
    expect(out).toContain('data-testid="render-tier-photoreal"');
  });

  it('a tier with no model shows the Settings note', async () => {
    const out = html(
      <QualityPanel
        generate={await generateWith([{ tier: 'standard', hasModel: false, outputSize: null }])}
      />,
    );
    expect(out).toContain('data-testid="render-tier-no-model"');
    expect(out).toContain('Settings · Render models');
  });

  it('no tier the member may run: no Quality cards', async () => {
    const out = html(<QualityPanel generate={await generateWith([])} />);
    expect(out).not.toContain('render-quality');
    expect(out).not.toContain('render-tier-');
  });
});
