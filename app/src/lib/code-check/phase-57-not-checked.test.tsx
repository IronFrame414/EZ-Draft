// EZD-664 (AC-EZD-664-1, -2; Q-0789, Josh 2026-11-20, overriding Q-0788; 09d last paragraph): every rule id a phase 57
// ticket turns on leaves the "Not checked by EZ Draft" closing line and EZD-620's needs map. Expected values: the id
// list is the phase 57 table (vault/tickets/phases/phase-57.md), the "Turns on" and "Widens" ids of EZD-646, EZD-648,
// EZD-649, EZD-650, EZD-651, EZD-652, EZD-654, EZD-656, EZD-657, EZD-658, EZD-660, EZD-661 and EZD-662; the fixture
// project is the committed v7 sample (EZD-644: one of every phase 57 type, kind, room type and wall material), with
// change of use yes, checked on the 9th Edition (and the 8th, less the ids it does not register).
import {
  NOT_DRAWN,
  RULE_NEEDS,
  parseModelDocument,
  runCodeCheck,
  type ModelDocument,
} from '@ezdraft/geometry';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import v7 from '../../../../packages/geometry/src/schema/samples/v7.json';
import { CheckResultsPanel } from '../../editor/check/CheckResultsPanel';
import type { CodeCheckRun } from '../../editor/check/check-status';
import { MessagesProvider } from '../messages';
import { catalogFor } from '../../server/messages/catalog';
import { NOT_CHECKED_IDS as nec1002301 } from '@ezdraft/geometry/code-check/rules/nec-100-230-1';
import { NOT_CHECKED_IDS as nec1002302 } from '@ezdraft/geometry/code-check/rules/nec-100-230-2';
import { NOT_CHECKED_IDS as nec1002303 } from '@ezdraft/geometry/code-check/rules/nec-100-230-3';
import { NOT_CHECKED_IDS as nec1002304 } from '@ezdraft/geometry/code-check/rules/nec-100-230-4';
import { NOT_CHECKED_IDS as nec2404101 } from '@ezdraft/geometry/code-check/rules/nec-240-410-1';
import { NOT_CHECKED_IDS as nec2404103 } from '@ezdraft/geometry/code-check/rules/nec-240-410-3';
import { NOT_CHECKED_IDS as nec2404104 } from '@ezdraft/geometry/code-check/rules/nec-240-410-4';
import { NOT_CHECKED_IDS as nec4228201 } from '@ezdraft/geometry/code-check/rules/nec-422-820-1';
import { NOT_CHECKED_IDS as nec4228202 } from '@ezdraft/geometry/code-check/rules/nec-422-820-2';
import { notCheckedRuleIds } from './not-checked';
import { GENERATOR_IDS } from './rule-sets/nec-422-820-2';
import { appRuleRegistry } from './registry';

const range = (prefix: string, from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${String(from + i).padStart(3, '0')}`);

// The phase 57 ids, ticket by ticket (phase-57.md "Turns on" and "Widens" lists).
export const PHASE_57_IDS: Readonly<Record<string, readonly string[]>> = {
  'EZD-646 stair': [
    'R3-045', 'R3-071', 'R3-072', 'R3-030', 'R3-046', 'R3-094', ...range('R3', 96, 109), 'EB-041', 'R3-025', 'NE2-124',
  ],
  'EZD-648 guard, ramp, loft': [
    'R3-069', 'R3-110', 'R3-111', 'R3-112', 'R3-113', 'R3-114', 'R3-146', 'EB-039', 'EB-042', 'R3-123',
  ],
  'EZD-649 skylight': ['R3-074', 'EN-058', 'R3-002', 'R3-003', 'RC-042', 'RC-071', 'RC-082'],
  'EZD-650 garage door': ['R3-004', 'R3-078', 'RC-040', 'R3-002'],
  'EZD-651 carport, sauna': ['R3-076', 'M-102', 'G-082', 'R3-070', 'R3-077', 'M-017'],
  'EZD-652 glass block': range('RC', 30, 34),
  'EZD-654 fireplace': [...range('RC', 83, 108), 'RC-051', 'EN-014', 'G-050', 'G-059', 'G-070', 'G-071', 'G-072'],
  'EZD-656 gas furnace, heaters': [
    'G-004', 'G-007', 'G-026', 'G-073', ...range('G', 83, 87), 'G-093', 'G-049', 'M-004', 'M-005', 'NE2-116', 'NE4-020',
  ],
  'EZD-657 oil, solid fuel, boiler': ['M-025', 'M-029', 'M-030', 'M-043', ...range('M', 90, 99), 'M-104'],
  'EZD-658 generator': [
    'R3-149', 'M-103', 'G-002', 'G-010', 'G-023', 'NE4-074', 'NE4-075', 'NE4-076', 'NE4-077', 'NE4-081',
  ],
  'EZD-660 pool, spa': [...range('NE4', 104, 114), 'R3-070'],
  'EZD-661 floor drain': ['P-066', 'P-170'],
  'EZD-662 valves': ['P-009', 'P-076', 'P-098', 'P-099', 'P-143', 'P-165', 'P-166', 'P-167', 'G-052'],
};
const IDS: readonly string[] = [...new Set(Object.values(PHASE_57_IDS).flat())];

const NINTH = 'fbc9_nec2023';
const EIGHTH = 'fbc8_nec2020';

// The ids that are still registered as not drawn: on the closing line of either edition, or NOT_DRAWN in the needs map.
export function phase57NotDrawn(
  ids: readonly string[],
  notChecked: (edition: string) => readonly string[] = notCheckedRuleIds,
  needs: Readonly<Record<string, unknown>> = RULE_NEEDS,
): string[] {
  const listed = new Set([...notChecked(NINTH), ...notChecked(EIGHTH)]);
  return ids.filter((id) => listed.has(id) || needs[id] === NOT_DRAWN);
}

const fixtureModel = (): ModelDocument => {
  const parsed = parseModelDocument(JSON.parse(JSON.stringify(v7)));
  if (!parsed.ok) throw new Error(`the v7 sample does not parse: ${JSON.stringify(parsed.issues)}`);
  return parsed.document;
};

const closingLine = (run: CodeCheckRun): string => {
  const noop = () => {};
  const html = renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <CheckResultsPanel
        status="ready"
        run={run}
        changedSinceRun={false}
        canRun
        canAccept
        objectName={() => null}
        onGoTo={noop}
        onRun={noop}
        onAccept={async () => true}
        onClose={noop}
      />
    </MessagesProvider>,
  );
  const m = /data-testid="check-not-checked-rules"[^>]*>([^<]*)</.exec(html);
  return m?.[1] ?? '';
};

// Every closing paragraph of the panel (the fixed "Not checked by EZ Draft" lines and the by-id line), as text.
const allClosingText = (run: CodeCheckRun): string => {
  const noop = () => {};
  const html = renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <CheckResultsPanel
        status="ready"
        run={run}
        changedSinceRun={false}
        canRun
        canAccept
        objectName={() => null}
        onGoTo={noop}
        onRun={noop}
        onAccept={async () => true}
        onClose={noop}
      />
    </MessagesProvider>,
  );
  return [...html.matchAll(/data-testid="check-not-checked[^"]*"[^>]*>([^<]*)</g)].map((x) => x[1]).join(' ');
};
const idsIn = (text: string): Set<string> => new Set(text.match(/\b[A-Z][A-Z0-9]*-\d{3}\b/g) ?? []);

const runOn = (edition: string): CodeCheckRun => ({
  runId: `run-${edition}`,
  edition,
  createdAt: '2026-12-06T12:00:00.000Z',
  results: runCodeCheck({
    model: fixtureModel(),
    edition,
    registry: appRuleRegistry(),
    verifiedRuleIds: new Set(),
    project: { change_of_use: true },
  }),
  accepted: [],
});

describe('EZD-664 AC-EZD-664-1: the Check closing line after phase 57', () => {
  it('the fixture project holds one of every phase 57 object (EZD-644 sample)', () => {
    const model = fixtureModel();
    const attrs = (o: (typeof model.objects)[number]) => (o.data as { attributes?: Record<string, unknown> }).attributes ?? {};
    const types = new Set(model.objects.map((o) => o.type));
    for (const t of ['stair', 'guard', 'ramp', 'loft', 'skylight', 'fireplace', 'pool', 'valve']) expect(types, t).toContain(t);
    const kinds = (type: string) => new Set(model.objects.filter((o) => o.type === type).map((o) => attrs(o).kind));
    for (const k of [
      'gas_furnace', 'oil_furnace', 'boiler', 'gas_wall_furnace', 'oil_wall_furnace', 'unvented_gas_heater',
      'gas_unit_heater', 'infrared_heater', 'solid_fuel_stove', 'fireplace_stove', 'sauna_heater', 'generator',
    ])
      expect(kinds('hvac'), k).toContain(k);
    expect(kinds('opening')).toContain('garage_door');
    expect(kinds('fixture')).toContain('floor_drain');
    const roomTypes = new Set(model.objects.filter((o) => o.type === 'room').map((o) => attrs(o).roomType));
    expect(roomTypes).toContain('carport');
    expect(roomTypes).toContain('sauna');
    const materials = model.objects
      .filter((o) => o.type === 'wall')
      .flatMap((o) => ((attrs(o).layers ?? []) as { material: string }[]).map((l) => l.material));
    expect(materials).toContain('glass_block');
  });

  it('on the 9th Edition with change of use yes, the closing line names none of the phase 57 ids', () => {
    const line = closingLine(runOn(NINTH));
    expect(line).toMatch(/^Also not checked: /);
    const named = new Set(line.replace(/^Also not checked: /, '').replace(/\.$/, '').split(', '));
    expect(IDS.filter((id) => named.has(id))).toEqual([]);
  });

  it('on the 8th Edition, the closing line names none of the phase 57 ids either', () => {
    const line = closingLine(runOn(EIGHTH));
    expect(line).toMatch(/^Also not checked: /);
    const named = new Set(line.replace(/^Also not checked: /, '').replace(/\.$/, '').split(', '));
    expect(IDS.filter((id) => named.has(id))).toEqual([]);
  });

  it('no closing paragraph of the panel names a phase 57 id, on either edition', () => {
    for (const edition of [NINTH, EIGHTH]) {
      const text = allClosingText(runOn(edition));
      expect(text, edition).toMatch(/Also not checked: /);
      const named = idsIn(text);
      expect(IDS.filter((id) => named.has(id)), edition).toEqual([]);
    }
  });

  it('every phase 57 id is a registered rule on the 9th Edition, so it runs when its object is in the model', () => {
    const registered = new Set(appRuleRegistry().ruleIds(NINTH));
    expect(IDS.filter((id) => !registered.has(id))).toEqual([]);
  });
});

describe('EZD-664 AC-EZD-664-2: no phase 57 id is registered as not drawn', () => {
  it('no phase 57 id is on a not-checked list or NOT_DRAWN in EZD-620\'s needs map', () => {
    expect(phase57NotDrawn(IDS)).toEqual([]);
  });

  it('no phase 57 id is registered as a never-run stub (a rule that applies to no object), on either edition', () => {
    // A not-drawn rule is registered with appliesTo [] (e.g. geometry rules/nec-422-820-2 notChecked); the app's slots
    // put the phase 57 rules in their place (EZD-658 withGeneratorRules).
    for (const edition of [NINTH, EIGHTH]) {
      const rules = new Map(
        appRuleRegistry()
          .ruleSets(edition)
          .flatMap((s) => s.rules)
          .map((r) => [r.id, r]),
      );
      expect(IDS.filter((id) => rules.has(id) && rules.get(id)!.appliesTo.length === 0), edition).toEqual([]);
    }
  });

  it('the geometry rules\' own NOT_CHECKED_IDS mirrors hold no phase 57 id but the generator ids the app slot replaces', () => {
    const mirrors = [
      nec1002301, nec1002302, nec1002303, nec1002304, nec2404101, nec2404103, nec2404104, nec4228201, nec4228202,
    ].flat();
    // EZD-658: NE4-074 to NE4-078 and NE4-081 stay in the geometry nec-422-820-2 list; the app slot swaps their stubs
    // for the generator rules (the stub test above proves it), and the app's not-checked list leaves them out.
    expect(IDS.filter((id) => mirrors.includes(id) && !GENERATOR_IDS.includes(id))).toEqual([]);
  });

  it('the check fails when one id is put back to not drawn, on the not-checked list or in the needs map', () => {
    expect(phase57NotDrawn(IDS, (e) => [...notCheckedRuleIds(e), 'R3-099'])).toEqual(['R3-099']);
    expect(phase57NotDrawn(IDS, notCheckedRuleIds, { ...RULE_NEEDS, 'P-066': NOT_DRAWN })).toEqual(['P-066']);
  });

  it('the needs map has no not drawn entry left for a phase 57 object', () => {
    const src = readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'packages', 'geometry', 'src', 'code-check', 'needs-fields.ts'),
      'utf8',
    );
    const objects =
      /stair|guard|ramp|loft|skylight|garage door|carport|pool|spa\b|hot tub|fireplace|chimney|hearth|glass block|furnace|unvented|boiler|oil|wood|solid.fuel|stove|sauna|generator|floor drain|valve|regulator|backflow/i;
    const left = src
      .split('\n')
      .filter((l) => /NOT_DRAWN,\s*\/\//.test(l))
      .filter((l) => objects.test(l.split('//')[1] ?? ''));
    expect(left).toEqual([]);
  });
});
