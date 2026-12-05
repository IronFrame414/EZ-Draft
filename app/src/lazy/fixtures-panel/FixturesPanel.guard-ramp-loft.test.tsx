// EZD-647 (phase-57 EZD-647 "In the Stairs and rails section: Guard ..., Ramp ... and Loft ..."; wording:
// vault/build/assumptions/EZD-647.md Settled "Items Guard, Ramp, Loft"; hints: Open wording row).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import {
  fixtureChoice,
  stairsRailsChoice,
  type FixtureChoice,
} from '../../editor/tools/fixture-tool';
import { FixturesPanel } from './FixturesPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const panel = (choice: FixtureChoice) =>
  html(<FixturesPanel choice={choice} onChoose={() => {}} />);

describe('EZD-647 Fixtures panel Guard, Ramp and Loft', () => {
  it('lists Stair, Guard, Ramp and Loft in that order under Stairs and rails, with no hint until one is chosen', () => {
    const s = panel(fixtureChoice('toilet'));
    const section = s.slice(s.indexOf('data-testid="stairs-section"'));
    const order = ['stair', 'guard', 'ramp', 'loft'].map((k) =>
      section.indexOf(`data-testid="fixture-kind-${k}"`),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-guard">Guard</);
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-ramp">Ramp</);
    expect(s).toMatch(/aria-pressed="false" data-testid="fixture-kind-loft">Loft</);
    for (const k of ['guard', 'ramp', 'loft']) expect(s).not.toContain(`data-testid="${k}-hint"`);
  });

  it('a chosen item is pressed, alone, with its hint', () => {
    const hints = {
      guard: 'Click points along the open edge, then double-click to end.',
      ramp: 'Drag the bottom edge, then click how far up the ramp runs.',
      loft: 'Drag the loft inside a room.',
    } as const;
    for (const k of ['guard', 'ramp', 'loft'] as const) {
      const s = panel(stairsRailsChoice(k));
      expect(s).toContain(`aria-pressed="true" data-testid="fixture-kind-${k}"`);
      expect(s.match(/aria-pressed="true"/g)).toHaveLength(1);
      expect(s).toContain(`data-testid="${k}-hint">${hints[k]}</p>`);
    }
  });
});
