// EZD-1916 (AC-EZD-1916-1; S03 "Layers tab sections: Phase, Overlays, Rooms"; editor plan 5.3 "layers/sections/"):
// the Layers tab's sections are registered files listed in S03's order and drawn in that order; the ceiling,
// electrical and versions content of the left panel arrives from those features, not from ProjectEditor by hand;
// LeftPanel.tsx is under 200 lines. AC-EZD-1916-2: LeftPanel.test.tsx and left-panel.spec.ts are unchanged and still
// reach the panel through its old import path and test ids (they pass in the gate).
import fs from 'node:fs';
import path from 'node:path';
import type { Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { eyeDefaults, type PhaseEyes } from '../../../lib/plan/phase-view';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { feature as ceiling } from '../../features/ceiling';
import { feature as electrical } from '../../features/electrical';
import { feature as versions } from '../../features/versions';
import { createModelStore } from '../../model/model-store';
import { referenceModule } from '../../plan/ReferenceDrawing';
import { baseObjects, roomValue, uid } from '../../tools/test-utils/fixtures';
import { createLayerSetting, type LayerPhase } from '../layer-setting';
import { LeftPanel } from '../LeftPanel';
import { sections } from './index.generated';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const pt = (x: number, y: number): Point => ({ x, y });

function phase(): LayerPhase {
  const eyes: PhaseEyes = eyeDefaults('existing');
  return {
    get: () => ({ eyes }),
    version: () => 0,
    setEye: () => {},
    subscribe: () => () => {},
  };
}

function renderLayers(): string {
  const objects = baseObjects();
  objects.set(uid(1), roomValue([pt(0, 0), pt(120, 0), pt(120, 120), pt(0, 120)], 'Kitchen', null));
  const ui = { ids: [], selectMore: false };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <LeftPanel
        store={createModelStore({ objects })}
        layers={createLayerSetting(phase())}
        selection={{ getUi: () => ui, subscribe: () => () => {}, select: () => {} }}
        showObject={() => true}
        canEdit
      />
    </MessagesProvider>,
  );
}

describe('EZD-1916 left panel registered sections', () => {
  // EZD-3036: the ten model layers' section sits between Phase and Overlays.
  it('AC-1 lists Phase, the model layers, Overlays and Rooms, in that order', () => {
    expect(sections.map((s) => s.id)).toEqual(['phase', 'model-layers', 'overlays', 'rooms']);
  });

  it('AC-1 the Layers tab draws the sections in S03 order: Phase rows, Overlays rows, then Rooms', () => {
    const html = renderLayers();
    const at = (needle: string) => {
      const i = html.indexOf(needle);
      expect(i, needle).toBeGreaterThanOrEqual(0);
      return i;
    };
    const order = [
      '>Phase<',
      'data-testid="layer-row-existing"',
      'data-testid="layer-row-demo"',
      'data-testid="layer-row-new"',
      'data-testid="model-layer-row-walls"',
      'data-testid="layer-row-plumbing"',
      'data-testid="layer-row-dimensions"',
      '>Overlays<',
      'data-testid="layer-row-mechanical"',
      'data-testid="layer-row-rooms"',
      'data-testid="room-row"',
    ].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('AC-1 the ceiling, electrical and versions content arrive from their features', () => {
    for (const f of [ceiling, electrical, versions])
      expect(f.leftPanelProps, f.id).toBeTypeOf('function');
    // ProjectEditor gives LeftPanel only its own props and the features' (featureProps 'leftPanelProps').
    const editor = fs.readFileSync(path.join(HERE, '../../ProjectEditor.tsx'), 'utf8');
    const element = editor.slice(
      editor.indexOf('<LeftPanel'),
      editor.indexOf('/>', editor.indexOf('<LeftPanel')),
    );
    expect(element).toContain("featureProps(active, 'leftPanelProps', featureCtx)");
    for (const prop of ['ceiling=', 'electrical=', 'versions=', 'surface=', 'tab=', 'onTab='])
      expect(element, prop).not.toContain(prop);
  });

  it('AC-1 LeftPanel.tsx is under 200 lines', () => {
    const text = fs.readFileSync(path.join(HERE, '../LeftPanel.tsx'), 'utf8');
    expect(
      text.split('\n').filter((_, i, a) => i < a.length - 1 || a[i] !== '').length,
    ).toBeLessThan(200);
  });

  it('AC-EZD-1916-2 the two left panel suites keep their import path, and the ids they use are still drawn', () => {
    const unit = fs.readFileSync(path.join(HERE, '../LeftPanel.test.tsx'), 'utf8');
    expect(unit).toContain("import { LeftPanel, roomFieldsModule, type Tab } from './LeftPanel';");
    const e2e = path.join(HERE, '../../../../e2e/left-panel.spec.ts');
    expect(fs.existsSync(e2e)).toBe(true);
    const html = renderLayers();
    for (const id of [
      'left-panel',
      'left-panel-tab-layers',
      'left-panel-tab-rooms',
      'left-panel-layers',
      'layer-row-rooms',
      'layer-eye-existing',
      'layer-eye-rooms',
      'layer-lock-rooms',
      'room-row',
    ])
      expect(html, id).toContain(`data-testid="${id}"`);
  });
});

// EZD-902 (S03 "Overlay: Architect DXF (REF, eye)"; vault/build/assumptions/EZD-902.md Settled "S03 Overlay row"):
// with a drawn reference, the Overlays section ends with the Architect DXF row: its name, the REF tag and an eye, no
// lock (the reference is always read only). The row is the lazy reference module's, drawn once it is in.
describe('EZD-902 Architect DXF overlay row', () => {
  beforeAll(async () => {
    await referenceModule.load();
  });

  function render(layers: ReturnType<typeof createLayerSetting>): string {
    const ui = { ids: [], selectMore: false };
    return renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <LeftPanel
          store={createModelStore({ objects: baseObjects() })}
          layers={layers}
          selection={{ getUi: () => ui, subscribe: () => () => {}, select: () => {} }}
          showObject={() => true}
          canEdit
        />
      </MessagesProvider>,
    );
  }

  it('has no row without a reference', () => {
    expect(render(createLayerSetting(phase()))).not.toContain('layer-row-reference');
  });

  it('shows "Architect DXF", REF and an eye after Dimensions, with no lock', () => {
    const layers = createLayerSetting(phase());
    layers.setReference(true);
    const html = render(layers);
    const row = html.slice(html.indexOf('data-testid="layer-row-reference"'));
    expect(html.indexOf('layer-row-dimensions')).toBeLessThan(html.indexOf('layer-row-reference'));
    expect(row).toContain('Architect DXF');
    expect(row).toContain('>REF<');
    expect(row).toContain('data-testid="layer-eye-reference" data-on="true"');
    expect(row).toContain('aria-label="Hide Architect DXF"');
    expect(html).not.toContain('layer-lock-reference');
  });

  it('the eye off greys the row and shows Show', () => {
    const layers = createLayerSetting(phase());
    layers.setReference(true);
    layers.setReferenceEye(false);
    const html = render(layers);
    expect(html).toContain('data-testid="layer-eye-reference" data-on="false"');
    expect(html).toContain('aria-label="Show Architect DXF"');
  });
});
