// EZD-1414 (vault/build/assumptions/EZD-1414.md Settled "The list": a left-panel mode opened from the review list's
// "Field conflicts" line, the field_conflict notification and S21's "Conflicts (n)" link). The address's ask, what
// closing leaves of the address, and the list's place before the field measurements review (both read ?review=).
import { describe, expect, it } from 'vitest';
import { fieldConflictsPath } from '../../lib/field-conflicts/types';
import { feature, opensConflicts, withoutConflicts } from './field-conflicts';
import { feature as fieldMeasurements, opensReview } from './field-measurements';

describe('EZD-1414 the address opens the Field conflicts list', () => {
  it('?review=field-conflicts asks for the list, and not for the field measurements review', () => {
    expect(fieldConflictsPath('p 1')).toBe('/projects/p%201?review=field-conflicts');
    expect(opensConflicts('?review=field-conflicts')).toBe(true);
    expect(opensConflicts('?conflicts=open&review=field-conflicts')).toBe(true);
    expect(opensConflicts('?review=field-measurements')).toBe(false);
    expect(opensConflicts('')).toBe(false);
    expect(opensReview('?review=field-conflicts')).toBe(false);
  });

  it('closing takes only the ask off the address', () => {
    expect(withoutConflicts('http://x.test/projects/p1?review=field-conflicts')).toBe('/projects/p1');
    expect(withoutConflicts('http://x.test/projects/p1?conflicts=open&review=field-conflicts#a')).toBe(
      '/projects/p1?conflicts=open#a',
    );
  });

  it('takes the left panel before the field measurements review', () => {
    expect(feature.order).toBeLessThan(fieldMeasurements.order);
    expect(feature.leftPanel).toBeTypeOf('function');
    expect(feature.overlay).toBeTypeOf('function');
  });
});
