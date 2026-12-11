// EZD-1414 (vault/build/assumptions/EZD-1414.md Settled "The list": the review list's "Field conflicts" line opens the
// Field conflicts list; EZD-1413 Settled "Where the screen opens": the "Field measurements" line opens S21): the browser
// keeps each line's editor review address and drops any other link, or one on another source's line.
import { describe, expect, it } from 'vitest';
import { readSummary } from './review-api';

describe('EZD-1414 review summary links to the editor review modes', () => {
  it('keeps the Field conflicts and Field measurements lines\' editor addresses', () => {
    const groups = [
      { source: 'field_conflict', count: 1, href: '/projects/p1?review=field-conflicts' },
      { source: 'field_measure', count: 2, href: '/projects/p1?review=field-measurements' },
    ];
    expect(readSummary({ count: 3, groups })).toEqual({ count: 3, groups });
  });

  it('drops a link that is not the line\'s own review address', () => {
    for (const href of [
      '/projects/p1?review=field-measurements',
      '/projects/p1?review=field-conflicts&x=1',
      'https://example.com/projects/p1?review=field-conflicts',
      '//evil.example/projects/p1?review=field-conflicts',
      '/projects/p1',
    ]) {
      expect(readSummary({ count: 1, groups: [{ source: 'field_conflict', count: 1, href }] })).toEqual({
        count: 1,
        groups: [{ source: 'field_conflict', count: 1 }],
      });
    }
    expect(
      readSummary({ count: 1, groups: [{ source: 'client_comment', count: 1, href: '/projects/p1?review=field-conflicts' }] }),
    ).toEqual({ count: 1, groups: [{ source: 'client_comment', count: 1 }] });
  });
});
