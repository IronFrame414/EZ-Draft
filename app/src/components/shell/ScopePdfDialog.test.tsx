// EZD-735 (assumptions EZD-735 Settled "a small dialog with a Version select and Download"; wording "Scope PDF",
// "Version", "Working copy", "Download"): the dialog draws its title, the Version select with the working copy first
// (picked) and each version after it, Cancel, and Download as the form's submit button.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ScopePdfDialog, pickDesignOption, rendersOfOption } from './ScopePdfDialog';

describe('EZD-735 ScopePdfDialog', () => {
  it('draws the Version select, working copy first, and Download', () => {
    const out = renderToStaticMarkup(
      <ScopePdfDialog
        title="Scope PDF"
        versionLabel="Version"
        downloadLabel="Download"
        cancelLabel="Cancel"
        acknowledgeLabel="I understand."
        options={[
          { value: '', label: 'Working copy' },
          { value: 'r1', label: 'Rev 1' },
          { value: 'v1', label: 'Version 1' },
        ]}
        onDownload={vi.fn(async () => true)}
        onClose={vi.fn()}
      />,
    );
    expect(out).toContain('Scope PDF');
    expect(out).toMatch(/<label[^>]*>Version<select[^>]*data-testid="scope-pdf-version"/);
    expect(out).toMatch(/<option value="" selected="">Working copy<\/option><option value="r1">Rev 1<\/option><option value="v1">Version 1<\/option>/);
    expect(out).toMatch(/<button type="submit"[^>]*data-testid="scope-pdf-download"[^>]*>Download<\/button>/);
    expect(out).toContain('>Cancel</button>');
  });
});

// EZD-737 (AC-EZD-737-1; vault/build/assumptions/EZD-737.md Settled "Which renders can be picked": "either Before or
// After can be 'Drawing' (EZD-735) or a render"; "Design option pick": "the render list narrows to that option's
// renders"; EZD-1111 wording "Design option", "Base model", "Before image", "After image", "Drawing"): with `images`
// the dialog adds a Design option select (Base model first, only when the project has options) and the Before image
// and After image selects (Drawing first, then the renders of the picked option).
describe('EZD-737 ScopePdfDialog images', () => {
  const renders = [
    { value: 'r3', label: 'K-03 · Island view', option: 'optA' },
    { value: 'r2', label: 'K-02 · Pantry view', option: '' },
    { value: 'r1', label: 'K-01 · Kitchen view', option: '' },
  ];
  const images = (designOptions: { value: string; label: string }[]) => ({
    designOptionLabel: 'Design option',
    baseModelLabel: 'Base model',
    beforeLabel: 'Before image',
    afterLabel: 'After image',
    drawingLabel: 'Drawing',
    designOptions,
    renders,
  });
  const draw = (designOptions: { value: string; label: string }[]) =>
    renderToStaticMarkup(
      <ScopePdfDialog
        title="Scope PDF"
        versionLabel="Version"
        downloadLabel="Download"
        cancelLabel="Cancel"
        acknowledgeLabel="I understand."
        options={[{ value: '', label: 'Working copy' }]}
        onDownload={vi.fn(async () => true)}
        onClose={vi.fn()}
        images={images(designOptions)}
      />,
    );

  it('AC-EZD-737-1 offers the base model renders as the Before and After image, the drawing first', () => {
    const out = draw([{ value: 'optA', label: 'Kitchen layout · A · Island' }]);
    expect(out).toMatch(
      /<label[^>]*>Design option<select[^>]*data-testid="scope-pdf-design-option"[^>]*><option value="" selected="">Base model<\/option><option value="optA">Kitchen layout · A · Island<\/option><\/select>/,
    );
    for (const [label, id] of [
      ['Before image', 'scope-pdf-before'],
      ['After image', 'scope-pdf-after'],
    ])
      expect(out).toMatch(
        new RegExp(
          `<label[^>]*>${label}<select[^>]*data-testid="${id}"[^>]*><option value="" selected="">Drawing</option><option value="r2">K-02 · Pantry view</option><option value="r1">K-01 · Kitchen view</option></select>`,
        ),
      );
    expect(out).not.toContain('Island view');
  });

  it('has no Design option select when the project has no options', () => {
    const out = draw([]);
    expect(out).not.toContain('scope-pdf-design-option');
    expect(out).toContain('data-testid="scope-pdf-after"');
  });

  it('the Detail PDF (no images) has none of the image selects', () => {
    const out = renderToStaticMarkup(
      <ScopePdfDialog
        title="Detail (PDF)"
        versionLabel="Page size"
        downloadLabel="Export"
        cancelLabel="Cancel"
        acknowledgeLabel="I understand."
        options={[{ value: '24x36', label: '24x36' }]}
        onDownload={vi.fn(async () => true)}
        onClose={vi.fn()}
      />,
    );
    expect(out).not.toMatch(/scope-pdf-(design-option|before|after)/);
  });

  it('picking a design option narrows the renders and drops a pick of another option', () => {
    expect(rendersOfOption(renders, 'optA').map((r) => r.value)).toEqual(['r3']);
    expect(rendersOfOption(renders, '').map((r) => r.value)).toEqual(['r2', 'r1']);
    expect(pickDesignOption({ designOption: '', before: 'r2', after: 'r1' }, 'optA', renders)).toEqual({
      designOption: 'optA',
      before: '',
      after: '',
    });
    expect(pickDesignOption({ designOption: 'optA', before: '', after: 'r3' }, 'optA', renders)).toEqual({
      designOption: 'optA',
      before: '',
      after: 'r3',
    });
  });
});
