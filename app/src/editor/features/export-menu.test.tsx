// EZD-721 (AC-EZD-721-1 "Users without Export see no export entries"): the Export menu feature gives the header no
// Export slot without `canExport`, and the Export button with it. The entries are lazy/export-menu's
// (export-entries.test.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { en } from '../../server/messages/catalogs/en';
import { feature } from './export-menu';
import { features } from './index.generated';
import type { EditorFeatureContext, FeatureProps } from './types';

const ctxOf = (props?: FeatureProps): EditorFeatureContext => ({
  projectId: '11111111-1111-4111-8111-111111111111',
  tool: null,
  store: null,
  floors: undefined,
  mayEdit: false,
  defaults: null,
  canManageDefaults: false,
  ...(props === undefined ? {} : { props }),
});

describe('EZD-721 Export menu feature', () => {
  it('is listed in the feature registry', () => {
    expect(features).toContain(feature);
  });

  it('without Export: no header Export slot', () => {
    for (const ctx of [ctxOf(), ctxOf({}), ctxOf({ canSend: true }), ctxOf({ canExport: false })]) {
      expect(feature.headerProps!(ctx).export).toBeUndefined();
    }
  });

  it('with Export: the Export button', () => {
    const slot = feature.headerProps!(ctxOf({ canExport: true })).export;
    expect(slot).toBeTruthy();
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={en}>
        {slot as ReactElement}
      </MessagesProvider>,
    );
    expect(html).toContain('data-testid="header-export"');
  });
});
