// EZD-2124 (A11y audit 2026-12-11 A3; spec 11 "touch targets at least 44 px"; S17 Photo pin "Tap opens photo + note";
// AC-EZD-2124-1 "The invisible tap circle of a photo pin has a radius of three times the pin radius, so at the opening
// zoom on a 390 px wide phone it is at least 44 px across; the drawn marker size is unchanged"; AC-EZD-2124-2 "Where two
// pins' tap circles overlap, a tap opens the pin whose centre is nearer the tap point"). Expected values are hand
// arithmetic: the pin radius is a fiftieth of the view's longer side, so a 500 x 300 inch view has a 10 inch marker and
// a 30 inch tap circle; the tap circle is 6/50 = 12% of the longer side across, and 12% of 390 px is 46.8 px.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { pinAt, pinRadius, pinTapRadius, type PlanPin } from '../photo-pins';
import { PinMarks } from './FieldPlan';

const pin = (key: string, x: number, y: number): PlanPin => ({
  key,
  xy: { x, y },
  roomId: null,
  note: null,
  source: { kind: 'server', pinId: key, photo: false },
});

describe('EZD-2124 photo pin tap area', () => {
  it('AC-EZD-2124-1: the tap radius is three times the pin radius; the marker radius is unchanged', () => {
    const box = { width: 500, height: 300 };
    expect(pinRadius(box)).toBe(10);
    expect(pinTapRadius(box)).toBe(30);
    expect(pinTapRadius({ width: 300, height: 500 })).toBe(30);
  });

  it('AC-EZD-2124-1: at the opening zoom on a 390 px wide phone the tap circle is at least 44 px across', () => {
    // The opening zoom fits the view's longer side to the 390 px canvas, so one drawing unit is 390 / 500 px.
    const box = { width: 500, height: 400 };
    const across = 2 * pinTapRadius(box) * (390 / 500);
    expect(across).toBeCloseTo(46.8, 6);
    expect(across).toBeGreaterThanOrEqual(44);
  });

  it('AC-EZD-2124-1: the drawn pin has a transparent tap circle of 3 r over a marker of r', () => {
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('field', 'en')}>
        <svg>
          <PinMarks pins={[pin('a', 60, 90)]} r={10} onPin={() => undefined} />
        </svg>
      </MessagesProvider>,
    );
    expect(html).toMatch(/<circle data-testid="photo-pin-tap" cx="60" cy="-90" r="30" fill="transparent" stroke="none"/);
    expect(html).toMatch(/<circle cx="60" cy="-90" r="10" fill="var\(--ez-cobalt\)"/);
    expect(html.match(/<circle/g)).toHaveLength(2);
  });
});

describe('EZD-2124 pinAt: the pin a tap opens', () => {
  // Two pins 40 inches apart with 30 inch tap circles: the circles overlap from x = 10 to x = 30.
  const a = pin('a', 0, 0);
  const b = pin('b', 40, 0);

  it('AC-EZD-2124-2: a tap between two close pins opens the one whose centre is nearer', () => {
    expect(pinAt([a, b], { x: 15, y: 0 }, 30)?.key).toBe('a');
    expect(pinAt([a, b], { x: 25, y: 0 }, 30)?.key).toBe('b');
    // The order the pins are drawn in does not decide it.
    expect(pinAt([b, a], { x: 15, y: 0 }, 30)?.key).toBe('a');
    expect(pinAt([b, a], { x: 25, y: 0 }, 30)?.key).toBe('b');
  });

  it('distance is measured in both directions: (22, 12) is 25.1 from a and 21.6 from b', () => {
    expect(pinAt([a, b], { x: 22, y: 12 }, 30)?.key).toBe('b');
    expect(pinAt([a, b], { x: 18, y: -12 }, 30)?.key).toBe('a');
  });

  it('a tap inside one tap circle only opens that pin; the edge counts', () => {
    expect(pinAt([a, b], { x: -20, y: 0 }, 30)?.key).toBe('a');
    expect(pinAt([a, b], { x: 70, y: 0 }, 30)?.key).toBe('b');
  });

  it('a tap the same distance from both opens the first; a tap outside every tap circle opens none', () => {
    expect(pinAt([a, b], { x: 20, y: 0 }, 30)?.key).toBe('a');
    expect(pinAt([a, b], { x: 71, y: 0 }, 30)).toBeNull();
    expect(pinAt([], { x: 0, y: 0 }, 30)).toBeNull();
  });
});
