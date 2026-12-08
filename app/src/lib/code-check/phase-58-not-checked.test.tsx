// EZD-674 (AC-EZD-674-1, -2; Q-0791, Josh 2026-11-20; 09d last paragraph): every rule id a phase 58 ticket turns on
// leaves the "Not checked by EZ Draft" closing line and EZD-620's needs map. Expected values: the id list is the phase
// 58 table (vault/tickets/phases/phase-58.md, EZD-674 row: NE2-005, NE2-108, NE2-115, NE4-067, NE4-087 to NE4-095,
// R3-079's EV part, R3-006, EB-034, M-064, and the microwave and wall oven parts of NE2-059, NE4-018, NE4-027 and
// NE4-037), beside EZD-664's phase 57 list; the ids still not placed are the EZD-674 Settled row (Q-0791 keeps them).
// The fixture project is the committed v8 sample (EZD-665: a microwave, a wall oven, an EV charger, a disconnect, and
// a Porch or lanai, a Sunroom and a Foyer room) with a Garage room around the EV charger and a New condenser that a
// second disconnect serves, checked on the 9th Edition (and the 8th, less the ids it does not register).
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
import v8 from '../../../../packages/geometry/src/schema/samples/v8.json';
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
import { appRuleRegistry } from './registry';

const range = (prefix: string, from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${String(from + i).padStart(3, '0')}`);

// The phase 58 ids, ticket by ticket (phase-58.md EZD-674 row; "Turns on" lists of EZD-667, 669, 670 and 672).
export const PHASE_58_IDS: Readonly<Record<string, readonly string[]>> = {
  'EZD-667 microwave and wall oven': ['NE2-059', 'NE4-018', 'NE4-027', 'NE4-037', 'M-064'],
  'EZD-669 disconnect': ['NE4-067'],
  'EZD-670 porch or lanai, sunroom, foyer': ['NE2-005', 'NE2-108', 'NE2-115', 'R3-006', 'EB-034'],
  'EZD-672 EV charger': [...range('NE4', 87, 95), 'R3-079'],
};
const IDS: readonly string[] = [...new Set(Object.values(PHASE_58_IDS).flat())];

const NINTH = 'fbc9_nec2023';
const EIGHTH = 'fbc8_nec2020';

// The ids that are still registered as not drawn: on the closing line of either edition, or NOT_DRAWN in the needs map.
export function phase58NotDrawn(
  ids: readonly string[],
  notChecked: (edition: string) => readonly string[] = notCheckedRuleIds,
  needs: Readonly<Record<string, unknown>> = RULE_NEEDS,
): string[] {
  const listed = new Set([...notChecked(NINTH), ...notChecked(EIGHTH)]);
  return ids.filter((id) => listed.has(id) || needs[id] === NOT_DRAWN);
}

const FLOOR_1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const EV_CHARGER = '6a65e665-0003-4e00-8a00-000000000003';
const CONDENSER = '6a74e674-0001-4e00-8a00-000000000001';

// AC-EZD-674-1's project: the v8 sample, plus a Garage room around its EV charger (720, 400) and a New condenser with
// a New disconnect serving it.
const fixtureModel = (): ModelDocument => {
  const doc = JSON.parse(JSON.stringify(v8)) as { objects: unknown[] };
  doc.objects.push(
    {
      id: '6a74e674-0002-4e00-8a00-000000000002',
      type: 'room',
      schema_version: 8,
      data: {
        geometry: {
          boundary: [
            { x: 600, y: 300 },
            { x: 900, y: 300 },
            { x: 900, y: 500 },
            { x: 600, y: 500 },
          ],
        },
        status: 'existing',
        level: FLOOR_1,
        attributes: {
          name: 'Garage',
          floorLevel: 0,
          photos: [],
          roomType: 'garage',
          floorFinish: '',
          ceilingType: null,
          ceiling: null,
        },
        closureOverride: null,
      },
    },
    {
      id: CONDENSER,
      type: 'hvac',
      schema_version: 8,
      data: {
        geometry: { center: { x: 2400, y: 400 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: FLOOR_1,
        attributes: { kind: 'condenser', width: 30, depth: 30 },
      },
    },
    {
      id: '6a74e674-0003-4e00-8a00-000000000003',
      type: 'device',
      schema_version: 8,
      data: {
        geometry: { point: { x: 2400, y: 360 } },
        status: 'new',
        level: FLOOR_1,
        attributes: { kind: 'disconnect', servesObjectId: CONDENSER, lockable: true },
      },
    },
  );
  const parsed = parseModelDocument(doc);
  if (!parsed.ok) throw new Error(`the fixture does not parse: ${JSON.stringify(parsed.issues)}`);
  return parsed.document;
};

const renderPanel = (run: CodeCheckRun): string => {
  const noop = () => {};
  return renderToStaticMarkup(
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
};

const closingLine = (run: CodeCheckRun): string =>
  /data-testid="check-not-checked-rules"[^>]*>([^<]*)</.exec(renderPanel(run))?.[1] ?? '';

// Every closing paragraph of the panel (the fixed "Not checked by EZ Draft" lines and the by-id line), as text.
const allClosingText = (run: CodeCheckRun): string =>
  [...renderPanel(run).matchAll(/data-testid="check-not-checked[^"]*"[^>]*>([^<]*)</g)].map((x) => x[1]).join(' ');
const idsIn = (text: string): Set<string> => new Set(text.match(/\b[A-Z][A-Z0-9]*-\d{3}\b/g) ?? []);

const runOn = (edition: string): CodeCheckRun => ({
  runId: `run-${edition}`,
  edition,
  createdAt: '2026-12-08T12:00:00.000Z',
  results: runCodeCheck({
    model: fixtureModel(),
    edition,
    registry: appRuleRegistry(),
    verifiedRuleIds: new Set(),
    project: { change_of_use: true },
  }),
  accepted: [],
});

describe('EZD-674 AC-EZD-674-1: the Check closing line after phase 58', () => {
  it('the fixture project holds every phase 58 object', () => {
    const model = fixtureModel();
    const attrs = (o: (typeof model.objects)[number]) =>
      (o.data as { attributes?: Record<string, unknown> }).attributes ?? {};
    const kinds = (type: string) => model.objects.filter((o) => o.type === type).map((o) => attrs(o).kind);
    expect(kinds('fixture')).toContain('microwave');
    expect(kinds('fixture')).toContain('wall_oven');
    expect(kinds('device')).toContain('ev_charger');
    const roomTypes = model.objects.filter((o) => o.type === 'room').map((o) => attrs(o).roomType);
    for (const t of ['garage', 'porch_lanai', 'sunroom', 'foyer']) expect(roomTypes, t).toContain(t);
    const disconnects = model.objects.filter((o) => o.type === 'device' && attrs(o).kind === 'disconnect');
    const served = new Set(disconnects.map((o) => attrs(o).servesObjectId));
    const condenser = model.objects.find((o) => o.id === CONDENSER);
    expect(condenser && attrs(condenser).kind).toBe('condenser');
    expect(served).toContain(CONDENSER);
    expect(served).toContain(EV_CHARGER);
  });

  it('on the 9th Edition, the closing line names none of the phase 58 ids', () => {
    const line = closingLine(runOn(NINTH));
    expect(line).toMatch(/^Also not checked: /);
    const named = new Set(line.replace(/^Also not checked: /, '').replace(/\.$/, '').split(', '));
    expect(IDS.filter((id) => named.has(id))).toEqual([]);
  });

  it('on the 8th Edition, the closing line names none of the phase 58 ids either', () => {
    const line = closingLine(runOn(EIGHTH));
    expect(line).toMatch(/^Also not checked: /);
    const named = new Set(line.replace(/^Also not checked: /, '').replace(/\.$/, '').split(', '));
    expect(IDS.filter((id) => named.has(id))).toEqual([]);
  });

  it('no closing paragraph of the panel names a phase 58 id, on either edition', () => {
    for (const edition of [NINTH, EIGHTH]) {
      const text = allClosingText(runOn(edition));
      expect(text, edition).toMatch(/Also not checked: /);
      const named = idsIn(text);
      expect(IDS.filter((id) => named.has(id)), edition).toEqual([]);
    }
  });

  it('every phase 58 id is a registered rule on the 9th Edition, so it runs when its object is in the model', () => {
    const registered = new Set(appRuleRegistry().ruleIds(NINTH));
    expect(IDS.filter((id) => !registered.has(id))).toEqual([]);
  });

  it('every phase 58 rule applies to an object type the fixture project holds, on the 9th Edition', () => {
    const types = new Set<string>(fixtureModel().objects.map((o) => o.type));
    const rules = new Map(
      appRuleRegistry()
        .ruleSets(NINTH)
        .flatMap((s) => s.rules)
        .map((r) => [r.id, r]),
    );
    expect(IDS.filter((id) => !(rules.get(id)?.appliesTo ?? []).some((t) => types.has(t)))).toEqual([]);
  });

  it('the ids Q-0791 keeps not placed stay on the closing line (NE4-079, NE4-080, NE4-084 to NE4-086, R3-085)', () => {
    const named = idsIn(closingLine(runOn(NINTH)));
    expect(['NE4-079', 'NE4-080', 'NE4-084', 'NE4-085', 'NE4-086', 'R3-085'].filter((id) => !named.has(id))).toEqual(
      [],
    );
  });
});

describe('EZD-674 AC-EZD-674-2: no phase 58 id is registered as not drawn', () => {
  it('no phase 58 id is on a not-checked list or NOT_DRAWN in EZD-620\'s needs map', () => {
    expect(phase58NotDrawn(IDS)).toEqual([]);
  });

  it('no phase 58 id is registered as a never-run stub (a rule that applies to no object), on either edition', () => {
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

  it('the geometry rules\' own NOT_CHECKED_IDS mirrors hold no phase 58 id', () => {
    const mirrors = new Set(
      [nec1002301, nec1002302, nec1002303, nec1002304, nec2404101, nec2404103, nec2404104, nec4228201, nec4228202].flat(),
    );
    expect(IDS.filter((id) => mirrors.has(id))).toEqual([]);
  });

  it('the check fails when one id is put back to not drawn, on the not-checked list or in the needs map', () => {
    expect(phase58NotDrawn(IDS, (e) => [...notCheckedRuleIds(e), 'NE4-090'])).toEqual(['NE4-090']);
    expect(phase58NotDrawn(IDS, notCheckedRuleIds, { ...RULE_NEEDS, 'NE2-108': NOT_DRAWN })).toEqual(['NE2-108']);
  });

  it('EZD-620\'s needs map has no not drawn entry left for a phase 58 object', () => {
    const src = readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'packages', 'geometry', 'src', 'code-check', 'needs-fields.ts'),
      'utf8',
    );
    const objects = /microwave|oven|\bEV\b|vehicle charg|electric vehicle|disconnect|porch|lanai|sunroom|foyer|entry hall/i;
    const left = src
      .split('\n')
      .filter((l) => /NOT_DRAWN,\s*\/\//.test(l))
      .filter((l) => objects.test(l.split('//')[1] ?? ''));
    expect(left).toEqual([]);
    expect(IDS.filter((id) => RULE_NEEDS[id] === NOT_DRAWN)).toEqual([]);
  });
});
