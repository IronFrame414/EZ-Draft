// EZD-1015 (vault/build/assumptions/EZD-1015.md Settled "Context loss on the shared renderer also stops Plan", "What
// 'lighter mode' is": "kept for the session"): the editor's memory guard.
import { describe, expect, it, vi } from 'vitest';
import { createContextGuard, memoryGuardFor, PLAN_CANVAS, type GuardedPlan } from './memory';

describe('EZD-1015 memory guard', () => {
  it('a context loss stops Plan and turns the lighter mode on; the restore ends the loss and keeps the lighter mode', () => {
    const g = createContextGuard();
    const told = vi.fn();
    g.subscribe(told);
    expect([g.lost(), g.lighter()]).toEqual([false, false]);
    g.contextLost();
    expect([g.lost(), g.lighter()]).toEqual([true, true]);
    g.contextRestored();
    expect([g.lost(), g.lighter()]).toEqual([false, true]);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('the 3D control turns the lighter mode off; the loss stays until the restore', () => {
    const g = createContextGuard();
    g.contextLost();
    g.setLighter(false);
    expect([g.lost(), g.lighter()]).toEqual([true, false]);
  });

  it('tells its listeners only of a change, and stops after unsubscribe', () => {
    const g = createContextGuard();
    const told = vi.fn();
    const off = g.subscribe(told);
    g.contextRestored();
    g.setLighter(false);
    expect(told).not.toHaveBeenCalled();
    off();
    g.contextLost();
    expect(told).not.toHaveBeenCalled();
  });
});

// The page, as far as the guard uses it: capture listeners, the plan canvas and a new canvas element.
function fakePage() {
  const doc = new EventTarget() as EventTarget & Record<string, unknown>;
  const canvasOf = (name: string) => {
    const c = new EventTarget() as EventTarget & Record<string, unknown>;
    c.name = name;
    c.className = 'canvas';
    c.matches = (sel: string) => sel === PLAN_CANVAS && c.inPage === true;
    c.parentElement = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
    c.replaceWith = (next: typeof c) => {
      c.inPage = false;
      next.inPage = true;
      doc.current = next;
    };
    // Events on the canvas reach the document's capture listeners, as in a page.
    c.fire = (type: string) => {
      const e = new Event(type);
      Object.defineProperty(e, 'target', { value: c });
      doc.dispatchEvent(e);
    };
    return c;
  };
  const first = canvasOf('first');
  first.inPage = true;
  doc.current = first;
  doc.querySelector = () => doc.current;
  doc.createElement = () => canvasOf('fresh');
  return { doc: doc as unknown as Document, first: first as unknown as { fire(type: string): void } };
}

function fakePlan(result: 'ready' | 'failed' = 'ready') {
  const attached: unknown[] = [];
  const rects: unknown[] = [];
  const plan: GuardedPlan = {
    attachCanvas: async (canvas) => {
      attached.push(canvas);
      return result;
    },
    setCanvasRect: (rect) => void rects.push(rect),
  };
  return { plan, attached, rects };
}

describe('EZD-1015 the session guard on the shared canvas', () => {
  it('is the same guard for the same plan controller', () => {
    const { plan } = fakePlan();
    expect(memoryGuardFor(plan)).toBe(memoryGuardFor(plan));
    expect(memoryGuardFor(fakePlan().plan)).not.toBe(memoryGuardFor(plan));
  });

  it('a webglcontextlost on the plan canvas stops Plan and turns the lighter mode on; the restore ends the loss and redraws', () => {
    const { plan, rects } = fakePlan();
    const { doc, first } = fakePage();
    const guard = memoryGuardFor(plan);
    const stop = guard.watch(doc);
    first.fire('webglcontextlost');
    expect([guard.lost(), guard.lighter()]).toEqual([true, true]);
    first.fire('webglcontextrestored');
    expect([guard.lost(), guard.lighter()]).toEqual([false, true]);
    // The same size again: the plan controller asks its renderer for one frame.
    expect(rects).toEqual([{ left: 0, top: 0, width: 800, height: 600 }]);
    stop();
    first.fire('webglcontextlost');
    expect(guard.lost()).toBe(false);
  });

  it('one handler pair however many watch, kept until the last stops', () => {
    const { plan } = fakePlan();
    const { doc, first } = fakePage();
    const guard = memoryGuardFor(plan);
    const told = vi.fn();
    guard.subscribe(told);
    const a = guard.watch(doc);
    const b = guard.watch(doc);
    first.fire('webglcontextlost');
    expect(told).toHaveBeenCalledTimes(1);
    a();
    a();
    first.fire('webglcontextrestored');
    expect(guard.lost()).toBe(false);
    b();
  });

  it('another canvas, or the plan canvas once out of the page, is not heard', () => {
    const { plan } = fakePlan();
    const { doc } = fakePage();
    const guard = memoryGuardFor(plan);
    guard.watch(doc);
    const e = new Event('webglcontextlost');
    Object.defineProperty(e, 'target', { value: { matches: () => false } });
    doc.dispatchEvent(e);
    expect(guard.lost()).toBe(false);
  });

  it('Retry puts a new canvas in the old one\'s place and starts the plan on it; the loss ends when it is up', async () => {
    const { plan, attached } = fakePlan();
    const { doc, first } = fakePage();
    const guard = memoryGuardFor(plan);
    guard.watch(doc);
    first.fire('webglcontextlost');
    await guard.retry(doc);
    expect(attached).toHaveLength(1);
    expect((attached[0] as { name: string; className: string }).name).toBe('fresh');
    expect((attached[0] as { className: string }).className).toBe('canvas');
    expect(doc.querySelector(PLAN_CANVAS)).toBe(attached[0]);
    expect([guard.lost(), guard.lighter()]).toEqual([false, true]);
  });

  it('a Retry that cannot start the canvas keeps the error', async () => {
    const { plan } = fakePlan('failed');
    const { doc, first } = fakePage();
    const guard = memoryGuardFor(plan);
    guard.watch(doc);
    first.fire('webglcontextlost');
    await guard.retry(doc);
    expect(guard.lost()).toBe(true);
  });
});
