// EZD-1421 (07 field_pack.issued "phones refresh the cached pack"; assumptions EZD-1421 Settled "Phones refresh the
// cache": a phone online checks the newest issue id on reconnect and reloads the pack when it changed). Expected
// values from that rule: a newer issue id is shown, the same id or a failed read changes nothing.
import { describe, expect, it } from 'vitest';
import { cameOnline, newerPack } from './pack-refresh';
import type { FieldPackView } from './types';

const view = (issueId: string | null): FieldPackView =>
  ({
    projectName: 'Kitchen remodel',
    clientName: null,
    pack: issueId === null ? null : ({ issueId } as FieldPackView['pack']),
  }) as FieldPackView;

const answer = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('EZD-1421 pack refresh on reconnect', () => {
  it('only the step from offline to online counts', () => {
    expect(cameOnline(false, true)).toBe(true);
    expect(cameOnline(true, true)).toBe(false);
    expect(cameOnline(true, false)).toBe(false);
    expect(cameOnline(false, false)).toBe(false);
  });

  it('a newer issue is answered; the same issue is not', async () => {
    expect(await newerPack(answer(view('b')), '/p', view('a'))).toEqual(view('b'));
    expect(await newerPack(answer(view('a')), '/p', view('a'))).toBeNull();
    // A first pack issued while the phone showed "No field pack issued yet".
    expect(await newerPack(answer(view('a')), '/p', view(null))).toEqual(view('a'));
  });

  it('a refused or failed read changes nothing', async () => {
    expect(await newerPack(answer({ error: {} }, 500), '/p', view('a'))).toBeNull();
    const down = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await newerPack(down, '/p', view('a'))).toBeNull();
  });
});
