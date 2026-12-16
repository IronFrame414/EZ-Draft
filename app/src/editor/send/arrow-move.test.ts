// EZD-2134 (AC-EZD-2134-1 "ArrowUp and ArrowDown move the task one place ... the first row does not move up and the
// last does not move down"; AC-EZD-2134-2 the same move on the Send composer's selections). Expected places are the
// criterion's: one place up or down, nothing at the ends, nothing for any other key.
import { describe, expect, it } from 'vitest';
import { arrowTarget } from './arrow-move';

describe('EZD-2134 arrow-key move', () => {
  it('AC-EZD-2134-1 ArrowUp moves a row one place up and ArrowDown one place down', () => {
    expect(arrowTarget('ArrowUp', 1, 3)).toBe(0);
    expect(arrowTarget('ArrowUp', 2, 3)).toBe(1);
    expect(arrowTarget('ArrowDown', 0, 3)).toBe(1);
    expect(arrowTarget('ArrowDown', 1, 3)).toBe(2);
  });

  it('AC-EZD-2134-1 the first row does not move up and the last does not move down', () => {
    expect(arrowTarget('ArrowUp', 0, 3)).toBeNull();
    expect(arrowTarget('ArrowDown', 2, 3)).toBeNull();
    expect(arrowTarget('ArrowUp', 0, 1)).toBeNull();
    expect(arrowTarget('ArrowDown', 0, 1)).toBeNull();
  });

  it('other keys move nothing', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Tab', 'a'])
      expect(arrowTarget(key, 1, 3)).toBeNull();
  });
});
