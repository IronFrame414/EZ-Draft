// EZD-1104b (Settled "Loop": the stub runner returns a committed small PNG and reports runner `stub`, all three
// tiers, no GPU). The expected bytes are the committed file's.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createStubRunner } from './stub-runner.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('EZD-1104b stub runner', () => {
  it('reports runner stub, all three tiers and no GPU', () => {
    const r = createStubRunner();
    expect(r.name).toBe('stub');
    expect([...r.tiers]).toEqual(['fast', 'standard', 'photoreal']);
    expect(r.gpu).toBeNull();
  });

  it('returns the committed test PNG whatever the inputs', async () => {
    const committed = new Uint8Array(await readFile(new URL('./fixtures/test-image.png', import.meta.url)));
    expect([...committed.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    const out = await createStubRunner().run({
      tier: 'photoreal',
      guide: new Uint8Array([1, 2, 3]),
      mask: null,
      photo: null,
      instruction: 'Pendants on',
      style: 'Golden',
    });
    expect(out.contentType).toBe('image/png');
    expect(out.bytes).toEqual(committed);
  });
});
