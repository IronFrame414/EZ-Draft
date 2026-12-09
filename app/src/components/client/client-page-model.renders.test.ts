// EZD-1203 (vault/build/assumptions/EZD-1203.md Settled "Order, swipe and dots", "Before/after slider"; S08b Data
// shown "Render code: room letter plus a two-digit sequence per room (K-01, F-01, B-01)"): the render card's pure
// helpers. Expected values come from those rows: code order is room letter then number, a render without a code goes
// last; the handle starts at 50 and an arrow key moves it 5; a swipe moves one slide.
import { describe, expect, it } from 'vitest';
import {
  SLIDER_START,
  SLIDER_STEP,
  byRenderCode,
  renderCodeLabel,
  slideAfterSwipe,
  sliderAt,
  sliderKey,
} from './client-page-model';

describe('EZD-1203 render card helpers', () => {
  it('shows a stored code with its hyphen (K01 is "K-01") and nothing for no code', () => {
    expect(renderCodeLabel('K01')).toBe('K-01');
    expect(renderCodeLabel('B12')).toBe('B-12');
    expect(renderCodeLabel(null)).toBeNull();
  });

  it('orders slides by code: room letter, then number; no code last, in the order read', () => {
    const list = [
      { id: 'x', code: null },
      { id: 'k2', code: 'K02' },
      { id: 'b1', code: 'B01' },
      { id: 'y', code: null },
      { id: 'k1', code: 'K01' },
      { id: 'f1', code: 'F01' },
    ];
    expect(byRenderCode(list).map((r) => r.id)).toEqual(['b1', 'f1', 'k1', 'k2', 'x', 'y']);
  });

  it('starts the handle at the middle and moves it 5% per arrow key, within 0 to 100', () => {
    expect(SLIDER_START).toBe(50);
    expect(SLIDER_STEP).toBe(5);
    expect(sliderKey(50, 'ArrowLeft')).toBe(45);
    expect(sliderKey(50, 'ArrowRight')).toBe(55);
    expect(sliderKey(2, 'ArrowLeft')).toBe(0);
    expect(sliderKey(98, 'ArrowRight')).toBe(100);
    expect(sliderKey(40, 'Home')).toBe(0);
    expect(sliderKey(40, 'End')).toBe(100);
    expect(sliderKey(40, 'Enter')).toBeNull();
  });

  it('puts the handle where the pointer is across the picture', () => {
    expect(sliderAt(150, 100, 200)).toBe(25);
    expect(sliderAt(50, 100, 200)).toBe(0);
    expect(sliderAt(400, 100, 200)).toBe(100);
    expect(sliderAt(10, 0, 0)).toBe(50);
  });

  it('moves one slide per swipe (left is the next), never past the ends; a short drag is not a swipe', () => {
    expect(slideAfterSwipe(0, -80, 3)).toBe(1);
    expect(slideAfterSwipe(1, 80, 3)).toBe(0);
    expect(slideAfterSwipe(2, -80, 3)).toBe(2);
    expect(slideAfterSwipe(0, 80, 3)).toBe(0);
    expect(slideAfterSwipe(1, -10, 3)).toBe(1);
  });
});
