'use client';
// EZD-803 (S10 Controls: Tool: Line, Tools: Polyline, Rectangle, Circle, Arc; "Mirror, copy, align ... Canvas / context
// menu ... Same as plan editor"; Canvas click "Selects the smallest object; repeat clicks cycle outward"; Keyboard
// "Esc, Delete, Undo/redo"; vault/build/assumptions/EZD-803.md Settled rows): the detail's drawing area in the canvas
// card. It draws the detail through the shared renderer (detail-render.ts, loaded on first show), takes clicks for
// the shape tools (detail-draw.ts) with the plan's typed bar (EZD-209), and, with no tool on, selects shapes and opens
// the shape menu (detail-arrange.ts). Every change is one `edit` (one store edit, one undo step). View only: it draws
// and nothing else.
// EZD-816 (S10 Tool: Freehand pen): with the Pen on, a press-drag-lift draws one stroke (the plan Sketch's pointer
// steps, its hold and Pencil only); on lift it is cleaned to a line, arc, circle or rectangle, or kept raw when the
// Keep raw switch is on or the pen was held (detail-pen.ts). One stroke is one edit. No snapping: the pen is freehand.
// EZD-808 (Settled "Layers"): new shapes go on the active layer picked in the Layers tab (activeLayerFor).
// EZD-804 (S10 Tool: Hatch "Click a closed region to fill with the active hatch"; Settled "Closed region for Hatch and
// Extrude"): with Hatch on, a click fills the smallest closed region holding the point with the active hatch (one
// edit); the canvas draws the hatches under the shapes. The selection is reported up, so the left panel's Line role
// and Hatch swatches apply to it.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { DetailData, DetailShape, LineRole, Point } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import { TypedEntryLayer } from '../typed-entry/TypedEntryLayer';
import { isTypingTarget, type TypedValues } from '../typed-entry/typed-entry';
import { DETAIL_SCALE_IN_PER_FT, boxOfShapes } from '@ezdraft/geometry';
import {
  fitView,
  wheelZoomFactor,
  zoom100Ppi,
  zoomAt,
  type PlanView,
  type Size,
} from '../plan/view';
import {
  ALIGN_EDGES,
  alignShapes,
  hatchAt,
  type HatchPick,
  clickPick,
  shiftPick,
  copyShapes,
  deleteShapes,
  mirrorShapes,
  pasteShapes,
  withShape,
  type AlignEdge,
} from './detail-arrange';
import {
  DETAIL_TYPED_TOOLS,
  isShapeTool,
  previewShape,
  reduceDraw,
  snapDetail,
  startDraw,
  type DrawEvent,
  type DrawState,
} from './detail-draw';
import type { DetailRenderer } from './detail-render';
import { activeLayerFor } from './detail-model';
import { penShape, rawStrokeShape } from './detail-pen';
import type { IpadDrawing } from '../../lib/profile/profile';
import { sketchModule } from '../tools/sketch-module';
import {
  initialSketchState,
  reduceSketch,
  type SketchEvent,
  type SketchState,
} from '../tools/sketch-tool';
import styles from './DetailEditor.module.css';

export type DetailDrawingProps = {
  detail: DetailData;
  tool: string | null;
  role: LineRole;
  /** Saves a changed detail; absent in view only. */
  edit?: (next: DetailData) => void;
  /** Turns the tool off (Esc with nothing started). */
  onToolOff?: () => void;
  /** EZD-816: the Pen's Keep raw switch (on: every stroke stays as drawn). */
  keepRaw?: boolean;
  /** EZD-816: the viewer's iPad drawing setting; under Pencil only a touch never draws with the Pen. */
  ipadDrawing?: IpadDrawing;
  /** EZD-808: the layer picked in the Layers tab; new shapes go on it while it is shown and unlocked. */
  activeLayer?: string | null;
  /** EZD-804: the hatch the Hatch tool fills with. */
  hatch?: HatchPick;
  /** EZD-804: the selected shapes, each time they change. */
  onSelection?: (ids: readonly string[]) => void;
};

const WOOD: HatchPick = { pattern: 'wood', libraryHatchId: null };

// The pick reach around a line, in screen px (the snap capture's 10 px would grab neighbours at a detail's scale).
const PICK_PX = 6;

type Menu = { at: Point; model: Point };

export function DetailDrawing({
  detail,
  tool,
  role,
  edit,
  onToolOff,
  keepRaw = false,
  ipadDrawing = 'finger',
  activeLayer = null,
  hatch = WOOD,
  onSelection,
}: DetailDrawingProps): ReactElement {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<DetailRenderer | null>(null);
  const [ready, setReady] = useState(false);
  const viewRef = useRef<PlanView | null>(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const cursorRef = useRef<{ screen: Point; model: Point } | null>(null);
  const [selected, setSelectedState] = useState<readonly string[]>([]);
  const selectedRef = useRef<readonly string[]>([]);
  const onSelectionRef = useRef(onSelection);
  onSelectionRef.current = onSelection;
  const setSelected = useCallback((ids: readonly string[]) => {
    selectedRef.current = ids;
    setSelectedState(ids);
    onSelectionRef.current?.(ids);
  }, []);
  const [menu, setMenu] = useState<Menu | null>(null);
  const clipRef = useRef<readonly DetailShape[]>([]);
  const shapeTool = edit !== undefined && isShapeTool(tool) ? tool : null;
  const [draw, setDraw] = useState<DrawState | null>(null);
  // A tool change (another tool, or the tool turned off) drops the shape in progress, so returning to a tool never
  // finishes a shape from a point clicked before (React's "adjust state when a prop changes" pattern).
  const [drawTool, setDrawTool] = useState<string | null>(shapeTool);
  if (drawTool !== shapeTool) {
    setDrawTool(shapeTool);
    setDraw(null);
  }
  const drawRef = useRef<DrawState | null>(null);
  drawRef.current =
    draw !== null && drawTool === shapeTool && draw.tool === shapeTool
      ? draw
      : shapeTool === null
        ? null
        : startDraw(shapeTool);

  // EZD-816: the Pen's stroke in progress (a ref: pointer moves do not re-render).
  const penOn = edit !== undefined && tool === 'pen';
  // EZD-804: the Hatch tool.
  const hatchOn = edit !== undefined && tool === 'hatch';
  const penRef = useRef<SketchState>(initialSketchState());

  // The latest detail and callbacks for the listeners set once.
  const live = useRef({
    detail,
    edit,
    role,
    onToolOff,
    keepRaw,
    ipadDrawing,
    penOn,
    activeLayer,
    hatchOn,
  });
  live.current = {
    detail,
    edit,
    role,
    onToolOff,
    keepRaw,
    ipadDrawing,
    penOn,
    activeLayer,
    hatchOn,
  };

  const shown = useMemo(
    () => new Set(detail.layers.filter((l) => l.visible).map((l) => l.id)),
    [detail.layers],
  );
  const selectedShapes = useMemo(
    // While a tool is on nothing shows as selected (the plan's rule: a tool clears the selection).
    () =>
      shapeTool !== null
        ? []
        : detail.shapes.filter((s) => selected.includes(s.id) && shown.has(s.layer)),
    [detail.shapes, selected, shown, shapeTool],
  );

  // The renderer: loaded with import() and started once the area has a size.
  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (host === null || canvas === null) return;
    let disposed = false;
    const measure = () => ({ width: host.clientWidth, height: host.clientHeight });
    const apply = () => {
      const size = measure();
      if (size.width === 0 || size.height === 0) return;
      sizeRef.current = size;
      viewRef.current ??= fitDetailView(live.current.detail, size);
      rendererRef.current?.setView(viewRef.current, size);
    };
    apply();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
    observer?.observe(host);
    void import('./detail-render')
      .then((m) => m.createDetailRenderer(canvas, sizeRef.current))
      .then((r) => {
        if (disposed) {
          r.dispose();
          return;
        }
        rendererRef.current = r;
        apply();
        setReady(true);
      })
      .catch(() => {
        /* no WebGL: the detail keeps its title bubble and fields */
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (ready) rendererRef.current?.draw(detail, shown);
  }, [ready, detail, shown]);
  useEffect(() => {
    if (ready) rendererRef.current?.select(selectedShapes);
  }, [ready, selectedShapes]);

  const toModel = useCallback((screen: Point): Point => {
    const v = viewRef.current ?? { x: 0, y: 0, ppi: 1 };
    return { x: v.x + screen.x / v.ppi, y: v.y - screen.y / v.ppi };
  }, []);
  const screenOf = (e: { clientX: number; clientY: number }): Point => {
    const r = hostRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };
  const ppi = () => viewRef.current?.ppi ?? 1;
  const snapped = (model: Point): Point => {
    const d = drawRef.current;
    const anchor = d === null ? null : (d.points[d.points.length - 1] ?? null);
    return snapDetail(live.current.detail.shapes, model, ppi(), anchor);
  };

  const showPreview = useCallback(() => {
    const d = drawRef.current;
    const c = cursorRef.current;
    const layer = activeLayerFor(live.current.detail, live.current.activeLayer);
    const shape =
      d === null || c === null || layer === null
        ? null
        : previewShape(
            d,
            snapDetail(live.current.detail.shapes, c.model, ppi(), d.points.at(-1) ?? null),
            live.current.role,
            layer,
          );
    rendererRef.current?.preview(shape);
  }, []);

  const runDraw = useCallback(
    (event: DrawEvent): boolean => {
      const d = drawRef.current;
      const { detail: current, edit: save, role: r } = live.current;
      const layer = activeLayerFor(current, live.current.activeLayer);
      if (d === null || save === undefined || layer === null) return false;
      const step = reduceDraw(d, event, { newId: () => crypto.randomUUID(), role: r, layer });
      drawRef.current = step.state;
      setDraw(step.state);
      if (step.shape !== null) save(withShape(current, step.shape));
      showPreview();
      return step.handled;
    },
    [showPreview],
  );

  // A new tool starts fresh (the draw state is reset above), with no rubber band.
  useEffect(() => {
    rendererRef.current?.preview(null);
  }, [shapeTool]);

  // EZD-804: a tool turning on clears the selection (the plan's rule) and reports it, so a Line role or Hatch pick made
  // while a tool is on never changes shapes that no longer show as selected.
  const anyTool = shapeTool !== null || penOn || hatchOn;
  useEffect(() => {
    if (anyTool && selectedRef.current.length > 0) setSelected([]);
  }, [anyTool, setSelected]);

  // EZD-816: the Pen drops any stroke in progress when it turns on or off, and loads the clean-up when it turns on.
  useEffect(() => {
    penRef.current = initialSketchState();
    rendererRef.current?.preview(null);
    if (penOn) sketchModule.preload();
  }, [penOn]);

  // One finished stroke: raw (Keep raw, or held) or cleaned, as one edit on the detail as it is when the shape is made.
  const finishPen = useCallback((points: readonly Point[], held: boolean) => {
    const add = (clean: Parameters<typeof penShape>[3] | null) => {
      const { detail: current, edit: save, role: r, keepRaw: raw } = live.current;
      const layer = activeLayerFor(current, live.current.activeLayer);
      if (save === undefined || layer === null) return;
      const o = { id: crypto.randomUUID(), role: r, layer };
      const shape =
        clean === null ? rawStrokeShape(o, points) : penShape(o, points, raw || held, clean);
      if (shape !== null) save(withShape(current, shape));
    };
    if (live.current.keepRaw || held) return add(null);
    const mod = sketchModule.peek();
    if (mod !== undefined) return add(mod.cleanStroke);
    // The clean-up not loaded yet: wait for it; if it cannot load, the stroke stays raw.
    sketchModule.load().then(
      (m) => add(m.cleanStroke),
      () => add(null),
    );
  }, []);

  const penPointer = (kind: SketchEvent['kind'], e: React.PointerEvent): boolean => {
    if (!penOn) return false;
    const screen = screenOf(e);
    const step = reduceSketch(
      penRef.current,
      { kind, model: toModel(screen), screen, pointerType: e.pointerType, time: e.timeStamp },
      live.current.ipadDrawing,
    );
    penRef.current = step.state;
    const stroke = step.state.stroke;
    const layer = activeLayerFor(live.current.detail, live.current.activeLayer);
    rendererRef.current?.preview(
      stroke === null || layer === null
        ? null
        : rawStrokeShape({ id: 'preview', role: live.current.role, layer }, stroke.points),
    );
    if (step.done !== null) finishPen(step.done.points, step.done.held);
    return true;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !penPointer('down', e)) return;
    if (penRef.current.stroke !== null) hostRef.current?.setPointerCapture?.(e.pointerId);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    penPointer('up', e);
  };
  const onPointerCancel = (e: React.PointerEvent) => {
    penPointer('cancel', e);
  };

  const applyEdit = (next: DetailData | null) => {
    if (next !== null) live.current.edit?.(next);
  };

  const onClick = (e: React.MouseEvent) => {
    setMenu(null);
    // The Pen draws on press and lift; the click after a lift neither selects nor draws.
    if (penOn) return;
    const screen = screenOf(e);
    const model = toModel(screen);
    if (hatchOn) {
      if (selectedRef.current.length > 0) setSelected([]);
      applyEdit(hatchAt(live.current.detail, model, hatch, () => crypto.randomUUID()));
      return;
    }
    if (shapeTool !== null) {
      if (selectedRef.current.length > 0) setSelected([]);
      runDraw({ type: 'click', at: snapped(model), ppi: ppi() });
      return;
    }
    // Shift+click adds a shape to the selection or takes it out (the plan's rule), so Align has two to line up.
    if (e.shiftKey) {
      setSelected(shiftPick(live.current.detail, model, PICK_PX / ppi(), selected));
      return;
    }
    const hit = clickPick(live.current.detail, model, PICK_PX / ppi(), selected);
    setSelected(hit === null ? [] : [hit]);
  };

  const onDoubleClick = () => {
    if (shapeTool === 'polyline') runDraw({ type: 'finish' });
  };

  const onMove = (e: React.PointerEvent) => {
    const screen = screenOf(e);
    cursorRef.current = { screen, model: toModel(screen) };
    if (shapeTool !== null) showPreview();
    penPointer('move', e);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (edit === undefined || shapeTool !== null || penOn || hatchOn) return;
    const screen = screenOf(e);
    const model = toModel(screen);
    // An object under the point that is not selected is selected first (the plan's rule).
    const hit = clickPick(live.current.detail, model, PICK_PX / ppi(), []);
    if (hit !== null && !selected.includes(hit)) setSelected([hit]);
    setMenu({ at: screen, model });
  };

  const onWheel = (e: React.WheelEvent) => {
    const v = viewRef.current;
    if (v === null) return;
    viewRef.current = zoomAt(
      v,
      screenOf(e),
      wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey),
      detailZoom100(live.current.detail),
    );
    rendererRef.current?.setView(viewRef.current, sizeRef.current);
  };

  // The cursor after snapping (Q-0570 "where the cursor points"): a cursor that has not moved from the last point
  // snaps onto it, so a rectangle grows right and down and a line points along +x.
  const typedCommit = (values: TypedValues) => {
    const c = cursorRef.current;
    const last = drawRef.current?.points.at(-1) ?? null;
    const cursor = c === null ? (last ?? { x: 0, y: 0 }) : snapped(c.model);
    runDraw({ type: 'typed', values, cursor });
  };

  // Keys: Esc cancels the shape in progress, then the tool, then the selection; Delete; Copy and Paste.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (e.key === 'Escape') {
        setMenu(null);
        // The Pen: Esc drops the stroke being drawn, a second Esc ends the tool (the plan Sketch's rule).
        if (live.current.penOn) {
          if (penRef.current.stroke !== null) {
            penRef.current = initialSketchState();
            rendererRef.current?.preview(null);
          } else live.current.onToolOff?.();
          return;
        }
        // EZD-804: Esc ends the Hatch tool.
        if (live.current.hatchOn) {
          live.current.onToolOff?.();
          return;
        }
        if (drawRef.current !== null) {
          if (!runDraw({ type: 'cancel' })) live.current.onToolOff?.();
        } else setSelected([]);
        return;
      }
      if (drawRef.current !== null && e.key === 'Enter') {
        if (runDraw({ type: 'finish' })) e.preventDefault();
        return;
      }
      if (live.current.edit === undefined || drawRef.current !== null || live.current.penOn) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        applyEdit(deleteShapes(live.current.detail, selectedRef.current));
        setSelected([]);
      } else if (mod && e.key.toLowerCase() === 'c') {
        const clip = copyShapes(live.current.detail, selectedRef.current);
        if (clip.length > 0) clipRef.current = clip;
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        paste(cursorRef.current?.model ?? centre());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // Set once; reads the latest through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runDraw]);

  const centre = (): Point => {
    const s = sizeRef.current;
    return toModel({ x: s.width / 2, y: s.height / 2 });
  };

  function paste(at: Point) {
    const r = pasteShapes(live.current.detail, clipRef.current, at, () => crypto.randomUUID());
    if (r === null) return;
    live.current.edit?.(r.data);
    setSelected(r.ids);
  }

  const act = (fn: () => void) => () => {
    fn();
    setMenu(null);
  };

  return (
    <div
      ref={hostRef}
      className={styles.drawing}
      data-testid="detail-drawing"
      data-ready={ready ? '' : undefined}
      data-tool={shapeTool ?? (penOn ? 'pen' : hatchOn ? 'hatch' : undefined)}
      data-hatches={detail.hatches.length}
      data-selected={selected.length}
      role="application"
      aria-label={t('office.detail.drawing')}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onPointerMove={onMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={onContextMenu}
      onWheel={onWheel}
    >
      <canvas ref={canvasRef} className={styles.drawingCanvas} />
      {shapeTool !== null ? (
        <div className={styles.typedHost} onClick={(e) => e.stopPropagation()}>
          <TypedEntryLayer
            tool={DETAIL_TYPED_TOOLS[shapeTool]}
            canEdit
            lastValues={{}}
            getCursor={() => cursorRef.current?.screen ?? null}
            onCommit={typedCommit}
          />
        </div>
      ) : null}
      {menu !== null && shapeTool === null ? (
        <div
          className={styles.shapeMenu}
          role="menu"
          aria-label={t('office.edit.menu')}
          style={{ left: menu.at.x, top: menu.at.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <MenuItem
            disabled={selected.length === 0}
            onClick={act(() => applyEdit(mirrorShapes(detail, selected)))}
          >
            {t('office.edit.mirror')}
          </MenuItem>
          <MenuItem
            disabled={selected.length === 0}
            onClick={act(() => {
              clipRef.current = copyShapes(detail, selected);
            })}
          >
            {t('office.selection.copy')}
          </MenuItem>
          <MenuItem disabled={clipRef.current.length === 0} onClick={act(() => paste(menu.model))}>
            {t('office.selection.paste')}
          </MenuItem>
          {ALIGN_EDGES.map((edge: AlignEdge) => (
            <MenuItem
              key={edge}
              disabled={selected.length < 2}
              onClick={act(() => applyEdit(alignShapes(detail, selected, edge)))}
            >
              {t(`office.edit.align.${edge}`)}
            </MenuItem>
          ))}
          <MenuItem
            disabled={selected.length === 0}
            onClick={act(() => {
              applyEdit(deleteShapes(detail, selected));
              setSelected([]);
            })}
          >
            {t('office.selection.delete')}
          </MenuItem>
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({
  disabled,
  onClick,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={styles.shapeMenuItem}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** 100% zoom: the detail's scale at 96 CSS px per paper inch (the plan's rule, Q-0664). */
export const detailZoom100 = (d: DetailData): number => zoom100Ppi(DETAIL_SCALE_IN_PER_FT[d.scale]);

/** The first view: the detail's shapes fitted, or its origin in the middle at 100%. */
export function fitDetailView(d: DetailData, size: Size): PlanView {
  const box = boxOfShapes(d.shapes);
  const zoom100 = detailZoom100(d);
  return box === null ? fitView(null, size, zoom100) : fitView(box, size, zoom100);
}
