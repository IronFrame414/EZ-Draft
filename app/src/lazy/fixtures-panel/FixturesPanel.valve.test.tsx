// EZD-662 (phase-57 EZD-662 "A Valves section in the Fixtures panel: Backflow preventer (RPZ, double check, pressure
// vacuum breaker, atmospheric vacuum breaker), Mixing valve, Gas pressure regulator, Backwater valve, Air admittance
// valve ... with serves (potable, irrigation) for backflow devices"; wording: vault/build/assumptions/EZD-662.md Settled
// "Layer and wording"; the hint: Open row).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { fixtureChoice, type FixtureChoice } from '../../editor/tools/fixture-tool';
import { valveChoice } from '../../editor/tools/valve-tool';
import { elements } from '../../../test-harness/projects-markup';
import { FixturesPanel } from './FixturesPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );
const panel = (choice: FixtureChoice) => html(<FixturesPanel choice={choice} onChoose={() => {}} />);
const section = (s: string) => elements(s, 'valves-section')[0]!.inner;

const ITEMS = [
  ['rpz', 'RPZ'],
  ['double_check', 'Double check'],
  ['pvb', 'Pressure vacuum breaker'],
  ['avb', 'Atmospheric vacuum breaker'],
  ['mixing', 'Mixing valve'],
  ['gas_regulator', 'Gas pressure regulator'],
  ['backwater', 'Backwater valve'],
  ['aav', 'Air admittance valve'],
] as const;

describe('EZD-662 Fixtures panel Valves', () => {
  it('lists the backflow preventers under Backflow preventer, then the other four, none pressed, no Serves', () => {
    const s = section(panel(fixtureChoice('toilet')));
    expect(s).toContain('>Valves</h3>');
    expect(s).toContain('Backflow preventer');
    let last = -1;
    for (const [k, label] of ITEMS) {
      const at = s.indexOf(`aria-pressed="false" data-testid="fixture-kind-valve-${k}">${label}</button>`);
      expect(at, k).toBeGreaterThan(last);
      last = at;
    }
    expect(s).not.toContain('data-testid="valve-serves"');
    expect(s).not.toContain('data-testid="valve-hint"');
  });

  it('a chosen RPZ is pressed alone, with Serves set to Potable and the hint', () => {
    const s = panel(valveChoice('rpz'));
    expect(s).toContain('aria-pressed="true" data-testid="fixture-kind-valve-rpz"');
    expect(s.match(/aria-pressed="true"/g)).toHaveLength(1);
    const v = section(s);
    expect(v).toMatch(/<option value="potable" selected="">Potable<\/option>/);
    expect(v).toContain('>Irrigation</option>');
    expect(v).toContain('Click to place it on the plan.');
  });

  it('a chosen mixing valve has no Serves', () => {
    const v = section(panel(valveChoice('mixing')));
    expect(v).toContain('aria-pressed="true" data-testid="fixture-kind-valve-mixing"');
    expect(v).not.toContain('data-testid="valve-serves"');
  });
});
