// EZD-013 U3 (vault/plans/EZD-013.md section 4).
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RootLayout, { metadata, viewport } from './layout';

// EZD-2159: the layout mounts AppRouterBridge, which reads the Next.js router; a bare render has none.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));

vi.mock('next/font/local', () => ({
  default: (opts: { variable: string }) => ({
    className: 'c',
    variable: opts.variable === '--ez-font-sans' ? 'v-sans' : 'v-mono',
    style: {},
  }),
}));

describe('EZD-013 root layout install metadata', () => {
  it('U3: title, appleWebApp, theme colour; the markup gains nothing visible', () => {
    expect(metadata.title).toBe('EZ Draft');
    expect(metadata.appleWebApp).toEqual({
      capable: true,
      title: 'EZ Draft',
      statusBarStyle: 'default',
    });
    expect(viewport.themeColor).toBe('#f6f7f9');
    const html = renderToStaticMarkup(RootLayout({ children: <p /> }));
    expect(html).toMatch(
      /<body[^>]*><svg display="none" aria-hidden="true" focusable="false" data-testid="icon-sprite">[\s\S]*?<\/svg><p><\/p><\/body>/,
    );
  });

  // EZD-2122 (AC-EZD-2122-1): without viewport-fit=cover iOS reports every safe-area inset as 0. The meta tag
  // Next.js writes from this export is read on the real page in e2e/ezd-2122-safe-area-insets.spec.ts.
  it('EZD-2122: the viewport asks for the whole screen (viewportFit cover) and keeps the theme colour', () => {
    expect(viewport).toEqual({ themeColor: '#f6f7f9', viewportFit: 'cover' });
  });
});
