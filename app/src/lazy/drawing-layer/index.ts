// EZD-2227 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the drawing layer's body (the overlay, chips,
// handles, gap boxes and the tools' parts), loaded through lazyModule on the first press, move or key in the editor
// (editor/tools/DrawingLayer.tsx).
export { DrawingLayerBody, preloadOverlay, type DrawingLayerBodyProps } from '../../editor/tools/DrawingLayerBody';
