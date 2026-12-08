// EZD-669 (AC-EZD-669-3, last part; Q-0791; 09d last paragraph): NE4-067 leaves the "Not checked by EZ Draft" closing
// line. Expected values: the closing line of a project with a New condenser names no NE4-067, on either edition, and
// the app's registry runs NE4-067 on that condenser (no disconnect serves it, so it warns: AC-EZD-669-1).
import { runCodeCheck, type ModelDocument, type ModelObject } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CheckResultsPanel } from '../../editor/check/CheckResultsPanel';
import type { CodeCheckRun } from '../../editor/check/check-status';
import { catalogFor } from '../../server/messages/catalog';
import { MessagesProvider } from '../messages';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const NINTH = 'fbc9_nec2023';
const EIGHTH = 'fbc8_nec2020';
const LEVEL = '11111111-1111-4111-8111-111111111111';
const CO = '00000000-0000-4000-8000-000000000801';

const condenser: ModelObject = {
  id: CO,
  type: 'hvac',
  data: {
    geometry: { center: { x: 100, y: 100 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'condenser', width: 30, depth: 30 },
  },
} as ModelObject;

const runOn = (edition: string): CodeCheckRun => ({
  runId: `run-${edition}`,
  edition,
  createdAt: '2026-12-08T12:00:00.000Z',
  results: runCodeCheck({
    model: { objects: [condenser] } as unknown as ModelDocument,
    edition,
    registry: appRuleRegistry(),
    verifiedRuleIds: new Set(),
  }),
  accepted: [],
});

const closingText = (run: CodeCheckRun): string => {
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

describe('EZD-669 AC-EZD-669-3: NE4-067 is not in the Not checked line', () => {
  it('a project with a New condenser: the closing line does not name NE4-067, and NE4-067 runs on the condenser', () => {
    for (const edition of [NINTH, EIGHTH]) {
      expect(notCheckedRuleIds(edition), edition).not.toContain('NE4-067');
      const run = runOn(edition);
      const text = closingText(run);
      expect(text, edition).toMatch(/Also not checked: /);
      expect(text, edition).not.toMatch(/\bNE4-067\b/);
      expect(run.results.filter((r) => r.ruleId === 'NE4-067'), edition).toEqual([
        expect.objectContaining({ objectId: CO, status: 'fail', values: expect.objectContaining({ measure: 'no_disconnect' }) }),
      ]);
    }
  });
});
