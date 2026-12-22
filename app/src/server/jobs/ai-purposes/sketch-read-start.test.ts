// EZD-3155 (ticket states (3) "No AI key", (4) "Cost line"; AC-EZD-3155-2, -4): the key check and the estimated cost
// of one sketch read. Worked example (09l prices, Sonnet $2 input and $10 output per million tokens): 2,000 input
// tokens x 2 + 8,000 output tokens x 10 = 84,000 micro-dollars, $0.084, shown as $0.08.
import { describe, expect, it } from 'vitest';
import { formatUsd } from '../../../lib/assistant/cost';
import {
  LAYOUT_READ_TOKENS,
  layoutReadCostMicroUsd,
  layoutReadKey,
  layoutReadStart,
} from './sketch-read-start';

describe('EZD-3155 sketch read start', () => {
  it('the estimate is the read reply limit and one image with its prompt', () => {
    expect(LAYOUT_READ_TOKENS).toEqual({ inputTokens: 2000, outputTokens: 8000 });
    expect(layoutReadCostMicroUsd()).toBe(84_000);
    expect(formatUsd(layoutReadCostMicroUsd())).toBe('$0.08');
  });

  it('AC-EZD-3155-2: live mode with an empty key has no key; the stub always has its own', () => {
    expect(layoutReadKey({ AI_MODE: 'live', ANTHROPIC_API_KEY: '' })).toBe('not_set');
    expect(layoutReadKey({ AI_MODE: 'live' })).toBe('not_set');
    expect(layoutReadKey({ AI_MODE: 'live', ANTHROPIC_API_KEY: 'sk-ant-x' })).toBe('set');
    expect(layoutReadKey({ AI_MODE: 'stub' })).toBe('set');
  });

  it('an AI mode that is not set is an error, not a missing key', () => {
    expect(() => layoutReadKey({})).toThrow('AI mode not set');
  });

  it('AC-EZD-3155-4: the cost is only in the answer for See company costs', () => {
    const env = { AI_MODE: 'stub' };
    expect(layoutReadStart({ costs: true, env })).toEqual({ aiKey: 'set', costUsd: 0.084 });
    const without = layoutReadStart({ costs: false, env });
    expect(without).toEqual({ aiKey: 'set' });
    expect('costUsd' in without).toBe(false);
  });
});
