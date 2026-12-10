// EZD-1413 (S21 Entry points "Notification when a measurement arrives"; assumptions EZD-1413 Settled "Where the screen
// opens": the review list's line and the notification link open the S21 left-panel mode, and its back arrow returns to
// the tabs). The address's ask and what closing leaves of the address; the bell opening the screen while the editor is
// already open is in e2e/field-measurements-review.spec.ts.
import { describe, expect, it } from 'vitest';
import { opensReview, withoutReview } from './field-measurements';

describe('EZD-1413 the address opens the review screen', () => {
  it('?review=field-measurements asks for the screen; other addresses do not', () => {
    expect(opensReview('?review=field-measurements')).toBe(true);
    expect(opensReview('?conflicts=open&review=field-measurements')).toBe(true);
    expect(opensReview('?review=other')).toBe(false);
    expect(opensReview('')).toBe(false);
  });

  it('closing takes only the ask off the address', () => {
    expect(withoutReview('http://x.test/projects/p1?review=field-measurements')).toBe('/projects/p1');
    expect(withoutReview('http://x.test/projects/p1?conflicts=open&review=field-measurements#a')).toBe(
      '/projects/p1?conflicts=open#a',
    );
  });
});
