// EZD-234 (AC-EZD-234-1, -2; Q-0704 05-screens "lists the fixtures and appliances in the fixture kind list. It has no
// Saved section"; S03 Validation). Markup through renderToStaticMarkup (L-020: the wrapper is MessagesProvider).
// Expected values: the 14 kinds of Q-0704 03-data-model, the four utility kinds, and lengths in the plan's
// feet-and-inches form (14" is 1' 2").
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import {
  ductChoice,
  fixtureChoice,
  utilityChoice,
  type FixtureChoice,
} from '../../editor/tools/fixture-tool';
import { FixturesPanel, UtilitiesToMove } from './FixturesPanel';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const panel = (choice: FixtureChoice) =>
  html(<FixturesPanel choice={choice} onChoose={() => {}} />);

describe('EZD-234 Fixtures panel', () => {
  it('lists the 16 fixture kinds and 4 utility kinds, the chosen one pressed, and the Saved section EZD-233 adds', () => {
    const s = panel(fixtureChoice('toilet'));
    const names = [
      'Toilet',
      'Lavatory',
      'Tub',
      'Shower (prefab)',
      'Sink',
      'Cooktop',
      'Range',
      'Hood',
      'Refrigerator',
      'Dishwasher',
      'Disposal',
      'Washer',
      'Dryer',
      'Water heater',
      'Shower head',
      'Shower handle',
      // EZD-665 (Q-0791): the panel lists every fixture kind.
      'Microwave',
      'Wall oven',
      'Electric',
      'Gas',
      'Water',
      'Drain',
    ];
    for (const n of names) expect(s, n).toContain(`>${n}</button>`);
    expect(s.match(/<button/g)).toHaveLength(73); // EZD-665: plus Microwave and Wall oven. EZD-662: plus the eight valve kinds. EZD-655: plus the twelve fuel-burning kinds. EZD-661: plus Floor drain. EZD-647: plus Guard, Ramp and Loft. EZD-653: plus the three fireplaces. EZD-645: plus Stair. EZD-659: plus Pool and Spa or hot tub. EZD-2044: plus Shower head and Shower handle. EZD-743: plus the Duct run button. EZD-731: plus the four mechanical kinds. EZD-229: plus the eight existing details. EZD-220: plus the six pin kinds. EZD-227: plus Grab-bar blocking. EZD-226: plus the Tile shower button
    // EZD-233 (Q-0704 "EZD-233 adds that"; R26): the Saved section, still loading in static markup.
    expect(s).toContain('data-testid="saved-groups-section"');
    expect(s).toContain('aria-pressed="true" data-testid="fixture-kind-toilet"');
    expect(s.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('a fixture shows its width, depth and front direction; electric shows volts and amps', () => {
    const range = panel(fixtureChoice('range'));
    expect(range).toContain('Width');
    expect(range).toContain('value="2\' 6""');
    expect(range).toContain('Depth');
    expect(range).toContain('value="2\' 2""');
    expect(range).toContain('Front faces');
    expect(range).not.toContain('Volts');
    const electric = panel(utilityChoice('electric'));
    expect(electric).toContain('Volts');
    expect(electric).toContain('Amps');
    expect(electric).not.toContain('Width');
    const gas = panel(utilityChoice('gas'));
    expect(gas).not.toContain('Volts');
    expect(gas).not.toContain('Width');
  });

  it('the utilities-to-move card lists each point with its kind and distance', () => {
    const s = html(
      <UtilitiesToMove
        moved={[
          {
            fixtureId: 'f',
            utilities: [
              { pointId: 'a', kind: 'electric', distance: 14 },
              { pointId: 'b', kind: 'gas', distance: 3 },
            ],
          },
        ]}
        onClose={() => {}}
      />,
    );
    expect(s).toContain('Utilities to move');
    expect(s).toContain('Electric: 1\' 2" from the new position');
    expect(s).toContain('Gas: 3" from the new position');
    expect(s).toContain('>Close</button>');
  });
});

// EZD-743 AC-EZD-743-1 (vault/build/assumptions/EZD-743.md: "Duct run", "Size"; the size starts at 8" round): the
// Mechanical section's Size box and Duct run button, which turns on the Duct run tool at the typed size.
describe('EZD-743 Duct run in the Mechanical section', () => {
  it('shows a Size box at 8" and a Duct run button after the registers', () => {
    const s = panel(fixtureChoice('toilet'));
    const section = s.slice(s.indexOf('data-testid="mechanical-section"'));
    expect(section.indexOf('data-testid="mechanical-kind-return"')).toBeLessThan(
      section.indexOf('data-testid="duct-run"'),
    );
    expect(section).toContain('>Size</span>');
    expect(section).toMatch(/data-testid="duct-size"[^>]*value="8""/);
    expect(section).toMatch(/data-testid="duct-run"[^>]*>Duct run<\/button>/);
    expect(section).not.toMatch(/data-testid="duct-run"[^>]*disabled/);
  });

  it('a duct choice is a size only (its kind comes from the register at its end)', () => {
    expect(ductChoice({ shape: 'rectangular', width: 14, height: 8 })).toEqual({
      type: 'duct',
      size: { shape: 'rectangular', width: 14, height: 8 },
    });
  });
});

// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1): heights start at 80" (6' 8") and 48" (4' 0"); the wall sets the front.
describe('EZD-2044 Shower head and Shower handle in the Fixtures panel', () => {
  it('AC-EZD-2044-1 lists both; choosing one shows its height above the floor and no Front faces', () => {
    const head = panel(fixtureChoice('shower_head'));
    expect(head).toContain('>Shower head</button>');
    expect(head).toContain('>Shower handle</button>');
    expect(head).toMatch(/data-testid="fixture-kind-shower_head"[^>]*>Shower head/);
    expect(head).toMatch(/aria-pressed="true"[^>]*data-testid="fixture-kind-shower_head"/);
    expect(head).toContain('Height above floor');
    expect(head).toMatch(/data-testid="fixture-height" value="6' 8""/);
    expect(head).not.toContain('data-testid="fixture-facing"');
    expect(panel(fixtureChoice('shower_handle'))).toMatch(/data-testid="fixture-height" value="4' 0""/);
    expect(panel(fixtureChoice('toilet'))).not.toContain('data-testid="fixture-height"');
    expect(panel(fixtureChoice('toilet'))).toContain('data-testid="fixture-facing"');
  });
});
