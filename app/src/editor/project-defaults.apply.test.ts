// EZD-3066 (AC-EZD-3066-2): this tab's own save of a project default is what placement reads at once (EZD-3022 reads
// `get()` at each click), before the server's next read.
import { describe, expect, it, vi } from 'vitest';
import { createProjectDefaults } from './project-defaults';

describe('EZD-3066 ProjectDefaults.apply', () => {
  it('sets the values given, keeps the others and tells each subscriber', () => {
    const d = createProjectDefaults({
      projectId: '0e000000-0000-4000-8000-000000000001',
      initial: { mounting_receptacle: 16, mounting_switch: 48 },
    });
    const cb = vi.fn();
    d.subscribe(cb);
    d.apply({ mounting_receptacle: 18 });
    expect(d.get()).toEqual({ mounting_receptacle: 18, mounting_switch: 48 });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
