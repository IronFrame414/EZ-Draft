// EZD-721 (04 Header card "Export | Opens export menu"; Q-0098 `download`; Q-0055 icon below the desktop width): the
// Export button is the icon header button named Export, a closed menu button; its entries load on the first press
// (app/e2e/export-menu.spec.ts opens it), so nothing is loaded or listed before then.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { en } from '../../server/messages/catalogs/en';
import { ExportMenu } from './ExportMenu';

describe('EZD-721 ExportMenu', () => {
  it('draws the Export icon button, closed, and loads no entries before a press', () => {
    const load = vi.fn(async () => () => [{ id: 'permit_pdf', label: 'Permit set (PDF)', run: () => {} }]);
    const out = renderToStaticMarkup(
      <MessagesProvider language="en" messages={en}>
        <ExportMenu load={load} />
      </MessagesProvider>,
    );
    expect(out).toContain('data-testid="header-export"');
    expect(out).toContain('aria-label="Export"');
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain('download');
    expect(out).not.toContain('role="menu"');
    expect(out).not.toContain('Permit set (PDF)');
    expect(load).not.toHaveBeenCalled();
  });
});
