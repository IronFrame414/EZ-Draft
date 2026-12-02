// EZD-2061 AC-EZD-2061-4: filling one slot registers it with no other file changing. A stub stands in for the
// geometry rule file of EZD-623's slot (packages/geometry/src/code-check/rules/fbc-energy.ts, the only file the
// ticket fills); ./rule-sets/fbc-energy.ts, ./rule-sets/index.ts and ./registry.ts are the real ones. The stub's
// numbers are its own (a 30" room fails a 36" minimum), not a catalog rule.
import { runCodeCheck, type CodeRule, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { CODE_EDITIONS } from '../code-edition/editions';

const STUB: CodeRule = {
  id: 'EN-STUB',
  code: 'FBC-EC',
  type: 'automatic',
  trigger: 'new_work',
  sections: { fbc9_nec2023: 'R000.1', fbc8_nec2020: 'R000.1' },
  url: null,
  appliesTo: ['room'],
  test: () => ({ status: 'fail', values: { measured: 30, required: 36 } }),
};

vi.mock('@ezdraft/geometry/code-check/rules/fbc-energy', () => ({ RULES: [STUB] }));

describe('EZD-2061 AC-EZD-2061-4 a filled slot', () => {
  it('is registered for every edition, beside the rules already there', async () => {
    const { appRuleRegistry } = await import('./registry');
    const registry = appRuleRegistry();
    for (const edition of CODE_EDITIONS) {
      expect(registry.ruleIds(edition)).toContain('EN-STUB');
      expect(registry.ruleIds(edition)).toEqual(expect.arrayContaining(['BC-001', 'P-025', 'R3-017', 'R3-061']));
    }
    const room = {
      id: '00000000-0000-4000-8000-000000000001',
      type: 'room',
      schemaVersion: 1,
      data: { status: 'new', attributes: {} },
    } as unknown as ModelObject;
    const results = runCodeCheck({
      model: { objects: [room] },
      edition: 'fbc9_nec2023',
      registry,
      verifiedRuleIds: new Set(),
      project: {},
    }).filter((r) => r.ruleId === 'EN-STUB');
    expect(results).toEqual([
      expect.objectContaining({ code: 'FBC-EC', section: 'R000.1', status: 'fail', objectId: room.id }),
    ]);
  });
});
