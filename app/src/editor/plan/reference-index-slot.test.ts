// EZD-2227 (AC-EZD-2227-2, -4): the plan's reference snap index is made by the reference module (lazy/reference), so
// its code is out of the editor's first download. Before that module has loaded there is no maker and no index (no
// reference can be drawn then either); once it has, each ask gets a new, empty index. The unit tests' setup file
// (test-harness/plan/reference-index.setup.ts) provides the maker as lazy/reference does, so this file loads a fresh
// copy of the slot to see it empty.
import { createReferenceSnapIndex } from '@ezdraft/geometry';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

describe('EZD-2227 the reference snap index slot', () => {
  it('has no index before the reference module provides the maker, then a new empty one per ask', async () => {
    vi.resetModules();
    const slot = await import('./reference-index-slot');
    expect(slot.newReferenceIndex()).toBeNull();
    slot.provideReferenceIndex(createReferenceSnapIndex);
    const a = slot.newReferenceIndex();
    const b = slot.newReferenceIndex();
    expect(a).not.toBeNull();
    expect(a).not.toBe(b);
    expect(a!.layerCount()).toBe(0);
  });

  it('the reference module provides the maker when it loads', () => {
    const index = readFileSync(new URL('../../lazy/reference/index.ts', import.meta.url), 'utf8');
    expect(index).toMatch(/^provideReferenceIndex\(createReferenceSnapIndex\);$/m);
  });
});
