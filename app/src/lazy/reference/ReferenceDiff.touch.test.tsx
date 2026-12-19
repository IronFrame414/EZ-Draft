// EZD-2172 (11 Non-functional requirements "iPad touch targets at least 44 px"; audit 2026-12-17 N12): the
// Reference diff list's plain rows are 44 px tall on touch; desktop keeps 36 px and a tagged row keeps 56 px.
import { describe, expect, it } from 'vitest';
import { DIFF_ROW_PX, DIFF_ROW_TAGGED_PX, DIFF_ROW_TOUCH_PX, rowOffsets } from './ReferenceDiff';

describe('EZD-2172 Reference diff rows on touch', () => {
  it('a plain row is 44 px on touch and 36 px with a mouse; a tagged row is 56 px on both', () => {
    expect(DIFF_ROW_TOUCH_PX).toBe(44);
    expect(DIFF_ROW_PX).toBe(36);
    expect(DIFF_ROW_TAGGED_PX).toBe(56);
    expect(rowOffsets([false, true, false], true)).toEqual([0, 44, 100, 144]);
    expect(rowOffsets([false, true, false])).toEqual([0, 36, 92, 128]);
  });
});
