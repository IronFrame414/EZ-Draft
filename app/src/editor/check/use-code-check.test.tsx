// EZD-3115 AC-EZD-3115-4 (audit decision "Code checks (reversal 7)": checks stay a run the user starts, never live;
// an edit still marks the result "Check not run"): after a run, one model edit leaves the stored results as they
// were, sends no check request, and the pill reads "Check not run" until Check is pressed again. use-code-check.ts is
// unchanged by EZD-3115; this pins it. The app's unit tests run without a DOM, so the hook runs under a small
// stand-in for React's useState, useRef, useCallback and useEffect (effects run after each render when their deps
// change), and the network calls are stubs (CLAUDE.md rule 5).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStore } from 'zustand/vanilla';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import { CheckPill } from './CheckPill';
import type { CodeCheckRun } from './check-status';

type Cell = { deps?: readonly unknown[]; cleanup?: () => void; fn?: unknown };
const H = vi.hoisted(() => ({
  active: false,
  cells: [] as unknown[],
  i: 0,
  pending: [] as (() => void)[],
  rerender: () => {},
}));

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const same = (a?: readonly unknown[], b?: readonly unknown[]) =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  return {
    ...real,
    useState: (init: unknown) => {
      if (!H.active) return real.useState(init);
      const k = H.i++;
      if (!(k in H.cells)) H.cells[k] = typeof init === 'function' ? (init as () => unknown)() : init;
      const set = (v: unknown) => {
        const next = typeof v === 'function' ? (v as (p: unknown) => unknown)(H.cells[k]) : v;
        if (Object.is(next, H.cells[k])) return;
        H.cells[k] = next;
        H.rerender();
      };
      return [H.cells[k], set];
    },
    useRef: (init: unknown) => {
      if (!H.active) return real.useRef(init);
      const k = H.i++;
      if (!(k in H.cells)) H.cells[k] = { current: init };
      return H.cells[k];
    },
    useCallback: (fn: unknown, deps: readonly unknown[]) => {
      if (!H.active) return real.useCallback(fn as never, deps);
      const k = H.i++;
      const c = H.cells[k] as Cell | undefined;
      if (c !== undefined && same(c.deps, deps)) return c.fn;
      H.cells[k] = { fn, deps };
      return fn;
    },
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      if (!H.active) return real.useEffect(fn, deps);
      const k = H.i++;
      const c = H.cells[k] as Cell | undefined;
      if (c !== undefined && same(c.deps, deps)) return;
      H.cells[k] = { deps };
      H.pending.push(() => {
        c?.cleanup?.();
        H.cells[k] = { deps, cleanup: fn() ?? undefined };
      });
    },
  };
});

const client = vi.hoisted(() => ({
  readCodeCheck: vi.fn(),
  runCodeCheckNow: vi.fn(),
  acceptWarning: vi.fn(),
}));
vi.mock('./check-client', () => client);

const { useCodeCheck } = await import('./use-code-check');

const RUN: CodeCheckRun = {
  runId: 'run-1',
  edition: 'fbc9_nec2023',
  createdAt: '2026-12-22T15:41:00.000Z',
  results: [
    {
      ruleId: 'NE2-101',
      code: 'NEC',
      edition: 'fbc9_nec2023',
      section: '210.52(C)(1)',
      url: null,
      type: 'automatic',
      status: 'fail',
      severity: 'warning',
      objectId: 'piece-1',
      objectType: 'countertop_piece',
      unverified: false,
    },
  ],
  accepted: [],
};

function mount(store: ModelStore) {
  let out: ReturnType<typeof useCodeCheck> | undefined;
  // A stand-in component: each call is one render of the hook.
  const Harness = () => {
    H.active = true;
    H.i = 0;
    out = useCodeCheck({ projectId: 'p1', enabled: true, store });
    H.active = false;
    for (const e of H.pending.splice(0)) e();
    return null;
  };
  H.rerender = Harness;
  Harness();
  return () => out!;
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const pill = (s: { run: CodeCheckRun | null; changedSinceRun: boolean }) =>
  renderToStaticMarkup(
    (
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <CheckPill run={s.run} changedSinceRun={s.changedSinceRun} onOpen={() => {}} />
      </MessagesProvider>
    ) as ReactElement,
  );

describe('EZD-3115 AC-EZD-3115-4: a model edit after a run', () => {
  beforeEach(() => {
    H.cells = [];
    H.pending = [];
    client.readCodeCheck.mockReset().mockResolvedValue({ ok: true, answer: { run: null, canRun: true, canAccept: true } });
    client.runCodeCheckNow
      .mockReset()
      .mockResolvedValue({ ok: true, answer: { run: RUN, canRun: true, canAccept: true } });
  });

  it('keeps the stored results, sends no check request, and reads "Check not run" until Check is pressed again', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const store = createStore(() => ({ objects: new Map<string, unknown>() })) as unknown as ModelStore;
    const state = mount(store);
    await settle();
    expect(client.readCodeCheck).toHaveBeenCalledTimes(1);

    state().runCheck();
    await settle();
    expect(client.runCodeCheckNow).toHaveBeenCalledTimes(1);
    expect(state().run).toBe(RUN);
    expect(state().changedSinceRun).toBe(false);
    expect(pill(state())).not.toContain('Check not run');

    // One edit: a receptacle moved along its wall.
    store.setState({ objects: new Map([['d1', { id: 'd1', type: 'device' }]]) } as never);
    await settle();
    expect(state().run).toBe(RUN);
    expect(state().run?.results).toEqual(RUN.results);
    expect(state().changedSinceRun).toBe(true);
    expect(client.runCodeCheckNow).toHaveBeenCalledTimes(1);
    expect(client.readCodeCheck).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(pill(state())).toContain('Check not run');

    // A second edit changes nothing more and still sends nothing.
    store.setState({ objects: new Map([['d1', { id: 'd1', type: 'device', moved: true }]]) } as never);
    await settle();
    expect(client.runCodeCheckNow).toHaveBeenCalledTimes(1);
    expect(pill(state())).toContain('Check not run');

    // Check pressed again: one request, and the pill no longer reads "Check not run".
    state().runCheck();
    await settle();
    expect(client.runCodeCheckNow).toHaveBeenCalledTimes(2);
    expect(state().changedSinceRun).toBe(false);
    expect(pill(state())).not.toContain('Check not run');
    vi.unstubAllGlobals();
  });
});
