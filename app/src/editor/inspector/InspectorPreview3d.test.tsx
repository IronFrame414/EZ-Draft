// EZD-1017 (S03 "Live 3D preview | Inspector", "Open 3D | Live 3D preview"; board S03Plan inspector: the 180 px
// preview with the Open 3D button, aria "Open 3D", icon open_in_full; vault/build/assumptions/EZD-1017.md Settled
// "Which inspectors show the preview": "Every Plan inspector whose selection has 3D geometry ... The board's 'live 3D
// preview' chip marks the placeholder and is not drawn"). Markup through renderToStaticMarkup in the real office
// catalog, English (as PinPanel.test.tsx); the link is set to a stub preview holding a fixed state. Later draws are
// written to the DOM by the preview's listener (paintPreview), which the e2e spec inspector-preview-3d.spec.ts covers.
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { InspectorPreview3d } from './InspectorPreview3d';
import {
  previewLink,
  type InspectorPreview,
  type InspectorPreviewSource,
  type PreviewState,
} from './preview-3d';

const B = '00000000-0000-4000-8000-000000000041';

function stubPreview(state: PreviewState, draws = 0): InspectorPreview {
  return {
    setIds: vi.fn(),
    state: () => state,
    subscribe: () => () => {},
    draws: () => draws,
    focus: vi.fn(),
    dispose: vi.fn(),
  };
}

function render(node: ReactElement, source: InspectorPreviewSource | null): string {
  previewLink.set(source);
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );
}

afterEach(() => previewLink.set(null));

const source = (preview: InspectorPreview | null): InspectorPreviewSource => ({
  preview,
  want: vi.fn(),
  open: vi.fn(),
});

describe('EZD-1017 inspector 3D preview box', () => {
  it('a drawn selection shows the still and the Open 3D button, without the board placeholder chip', () => {
    const html = render(
      <InspectorPreview3d ids={[B]} />,
      source(
        stubPreview(
          { image: { width: 2, height: 1, data: new Uint8ClampedArray(8) }, geometry: true },
          1,
        ),
      ),
    );
    expect(html).toContain('data-testid="inspector-preview-3d"');
    expect(html).toContain('data-state="drawn"');
    expect(html).toContain('data-draws="1"');
    expect(html).toMatch(/<canvas[^>]*data-testid="inspector-preview-3d-still"[^>]*>/);
    expect(html).not.toMatch(/<canvas[^>]* hidden=""/);
    expect(html).not.toMatch(/<div[^>]*inspector-preview-3d"[^>]* hidden=""/);
    expect(html).toContain('aria-label="Open 3D"');
    expect(html).toContain('#ez-icon-open_in_full');
    expect(html).not.toContain('live 3D preview');
  });

  it('until a still is drawn the box is hidden: while the selection settles, and before the scene is made', () => {
    const settling = render(
      <InspectorPreview3d ids={[B]} />,
      source(stubPreview({ image: null, geometry: null })),
    );
    expect(settling).toContain('data-state="waiting"');
    expect(settling).toMatch(/<div[^>]*data-testid="inspector-preview-3d"[^>]*hidden=""/);
    const noScene = render(<InspectorPreview3d ids={[B]} />, source(null));
    expect(noScene).toContain('data-draws="0"');
    expect(noScene).toMatch(/<div[^>]*data-testid="inspector-preview-3d"[^>]*hidden=""/);
  });

  it('nothing selected with 3D geometry: the box is hidden; nothing selected or no scene module: no box', () => {
    expect(
      render(
        <InspectorPreview3d ids={[B]} />,
        source(stubPreview({ image: null, geometry: false })),
      ),
    ).toMatch(/<div[^>]*data-testid="inspector-preview-3d"[^>]*hidden=""/);
    const none = 'inspector-preview-3d';
    expect(
      render(<InspectorPreview3d ids={[]} />, source(stubPreview({ image: null, geometry: null }))),
    ).not.toContain(none);
    expect(render(<InspectorPreview3d ids={[B]} />, null)).not.toContain(none);
  });
});
