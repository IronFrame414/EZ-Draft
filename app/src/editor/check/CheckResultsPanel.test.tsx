// EZD-612 (S06 Check "each warning with rule, NEC reference, device, and Go to"; phase-06 EZD-612 row: the three
// groups, the code and section, the link, the not-yet-verified tag and the closing line; AC-EZD-612-2 both warnings in
// one list; AC-EZD-612-3 the stored note shows and the open count drops). Static markup in the office messages; the
// clicks are in app/e2e/code-check.spec.ts. Wording: assumptions EZD-612.
import type { CheckResult } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { CheckPill } from './CheckPill';
import { CheckResultsPanel, goToAsk, type CheckResultsPanelProps } from './CheckResultsPanel';
import type { CodeCheckRun } from './check-status';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );
const r = (ruleId: string, objectId: string, over: Partial<CheckResult> = {}): CheckResult => ({
  ruleId,
  code: 'company',
  edition: 'fbc9_nec2023',
  section: null,
  url: null,
  type: 'automatic',
  status: 'fail',
  severity: 'warning',
  objectId,
  objectType: 'device',
  unverified: true,
  ...over,
});
const RUN: CodeCheckRun = {
  runId: 'run-1',
  edition: 'fbc9_nec2023',
  createdAt: '2026-11-25T15:41:00.000Z',
  results: [
    r('BC-001', 'toilet', {
      objectType: 'fixture',
      values: { fixture: 'toilet', measured: 14.5, required: 15 },
    }),
    r('FC-001', 'fan', { values: { against: 'wall', measured: 14, required: 18 } }),
    r('BC-004', 'shower', { status: 'cannot_check', need: 'Minimum shower area' }),
    r('R3-015', 'room', {
      code: 'FBC-R',
      section: 'R314.3',
      url: 'https://codes.iccsafe.org/',
      status: 'reminder',
      type: 'reminder',
      unverified: false,
    }),
  ],
  accepted: [],
};
const noop = () => {};
const props = (over: Partial<CheckResultsPanelProps> = {}): CheckResultsPanelProps => ({
  status: 'ready',
  run: RUN,
  changedSinceRun: false,
  canRun: true,
  canAccept: true,
  objectName: (id) =>
    ({ toilet: 'Toilet', fan: 'Ceiling fan', shower: 'Shower', room: 'Bath 2' })[id] ?? null,
  onGoTo: noop,
  onRun: noop,
  onAccept: async () => true,
  onClose: noop,
  ...over,
});
const items = (html: string, group: string) =>
  [
    ...(
      new RegExp(
        `data-testid="check-group-${group}"(.*?)(?=data-testid="check-group-|<p class="[^"]*closing)`,
      ).exec(html)?.[1] ?? ''
    ).matchAll(/data-rule-id="([A-Z0-9-]+)"/g),
  ].map((m) => m[1]);

describe('EZD-612 results list', () => {
  it('AC-EZD-612-2 the bath and fan clearance warnings are in the same Warnings list, each with Go to', () => {
    const html = render(<CheckResultsPanel {...props()} />);
    expect(items(html, 'warnings')).toEqual(['BC-001', 'FC-001']);
    expect(items(html, 'needs_value')).toEqual(['BC-004']);
    expect(items(html, 'checklist')).toEqual(['R3-015']);
    expect(html.match(/data-testid="check-go-to"/g)).toHaveLength(4);
    expect(html).toContain('Side clearance');
    expect(html).toContain('Fan blade clearance');
    expect(html).toContain('· Ceiling fan');
    expect(html).toContain('Company rule');
    expect(html).toContain('Edition: FBC 9th ed. · NEC 2023');
    expect(html).toMatch(/data-testid="check-open-count"[^>]*>2</);
  });

  it('shows the measure, the missing value, the code and section with its link, and the tag', () => {
    const html = render(<CheckResultsPanel {...props()} />);
    // 14 1/2" against 15", shown as the plan shows lengths (Q-0207: feet and inches).
    expect(html).toMatch(/1(&#x27;|') 2 1\/2(&quot;|") measured; 1(&#x27;|') 3(&quot;|") needed/);
    expect(html).toContain('Minimum shower area not set in Defaults');
    expect(html).toMatch(/<a[^>]*href="https:\/\/codes.iccsafe.org\/"[^>]*>FBC-R R314.3<\/a>/);
    expect(html.match(/data-testid="check-unverified"/g)).toHaveLength(3);
    expect(html).toContain(
      'Not checked by EZ Draft: structural and wind design, plumbing pipe sizing and venting, gas piping, mechanical duct sizing, energy envelope calculations and flood requirements.',
    );
  });

  it('EZD-611b the closing lines name the catalog rules registered but never run, per edition', () => {
    const html = render(<CheckResultsPanel {...props()} />);
    // EZD-611b's list opens the line and EZD-611c's follows it (nothing comes between them); EZD-621's list of
    // RC-001 to RC-054 is a run of its own. EZD-2063: checked apart, so a slot filled before or after EZD-621's adds
    // its ids without changing this test.
    expect(html).toContain(
      // EZD-646 (Q-0789): the stair's R3-025, R3-030, R3-045, R3-046, R3-071 and R3-072 run and leave the line.
      // EZD-648 (Q-0789): the guard's R3-069 runs and leaves it. EZD-649 (Q-0789): the skylight's R3-074 too.
      // EZD-650 (Q-0789): the garage door's R3-004, R3-078 and RC-040 run and leave the lines.
      // EZD-651 (Q-0789): the Carport room's R3-076 runs and leaves the line.
      // EZD-670 (Q-0791): R3-006 appears on Porch or lanai and Sunroom rooms and leaves the line.
      'Also not checked: R3-005, R3-024, R3-027, R3-034, R3-036, R3-041, R3-042, R3-073, R3-075',
    );
    // EZD-652 (Q-0789): the glass block RC-030 to RC-034 run and leave the line. EZD-654 (Q-0789): RC-051 runs on the
    // fireplace and leaves it too.
    expect(html).toContain('RC-003, RC-005, RC-006, RC-039, RC-041, RC-046, RC-048, RC-072');
    const eighth = render(<CheckResultsPanel {...props({ run: { ...RUN, edition: 'fbc8_nec2020' } })} />);
    expect(eighth).toContain('R3-034, R3-041');
    expect(render(<CheckResultsPanel {...props({ run: null })} />)).not.toContain('check-not-checked-rules');
  });

  it('EZD-622 the closing lines name the attic headroom RC-081 cannot check, whenever a run is shown', () => {
    const line = 'Also not checked: the 30 in. of attic headroom above an attic access.';
    const html = render(<CheckResultsPanel {...props()} />);
    expect(html).toContain('data-testid="check-not-checked-attic-headroom"');
    expect(html).toContain(line);
    // EZD-654 (Q-0789): RC-083 to RC-108 run on the fireplace and leave the line, so RC-078 is followed by the next list.
    expect(html).toContain('RC-072, RC-077, RC-078, ');
    expect(html).not.toMatch(/RC-(08[3-9]|09\d|10[0-8])\b/);
    const none = render(<CheckResultsPanel {...props({ run: null })} />);
    expect(none).not.toContain('check-not-checked-attic-headroom');
    expect(none).not.toContain(line);
  });

  it('EZD-625 the closing lines name the return sizing M-089 cannot check, whenever a run is shown', () => {
    const html = render(<CheckResultsPanel {...props()} />);
    expect(html).toContain('data-testid="check-not-checked-return-sizing"');
    expect(html).toContain('a transfer duct 1.5 times the supply duct area');
    expect(html).toContain('a transfer grille of 50 sq in. per 100 cfm of supply');
    expect(render(<CheckResultsPanel {...props({ run: null })} />)).not.toContain('check-not-checked-return-sizing');
  });

  it('EZD-625 the closing lines name the fan ducts M-066 cannot check, whenever a run is shown', () => {
    const html = render(<CheckResultsPanel {...props()} />);
    expect(html).toContain('data-testid="check-not-checked-fan-duct"');
    expect(html).toContain('Also not checked: fan ducts not 3 to 6 in. across, or fans over 100 cfm.');
    expect(render(<CheckResultsPanel {...props({ run: null })} />)).not.toContain('check-not-checked-fan-duct');
  });

  it('Accept with note is offered on open warnings with Edit model only', () => {
    expect(
      render(<CheckResultsPanel {...props()} />).match(/data-testid="check-accept"/g),
    ).toHaveLength(2);
    expect(render(<CheckResultsPanel {...props({ canAccept: false })} />)).not.toContain(
      'data-testid="check-accept"',
    );
  });

  it('EZD-621 (Q-0704): an RC-015 bearing wall warning is never offered Accept with note', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [
        r('RC-015', 'wall', { code: 'FBC-R', section: 'R602.3', objectType: 'wall', values: { action: 'opening' } }),
        r('FC-001', 'fan', { values: { against: 'wall', measured: 14, required: 18 } }),
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(html).toContain('data-rule-id="RC-015"');
    expect(html.match(/data-testid="check-accept"/g)).toHaveLength(1);
  });

  it('AC-EZD-612-3 an accepted warning shows its note and who accepted it, and leaves the open count', () => {
    const run: CodeCheckRun = {
      ...RUN,
      accepted: [
        {
          ruleId: 'FC-001',
          objectId: 'fan',
          edition: 'fbc9_nec2023',
          note: 'Low-profile fan; owner accepts.',
          by: 'u1',
          byName: 'Josh Bishop',
          at: '2026-11-25T16:00:00.000Z',
          objectSeq: 3,
        },
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(html).toMatch(/data-rule-id="FC-001"[^>]*data-accepted="true"/);
    expect(html).toContain('Low-profile fan; owner accepts.');
    expect(html).toContain('Accepted by Josh Bishop 11/25/2026');
    expect(html).toMatch(/data-testid="check-open-count"[^>]*>1</);
    expect(html.match(/data-testid="check-accept"/g)).toHaveLength(1);
  });

  it('the pill reads the last run, and Check not run after a change', () => {
    expect(render(<CheckPill run={RUN} changedSinceRun={false} onOpen={noop} />)).toMatch(
      /data-state="warnings".*Last check \d{1,2}:41 [AP]M · 2 warnings/,
    );
    expect(render(<CheckPill run={RUN} changedSinceRun onOpen={noop} />)).toMatch(
      /data-state="not_run".*Check not run/,
    );
    expect(
      render(<CheckPill run={{ ...RUN, results: [] }} changedSinceRun={false} onOpen={noop} />),
    ).toMatch(/data-state="pass".*No warnings/);
  });
});

// EZD-627 (Settled row 2: "Otherwise it fails 'No drain connection drawn for {fixture}'"): a P-010 warning's detail
// names the fixture as the plan names it.
describe('EZD-627 P-010 detail', () => {
  it('a fixture with no drain connection reads "No drain connection drawn for Toilet"', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [
        r('P-010', 'toilet', { code: 'FBC-R', section: 'P2601.2', objectType: 'fixture', values: { fixture: 'toilet' } }),
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(items(html, 'warnings')).toEqual(['P-010']);
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>No drain connection drawn for Toilet</);
  });
});

// EZD-641 (AC-EZD-641-1..3; Q-0764 "a mismatch is a Check warning that can be accepted with a note"; wording:
// vault/build/assumptions/EZD-641.md). EZD-3090b: the Reflected ceiling plan rules SW-007/SW-008 are retired with
// the box, so the Mechanical pair stands in for them.
describe('EZD-641 scope of work match in the results list', () => {
  const PROJECT = '00000000-0000-4000-8000-0000000a6410';
  const scope = (ruleId: string): CheckResult =>
    r(ruleId, PROJECT, { objectType: 'project', unverified: false });
  const run: CodeCheckRun = {
    ...RUN,
    results: [scope('SW-001'), scope('SW-002'), scope('SW-005'), scope('SW-006')],
  };

  it('lists each mismatch as a warning in its own words', () => {
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(items(html, 'warnings')).toEqual(['SW-001', 'SW-002', 'SW-005', 'SW-006']);
    expect(html).toContain('Electrical is ticked but no electrical work is drawn.');
    expect(html).toContain('Electrical work is drawn but Electrical is not ticked.');
    expect(html).toContain('Mechanical is ticked but no mechanical work is drawn.');
    expect(html).toContain('Mechanical work is drawn but Mechanical is not ticked.');
    expect(html).not.toContain('Reflected ceiling plan');
    expect(html).toMatch(/data-testid="check-open-count"[^>]*>4</);
  });

  it('a mismatch is about the project: no object name, no Go to, no not-yet-verified tag, and it can be accepted', () => {
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(html).not.toContain('data-testid="check-go-to"');
    expect(html).not.toContain('· project');
    expect(html).not.toContain('data-testid="check-unverified"');
    expect(html.match(/data-testid="check-accept"/g)).toHaveLength(4);
  });

  it('Plumbing and Mechanical have their words too', () => {
    const html = render(
      <CheckResultsPanel
        {...props({ run: { ...RUN, results: ['SW-003', 'SW-004', 'SW-005', 'SW-006'].map(scope) } })}
      />,
    );
    expect(html).toContain('Plumbing is ticked but no plumbing work is drawn.');
    expect(html).toContain('Plumbing work is drawn but Plumbing is not ticked.');
    expect(html).toContain('Mechanical is ticked but no mechanical work is drawn.');
    expect(html).toContain('Mechanical work is drawn but Mechanical is not ticked.');
  });
});

// EZD-616 (Settled row "R3-089 egress path": "A room with no door gives cannot-check 'No door drawn in {room}'").
describe('EZD-616 R3-089 detail', () => {
  it('a room with no door drawn reads "No door drawn in Bath 2"', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [
        r('R3-089', 'room', { code: 'FBC-R', section: 'R311.1', objectType: 'room', status: 'cannot_check', need: 'Door' }),
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>No door drawn in Bath 2</);
    expect(html).not.toContain('Door not set in');
  });
});

// EZD-635 (vault/build/assumptions/EZD-635.md Settled row 2): a floor receptacle's NE3-081 warning reads "Listed floor
// box required"; the title loads with the list (office.check_panel.*), not inline on the editor page.
describe('EZD-635 NE3-081 title', () => {
  it('a floor receptacle reads "Listed floor box required"', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [r('NE3-081', 'fan', { code: 'NEC', section: '314.27(B)' })],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(items(html, 'warnings')).toEqual(['NE3-081']);
    expect(html).toMatch(/data-testid="check-item-title"[^>]*>Listed floor box required</);
  });
});

// EZD-618 (vault/build/assumptions/EZD-618.md Settled row 6): until EZD-619 prints the work-area plan, EB-017 is the
// Checklist item "Show the work area on the drawings"; the title loads with the list (office.check_panel.*).
describe('EZD-618 EB-017 title', () => {
  it('a project with a work area lists "Show the work area on the drawings" under Checklist', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [
        r('EB-017', 'room-1', { code: 'FBC-EB', section: '601.2', type: 'reminder', status: 'reminder', objectType: 'room' }),
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(items(html, 'checklist')).toEqual(['EB-017']);
    expect(items(html, 'warnings')).toEqual([]);
    expect(html).toMatch(/data-testid="check-item-title"[^>]*>Show the work area on the drawings</);
  });
});

// EZD-2064 (AC-EZD-2064-1, AC-EZD-2064-3): a rule's own detail line comes from the catalog, office.check_detail.<rule>.<status>,
// filled with the object's name (and need, measured and required when the result has them); without such a key the
// panel shows today's lines. R3-089 and P-010 read as before (the EZD-616 and EZD-627 tests above).
describe('EZD-2064 AC-EZD-2064-1 AC-EZD-2064-3 per-rule detail from the catalog', () => {
  const withMessages = (extra: Record<string, string>, ui: ReactElement) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={{ ...(catalogFor('office', 'en') as object), ...extra } as never}>
        {ui}
      </MessagesProvider>,
    );

  it('a rule with a catalog detail key shows it with the object name', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [r('ZZ-001', 'toilet', { objectType: 'fixture', values: { measured: 14.5, required: 15 } })],
    };
    const html = withMessages(
      { 'office.check_detail.zz_001.fail': '{object} is too close: {measured} of {required}' },
      <CheckResultsPanel {...props({ run })} />,
    );
    // 14 1/2" and 15" as the plan shows lengths (Q-0207: feet and inches).
    expect(html).toMatch(
      /data-testid="check-item-detail"[^>]*>Toilet is too close: 1(&#x27;|') 2 1\/2(&quot;|") of 1(&#x27;|') 3(&quot;|")</,
    );
    expect(html).not.toContain('measured;');
  });

  it('a cannot-check rule with a catalog detail key gets the need and the object', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [r('ZZ-002', 'room', { code: 'FBC-R', objectType: 'room', status: 'cannot_check', need: 'Ceiling height' })],
    };
    const html = withMessages(
      { 'office.check_detail.zz_002.cannot_check': 'Draw the {need} of {object}' },
      <CheckResultsPanel {...props({ run })} />,
    );
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>Draw the Ceiling height of Bath 2</);
  });

  it('a key for another status does not apply', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [r('ZZ-003', 'room', { code: 'FBC-R', objectType: 'room', status: 'cannot_check', need: 'Door' })],
    };
    const html = withMessages(
      { 'office.check_detail.zz_003.fail': 'Not this line' },
      <CheckResultsPanel {...props({ run })} />,
    );
    expect(html).not.toContain('Not this line');
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>Door not set in Bath 2</);
  });

  it('a rule without a key shows today\'s lines', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [
        r('ZZ-004', 'fan', { values: { measured: 14, required: 18 } }),
        r('ZZ-005', 'room', { code: 'FBC-R', objectType: 'room', status: 'cannot_check', need: 'Ceiling height' }),
        r('ZZ-006', 'shower', { status: 'cannot_check', need: 'Minimum shower area' }),
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(html).toMatch(/1(&#x27;|') 2(&quot;|") measured; 1(&#x27;|') 6(&quot;|") needed/);
    expect(html).toContain('Ceiling height not set in Bath 2');
    expect(html).toContain('Minimum shower area not set in Defaults');
  });

  it('R3-089 and P-010 lines are catalog keys with the same English wording', () => {
    const office = catalogFor('office', 'en') as Record<string, unknown>;
    expect(office['office.check_detail.r3_089.cannot_check']).toBe('No door drawn in {object}');
    expect(office['office.check_detail.p_010.fail']).toBe('No drain connection drawn for {object}');
  });
});

// EZD-631 (EZD-630 Settled wording row "Voltage drop {p}% (advisory; the NEC recommends 3%)"; 09b test value 58 ft,
// 3.1%): a rule's own line may name the result's other values.
describe('EZD-631 NE2-072 voltage drop line', () => {
  it('a voltage drop note reads "Voltage drop 3.1% (advisory; the NEC recommends 3%)"', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [
        r('NE2-072', 'fan', {
          code: 'NEC',
          section: '210.19 Informational Note',
          objectType: 'circuit',
          severity: 'note',
          values: { measure: 'voltage_drop', percent: 3.1 },
        }),
      ],
    };
    const html = render(<CheckResultsPanel {...props({ run })} />);
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>Voltage drop 3.1% \(advisory; the NEC recommends 3%\)</);
  });

  it('measured and required stay lengths, and the object name is not overwritten by a value', () => {
    const run: CodeCheckRun = {
      ...RUN,
      results: [r('ZZ-631', 'toilet', { objectType: 'fixture', values: { object: 'x', measured: 15, required: 18, n: 2 } })],
    };
    const html = renderToStaticMarkup(
      <MessagesProvider
        language="en"
        messages={{ ...(catalogFor('office', 'en') as object), 'office.check_detail.zz_631.fail': '{object}: {measured}, {required}, {n}' } as never}
      >
        <CheckResultsPanel {...props({ run })} />
      </MessagesProvider>,
    );
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>Toilet: 1(&#x27;|') 3(&quot;|"), 1(&#x27;|') 6(&quot;|"), 2</);
  });
});

// EZD-2163 (AC-EZD-2163-2; wording review 2026-12-17, row cf8e1374): "1 other outlet" for one, "{others} other
// outlets" for more.
describe('EZD-2163 AC-EZD-2163-2 NE4-087 outlet count', () => {
  const line = (others: number) =>
    render(
      <CheckResultsPanel
        {...props({
          run: {
            ...RUN,
            results: [
              r('NE4-087', 'fan', {
                code: 'NEC',
                section: '625.40',
                values: { measure: 'individual_circuit', others },
              }),
            ],
          },
        })}
      />,
    );

  it('one other outlet reads "1 other outlet"', () => {
    expect(line(1)).toMatch(/data-testid="check-item-detail"[^>]*>Ceiling fan shares its circuit with 1 other outlet</);
  });

  it('two read "2 other outlets"', () => {
    expect(line(2)).toMatch(/data-testid="check-item-detail"[^>]*>Ceiling fan shares its circuit with 2 other outlets</);
  });

  it('a rule with a plain line keeps it when it counts 1', () => {
    const html = renderToStaticMarkup(
      <MessagesProvider
        language="en"
        messages={{ ...(catalogFor('office', 'en') as object), 'office.check_detail.zz_2163.fail': '{object}: {others}' } as never}
      >
        <CheckResultsPanel
          {...props({ run: { ...RUN, results: [r('ZZ-2163', 'fan', { values: { others: 1 } })] } })}
        />
      </MessagesProvider>,
    );
    expect(html).toMatch(/data-testid="check-item-detail"[^>]*>Ceiling fan: 1</);
  });
});

// EZD-3120 (AC-EZD-3120-1, -2): Go to on a Needs a value result names its rule and need, so the inspector opens at the
// field; a warning's Go to asks nothing. Every result with an object keeps its Go to.
describe('EZD-3120 Go to asks for the needed value', () => {
  it('a Needs a value result asks with its rule and need; a warning or checklist item does not', () => {
    expect(goToAsk({ ruleId: 'NE2-078', status: 'cannot_check', need: 'Single or duplex' })).toEqual({
      ruleId: 'NE2-078',
      need: 'Single or duplex',
    });
    expect(goToAsk({ ruleId: 'NE2-078', status: 'cannot_check' })).toEqual({ ruleId: 'NE2-078', need: null });
    expect(goToAsk({ ruleId: 'P-025', status: 'fail' })).toBeUndefined();
    expect(goToAsk({ ruleId: 'R3-001', status: 'reminder' })).toBeUndefined();
  });
});
