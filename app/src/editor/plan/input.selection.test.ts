// EZD-2075 (AC-EZD-2075-2): the plan surface takes no browser text selection and no browser drag. In Chromium on
// Linux a double-click on the surface left a selection, and the next press and drag started the browser's own drag,
// which cancelled the pointer mid-drag (CI run 47584426789: the ramp's bottom edge was never drawn).
// AC-EZD-2075-1 (the cause): the last describe plays what the Linux run logged (down, one move, dragstart,
// pointercancel, then the click) through the ramp tool: the cancel resets it and the click places nothing.
import { describe, expect, test } from 'vitest';
import { initialRampState, reduceRamp, type RampInput } from '../tools/ramp-tool';
import { createPlanInput, type InputSurface, type PlanPointerEvent } from './input';

function setup() {
  const surface = new EventTarget() as unknown as InputSurface;
  Object.assign(surface, {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture: () => {},
  });
  const events: PlanPointerEvent[] = [];
  const input = createPlanInput({
    surface,
    keys: new EventTarget(),
    getView: () => ({ x: 0, y: 0, ppi: 1 }),
    setView: () => {},
    getReceiver: () => (e) => events.push(e),
    getZoom100: () => 1,
  });
  const fire = (type: string, x = 0, y = 0) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: x,
      clientY: y,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
    });
    surface.dispatchEvent(event);
    return event;
  };
  return { fire, events, input };
}

describe('EZD-2075 the plan surface refuses browser selection and drag', () => {
  test('AC-EZD-2075-2 selectstart and dragstart on the surface are prevented', () => {
    const s = setup();
    expect(s.fire('selectstart').defaultPrevented).toBe(true);
    expect(s.fire('dragstart').defaultPrevented).toBe(true);
  });

  test('AC-EZD-2075-2 a press and drag after a double-click still delivers its down, moves and up', () => {
    const s = setup();
    s.fire('pointerdown', 100, 100);
    s.fire('pointerup', 100, 100);
    s.fire('click', 100, 100);
    s.fire('pointerdown', 100, 100);
    expect(s.fire('selectstart').defaultPrevented).toBe(true);
    s.fire('pointerup', 100, 100);
    s.fire('click', 100, 100);
    s.fire('dblclick', 100, 100);
    s.events.length = 0;
    s.fire('pointerdown', 200, 100);
    s.fire('pointermove', 236, 100);
    // The browser asks to start its own drag here; refused, it sends no pointercancel.
    expect(s.fire('dragstart', 200, 100).defaultPrevented).toBe(true);
    s.fire('pointermove', 272, 100);
    s.fire('pointerup', 272, 100);
    expect(s.events.map((e) => [e.kind, e.screen.x])).toEqual([
      ['down', 200],
      ['move', 236],
      ['move', 272],
      ['up', 272],
    ]);
  });

  test('after dispose the surface no longer prevents them', () => {
    const s = setup();
    s.input.dispose();
    expect(s.fire('selectstart').defaultPrevented).toBe(false);
    expect(s.fire('dragstart').defaultPrevented).toBe(false);
  });
});

// Points and gestures of app/e2e/guard-ramp-loft.spec.ts: the bottom edge dragged from (300,-20) to (336,-20), then a
// click at (310,-92); 2 px per inch, so the screen points are 72 px apart along the edge.
describe('EZD-2075 AC-EZD-2075-1 the cause: a pointer cancelled mid-drag loses the ramp', () => {
  const run = (inputs: RampInput[]) => {
    let state = initialRampState();
    let placed = 0;
    for (const i of inputs) {
      const step = reduceRamp(state, i);
      state = step.state;
      if (step.place !== null) placed += 1;
    }
    return { state, placed };
  };
  const a = { x: 300, y: -20 };
  const mid = { x: 318, y: -20 };
  const b = { x: 336, y: -20 };
  const c = { x: 310, y: -92 };
  const click: RampInput[] = [
    { type: 'move', at: c },
    { type: 'down', at: c, screen: { x: 1068, y: 372 } },
    { type: 'up', at: c, screen: { x: 1068, y: 372 } },
  ];

  test('AC-EZD-2075-1 the browser drag cancels the pointer at the first move: the edge is dropped and the click places nothing', () => {
    const r = run([
      { type: 'down', at: a, screen: { x: 1048, y: 228 } },
      { type: 'move', at: mid },
      { type: 'cancel' },
      ...click,
    ]);
    expect(r.placed).toBe(0);
    expect(r.state.bottom).toBeNull();
  });

  test('AC-EZD-2075-1 with the drag kept (no cancel) the same click places the ramp', () => {
    const r = run([
      { type: 'down', at: a, screen: { x: 1048, y: 228 } },
      { type: 'move', at: mid },
      { type: 'move', at: b },
      { type: 'up', at: b, screen: { x: 1120, y: 228 } },
      ...click,
    ]);
    expect(r.placed).toBe(1);
  });
});
