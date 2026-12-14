// EZD-2159: the bridge hands the mounted Next.js router to appNavigate and takes it back when it unmounts.
// Node environment: the effect is run by hand.
import { afterEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), refresh: vi.fn() };
const effects: Array<() => void | (() => void)> = [];
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useEffect: (fn: () => void | (() => void)) => {
    effects.push(fn);
  },
}));

import { appNavigate } from '../../lib/nav/app-navigate';
import { AppRouterBridge } from './AppRouterBridge';

const assign = vi.fn();
afterEach(() => vi.unstubAllGlobals());

describe('EZD-2159 AppRouterBridge', () => {
  it('draws nothing; once mounted, in-app hops go through the router; unmounted, through the browser', () => {
    vi.stubGlobal('window', { location: { assign } });
    expect(AppRouterBridge()).toBeNull();
    expect(effects).toHaveLength(1);
    const unmount = effects[0]!();
    appNavigate('/projects/p1/field-measure');
    expect(router.push.mock.calls).toEqual([['/projects/p1/field-measure']]);
    expect(assign).not.toHaveBeenCalled();
    (unmount as () => void)();
    appNavigate('/projects/p1');
    expect(assign.mock.calls).toEqual([['/projects/p1']]);
    expect(router.push).toHaveBeenCalledTimes(1);
  });
});
