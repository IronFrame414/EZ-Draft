// EZD-918 (S12 Controls Tool: Read codes; S12 States "Loading ... while reading ... codes"; 11 rule 11 "Push, not poll"):
// a running read is followed on the project channel and read again when its job finishes, once when the channel is
// ready and after a resync; no timers. Confirm and Skip answers map to the list's notices.
import { describe, expect, it, vi } from 'vitest';
import type { ReadCodesState } from '../../lib/supplier/tags';
import { decideSuggestion, followReadCodes } from './read-codes-client';

type Handler = (p: { jobId: string; status: string }) => void;

function fakeChannel() {
  let progress: Handler | null = null;
  let resync: (() => void) | null = null;
  const released = vi.fn();
  const source = async () => ({
    handle: {
      on: (_event: string, h: Handler) => {
        progress = h;
        return () => {
          progress = null;
        };
      },
      onResync: (h: () => void) => {
        resync = h;
        return () => {
          resync = null;
        };
      },
      ready: Promise.resolve(),
    } as never,
    release: released,
  });
  return {
    source,
    released,
    emit: (p: { jobId: string; status: string }) => progress?.(p),
    resync: () => resync?.(),
  };
}

const answer = (read: ReadCodesState) => new Response(JSON.stringify({ read }), { status: 200 });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-918 Read codes in the browser', () => {
  it('reads again when the job finishes and resolves with the suggestions', async () => {
    const done: ReadCodesState = {
      status: 'done',
      jobId: 'j1',
      found: 1,
      suggestions: [{ index: 0, x: 0.44, y: 0.52, code: 'SB36', orderLineNo: 7 }],
    };
    let state: ReadCodesState = { status: 'running', jobId: 'j1' };
    const fetchImpl = vi.fn(async (_url: string) => answer(state));
    const ch = fakeChannel();
    const follow = followReadCodes('p1', 'f1', 'j1', { fetchImpl: fetchImpl as never, channel: ch.source });
    await flush();
    // The ready read finds it still running.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // Another job's finish is not this read's.
    ch.emit({ jobId: 'other', status: 'done' });
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    state = done;
    ch.emit({ jobId: 'j1', status: 'done' });
    expect(await follow.done).toEqual(done);
    expect(ch.released).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]![0])).toBe('/api/projects/p1/supplier-tags/read-codes?file=f1');
  });

  it('a resync reads again', async () => {
    let state: ReadCodesState = { status: 'running', jobId: 'j1' };
    const fetchImpl = vi.fn(async () => answer(state));
    const ch = fakeChannel();
    const follow = followReadCodes('p1', 'f1', 'j1', { fetchImpl: fetchImpl as never, channel: ch.source });
    await flush();
    state = { status: 'failed', jobId: 'j1' };
    ch.resync();
    expect(await follow.done).toEqual({ status: 'failed', jobId: 'j1' });
  });

  it('Confirm answers the new tag; an already decided suggestion and a refused code are told apart', async () => {
    const tag = { id: 't1', view: 1, x: 0.44, y: 0.52, code: 'SB36', status: 'unlinked', boxId: null };
    const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
    const input = { jobId: 'j1', index: 0, decision: 'confirm' as const, lockEpoch: 3 };
    expect(await decideSuggestion('p1', input, reply(201, { tag }) as never)).toEqual({ ok: true, tag });
    expect(await decideSuggestion('p1', { ...input, decision: 'skip' }, reply(200, {}) as never)).toEqual({
      ok: true,
      tag: null,
    });
    expect(
      await decideSuggestion('p1', input, reply(409, { error: { code: 'suggestion_handled' } }) as never),
    ).toEqual({ ok: false, code: 'handled' });
    expect(await decideSuggestion('p1', input, reply(400, { error: { code: 'invalid_code' } }) as never)).toEqual({
      ok: false,
      code: 'invalid_code',
    });
    expect(await decideSuggestion('p1', input, reply(500, {}) as never)).toEqual({ ok: false, code: 'failed' });
  });
});
