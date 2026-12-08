// EZD-1411 (S17 Controls "Save PDF | Bottom sheet | Downloads the field pack PDF (in the user's language) to the
// phone"; board S17Field "Save PDF"; assumptions EZD-1411 wording row): static markup, as MeasurePanel.test.tsx. The
// Measure sheet shows Save PDF when the screen gives it (a pack has been issued), in the user's language, and not
// otherwise. The tap, with the network off, is e2e/field-pack-pdf.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { MeasurePanel } from './MeasurePanel';
import { measureTargets } from './measure-targets';
import { M_ROOM, measureStored } from './measure-test-model';
import { DEFAULT_LAYERS } from './plan-layers';
import { fieldPlanData, parseObjects } from './plan/plan-drawing';
import type { FieldPackModel } from './types';

const stored = measureStored();
const MODEL: FieldPackModel = {
  objects: stored,
  finishNames: {},
  plan: fieldPlanData(stored, {}),
  measure: measureTargets(parseObjects(stored)),
};

function render(savePdf: Parameters<typeof MeasurePanel>[0]['savePdf'], language: 'en' | 'es' = 'en'): string {
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <MeasurePanel model={MODEL} room={M_ROOM} layers={DEFAULT_LAYERS} onToggle={() => {}} savePdf={savePdf} />
    </MessagesProvider>,
  );
}

const button = (html: string) => html.match(/<button[^>]*data-testid="save-pdf"[^>]*>.*?<\/button>/)?.[0] ?? null;

describe('EZD-1411 Save PDF in the Measure sheet', () => {
  it('shows Save PDF in the sheet when the pack can be saved', () => {
    const html = render(async () => 'saved');
    const b = button(html);
    expect(b).not.toBeNull();
    expect(b).toContain('Save PDF');
    expect(b).not.toContain('disabled');
    // In the bottom sheet (S17 Location "Bottom sheet").
    const sheet = html.indexOf('data-testid="measure-sheet"');
    expect(sheet).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="save-pdf"')).toBeGreaterThan(sheet);
    expect(html).not.toContain('data-testid="save-pdf-not-saved"');
    expect(html).not.toContain('data-testid="save-pdf-failed"');
  });

  it('reads "Guardar PDF" for a Spanish user', () => {
    expect(button(render(async () => 'saved', 'es'))).toContain('Guardar PDF');
  });

  it('has no Save PDF with no pack to save', () => {
    expect(button(render(null))).toBeNull();
  });
});
