// EZD-3118 AC-EZD-3118-1 (2.5D build spec "Device mounting defaults": "Changing a counter height later does not move
// receptacles. Instead, a code check flags any receptacle now outside the rule"; audit decision "Code checks (reversal
// 7)": checks stay a run the user starts): in the editor, a receptacle at 42 in. over the sample kitchen's north counter
// (top 36 in.: base 34 1/2 + 1 1/2) passes NE2-104; raising the north wall's base cabinets to 42 in. (top 43 1/2 in.)
// leaves the receptacle's stored offset and height as they were, sends no check and turns the pill to "Check not
// run"; the next run lists one NE2-104 failure on it, 1 1/2 in. below the top (NEC 2023 allows none below). The
// hook runs under the same small stand-in for React's hooks as use-code-check.test.tsx (no DOM in the app's unit
// tests); the server call is a stub that runs the geometry check on the store's objects (CLAUDE.md rule 5).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStore } from 'zustand/vanilla';
import { describe, expect, it, vi } from 'vitest';
import { createRuleRegistry, parseStoredObject, runCodeCheck, type ModelObject } from '@ezdraft/geometry';
import { necRules100230Part3 } from '@ezdraft/geometry/code-check/rules/nec-100-230-3';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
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

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Device = Extract<ModelObject, { type: 'device' }>;
const FBC9 = 'fbc9_nec2023';
const R1 = 'f0000000-0000-4000-8000-000000031183';

const parsed = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
// The north wall: the horizontal wall farthest north (the fixture's walls run along x 0, x W, y 0 and y D).
const northOf = (objects: readonly ModelObject[]): Wall => {
  const flat = objects.filter((o): o is Wall => o.type === 'wall' && o.data.geometry.start.y === o.data.geometry.end.y);
  return flat.reduce((a, b) => (b.data.geometry.start.y > a.data.geometry.start.y ? b : a));
};

/** The sample kitchen with its own north receptacles left out and one GFCI receptacle at offset 108, 42 in. */
function kitchen(): ModelObject[] {
  const base = parsed();
  const north = northOf(base);
  const level = base.find((o) => o.type === 'floor')!.id;
  const out = base.filter(
    (o) =>
      !(
        o.type === 'device' &&
        (o.data.geometry.host?.kind === 'wall'
          ? o.data.geometry.host.wallId === north.id
          : o.data.geometry.point?.y === north.data.geometry.start.y)
      ),
  );
  out.push({
    id: R1,
    type: 'device',
    data: {
      geometry: { host: { kind: 'wall', wallId: north.id, side: 'right', offset: 108, height: 42 } },
      status: 'new',
      level,
      attributes: { kind: 'receptacle_gfci' },
    },
  } as Device);
  return out;
}

const raise = (objects: readonly ModelObject[], base: number): ModelObject[] => {
  const north = northOf(objects);
  return objects.map((o) =>
    o.id === north.id && o.type === 'wall'
      ? { ...o, data: { ...o.data, attributes: { ...o.data.attributes, cabinetHeights: { base, wallTop: 84 } } } }
      : o,
  );
};

const asMap = (objects: readonly ModelObject[]) => new Map(objects.map((o) => [o.id, o]));
let runs = 0;
function checkOf(objects: readonly ModelObject[]): CodeCheckRun {
  runs += 1;
  const rules = necRules100230Part3(FBC9).filter((r) => r.id === 'NE2-104');
  const registry = createRuleRegistry([{ code: 'NEC', edition: FBC9, rules }]);
  const results = runCodeCheck({ model: { objects: [...objects] }, edition: FBC9, registry, verifiedRuleIds: new Set(), project: {} });
  return { runId: `run-${runs}`, edition: FBC9, createdAt: '2026-12-23T15:41:00Z', results, accepted: [] };
}

function mount(store: ModelStore) {
  let out: ReturnType<typeof useCodeCheck> | undefined;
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

describe('EZD-3118 AC-EZD-3118-1: raising the counter after a run', () => {
  it('passes, then after the raise keeps the receptacle where it was, reads "Check not run", and the next run lists one NE2-104 failure', async () => {
    const store = createStore(() => ({ objects: asMap(kitchen()) })) as unknown as ModelStore;
    const current = () => [...(store.getState().objects as unknown as Map<string, ModelObject>).values()];
    client.readCodeCheck.mockResolvedValue({ ok: true, answer: { run: null, canRun: true, canAccept: true } });
    client.runCodeCheckNow.mockImplementation(async () => ({ ok: true, answer: { run: checkOf(current()), canRun: true, canAccept: true } }));
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const state = mount(store);
    await settle();

    state().runCheck();
    await settle();
    expect(state().run?.results).toEqual([]);
    expect(pill(state())).toContain('No warnings');
    const stored = structuredClone((current().find((o) => o.id === R1) as Device).data.geometry);

    // The north wall's base cabinets raised to 42 in.
    store.setState({ objects: asMap(raise(current(), 42)) } as never);
    await settle();
    expect((current().find((o) => o.id === R1) as Device).data.geometry).toEqual(stored);
    expect(client.runCodeCheckNow).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(state().run?.results).toEqual([]);
    expect(pill(state())).toContain('Check not run');

    state().runCheck();
    await settle();
    const failures = (state().run?.results ?? []).filter((r) => r.ruleId === 'NE2-104' && r.status === 'fail');
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ objectId: R1, values: { measure: 'below_top', below: 1.5 } });
    expect(pill(state())).toContain('1 warning');
    expect((current().find((o) => o.id === R1) as Device).data.geometry).toEqual(stored);
    vi.unstubAllGlobals();
  });
});
