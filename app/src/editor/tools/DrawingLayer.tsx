'use client';
// EZD-2227 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the overlay, chips, handles, gap boxes and the
// tools' parts are DrawingLayerBody.tsx, fetched from lazy/drawing-layer on the first press, move or key in the page
// (everything they draw needs a tool, a selection or an entry, which need that input) and drawn as soon as it is
// there, with the current frame. This file keeps the layer's box, the Space taps and the typed dimension bar, so the
// keys typed before either module arrives are still held by the bar (typed-entry/LazyTypedEntry.tsx).
// The drawing layer (EZD-1918, split from DrawingTools.tsx; editor plan 5.1): the overlay SVG, the gap boxes, the
// opening and selection chips and the typed dimension bar, with each tool's own pieces from tools/parts/ (sketch
// strokes, measure chip, door tooltip, dimension mode bar, text box, the Fixtures utilities card). Pointer moves and
// camera changes write the overlay and box positions straight onto the elements, never through React state.
// EZD-210b (vault/plans/EZD-210b.md section 3 C14, C15, Decided "DrawingLayer", "Box place", "lastValues"; S03 Wall,
// Room rectangle, Controls; Q-0568; Q-0570; 11 rule 4). EZD-208b: the keys are in `SelectionLayer`, so the layer keeps
// no key listener.
// EZD-211b Build step 9 (vault/plans/EZD-211b.md Decided "Layer"): the opening preview, dims, ticks, hinge dot and
// offset chips, and Space taps to the controller.
// EZD-212b (vault/plans/EZD-212b.md D10): the dashed Move preview path.
// EZD-212c (vault/plans/EZD-212c.md D18-D20): resize handles, wall chip leaders, selection and size chips, chips as
// text without Edit model, the typed bar for a handle drag or chip entry, and the tablet Cancel.
import { useEffect, useMemo, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { useCoarsePointer } from '../../lib/device/useDeviceLayout';
import { lazyModule } from '../../lib/lazy/lazy-module';
import type { PlanCanvasHandle } from '../plan/controller';
import { useLazy } from '../shared/lazy-part';
// EZD-2212 (CLAUDE.md rule 11): the typed bar from its lazy module (typed-entry/LazyTypedEntry.tsx).
import { LazyTypedEntryLayer } from '../typed-entry/LazyTypedEntry';
import type { DrawingController, DrawingUi } from './drawing-controller';
import type { OpenAt } from './DrawingLayerBody';
import { wallLiveLength } from './live-length';
import { entryTool } from './entry-tool';
import { part as cabinetsPart } from './parts/cabinets';
import { DRAWING_TOOLS, type DrawingToolId, type TypedDrawingToolId } from './tool-defs';
import styles from './DrawingLayer.module.css';

type BodyModule = typeof import('../../lazy/drawing-layer');
export const drawingLayerModule = lazyModule<BodyModule>(() => import('../../lazy/drawing-layer'));
const FIRST_INPUT = ['pointermove', 'pointerdown', 'keydown'] as const;

// EZD-1918: the tools with no typed bar at all (EZD-404). EZD-2227: read from the one part that names them, so the
// parts stay in the lazy body; DrawingLayer.test.tsx holds it equal to every part's list.
export const NO_TYPED_ENTRY: ReadonlySet<DrawingToolId> = new Set(cabinetsPart.noTypedEntry ?? []);

// A tool with its own typed bar (wall, room rectangle, door, window, move); the others show only an entry's.
const isTyped = (tool: DrawingToolId): tool is TypedDrawingToolId =>
  Object.hasOwn(DRAWING_TOOLS, tool);

export type DrawingLayerProps = {
  controller: DrawingController;
  handle: PlanCanvasHandle;
  canEdit: boolean;
  onCancel: () => void;
};

/**
 * EZD-2227: whether the body is wanted: once the drawing has something to draw (a tool, an entry, gap boxes, a part's
 * state, or a frame: the selection's handles and chips, a measure, the sketch strokes). Until then nothing is drawn and no React
 * state changes, so a first pan, box or hover makes no commit (EZD-208b B5, B9). The module itself is fetched on the
 * first press, move or key in the page, with no state, so it is usually there before it is wanted.
 */
function useBodyWanted(controller: DrawingController, ui: DrawingUi): boolean {
  const framed = useSyncExternalStore(controller.onFrame, () => controller.getFrame() !== null, () => false);
  useEffect(() => {
    if (drawingLayerModule.peek() !== undefined) return;
    const first = () => {
      off();
      drawingLayerModule.load().then((m) => m.preloadOverlay(), () => {});
    };
    const off = () => {
      for (const name of FIRST_INPUT) removeEventListener(name, first, true);
    };
    for (const name of FIRST_INPUT) addEventListener(name, first, true);
    return off;
  }, []);
  return (
    framed ||
    ui.tool !== null ||
    ui.entry !== null ||
    ui.boxes.length > 0 ||
    // What the tools' parts draw from (parts/): the utilities card after a move, the text box, the dimension bar, the
    // door tooltip.
    (ui.utilities ?? null) !== null ||
    (ui.textBox ?? null) !== null ||
    (ui.dimensionMode ?? null) !== null ||
    (ui.doorTarget ?? null) !== null
  );
}

export function DrawingLayer({ controller, handle, canEdit, onCancel }: DrawingLayerProps) {
  const ui = useSyncExternalStore(controller.subscribe, controller.getUi, controller.getUi);
  const coarse = useCoarsePointer();
  const [openAt, setOpenAt] = useState<OpenAt>(null);
  const body = useLazy(drawingLayerModule, useBodyWanted(controller, ui)) ?? drawingLayerModule.peek();

  useEffect(
    () =>
      handle.onSpaceTap(() => {
        controller.spaceTap();
      }),
    [controller, handle],
  );

  // D20: under Select the typed bar is the handle drag's or chip entry's; an Esc that closes its box ends the
  // entry (D14, S03:76; round 2).
  const entryTyped = useMemo(() => (ui.entry ? entryTool(ui.entry) : null), [ui.entry]);
  // EZD-3067: with the Wall tool the bar shows the segment being drawn.
  const wallTool = ui.tool === 'wall';
  const liveLength = useMemo(
    () => (wallTool ? wallLiveLength(controller) : undefined),
    [wallTool, controller],
  );

  const lastValues: Readonly<Record<string, number>> =
    ui.tool === null
      ? {}
      : ui.openingWidth !== null
        ? { width: ui.openingWidth }
        : ui.lastLength === null
          ? {}
          : { length: ui.lastLength };

  const bodyProps: ComponentProps<BodyModule['DrawingLayerBody']> = { controller, handle, ui, setOpenAt };
  return (
    <div className={styles.layer} data-testid="drawing-layer">
      {body ? <body.DrawingLayerBody {...bodyProps} /> : null}
      {/* EZD-404 (parts/cabinets.ts): the cabinet run screen has no typed bar of the plan. */}
      {canEdit && (ui.tool === null || !NO_TYPED_ENTRY.has(ui.tool)) ? (
        <LazyTypedEntryLayer
          tool={ui.tool !== null && isTyped(ui.tool) ? DRAWING_TOOLS[ui.tool] : entryTyped}
          canEdit={ui.enabled}
          lastValues={lastValues}
          getCursor={handle.getCursor}
          onCommit={controller.typed}
          openAt={openAt}
          coarse={coarse}
          onCancel={() => {
            controller.cancelEntry();
            onCancel();
          }}
          openOnMount={ui.entry?.kind === 'chip'}
          onEscape={ui.tool === null ? controller.cancelEntry : undefined}
          liveLength={liveLength}
        />
      ) : null}
    </div>
  );
}
