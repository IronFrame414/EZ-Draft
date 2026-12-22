// EZD-3155 (AC-EZD-3155-1): the page's first tool (`?tool=wall`, Trace by hand from a layout import) is taken once, by
// the first editor open, so a reopen (Retry, Revert) keeps the tool the user is on.
import { describe, expect, it } from 'vitest';
import { createFeaturePage } from '../shared/feature-page';

describe('EZD-3155 first tool of the page', () => {
  it('answers the Wall tool once, then nothing', () => {
    const page = createFeaturePage('plan', 'wall');
    expect(page.takeFirstTool()).toBe('wall');
    expect(page.takeFirstTool()).toBeNull();
  });

  it('a page opened without one has none', () => {
    expect(createFeaturePage().takeFirstTool()).toBeNull();
    expect(createFeaturePage('sheets').takeFirstTool()).toBeNull();
  });
});
