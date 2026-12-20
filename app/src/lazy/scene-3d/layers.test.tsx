// EZD-1005 (S07 Layers; board S07ThreeD; Q-0775 "Fixtures + appliances", "Lighting + devices"; Q-0500 "Faux beams";
// vault/build/assumptions/EZD-1005.md Settled "Opacity control", "Scan mesh row"): the row rules and the Layers rows
// as drawn (static markup: the unit project has no DOM; the clicks are in e2e/scene-3d-layers.spec.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { Layers3d } from './Layers3d';
import { FALLBACK_OF_KIND, layerDefault, layerOf, nextOpacity } from './layers';
import { createScene3d } from './scene';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

describe('EZD-1005 layer rules', () => {
  it('a click on the value steps 100 → 75 → 50 → 25% and round again', () => {
    expect(nextOpacity(1)).toBe(0.75);
    expect(nextOpacity(0.75)).toBe(0.5);
    expect(nextOpacity(0.5)).toBe(0.25);
    expect(nextOpacity(0.25)).toBe(1);
  });

  it('Demo and Scan mesh start off; every row starts at 100%', () => {
    expect(layerDefault('demo')).toEqual({ id: 'demo', visible: false, opacity: 1 });
    expect(layerDefault('scan')).toEqual({ id: 'scan', visible: false, opacity: 1 });
    expect(layerDefault('ceiling')).toEqual({ id: 'ceiling', visible: true, opacity: 1 });
  });

  // EZD-3042: an object is under its model layer (modelLayerOf); these are the rows of the kinds it gives none.
  it('objects go under their rows; anything marked demo goes under Demo', () => {
    expect(FALLBACK_OF_KIND).toEqual({
      cabinet: 'base_cabinets',
      top: 'base_cabinets',
      fixture: 'plumbing',
      shower: 'plumbing',
      device: 'electrical',
      // EZD-663 (Q-0775): the phase 57 code-rule objects.
      stair: 'walls',
      guard: 'walls',
      ramp: 'walls',
      loft: 'walls',
      garage_door: 'doors_windows',
      glass_block: 'doors_windows',
      door: 'doors_windows',
      window: 'doors_windows',
      skylight: 'ceiling',
      fireplace: 'plumbing',
      appliance: 'plumbing',
      pool: 'plumbing',
    });
    expect(layerOf(null, 'ceiling', 'existing')).toBe('ceiling');
    expect(layerOf(null, 'beams', 'new')).toBe('beams');
    expect(layerOf(null, 'beams', 'demo')).toBe('demo');
    expect(layerOf('wall_cabinets', 'base_cabinets', 'new')).toBe('wall_cabinets');
  });
});

describe('EZD-1005 Layers rows', () => {
  it('draws the board rows with the decided names, values and eyes; no Scan mesh row without a scan', () => {
    const scene = createScene3d({ store: createModelStore({ objects: new Map() }) });
    scene.layers.set('ceiling', { opacity: 0.5 });
    const out = html(<Layers3d scene={scene} />);
    const names = [...out.matchAll(/<span class="[^"]*name[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
    // EZD-3042: the ten model layers, then Ceiling and Faux beams.
    expect(names).toEqual([
      'Walls',
      'Demo',
      'Doors and windows',
      'Base cabinets',
      'Wall cabinets',
      'Tall cabinets',
      'Electrical',
      'Lighting',
      'Plumbing',
      'Dimensions',
      'Ceiling',
      'Faux beams',
    ]);
    expect(out).toContain('>Layers</h2>');
    expect(out).toMatch(/data-testid="scene-3d-layer-opacity-ceiling"[^>]*>50%</);
    expect(out).toMatch(/data-testid="scene-3d-layer-opacity-walls"[^>]*>100%</);
    expect(out).toContain('aria-label="Ceiling opacity 50%, click to change"');
    expect(out).toMatch(/data-testid="scene-3d-layer-demo" data-visible="false"/);
    expect(out).toContain('aria-label="Show Demo"');
    expect(out).toContain('aria-label="Hide Ceiling"');
    expect(out).not.toContain('scene-3d-layer-scan');
    scene.dispose();
  });

  it('shows the Scan mesh row, off, when the project has a scan', () => {
    const scene = createScene3d({
      store: createModelStore({ objects: new Map() }),
      scan: () => new Promise(() => {}),
    });
    const out = html(<Layers3d scene={scene} />);
    expect(out).toMatch(/data-testid="scene-3d-layer-scan" data-visible="false"/);
    expect(out).toContain('Scan mesh');
    scene.dispose();
  });

  it('a scan that cannot be read (an expired link) says so, with the row back off', async () => {
    const scene = createScene3d({
      store: createModelStore({ objects: new Map() }),
      scan: () => Promise.reject(new Error('mesh download failed: 400')),
    });
    expect(html(<Layers3d scene={scene} />)).not.toContain('scene-3d-layer-scan-failed');
    scene.layers.set('scan', { visible: true });
    await new Promise((r) => setTimeout(r, 0));
    const out = html(<Layers3d scene={scene} />);
    expect(out).toMatch(/data-testid="scene-3d-layer-scan" data-visible="false"/);
    expect(out).toMatch(
      /data-testid="scene-3d-layer-scan-failed" role="alert">The scan could not be read\. Reload the page and try again\.</,
    );
    scene.dispose();
  });
});
