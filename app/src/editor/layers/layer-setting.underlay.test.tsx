// EZD-3073 (AC-EZD-3073-3 "can be hidden with the ... underlay eye"; vault/build/assumptions/EZD-3073.md): the layer
// store's Underlay row and its eye, and the row as the Overlays section draws it (real office catalog, English).
// Expected: no underlay row until the editor draws a scaled underlay; the eye starts on, turns off and on, notifies
// once per change, and hides no model object; the row's eye button names the layer and shows its state.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createLayerSetting, type LayerPhase } from './layer-setting';
import { UnderlayRow } from './sections/overlays';

const phase = (): LayerPhase => ({
  get: () => ({ eyes: { existing: true, demo: true, new: true } }),
  version: () => 0,
  setEye: () => {},
  subscribe: () => () => {},
});

describe('EZD-3073 Underlay eye in the layer store', () => {
  it('starts with no underlay and the eye on; the eye hides only the underlay', () => {
    const layers = createLayerSetting(phase());
    expect(layers.get()).toMatchObject({ underlay: false, underlayEye: true });
    const seen = vi.fn();
    layers.subscribe(seen);
    layers.setUnderlay(true);
    layers.setUnderlay(true);
    expect(seen).toHaveBeenCalledTimes(1);
    layers.setUnderlayEye(false);
    expect(layers.get()).toMatchObject({ underlay: true, underlayEye: false });
    expect(seen).toHaveBeenCalledTimes(2);
    // No model object is in the Underlay layer.
    for (const type of ['wall', 'room', 'cabinet', 'dimension']) {
      expect(layers.shownObject?.(type, 'existing')).toBe(true);
    }
    layers.setUnderlayEye(true);
    expect(layers.get().underlayEye).toBe(true);
    layers.setUnderlay(false);
    expect(layers.get().underlay).toBe(false);
  });
});

describe('EZD-3073 Underlay overlay row', () => {
  const render = (on: boolean) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        <UnderlayRow layers={{ setUnderlayEye: () => {} }} underlay on={on} />
      </MessagesProvider>,
    );

  it('AC-EZD-3073-3 names the Underlay and its eye shows and hides it', () => {
    const shown = render(true);
    expect(textOf(elements(shown, 'layer-row-underlay')[0].inner)).toContain('Underlay');
    const eye = /<button[^>]*data-testid="layer-eye-underlay"[^>]*>/.exec(shown)?.[0] ?? '';
    expect(eye).toContain('data-on="true"');
    expect(eye).toContain('aria-pressed="true"');
    expect(
      renderToStaticMarkup(
        <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
          <UnderlayRow layers={{ setUnderlayEye: () => {} }} underlay={false} on />
        </MessagesProvider>,
      ),
    ).not.toContain('layer-row-underlay');
    const hidden = render(false);
    const off = /<button[^>]*data-testid="layer-eye-underlay"[^>]*>/.exec(hidden)?.[0] ?? '';
    expect(off).toContain('data-on="false"');
    expect(off).toContain('aria-pressed="false"');
  });
});
