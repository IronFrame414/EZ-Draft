// EZD-645 (phase-57 EZD-645 "A Stairs and rails section in the Fixtures panel with Stair"; wording:
// vault/build/assumptions/EZD-645.md Settled "Fixtures panel section Stairs and rails; item Stair"; hint: Open row).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { fixtureChoice, stairChoice, type FixtureChoice } from '../../editor/tools/fixture-tool';
import { FixturesPanel } from './FixturesPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const panel = (choice: FixtureChoice) =>
  html(<FixturesPanel choice={choice} onChoose={() => {}} />);

describe('EZD-645 Fixtures panel Stairs and rails', () => {
  it('lists Stair under Stairs and rails, with no hint until it is chosen', () => {
    const s = panel(fixtureChoice('toilet'));
    expect(s).toMatch(/data-testid="stairs-section"><h3[^>]*>Stairs and rails<\/h3>/);
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-stair">Stair</);
    expect(s).not.toContain('data-testid="stair-hint"');
  });

  it('a chosen stair is pressed, alone, with the two-click hint', () => {
    const s = panel(stairChoice());
    expect(s).toContain('aria-pressed="true" data-testid="fixture-kind-stair"');
    expect(s.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(s).toContain('Click the bottom nosing, then click the direction going up.');
  });
});
