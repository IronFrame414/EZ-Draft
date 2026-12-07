// EZD-922a (S11 States "Empty"; CLAUDE.md rule 11; EZD-901b AC-2): the Reference button shows for every project, but
// the reference module still loads at page load only for a project with something to draw or watch.
import { describe, expect, it } from 'vitest';
import { needsReferenceModule } from './ReferenceDrawing';

describe('EZD-922a reference list in the editor', () => {
  it('a project with no reference, or only failed ones, still loads no reference module at page load', () => {
    expect(needsReferenceModule({ references: [], converting: [] })).toBe(false);
    expect(
      needsReferenceModule({ references: [{ id: 'r', status: 'failed' }], converting: [] }),
    ).toBe(false);
  });
});
