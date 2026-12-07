// EZD-1015: the lazy module's `attach` (index.ts), the 3D feature's one call. Its guard is the session's
// (memory.ts); the page is a stand-in document (node has none). 11 rule 4 "a pan makes no commit": the idle load,
// which the first pan may start, tells the feature nothing while there is nothing to tell (EZD-207a B3).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { attach, type Scene3dOwn } from './index';
import { memoryGuardFor } from './memory';

function controllers() {
  const plan = { attachCanvas: async () => 'ready' as const, setCanvasRect: () => {} };
  const c = { routed: createModelStore({ objects: new Map() }), phase: null, floors: undefined, plan };
  return c as unknown as Parameters<typeof attach>[0];
}

beforeEach(() => {
  vi.stubGlobal('document', new EventTarget());
  // The saved views' list read (no network in tests).
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
});
afterEach(() => vi.unstubAllGlobals());

describe('EZD-1015 attach', () => {
  it('before 3D is pressed it only listens: nothing is told until the context is lost, then until it is back', () => {
    const c = controllers();
    const set = vi.fn<(own: Scene3dOwn) => void>();
    const stop = attach(c, null, 'p-1', false, set);
    expect(set).not.toHaveBeenCalled();
    const guard = memoryGuardFor(c.plan);
    guard.contextLost();
    expect(set).toHaveBeenLastCalledWith({ scene: null, views: null, lost: true });
    // The lighter mode alone is not news for the editor.
    guard.setLighter(false);
    expect(set).toHaveBeenCalledTimes(1);
    guard.contextRestored();
    expect(set).toHaveBeenLastCalledWith({ scene: null, views: null, lost: false });
    stop();
    guard.contextLost();
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('with 3D pressed it makes the scene and its views, lighter from the start after a loss, and disposes them at stop', () => {
    const c = controllers();
    memoryGuardFor(c.plan).contextLost();
    const set = vi.fn<(own: Scene3dOwn) => void>();
    const stop = attach(c, null, 'p-1', true, set);
    expect(set).toHaveBeenCalledTimes(1);
    const own = set.mock.calls[0]![0];
    expect(own.lost).toBe(true);
    expect(own.scene!.lighter.on()).toBe(true);
    expect(own.views).not.toBeNull();
    const told = vi.fn();
    own.scene!.lighter.subscribe(told);
    stop();
    // The scene no longer follows the guard.
    memoryGuardFor(c.plan).setLighter(false);
    expect(told).not.toHaveBeenCalled();
  });
});
