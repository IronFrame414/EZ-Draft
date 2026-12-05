// EZD-653 (phase-57 EZD-653 "A Fireplaces section in the Fixtures panel: Masonry fireplace, Factory-built fireplace,
// Masonry heater"; wording: vault/build/assumptions/EZD-653.md Settled "Section Fireplaces; Masonry fireplace,
// Factory-built fireplace, Masonry heater"; hint: Open row).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { fireplaceChoice, fixtureChoice, type FixtureChoice } from '../../editor/tools/fixture-tool';
import { FixturesPanel } from './FixturesPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const panel = (choice: FixtureChoice) => html(<FixturesPanel choice={choice} onChoose={() => {}} />);

describe('EZD-653 Fixtures panel Fireplaces', () => {
  it('lists the three fireplaces under Fireplaces, with no hint until one is chosen', () => {
    const s = panel(fixtureChoice('toilet'));
    expect(s).toMatch(/data-testid="fireplaces-section"><h3[^>]*>Fireplaces<\/h3>/);
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-fireplace-masonry">Masonry fireplace</);
    expect(s).toMatch(
      /aria-pressed="false" data-testid="fixture-kind-fireplace-factory_built">Factory-built fireplace</,
    );
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-fireplace-masonry_heater">Masonry heater</);
    expect(s).not.toContain('data-testid="fireplace-hint"');
  });

  it('a chosen fireplace is pressed, alone, with the wall hint', () => {
    const s = panel(fireplaceChoice('masonry_heater'));
    expect(s).toContain('aria-pressed="true" data-testid="fixture-kind-fireplace-masonry_heater"');
    expect(s.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(s).toContain('Click on a wall to place the fireplace against it.');
  });
});
