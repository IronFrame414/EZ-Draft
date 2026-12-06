// EZD-2063 AC-EZD-2063-2: filling one not-checked list (a stub standing in for EZD-635's ./nec-240-410-2.ts, the only
// file the ticket fills) reaches the Check list's "not checked" ids with no other file changed. The stub's ids are its
// own, not catalog rules.
import { describe, expect, it, vi } from 'vitest';

vi.mock('./nec-240-410-2', () => ({
  NOT_CHECKED: { ticket: 'EZD-635', ruleIds: ['NE-STUB-1', 'NE-STUB-2'], ninthEditionOnly: ['NE-STUB-2'] },
}));

describe('EZD-2063 AC-EZD-2063-2 a filled not-checked list', () => {
  it('its ids are named for each edition they are registered for, after the lists already there', async () => {
    const { notCheckedRuleIds } = await import('../not-checked');
    const nine = notCheckedRuleIds('fbc9_nec2023');
    // EZD-654 (Q-0789): RC-051 left the lists (it runs on the fireplace); RC-048 is now the last of EZD-621's ids.
    expect(nine).toEqual(expect.arrayContaining(['R3-005', 'R3-073', 'RC-048', 'NE-STUB-1', 'NE-STUB-2']));
    expect(nine.indexOf('NE-STUB-1')).toBeGreaterThan(nine.indexOf('RC-048'));
    const eight = notCheckedRuleIds('fbc8_nec2020');
    expect(eight).toContain('NE-STUB-1');
    expect(eight).not.toContain('NE-STUB-2');
  });
});
