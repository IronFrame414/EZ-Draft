// EZD-659 (phase-57 EZD-659 "A Pools and spas section in the Fixtures panel: Pool and Spa or hot tub"; wording:
// vault/build/assumptions/EZD-659.md Settled "Section Pools and spas; Pool, Spa or hot tub"; hint: Open row).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { fixtureChoice, poolChoice, type FixtureChoice } from '../../editor/tools/fixture-tool';
import { FixturesPanel } from './FixturesPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const panel = (choice: FixtureChoice) =>
  html(<FixturesPanel choice={choice} onChoose={() => {}} />);

describe('EZD-659 Fixtures panel Pools and spas', () => {
  it('lists Pool and Spa or hot tub under Pools and spas, with no hint until one is chosen', () => {
    const s = panel(fixtureChoice('toilet'));
    expect(s).toContain('Pools and spas');
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-pool">Pool</);
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-spa">Spa or hot tub</);
    expect(s).not.toContain('data-testid="pool-hint"');
  });

  it('a chosen spa is pressed, alone, with the drag hint', () => {
    const s = panel(poolChoice('spa'));
    expect(s).toContain('aria-pressed="true" data-testid="fixture-kind-spa"');
    expect(s.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(s).toContain('Drag from corner to corner of the inside wall.');
  });
});
