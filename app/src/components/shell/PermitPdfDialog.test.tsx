// EZD-736 (Q-0209 "Before every PDF export ... the user ticks: '...'"; AC-EZD-736-1 "Export and Issue stay disabled
// until the box is ticked."; assumptions EZD-736 Settled "Export: a PDF entry opens a short dialog with the box and an
// Export button"; "The box starts unticked every time"; assumptions EZD-737 "The Scope PDF dialog keeps EZD-736's box"):
// the Permit set dialog and the Scope PDF dialog open with the box unticked beside the sentence and their Export or
// Download disabled; the box is a real checkbox inside its label, so pressing the sentence ticks it.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { PermitPdfDialog } from './PermitPdfDialog';
import { ResponsibilityBox } from './ResponsibilityBox';
import { ScopePdfDialog } from './ScopePdfDialog';

const SENTENCE =
  'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.';

describe('EZD-736 responsibility box in the PDF export dialogs', () => {
  it('AC-EZD-736-1 Permit set (PDF): the box starts unticked and Export is disabled', () => {
    const onExport = vi.fn(async () => true);
    const out = renderToStaticMarkup(
      <PermitPdfDialog
        title="Permit set (PDF)"
        acknowledgeLabel={SENTENCE}
        exportLabel="Export"
        cancelLabel="Cancel"
        onExport={onExport}
        onClose={vi.fn()}
      />,
    );
    expect(out).toContain('Permit set (PDF)');
    const box = elements(out, 'permit-pdf-acknowledge')[0]!;
    expect(textOf(box.inner)).toBe(SENTENCE);
    expect(box.inner).toMatch(/<input type="checkbox"/);
    expect(box.inner).not.toContain('checked=""');
    expect(out).toMatch(/<button type="submit"[^>]*data-testid="permit-pdf-export" disabled=""[^>]*>Export<\/button>/);
    expect(out).toContain('>Cancel</button>');
    expect(onExport).not.toHaveBeenCalled();
  });

  it('AC-EZD-736-1 Scope PDF: the box starts unticked and Download is disabled', () => {
    const out = renderToStaticMarkup(
      <ScopePdfDialog
        title="Scope PDF"
        versionLabel="Version"
        downloadLabel="Download"
        cancelLabel="Cancel"
        acknowledgeLabel={SENTENCE}
        options={[{ value: '', label: 'Working copy' }]}
        onDownload={vi.fn(async () => true)}
        onClose={vi.fn()}
      />,
    );
    const box = elements(out, 'scope-pdf-acknowledge')[0]!;
    expect(textOf(box.inner)).toBe(SENTENCE);
    expect(box.inner).not.toContain('checked=""');
    expect(out).toMatch(/<button type="submit"[^>]*data-testid="scope-pdf-download" disabled=""[^>]*>Download<\/button>/);
  });

  it('the box is a checkbox inside its label, ticked as the caller holds it', () => {
    const ticked = renderToStaticMarkup(
      <ResponsibilityBox label={SENTENCE} checked onChange={() => {}} testId="box" />,
    );
    expect(ticked).toMatch(/^<label[^>]*data-testid="box"><input type="checkbox"[^>]*checked=""/);
    expect(ticked).toContain(`<span`);
  });
});
