// EZD-2192 (audit 2026-12-17 T7, vault/plans/audit-flaky-tests-2026-12-17.md section 2 row 7; AC-EZD-2192-2): the
// file opened by View in AR stays valid after a model change until the next one is opened or the screen closes; the
// change only marks the prepared link out of date so the next tap builds a new one. Real object URLs, fetched as AR
// Quick Look would read them; the model is the editor's own store, its object list replaced as a save answer does.
import { afterEach, describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ArSource } from './ar-link';
import { createArLinkHold } from './ar-link-hold';

const made: string[] = [];
const usdz = (tag: string): ArSource => {
  const url = URL.createObjectURL(new Blob([`PK\x03\x04${tag}`], { type: 'model/vnd.usdz+zip' }));
  made.push(url);
  return { url, local: true, at: 0 };
};
const loads = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
};

afterEach(() => {
  for (const u of made.splice(0)) URL.revokeObjectURL(u);
});

describe('EZD-2192 the View in AR file stays valid after a model change', () => {
  // AC-EZD-2192-1: the local reproduction the cause row in vault/build/assumptions/EZD-2192.md cites; with the old
  // rule (revoke on any model change) this test fails as the e2e test did, the revoked blob: URL no longer loads.
  it('a model change after open: the opened file still loads, and the next tap is asked to prepare a new one', async () => {
    const model = createModelStore({ objects: new Map() });
    const hold = createArLinkHold();
    let changes = 0;
    const off = hold.follow(model, () => {
      changes += 1;
    });
    const first = usdz('first');
    hold.prepared(first);
    hold.handOut(first);
    // The save answer for a wall replaces the object list after the link was opened.
    model.setState({ objects: new Map() });
    expect(changes).toBe(1);
    expect(hold.ready()).toBeNull();
    expect(await loads(first.url)).toBe(true);
    off();
  });

  it('the opened file is let go when the next one is opened, not before', async () => {
    const model = createModelStore({ objects: new Map() });
    const hold = createArLinkHold();
    const off = hold.follow(model);
    const first = usdz('first');
    hold.prepared(first);
    hold.handOut(first);
    model.setState({ objects: new Map() });
    const second = usdz('second');
    hold.prepared(second);
    expect(await loads(first.url)).toBe(true);
    hold.handOut(second);
    expect(await loads(first.url)).toBe(false);
    expect(await loads(second.url)).toBe(true);
    off();
  });

  it('opening the same file again keeps it', async () => {
    const hold = createArLinkHold();
    const first = usdz('first');
    hold.prepared(first);
    hold.handOut(first);
    hold.handOut(first);
    expect(hold.ready()).toBe(first);
    expect(await loads(first.url)).toBe(true);
  });

  it('a file prepared but never opened is let go when the model changes', async () => {
    const model = createModelStore({ objects: new Map() });
    const hold = createArLinkHold();
    const off = hold.follow(model);
    const first = usdz('first');
    hold.prepared(first);
    model.setState({ objects: new Map() });
    expect(hold.ready()).toBeNull();
    expect(await loads(first.url)).toBe(false);
    off();
  });

  it('a file made for a model that has since changed, never opened, is let go', async () => {
    const hold = createArLinkHold();
    const late = usdz('late');
    hold.discard(late);
    expect(await loads(late.url)).toBe(false);
  });

  it('a state write that keeps the object list is not a model change', () => {
    const model = createModelStore({ objects: new Map() });
    const hold = createArLinkHold();
    let changes = 0;
    const off = hold.follow(model, () => {
      changes += 1;
    });
    const first = usdz('first');
    hold.prepared(first);
    model.setState({ objects: model.getState().objects });
    expect(changes).toBe(0);
    expect(hold.ready()).toBe(first);
    off();
  });

  it('when the screen closes every file is let go, the opened one too', async () => {
    const hold = createArLinkHold();
    const first = usdz('first');
    const second = usdz('second');
    hold.prepared(first);
    hold.handOut(first);
    hold.prepared(second);
    hold.close();
    expect(hold.ready()).toBeNull();
    expect(await loads(first.url)).toBe(false);
    expect(await loads(second.url)).toBe(false);
  });

  it('a signed link from the server is never revoked', () => {
    const revoked: string[] = [];
    const hold = createArLinkHold((u) => revoked.push(u));
    const signed: ArSource = { url: 'https://storage.example.test/model.usdz?token=t', local: false, at: 0 };
    hold.prepared(signed);
    hold.handOut(signed);
    hold.outOfDate();
    hold.close();
    expect(revoked).toEqual([]);
  });

  it('View in AR keeps its links through the hold (the model listener no longer revokes the opened file)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./ViewInAr.tsx', import.meta.url), 'utf8');
    expect(src).toContain('createArLinkHold');
    expect(src).not.toContain('URL.revokeObjectURL');
    // Opening hands the link to the hold, and the model listener goes through it, so a change keeps the opened file.
    expect(src).toMatch(/hold\.handOut\(s\)/);
    expect(src).toMatch(/hold\.follow\(model/);
  });
});

// AC-EZD-2192-4: no timeout is raised and no check is taken out of the browser test. The values are the ones
// ar-view.spec.ts had before EZD-2192 (develop 037de194e): every test or expect timeout in order, and the number of
// expect( and expect.poll( calls.
describe('AC-EZD-2192-4 the View in AR browser test keeps its time limits and checks', () => {
  it('ar-view.spec.ts: the same 9 time limits in the same order, 21 expects and 2 polls', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../../e2e/ar-view.spec.ts', import.meta.url), 'utf8');
    const limits = [...src.matchAll(/(?:timeout: |setTimeout\()([\d_]+)/g)].map((m) => Number(m[1]!.replace(/_/g, '')));
    expect(limits).toEqual([180_000, 60_000, 30_000, 30_000, 30_000, 180_000, 30_000, 60_000, 120_000]);
    expect(src.split('expect(').length - 1).toBe(21);
    expect(src.split('expect.poll(').length - 1).toBe(2);
  });
});
