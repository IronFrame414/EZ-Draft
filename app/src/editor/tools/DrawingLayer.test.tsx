// EZD-2227 (AC-EZD-2227-2, AC-EZD-2227-4; CLAUDE.md rule 11): the drawing layer's body (overlay, chips, handles, gap
// boxes, the tools' parts) is out of the editor's first download (lazy/drawing-layer). Before it is there the layer
// draws its box only, with no tool, entry or frame nothing more is wanted, and once it is loaded the same layer draws
// the body at once. The layer keeps the typed bar's rule for the tools with no bar (EZD-404), read from the cabinets
// part, which must stay equal to every part's list. No browser, no live service.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { PlanCanvasHandle } from '../plan/controller';
import type { DrawingController, DrawingFrame, DrawingUi } from './drawing-controller';
import { DrawingLayer, NO_TYPED_ENTRY, drawingLayerModule } from './DrawingLayer';
import { layerParts } from './parts/index.generated';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const IDLE: DrawingUi = {
  enabled: true,
  tool: null,
  pick: null as never,
  boxes: [],
  gapMessage: null,
  lastLength: null,
  doorTarget: null,
  openingWidth: null,
  entry: null,
  fixtureChoice: null,
  utilities: null,
  dimensionMode: null,
  textBox: null,
};

function layerHtml(ui: DrawingUi, frame: DrawingFrame | null = null) {
  const controller = {
    subscribe: () => () => {},
    getUi: () => ui,
    getFrame: () => frame,
    onFrame: () => () => {},
  } as unknown as DrawingController;
  const handle = {
    modelToScreen: (p: { x: number; y: number }) => p,
    onCameraChange: () => () => {},
    onSpaceTap: () => () => {},
    getCursor: () => ({ x: 100, y: 50 }),
  } as unknown as PlanCanvasHandle;
  return render(<DrawingLayer controller={controller} handle={handle} canEdit onCancel={() => {}} />);
}

describe('EZD-2227 the drawing layer body loads apart from the editor first load', () => {
  it('NO_TYPED_ENTRY is every part’s list of tools with no typed bar (cabinets and countertops, EZD-404)', () => {
    const fromParts = new Set(layerParts.flatMap((p) => p.noTypedEntry ?? []));
    expect([...NO_TYPED_ENTRY].sort()).toEqual([...fromParts].sort());
    expect([...NO_TYPED_ENTRY].sort()).toEqual(['cabinets', 'countertops']);
  });

  it('before its module is there the layer is its box alone, then the same layer draws the body at once', async () => {
    expect(drawingLayerModule.peek()).toBeUndefined();
    const before = layerHtml(IDLE);
    expect(before).toContain('data-testid="drawing-layer"');
    expect(before).not.toContain('data-testid="tool-overlay"');
    expect(before).not.toContain('data-testid="selection-chips"');

    await drawingLayerModule.load();
    const after = layerHtml(IDLE);
    expect(after).toContain('data-testid="drawing-layer"');
    expect(after).toContain('data-testid="tool-overlay"');
    expect(after).toContain('data-testid="selection-chip-left"');
    expect(after).toContain('data-testid="opening-chip-left"');
    // One layer box, the body inside it (not a second box).
    expect(after.match(/data-testid="drawing-layer"/g)).toHaveLength(1);
  });
});
