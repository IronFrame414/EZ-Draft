// EZD-2162 (AC-EZD-2162-2 "a tap anywhere outside the sheet closes it"): the finger tap an `outsideCloses`
// InlineDialog closes on (a11y/InlineDialog.tsx watchTapOutside). iOS Safari sends no click after a tap on something
// that is not a control, so the tap is read from the pointer going down and lifting. The unit tests have no DOM: the
// document is a plain EventTarget and each event names its own target. The real tap is in
// e2e/ezd-2123-field-pack-dialogs.spec.ts.
import { describe, expect, it } from 'vitest';
import { TAP_SLOP_PX, watchTapOutside } from '../a11y/InlineDialog';

type Init = { id?: number; type?: string; x?: number; y?: number; target: EventTarget };

function pointer(name: string, { id = 1, type = 'touch', x = 8, y = 8, target }: Init): Event {
  const e = new Event(name);
  for (const [key, value] of Object.entries({ pointerId: id, pointerType: type, clientX: x, clientY: y, target })) {
    Object.defineProperty(e, key, { value });
  }
  return e;
}

function setup() {
  const doc = new EventTarget();
  const sheet = new EventTarget();
  const plan = new EventTarget();
  const taps: EventTarget[] = [];
  const stop = watchTapOutside(
    doc,
    (at) => at === sheet,
    (target) => taps.push(target),
  );
  const send = (name: string, init: Init) => doc.dispatchEvent(pointer(name, init));
  return { sheet, plan, taps, stop, send };
}

describe('EZD-2162 a finger tap outside an InlineDialog', () => {
  it('AC-EZD-2162-2: a finger down and up outside, with no click after it, is a tap outside on what was pressed', () => {
    const { plan, taps, send } = setup();
    send('pointerdown', { target: plan });
    expect(taps).toEqual([]);
    send('pointerup', { target: plan });
    expect(taps).toEqual([plan]);
  });

  it('AC-EZD-2162-2: a pen tap counts as well', () => {
    const { plan, taps, send } = setup();
    send('pointerdown', { target: plan, type: 'pen' });
    send('pointerup', { target: plan, type: 'pen' });
    expect(taps).toEqual([plan]);
  });

  it('a tap inside the sheet is not a tap outside', () => {
    const { sheet, taps, send } = setup();
    send('pointerdown', { target: sheet });
    send('pointerup', { target: sheet });
    expect(taps).toEqual([]);
  });

  it('a mouse press is left to its click', () => {
    const { plan, taps, send } = setup();
    send('pointerdown', { target: plan, type: 'mouse' });
    send('pointerup', { target: plan, type: 'mouse' });
    expect(taps).toEqual([]);
  });

  it('the tap slop is 10 px: a finger that lifts 10 px away tapped, one that lifts further dragged', () => {
    expect(TAP_SLOP_PX).toBe(10);
    const { plan, taps, send } = setup();
    send('pointerdown', { target: plan, x: 100, y: 100 });
    send('pointerup', { target: plan, x: 106, y: 108 });
    expect(taps).toEqual([plan]);
    send('pointerdown', { target: plan, x: 100, y: 100 });
    send('pointerup', { target: plan, x: 100, y: 111 });
    expect(taps).toEqual([plan]);
  });

  it('a press the browser took over (a scroll) is not a tap', () => {
    const { plan, taps, send } = setup();
    send('pointerdown', { target: plan });
    send('pointercancel', { target: plan });
    send('pointerup', { target: plan });
    expect(taps).toEqual([]);
  });

  it('another finger lifting does not end the first finger’s press as a tap', () => {
    const { plan, taps, send } = setup();
    send('pointerdown', { target: plan, id: 1 });
    send('pointerup', { target: plan, id: 2 });
    send('pointerup', { target: plan, id: 1 });
    expect(taps).toEqual([]);
  });

  it('a press that started inside and lifts outside is not a tap outside', () => {
    const { sheet, plan, taps, send } = setup();
    send('pointerdown', { target: sheet });
    send('pointerup', { target: plan });
    expect(taps).toEqual([]);
  });

  it('nothing is reported after the watch is stopped', () => {
    const { plan, taps, stop, send } = setup();
    stop();
    send('pointerdown', { target: plan });
    send('pointerup', { target: plan });
    expect(taps).toEqual([]);
  });
});
