// EZD-1017 (S03 Live 3D preview, Open 3D; vault/build/assumptions/EZD-1017.md Settled "Shared renderer while on Plan":
// "The first preview loads scene-3d lazily"): the lazy module's `attach` gives the inspectors their link. Without the
// scene the link has no preview and `want` asks the feature for it; with the scene (made on that ask, or on a press of
// 3D) the link holds a preview drawn through the plan's offscreen draw; Open 3D presses the 3D tab as the header does;
// a stop takes the link back a task later unless the next attach put its own. Stand-ins as attach.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { previewLink } from '../../editor/inspector/preview-3d';
import { attach } from './index';

function controllers() {
  const plan = {
    attachCanvas: async () => 'ready' as const,
    setCanvasRect: () => {},
    renderOffscreen: vi.fn(() => null),
  };
  const c = {
    routed: createModelStore({ objects: new Map() }),
    phase: null,
    floors: undefined,
    plan,
  };
  return c as unknown as Parameters<typeof attach>[0];
}

function page() {
  const pressed: string[] = [];
  const shown: string[] = [];
  return {
    pressed,
    shown,
    page: {
      viewPressed: { notify: (v: string) => pressed.push(v) },
      // EZD-3036: attach also reads the shown view (Demo is turned off the first time 3D is shown).
      view: { set: (v: string) => shown.push(v), get: () => 'plan', subscribe: () => () => {} },
    } as never,
  };
}

beforeEach(() => {
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  previewLink.set(null);
});

describe('EZD-1017 attach and the inspector preview link', () => {
  it('before the scene is made the link has no preview; want asks the feature', () => {
    const want = vi.fn();
    const p = page();
    const stop = attach(controllers(), null, 'p-1', false, vi.fn(), p.page, want);
    const link = previewLink.get();
    expect(link).not.toBeNull();
    expect(link!.preview).toBeNull();
    link!.want();
    expect(want).toHaveBeenCalledTimes(1);
    stop();
  });

  it('with the scene the link holds a preview; Open 3D presses the 3D tab', () => {
    const p = page();
    const stop = attach(controllers(), null, 'p-1', true, vi.fn(), p.page, vi.fn());
    const link = previewLink.get()!;
    expect(link.preview).not.toBeNull();
    link.open(['a']);
    expect(p.pressed).toEqual(['3d']);
    expect(p.shown).toEqual(['3d']);
    stop();
  });

  it('a stop takes the link back a task later, unless the next attach put its own', () => {
    vi.useFakeTimers();
    const c = controllers();
    const p = page();
    const stop = attach(c, null, 'p-1', false, vi.fn(), p.page, vi.fn());
    stop();
    expect(previewLink.get()).not.toBeNull();
    const again = attach(c, null, 'p-1', true, vi.fn(), p.page, vi.fn());
    const next = previewLink.get();
    vi.advanceTimersByTime(0);
    expect(previewLink.get()).toBe(next);
    again();
    vi.advanceTimersByTime(0);
    expect(previewLink.get()).toBeNull();
  });
});
