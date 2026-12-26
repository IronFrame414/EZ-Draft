// EZD-3038b (ticket text: "Until the original layout is set, everything drawn takes status existing ... from then on
// new objects take status new ... while reopened, drawing is existing again"; EZD-3038a's route shape in
// vault/build/assumptions/EZD-3038a.md: POST { action } answers { originalLayout: { versionId, reopened } }, errors
// { error: { code, message_key } }). The fetch is a stub (CLAUDE.md rule 5).
import { describe, expect, it, vi } from 'vitest';
import { originalLayoutNewStatus, originalLayoutOf, postOriginalLayout } from './original-layout';

const V1 = 'a1a1a1a1-0000-4000-8000-000000000001';

describe('EZD-3038b original layout rules', () => {
  it('new work is existing until set, new once set, existing while reopened', () => {
    expect(originalLayoutNewStatus({ versionId: null, reopened: false })).toBe('existing');
    expect(originalLayoutNewStatus({ versionId: V1, reopened: false })).toBe('new');
    expect(originalLayoutNewStatus({ versionId: V1, reopened: true })).toBe('existing');
  });

  it('a missing or malformed state reads as not set', () => {
    for (const v of [undefined, null, 'x', {}, { versionId: 3, reopened: true }])
      expect(originalLayoutOf(v)).toEqual({ versionId: null, reopened: false });
    expect(originalLayoutOf({ versionId: V1, reopened: true })).toEqual({ versionId: V1, reopened: true });
  });

  it('posts the action to the project route and reads the state back', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ originalLayout: { versionId: V1, reopened: false } }, { status: 200 }),
    );
    const r = await postOriginalLayout('p 1', 'set', { fetchImpl: fetchImpl as never });
    expect(r).toEqual({ ok: true, state: { versionId: V1, reopened: false } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/projects/p%201/original-layout');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"action":"set"}');
  });

  it('a refusal answers its message key; a thrown fetch answers none', async () => {
    const refused = vi.fn(async () =>
      Response.json(
        { error: { code: 'original_layout_set', message_key: 'error.original_layout_set' } },
        { status: 409 },
      ),
    );
    expect(await postOriginalLayout('p', 'set', { fetchImpl: refused as never })).toEqual({
      ok: false,
      messageKey: 'error.original_layout_set',
    });
    const thrown = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await postOriginalLayout('p', 'reopen', { fetchImpl: thrown as never })).toEqual({
      ok: false,
      messageKey: null,
    });
  });
});
