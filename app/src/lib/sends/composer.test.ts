// EZD-1215 (vault/build/assumptions/EZD-1215.md Settled "Where the composer lives", "Finish offers"): the composer's
// browser calls and the move used by the drag handles and the Move up / Move down buttons. Expected request shapes are
// the routes' bodies (send-composer, finish-offers, sends with `renders`, `sheets`, `offers`).
import { describe, expect, it, vi } from 'vitest';
import { deleteFinishOffer, fetchComposer, moveItem, saveFinishOffer } from './composer';
import { postClientSend } from './sends';

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

const P = '00000000-0000-4000-8000-000000001215';

describe('EZD-1215 composer browser calls', () => {
  it('moveItem moves one row and keeps the others in order', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 3)).toEqual(['a', 'b', 'c']);
  });

  it('fetchComposer reads GET send-composer', async () => {
    const composer = { renders: [], sets: [], offers: [] };
    const f = reply(200, { composer });
    expect(await fetchComposer(P, { fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: true, composer });
    expect(f).toHaveBeenCalledWith(`/api/projects/${P}/send-composer`, { credentials: 'same-origin' });
    const denied = reply(403, { error: { code: 'permission_denied' } });
    expect(await fetchComposer(P, { fetchImpl: denied as unknown as typeof fetch })).toEqual({
      ok: false,
      status: 403,
      code: 'permission_denied',
    });
  });

  it('saveFinishOffer POSTs a new offer and PUTs a change; deleteFinishOffer DELETEs', async () => {
    const offer = { id: 'o1', label: 'Hardware', items: ['i1'] };
    const created = reply(201, { offer });
    await saveFinishOffer(P, { offerId: null, label: 'Hardware', items: ['i1'] }, { fetchImpl: created as unknown as typeof fetch });
    const [, init] = created.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ label: 'Hardware', items: ['i1'] });

    const changed = reply(200, { offer });
    const r = await saveFinishOffer(P, { offerId: 'o1', label: 'Hardware', items: ['i1'] }, { fetchImpl: changed as unknown as typeof fetch });
    expect(r).toEqual({ ok: true, offer });
    const [, put] = changed.mock.calls[0] as unknown as [string, RequestInit];
    expect(put.method).toBe('PUT');
    expect(JSON.parse(put.body as string)).toEqual({ offerId: 'o1', label: 'Hardware', items: ['i1'] });

    const gone = reply(200, { ok: true });
    expect(await deleteFinishOffer(P, 'o1', { fetchImpl: gone as unknown as typeof fetch })).toEqual({ ok: true });
    const [url, del] = gone.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/projects/${P}/finish-offers`);
    expect(JSON.parse(del.body as string)).toEqual({ offerId: 'o1' });
  });

  it('postClientSend sends the ticks beside the note and the set', async () => {
    const f = reply(400, { error: { code: 'invalid_input' } });
    await postClientSend(P, 'Hi', {
      fetchImpl: f as unknown as typeof fetch,
      set: { kind: 'permit', id: null },
      ticks: { renders: ['r1'], sheets: ['A1.0', 'A3.0'], offers: ['o2', 'o1'] },
    });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      note: 'Hi',
      set: { kind: 'permit', id: null },
      renders: ['r1'],
      sheets: ['A1.0', 'A3.0'],
      offers: ['o2', 'o1'],
    });
  });
});
