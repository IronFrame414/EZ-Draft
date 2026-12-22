// EZD-3155 (ticket state (3) "No AI key"; AC-EZD-3155-2): the import start refused because no AI key is set for a
// layout read (409 ai_key_not_set) is ImportUploadError ai_key_not_set, so the dialog shows the no-key message; any
// other 409 is still import_failed. fetch is a stub (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import { ImportUploadError, uploadAndStartImport } from './upload-client';

const answer = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

const start = (fetchImpl: typeof fetch) =>
  uploadAndStartImport('p', [], { done: new Map(), fetchImpl }).then(
    () => null,
    (e: unknown) => e,
  );

describe('EZD-3155 import start refused for no AI key', () => {
  it('AC-EZD-3155-2: 409 ai_key_not_set is the ai_key_not_set upload error', async () => {
    const e = await start(answer(409, { error: { code: 'ai_key_not_set', message_key: 'error.layout_ai_key_not_set' } }));
    expect(e).toBeInstanceOf(ImportUploadError);
    expect((e as ImportUploadError).code).toBe('ai_key_not_set');
  });

  it('another 409 is still import_failed', async () => {
    const e = await start(answer(409, { error: { code: 'lock_held', message_key: 'error.lock_held' } }));
    expect((e as ImportUploadError).code).toBe('import_failed');
  });
});
