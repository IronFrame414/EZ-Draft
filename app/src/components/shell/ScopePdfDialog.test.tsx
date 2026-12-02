// EZD-735 (assumptions EZD-735 Settled "a small dialog with a Version select and Download"; wording "Scope PDF",
// "Version", "Working copy", "Download"): the dialog draws its title, the Version select with the working copy first
// (picked) and each version after it, Cancel, and Download as the form's submit button.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ScopePdfDialog } from './ScopePdfDialog';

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
