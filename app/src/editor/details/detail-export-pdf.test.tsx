// EZD-815 (AC-EZD-815-1 "... and the entry is absent without Export"; vault/build/assumptions/EZD-815.md Settled
// "Export entry and job": "The Export menu gains 'Detail (PDF)' while a detail is open ...; hidden without Export"):
// the detail editor's header carries the Export button only for a member who may export (`canExport`, decided by the
// page), so without Export there is no menu and no Detail (PDF) entry; library mode (no project) has none. The
// entry itself and its run are lazy/export-menu/detail-entry.test.ts; the click-through is e2e/detail-pdf-export.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from '../../components/states/ToastProvider';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailEditor } from './DetailEditor';

const P = '11111111-1111-4111-8111-111111111111';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <ToastProvider>{ui}</ToastProvider>
    </MessagesProvider>,
  );

const exportButtons = (html: string) => html.match(/data-testid="header-export"/g)?.length ?? 0;

describe('EZD-815 detail editor Export menu', () => {
  it('AC-EZD-815-1 has no Export button (so no Detail (PDF)) without Export', () => {
    expect(
      exportButtons(render(<DetailEditor projectId={P} detailId={null} navigate={() => {}} />)),
    ).toBe(0);
    expect(
      exportButtons(
        render(
          <DetailEditor projectId={P} detailId={null} navigate={() => {}} canExport={false} />,
        ),
      ),
    ).toBe(0);
  });

  it('shows the Export button for a member with Export', () => {
    const html = render(
      <DetailEditor projectId={P} detailId={null} navigate={() => {}} canExport />,
    );
    expect(exportButtons(html)).toBe(1);
    expect(html).toMatch(/data-testid="header-export"[^>]*>[\s\S]*Export/);
  });

  it('library mode (no project) has no Export menu', () => {
    expect(
      exportButtons(
        render(
          <DetailEditor projectId={P} detailId={null} navigate={() => {}} canExport libraryMode />,
        ),
      ),
    ).toBe(0);
  });
});
