// EZD-1405 (S17 Layers button "Canvas top right": "Sheet with toggles: Existing, Demo, New, Electrical, Dimensions,
// Photo pins"; AC-EZD-1405-2; vault/build/assumptions/EZD-1405.md Settled "Layers sheet"; S17 Decision 9 the plan opens
// as A3.0 Proposed). The Layers button and sheet as drawn (static markup; the taps are in e2e/field-pack-plan.spec.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { layersSheetModule } from './LazyPart';
import { LayersButton } from './PlanPanel';
import { DEFAULT_LAYERS } from './plan-layers';

function render(language: 'en' | 'es', open: boolean): string {
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <LayersButton layers={DEFAULT_LAYERS} onToggle={() => {}} defaultOpen={open} />
    </MessagesProvider>,
  );
}

const switches = (html: string) =>
  [...html.matchAll(/role="switch" aria-checked="(true|false)"[^>]*data-layer="([a-z_]+)"[^>]*><span>([^<]+)</g)].map(
    (m) => [m[2], m[3], m[1]],
  );

// The sheet's code loads on the button's first tap (LazyPart.tsx); here it is loaded before the markup is drawn.
beforeAll(() => layersSheetModule.load());

describe('EZD-1405 Layers sheet', () => {
  it('the Layers button opens the sheet; closed, no sheet', () => {
    expect(render('en', false)).toMatch(/aria-label="Layers" aria-expanded="false"/);
    expect(render('en', false)).not.toContain('data-testid="layers-sheet"');
  });

  it('has the six spec toggles in order, Demo off and the rest on (A3.0 Proposed)', () => {
    expect(switches(render('en', true))).toEqual([
      ['existing', 'Existing', 'true'],
      ['demo', 'Demo', 'false'],
      ['new', 'New', 'true'],
      ['electrical', 'Electrical', 'true'],
      ['dimensions', 'Dimensions', 'true'],
      ['photo_pins', 'Photo pins', 'true'],
    ]);
  });

  it('Spanish names', () => {
    expect(switches(render('es', true)).map((s) => s[1])).toEqual([
      'Existente',
      'Demolición',
      'Nuevo',
      'Eléctrico',
      'Medidas',
      'Marcas de foto',
    ]);
  });
});
