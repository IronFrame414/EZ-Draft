// EZD-2097 (audit flaky-tests 2026-12-11 A11): the Sentry stub writes each outbox file under a temporary
// name and renames it when complete, so a reader never parses half a file. The write is paused part-way by
// a node:fs mock that runs the reader in the middle of it; nothing here depends on timing.
// AC-EZD-2097-4 (the gate passes): the gate's unit step (scripts/check.mjs) runs this file, and its e2e stage
// runs the two browser tests that failed on half a file (error-reporting.spec.ts EZD-024 T18 and
// ezd-2080-editor-room.spec.ts AC-EZD-2080-3).
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSentryStubOutboxDir,
  readSentryStubOutboxDir,
} from '../../../../test-harness/sentry-outbox';
import {
  clearSentryStubOutbox,
  createSentryStubTransport,
  type StubEnvelope,
} from './sentry-stub-transport';

type WriteCall = { file: string; namesDuring: string[]; readDuring: StubEnvelope[] | Error };
const hooks = vi.hoisted(() => ({
  duringWrite: null as null | ((file: string) => void),
}));

// The stub's writeFileSync is split in two: the first half of the text lands, the hook runs (a reader in
// the middle of the write), then the whole text lands. The test file's own node:fs calls pass through
// unchanged while no hook is set.
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const writeFileSyncSplit = (file: string, data: string) => {
    if (!hooks.duringWrite) return real.writeFileSync(file, data);
    real.writeFileSync(file, data.slice(0, Math.floor(data.length / 2)));
    hooks.duringWrite(file);
    real.writeFileSync(file, data);
  };
  return { ...real, default: real, writeFileSync: writeFileSyncSplit };
});

const ENVELOPE = [
  { event_id: 'a'.repeat(32) },
  [[{ type: 'event' }, JSON.stringify({ message: 'EZD-2097 whole file' })]],
];

describe('EZD-2097 Sentry stub outbox files are written under a temporary name, then renamed', () => {
  let dir: string;
  let calls: WriteCall[];

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2097-'));
    calls = [];
    hooks.duringWrite = (file) => {
      let readDuring: StubEnvelope[] | Error;
      try {
        readDuring = readSentryStubOutboxDir(dir);
      } catch (error) {
        readDuring = error as Error;
      }
      calls.push({ file, namesDuring: readdirSync(dir), readDuring });
    };
  });

  afterEach(() => {
    hooks.duringWrite = null;
    clearSentryStubOutbox();
    rmSync(dir, { recursive: true, force: true });
  });

  it('AC-EZD-2097-1 the envelope is written to a name not ending in .json and renamed to <ms>-<seq>.json when complete', async () => {
    const transport = createSentryStubTransport({ dir })();
    await expect(transport.send(ENVELOPE)).resolves.toEqual({ statusCode: 200 });

    expect(calls).toHaveLength(1);
    const call = calls[0] as WriteCall;
    expect(path.dirname(call.file)).toBe(dir);
    expect(call.file.endsWith('.json')).toBe(false);
    // While the write is under way the folder holds the temporary file only: no .json name yet.
    expect(call.namesDuring).toEqual([path.basename(call.file)]);

    // When the write is complete the folder holds the final file only.
    const after = readdirSync(dir);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatch(/^\d{13}-\d{6}\.json$/);
  });

  it('AC-EZD-2097-2 a reader running during a write sees no file, and the whole file after it', async () => {
    const transport = createSentryStubTransport({ dir })();
    await transport.send(ENVELOPE);

    expect(calls).toHaveLength(1);
    // During the write: no error (half a file is never parsed) and no envelope.
    expect((calls[0] as WriteCall).readDuring).toEqual([]);

    // After the write: the whole envelope.
    const read = readSentryStubOutboxDir(dir);
    expect(read).toHaveLength(1);
    const envelope = read[0] as StubEnvelope;
    expect(envelope.header).toEqual({ event_id: 'a'.repeat(32) });
    expect(envelope.items).toEqual([
      { header: { type: 'event' }, payload: { message: 'EZD-2097 whole file' } },
    ]);
    expect(typeof envelope.receivedAt).toBe('string');
  });

  it('AC-EZD-2097-2 a second envelope written while the first is on disk: the reader sees the first whole, then both', async () => {
    const transport = createSentryStubTransport({ dir })();
    await transport.send(ENVELOPE);
    await transport.send(ENVELOPE);

    expect(calls).toHaveLength(2);
    const second = (calls[1] as WriteCall).readDuring;
    expect(second).toHaveLength(1);
    expect(readSentryStubOutboxDir(dir)).toHaveLength(2);
  });

  it('AC-EZD-2097-2 the reader stays strict: a malformed .json file still throws', () => {
    hooks.duringWrite = null;
    writeFileSync(path.join(dir, '0000000000001-000001.json'), '{"header":{},"items":[');
    expect(() => readSentryStubOutboxDir(dir)).toThrow(SyntaxError);
  });

  it('AC-EZD-2097-2 the reader and the clear ignore a temporary file', () => {
    hooks.duringWrite = null;
    const temp = '0000000000001-000001.json.123.tmp';
    writeFileSync(path.join(dir, temp), '{"header":{},"items":[');
    expect(readSentryStubOutboxDir(dir)).toEqual([]);
    clearSentryStubOutboxDir(dir);
    expect(readdirSync(dir)).toEqual([temp]);
  });
});
