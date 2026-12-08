// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing (EZD-1019): go" items 1, 2 and 5; vault/build/assumptions/
// EZD-1019.md Settled "Parts that do not wait on the spike"; Q-0771 "View in AR"): the entry is hidden where
// relList.supports('ar') is false; where it is true, View in AR is a button beside a `<a rel="ar">` link whose one
// child is an img, with no download attribute and no target. Rendered in the real catalogs, English.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { es } from '../../server/messages/catalogs/es';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { ViewInAr } from './ViewInAr';

const here = path.dirname(fileURLToPath(import.meta.url));
const P = '11111111-1111-4111-8111-111111111111';
const model = createModelStore({ objects: new Map() });
const OFFICE = {
  view: 'office.scene3d_layers.ar.view',
  preparing: 'office.scene3d_layers.ar.preparing',
  failed: 'office.scene3d_layers.ar.failed',
} as const;
const FIELD = { view: 'field.phone3d.view_ar', preparing: 'field.phone3d.ar_preparing', failed: 'field.phone3d.ar_failed' } as const;

const render = (ui: ReactElement, ns: 'office' | 'field' = 'office') =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor(ns, 'en')}>
      {ui}
    </MessagesProvider>,
  );

describe('EZD-1019 View in AR', () => {
  it('is hidden where the browser has no AR Quick Look', () => {
    const html = render(<ViewInAr projectId={P} model={model} labels={OFFICE} supported={() => false} showLabel />);
    expect(html).not.toContain('view-in-ar');
  });

  it('is hidden on the server render (the feature test runs in the browser)', () => {
    expect(render(<ViewInAr projectId={P} model={model} labels={OFFICE} showLabel />)).not.toContain('view-in-ar');
  });

  it('where AR Quick Look is, a View in AR button and a rel="ar" link with exactly one img child', () => {
    const html = render(
      <ViewInAr projectId={P} model={model} labels={OFFICE} supported={() => true} showLabel />,
    );
    expect(en['office.scene3d_layers.ar.view']).toBe('View in AR');
    expect(html).toMatch(/<button[^>]*data-testid="view-in-ar"[^>]*>.*View in AR<\/button>/);
    const link = /<a ([^>]*)>(.*?)<\/a>/.exec(html);
    expect(link).not.toBeNull();
    const [, attrs, inner] = link!;
    expect(attrs).toContain('rel="ar"');
    expect(attrs).not.toContain('download');
    expect(attrs).not.toContain('target');
    expect(inner).toMatch(/^<img [^>]*\/?>$/);
    expect(inner.match(/</g)!.length).toBe(1);
  });

  it('on the phone the button is named View in AR and shows only its icon', () => {
    const html = render(
      <ViewInAr projectId={P} model={model} labels={FIELD} supported={() => true} iconSize={20} />,
      'field',
    );
    expect(html).toContain('aria-label="View in AR"');
    expect(html).not.toMatch(/>View in AR</);
    expect(html).toContain('width="20"');
  });

  it('its words are in the catalogs, the phone ones in Spanish too, and load with their screens', () => {
    for (const k of Object.values(OFFICE)) expect(en[k], k).toBeTruthy();
    for (const k of Object.values(FIELD)) {
      expect(en[k], k).toBeTruthy();
      expect((es as Record<string, unknown>)[k], k).toBeTruthy();
    }
    expect(SCREEN_MESSAGES['scene-3d-layers']).toContain('office.scene3d_layers.');
    expect(SCREEN_MESSAGES['phone-3d']).toContain('field.phone3d.');
  });

  it('is reached only by import(): the 3D toolbar loads lazy/ar-view where AR Quick Look is', () => {
    const toolbar = readFileSync(path.join(here, '../scene-3d/Toolbar3d.tsx'), 'utf8');
    expect(toolbar).toMatch(/import\('\.\.\/ar-view'\)/);
    // Only its types are imported statically.
    expect(toolbar).not.toMatch(/^import \{[^}]*\} from '\.\.\/ar-view/m);
    const phone = readFileSync(path.join(here, '../phone-3d/PhoneViewer3d.tsx'), 'utf8');
    expect(phone).toContain('LazyViewInAr');
    // The exporter is loaded on the first build only.
    const link = readFileSync(path.join(here, 'ar-link.ts'), 'utf8');
    expect(link).toMatch(/await import\('\.\.\/exporters\/model-export'\)/);
    expect(link).not.toMatch(/^import [^t].* from '\.\.\/exporters/m);
  });
});
