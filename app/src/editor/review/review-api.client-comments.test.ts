// EZD-1216 (AC-EZD-1216-1 "the office Client comments list shows that sheet"; assumptions EZD-1204 Settled "Where the
// contractor reads sheet comments": the review list's Client comments line opens the list): the browser keeps the
// Client comments line's link (the list's read) and drops it on any other line or any other address.
import { describe, expect, it } from 'vitest';
import { readSummary } from './review-api';

describe('EZD-1216 Client comments review line', () => {
  it('keeps the Client comments list link on the client_comment line', () => {
    expect(
      readSummary({
        count: 2,
        groups: [{ source: 'client_comment', count: 2, href: '/api/projects/p1/client-comments' }],
      }),
    ).toEqual({
      count: 2,
      groups: [{ source: 'client_comment', count: 2, href: '/api/projects/p1/client-comments' }],
    });
  });

  it('drops it on another line, and drops any other address on the client_comment line', () => {
    expect(
      readSummary({
        count: 1,
        groups: [{ source: 'field_measure', count: 1, href: '/api/projects/p1/client-comments' }],
      }),
    ).toEqual({ count: 1, groups: [{ source: 'field_measure', count: 1 }] });
    for (const href of ['https://example.com/api/projects/p1/client-comments', '/api/projects/p1/review', '/x']) {
      expect(readSummary({ count: 1, groups: [{ source: 'client_comment', count: 1, href }] })).toEqual({
        count: 1,
        groups: [{ source: 'client_comment', count: 1 }],
      });
    }
  });
});
