// EZD-2090 (AC-EZD-2090-2: "the app loads both parts as soon as the count of queued edits is not 0, so a person who
// goes offline right after a page opens still gets the sign-out question"). loadQueuedParts fetches the send code
// and the sign-out dialog together and answers the send module only when both fetches have ended, so the drain's
// first send attempt comes after the dialog is on the device. Neither fetch failing rejects.
// AC-EZD-2090-5 (the gate passes): the gate's test step runs this file, and its e2e step runs
// e2e/sign-out-outbox.spec.ts, whose B3 and B4 turned CI red.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadQueuedParts } from './OutboxDrain';

type OfficeDrainModule = typeof import('../../lib/outbox/office-drain');

const drainModule = { startDrain: () => null } as unknown as OfficeDrainModule;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Lets every already-settled promise chain run.
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-2090 queued parts load together', () => {
  it('starts both fetches at once, before either has ended', () => {
    const calls: string[] = [];
    void loadQueuedParts(
      () => {
        calls.push('drain');
        return new Promise(() => {});
      },
      () => {
        calls.push('dialog');
        return new Promise(() => {});
      },
    );
    expect(calls.sort()).toEqual(['dialog', 'drain']);
  });

  it('answers the send module only after the dialog fetch has ended', async () => {
    const dialog = deferred<unknown>();
    let answered: OfficeDrainModule | null | undefined;
    const done = loadQueuedParts(
      () => Promise.resolve(drainModule),
      () => dialog.promise,
    ).then((m) => {
      answered = m;
    });
    await settle();
    expect(answered).toBeUndefined();
    dialog.resolve({});
    await done;
    expect(answered).toBe(drainModule);
  });

  it('answers the send module only after the send fetch has ended', async () => {
    const drain = deferred<OfficeDrainModule | null>();
    let answered: OfficeDrainModule | null | undefined;
    const done = loadQueuedParts(
      () => drain.promise,
      () => Promise.resolve({}),
    ).then((m) => {
      answered = m;
    });
    await settle();
    expect(answered).toBeUndefined();
    drain.resolve(drainModule);
    await done;
    expect(answered).toBe(drainModule);
  });

  it('a dialog that cannot load does not hold the drain back or reject', async () => {
    await expect(
      loadQueuedParts(
        () => Promise.resolve(drainModule),
        () => Promise.reject(new Error('chunk')),
      ),
    ).resolves.toBe(drainModule);
  });

  it('a send module that cannot load answers null without rejecting', async () => {
    await expect(
      loadQueuedParts(
        () => Promise.resolve(null),
        () => Promise.resolve({}),
      ),
    ).resolves.toBeNull();
    await expect(
      loadQueuedParts(
        () => Promise.reject(new Error('chunk')),
        () => Promise.resolve({}),
      ),
    ).resolves.toBeNull();
  });
});

// AC-EZD-2090-1: the causes of the B3 and B4 failures, found from the kept CI traces (gate-logs artifacts), are
// written in the ticket's assumptions file with the evidence: the runs read and the failed fetches.
describe('EZD-2090 causes from the CI traces', () => {
  const file = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../../vault/build/assumptions/EZD-2090.md',
  );
  const rows = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('| EZD-2090 |'));

  it('AC-EZD-2090-1 the cause of the B3 failures is written with its runs and evidence', () => {
    const b3 = rows.find((row) => row.includes('AC-EZD-2090-1: cause of the B3 failures'));
    expect(b3).toBeDefined();
    for (const run of ['48581359250', '48718654798']) expect(b3, run).toContain(run);
    expect(b3).toContain('gate-logs-e2e-3');
    expect(b3).toContain('net::ERR_INTERNET_DISCONNECTED');
  });

  it('AC-EZD-2090-1 the cause of the B4 failures is written with its runs and evidence', () => {
    const b4 = rows.find((row) => row.includes('AC-EZD-2090-1: cause of the B4 failures'));
    expect(b4).toBeDefined();
    for (const run of ['48369068542', '48442765517']) expect(b4, run).toContain(run);
    expect(b4).toContain('gate-logs-e2e-3');
    expect(b4).toContain('ERR_INTERNET_DISCONNECTED');
  });
});
