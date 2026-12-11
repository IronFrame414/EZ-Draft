// EZD-1413 (S21 Layout "both values dimensioned"; board S21FieldMeasReview: the model line 30 px under the field
// line). Expected values by hand: A (0, 0), B (36.25, 0), model 36", on a view of 2 px per inch with +y up drawn at
// screen y = 100 - 2y: A is at (0, 100), B at (72.5, 100); the model line runs from (0, 130) to (72, 130); the field
// pill is 14 px above the field line's middle, (36.25, 86); the model pill 14 px under the model line's middle,
// (36, 144); the difference chip 40 px past B at the field pill's height, (112.5, 86).
import { describe, expect, it } from 'vitest';
import { dimensionShapes } from './canvas-shapes';

const toScreen = (p: { x: number; y: number }) => ({ x: 2 * p.x, y: 100 - 2 * p.y });

describe('EZD-1413 the measurement drawn on the plan', () => {
  it('dimensions the field value from A to B and the model value 30 px under it', () => {
    const s = dimensionShapes({ pointA: { x: 0, y: 0 }, pointB: { x: 36.25, y: 0 }, model: 36 }, toScreen);
    expect(s).toEqual({
      a: { x: 0, y: 100 },
      b: { x: 72.5, y: 100 },
      modelA: { x: 0, y: 130 },
      modelB: { x: 72, y: 130 },
      fieldPill: { x: 36.25, y: 86 },
      modelPill: { x: 36, y: 144 },
      chip: { x: 112.5, y: 86 },
    });
  });

  it('a vertical span keeps the model line to its right', () => {
    // A (0, 0) to B (0, 10): on screen (0, 100) to (0, 80); the model line 30 px to the right.
    const s = dimensionShapes({ pointA: { x: 0, y: 0 }, pointB: { x: 0, y: 10 }, model: 10 }, toScreen);
    expect(s?.modelA.x).toBeCloseTo(30, 9);
    expect(s?.modelB).toEqual({ x: 30, y: 80 });
  });

  it('one point for A and B draws nothing', () => {
    expect(dimensionShapes({ pointA: { x: 5, y: 5 }, pointB: { x: 5, y: 5 }, model: 36 }, toScreen)).toBeNull();
  });
});
