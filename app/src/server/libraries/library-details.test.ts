// EZD-817 (S15h Detail row Duplicate; DETAIL_TITLE_MAX 120, packages/geometry detail schema; vault/build/assumptions/
// EZD-817.md: a duplicate is titled "{title} (copy)", the title cut so the whole fits 120 characters).
import { describe, expect, it } from 'vitest';
import { duplicateTitle, parseDetailRename } from './library-details';

describe('EZD-817 library detail titles', () => {
  it('a duplicate is "{title} (copy)" within 120 characters', () => {
    expect(duplicateTitle('Shower curb')).toBe('Shower curb (copy)');
    const long = 'a'.repeat(120);
    expect(duplicateTitle(long)).toBe(`${'a'.repeat(113)} (copy)`);
    expect(duplicateTitle(long)).toHaveLength(120);
  });

  it('a rename takes a trimmed title of 1 to 120 characters with ink', () => {
    expect(parseDetailRename({ title: '  Tile niche ' })).toBe('Tile niche');
    expect(parseDetailRename({ title: '   ' })).toBeNull();
    expect(parseDetailRename({ title: 'x'.repeat(121) })).toBeNull();
    expect(parseDetailRename({ title: 'x', extra: 1 })).toBeNull();
  });
});
