// EZD-617 (assumptions EZD-616 Settled row "Classifier and count rules that have no failing case": "Each gives an
// information note, not a warning"): a rule marked `severity: 'note'` is listed as a note even when the work makes
// its other results warnings; a rule without it keeps the scope's severity.
import { describe, expect, it } from 'vitest';
import type { ModelDocument, ModelObject } from '../schema';
import { createRuleRegistry, runCodeCheck, type CodeRule } from './engine';

const FBC9 = 'fbc9_nec2023';
const LEVEL = '00000000-0000-4000-8000-00000000a001';
const DEVICE = '00000000-0000-4000-8000-00000000c001';

const device = (status: 'new' | 'existing'): ModelObject =>
  ({
    id: DEVICE,
    type: 'device',
    data: { geometry: { point: { x: 50, y: 50 } }, status, level: LEVEL, attributes: { kind: 'smoke_detector' } },
  }) as ModelObject;

const rule = (id: string, severity?: 'note'): CodeRule => ({
  id,
  code: 'FBC-R',
  type: 'automatic',
  trigger: 'whole_dwelling',
  sections: { [FBC9]: 'R314.2.2' },
  url: null,
  appliesTo: ['device'],
  test: () => ({ status: 'fail' }),
  ...(severity ? { severity } : {}),
});

const run = (doc: ModelDocument) =>
  runCodeCheck({
    model: doc,
    edition: FBC9,
    registry: createRuleRegistry([{ code: 'FBC-R', edition: FBC9, rules: [rule('R3-117', 'note'), rule('R3-118')] }]),
    verifiedRuleIds: new Set(),
  });

describe('EZD-617 a classifier rule gives an information note', () => {
  it('a rule marked note is a note in altered work; an unmarked whole-dwelling rule warns', () => {
    const r = run({ objects: [device('new')] });
    expect(r.find((x) => x.ruleId === 'R3-117')).toMatchObject({ status: 'fail', severity: 'note' });
    expect(r.find((x) => x.ruleId === 'R3-118')).toMatchObject({ status: 'fail', severity: 'warning' });
  });
});
