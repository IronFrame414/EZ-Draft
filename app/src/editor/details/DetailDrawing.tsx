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
// EZD-805 (S10 Tool: Text, Keynote, Leader, Dimension, Break; Canvas drag "Moves selection; attached leaders follow";
// Dimension "typed override"): the annotation tools take clicks (detail-annotate.ts); Text and a typed leader label
// open a box in place (Enter commits, Esc cancels). With no tool on, a drag on a shape moves the selection, and the
// leaders attached to the moved shapes follow (one edit). A double-click on a dimension opens its text box: typed text
// overrides the measure, blank text clears it.
// EZD-812 (AC-EZD-812-1; Settled "Underlay file and scale"): the detail's underlay image lies under the drawing to
// trace over (the renderer's underlay quad); hidden (the Layers eye) or not loaded, nothing is drawn under it.
// EZD-2115 (AC-EZD-2115-1..3; S10 Canvas click, Canvas drag, Keynote bubble click, Keyboard Delete): with no tool on, a
// click picks texts, leaders, dimensions and keynote bubbles as well as shapes (detail-select.ts), a drag moves them
// and Delete or Backspace removes them, each one edit. The canvas pans with the Pan tool, a middle-button drag and a
// two-finger drag (detail-pan.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { DetailData, DetailShape, LineRole, PaperSize, Point } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import { TypedEntryLayer } from '../typed-entry/TypedEntryLayer';
import { isTypingTarget, type TypedValues } from '../typed-entry/typed-entry';
import {
  DETAIL_DIMENSION_ROUNDING_IN,
  DETAIL_SCALE_IN_PER_FT,
  boxOfShapes,
  pointToGrain,
  withDimensionOverride,
} from '@ezdraft/geometry';
import {
  cancelAnnotation,
  clickAnnotation,
  commitAnnotationText,
  dimensionAt,
  isAnnotationTool,
  overrideOf,
  startAnnotation,
  type AnnotationContext,
  type AnnotationState,
  type DimensionKind,
} from './detail-annotate';
import {
  fitView,
  wheelZoomFactor,
  zoom100Ppi,
  panBy,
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
  copyShapes,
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
import {
  deleteSelection,
  moveSelection,
  pickAt,
  selectionOutline,
  shiftPickAt,
} from './detail-select';
import { pansOnPress, twoFingerView } from './detail-pan';
import { penShape, rawStrokeShape } from './detail-pen';
import type { ShownUnderlay } from './detail-underlay';
import type { IpadDrawing } from '../../lib/profile/profile';
import { sketchModule } from '../tools/sketch-module';
import {
  initialSketchState,
  reduceSketch,
  type SketchEvent,
  type SketchState,
} from '../tools/sketch-tool';
import { warningTitle, type LegibilityWarning } from './detail-legibility';
import { WarningIcon } from './inspector-sections';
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
  /** EZD-806: a selection asked for from outside (a parts-list row click); each new request object selects its ids. */
  selectRequest?: { ids: readonly string[] } | null;
  /** EZD-805: the Dimension tool's kind, the Text tool's size and the Defaults' detail dimension rounding (inches). */
  dimensionKind?: DimensionKind;
  textSize?: PaperSize;
  rounding?: number;
  /** EZD-812: the underlay to draw under the detail; null or absent draws none. */
  underlay?: ShownUnderlay | null;
  /** EZD-809 (S10 Warning marker "Marks a problem location. Click opens the warning in the inspector."). */
  warnings?: readonly LegibilityWarning[];
  onWarning?: (id: string) => void;
};

// EZD-805: the text box open on the canvas: an annotation tool's text or a dimension's override.
type TextBox = {
  at: Point;
  kind: 'text' | 'leader' | 'override';
  dimensionId: string | null;
  initial: string;
};

// A press must move this far (screen px) before it is a drag rather than a click.
const DRAG_PX = 4;

const WOOD: HatchPick = { pattern: 'wood', libraryHatchId: null };

// The pick reach around a line, in screen px (the snap capture's 10 px would grab neighbours at a detail's scale).
const PICK_PX = 6;

type Menu = { at: Point; model: Point };

const NO_WARNINGS: readonly LegibilityWarning[] = [];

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
  selectRequest = null,
  dimensionKind = 'linear',
  textSize = '3/32',
  rounding = DETAIL_DIMENSION_ROUNDING_IN,
  underlay = null,
  warnings = NO_WARNINGS,
  onWarning,
}: DetailDrawingProps): ReactElement {
  const t = useT();
  // EZD-809: the view lives in a ref; each change counts here so the warning markers follow a zoom or a resize.
  const [, setViewTick] = useState(0);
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
  // EZD-806: a parts-list row click selects the part's shapes (React's "adjust state when a prop changes" pattern; the
  // editor that asked already holds the ids as its selection).
  const [seenRequest, setSeenRequest] = useState(selectRequest);
  if (seenRequest !== selectRequest) {
    setSeenRequest(selectRequest);
    if (selectRequest !== null) {
      selectedRef.current = selectRequest.ids;
      setSelectedState(selectRequest.ids);
    }
  }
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

  // EZD-805: the annotation tool in use and its clicks so far (a ref read by the listeners, a state for the box).
  const annotTool = edit !== undefined && isAnnotationTool(tool) ? tool : null;
  const annotRef = useRef<AnnotationState | null>(null);
  const [box, setBox] = useState<TextBox | null>(null);
  const [annotFor, setAnnotFor] = useState<string | null>(annotTool);
  if (annotFor !== annotTool) {
    setAnnotFor(annotTool);
    setBox(null);
  }
  if (annotRef.current?.tool !== annotTool)
    annotRef.current = annotTool === null ? null : startAnnotation(annotTool);
  // A press on a shape with no tool on: where it started, and once it moves, the detail as the drag leaves it.
  const dragRef = useRef<{
    start: Point;
    screen: Point;
    ids: string[];
    moved: DetailData | null;
  } | null>(null);
  const suppressClickRef = useRef(false);
  // EZD-2115: the mouse or pen pan in progress (Pan tool or middle button) and the touches down (two pan the view).
  const panOn = tool === 'pan';
  const panRef = useRef<{ id: number; last: Point } | null>(null);
  const touchesRef = useRef(new Map<number, Point>());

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
    dimensionKind,
    textSize,
    panOn,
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
    dimensionKind,
    textSize,
    panOn,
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
        : [
            ...detail.shapes.filter((s) => selected.includes(s.id) && shown.has(s.layer)),
            ...selectionOutline(detail, selected),
          ],
    [detail, selected, shown, shapeTool],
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
      setViewTick((n) => n + 1);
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
    if (ready) rendererRef.current?.draw(detail, shown, rounding);
  }, [ready, detail, shown, rounding]);
  useEffect(() => {
    if (ready) rendererRef.current?.select(selectedShapes);
  }, [ready, selectedShapes]);
  // EZD-812: a detail with nothing drawn yet first shows its whole underlay (once; zoom and pan stay the user's).
  const fittedUnderlay = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const r = rendererRef.current;
    r?.setUnderlay(underlay);
    const size = sizeRef.current;
    if (
      underlay === null ||
      fittedUnderlay.current ||
      live.current.detail.shapes.length > 0 ||
      size.width === 0
    )
      return;
    fittedUnderlay.current = true;
    const [tl, , br] = underlay.corners;
    viewRef.current = fitView(
      { minX: tl.x, minY: br.y, maxX: br.x, maxY: tl.y },
      size,
      detailZoom100(live.current.detail),
    );
    r?.setView(viewRef.current, size);
    setViewTick((n) => n + 1);
  }, [ready, underlay]);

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
  const anyTool = shapeTool !== null || penOn || hatchOn || annotTool !== null;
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

  // EZD-805: the annotation tools' context: the detail now, new ids, the active layer, the Dimension kind, Text size.
  const annotContext = (): AnnotationContext | null => {
    const { detail: current } = live.current;
    const layer = activeLayerFor(current, live.current.activeLayer);
    if (layer === null) return null;
    return {
      detail: current,
      newId: () => crypto.randomUUID(),
      layer,
      dimensionKind: live.current.dimensionKind,
      textSize: live.current.textSize,
    };
  };
  const applyAnnot = (st: { state: AnnotationState; data: DetailData | null }) => {
    annotRef.current = st.state;
    if (st.data !== null) live.current.edit?.(st.data);
    const b = st.state.box;
    setBox(b === null ? null : { at: b.at, kind: b.kind, dimensionId: null, initial: '' });
    showAnnotPreview();
  };
  const showAnnotPreview = () => {
    const a = annotRef.current;
    const c = cursorRef.current;
    if (a === null || a.points.length === 0 || a.box !== null || c === null) {
      rendererRef.current?.previewPath([]);
      return;
    }
    rendererRef.current?.previewPath([...a.points, snapped(c.model)]);
  };

  // EZD-2115: a new view (a pan or a two-finger zoom) drawn, with the markers and the text box following.
  const setView = (v: PlanView) => {
    viewRef.current = v;
    rendererRef.current?.setView(v, sizeRef.current);
    setViewTick((n) => n + 1);
  };
  const capture = (e: React.PointerEvent) => {
    try {
      hostRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      // A pointer that cannot be captured still works inside the drawing.
    }
  };
  // EZD-2115: a second finger down drops what the first began (a Pen stroke, a drag) and the two pan the view.
  const startTwoFingers = () => {
    if (penRef.current.stroke !== null) {
      penRef.current = initialSketchState();
      rendererRef.current?.preview(null);
    }
    if (dragRef.current?.moved != null) {
      rendererRef.current?.draw(live.current.detail, shown, rounding);
      rendererRef.current?.select(selectedShapes);
    }
    dragRef.current = null;
    // A one-finger Pan tool drag hands over to the two fingers.
    panRef.current = null;
    suppressClickRef.current = true;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    // A fresh press: a click it brings is its own (the one after a drag or a two-finger pan is dropped on lift).
    if (touchesRef.current.size === 0) suppressClickRef.current = false;
    const screen0 = screenOf(e);
    if (e.pointerType === 'touch') {
      if (touchesRef.current.size >= 2) return;
      touchesRef.current.set(e.pointerId, screen0);
      if (touchesRef.current.size === 2) {
        capture(e);
        startTwoFingers();
        return;
      }
    }
    if (pansOnPress(e.button, e.pointerType, tool)) {
      panRef.current = { id: e.pointerId, last: screen0 };
      capture(e);
      return;
    }
    if (e.button !== 0) return;
    if (penPointer('down', e)) {
      if (penRef.current.stroke !== null) hostRef.current?.setPointerCapture?.(e.pointerId);
      return;
    }
    // EZD-805: a press on a shape with no tool on may start a drag of the selection (the shape joins it when it is
    // not in it).
    // The Pan tool never moves the drawing.
    if (
      edit === undefined ||
      shapeTool !== null ||
      hatchOn ||
      panOn ||
      annotTool !== null ||
      e.shiftKey
    )
      return;
    const screen = screenOf(e);
    const model = toModel(screen);
    const hit = pickAt(live.current.detail, model, PICK_PX / ppi(), []);
    if (hit === null) return;
    const ids = selectedRef.current.includes(hit) ? [...selectedRef.current] : [hit];
    dragRef.current = { start: model, screen, ids, moved: null };
  };
  const endTouchOrPan = (e: React.PointerEvent): boolean => {
    const pinched = touchesRef.current.size === 2 && touchesRef.current.has(e.pointerId);
    touchesRef.current.delete(e.pointerId);
    if (panRef.current?.id === e.pointerId) {
      panRef.current = null;
      return true;
    }
    return pinched;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (endTouchOrPan(e)) return;
    penPointer('up', e);
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.moved != null) {
      // The click that follows a drag neither selects nor draws.
      suppressClickRef.current = true;
      live.current.edit?.(drag.moved);
      setSelected(drag.ids);
    }
  };
  const onPointerCancel = (e: React.PointerEvent) => {
    endTouchOrPan(e);
    penPointer('cancel', e);
    if (dragRef.current?.moved != null)
      rendererRef.current?.draw(live.current.detail, shown, rounding);
    dragRef.current = null;
  };

  const applyEdit = (next: DetailData | null) => {
    if (next !== null) live.current.edit?.(next);
  };

  const onClick = (e: React.MouseEvent) => {
    setMenu(null);
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    // The Pen draws on press and lift; the click after a lift neither selects nor draws. The Pan tool only pans.
    if (penOn || panOn) return;
    const screen = screenOf(e);
    const model = toModel(screen);
    if (annotTool !== null) {
      const a = annotRef.current;
      const ctx = annotContext();
      if (a === null || ctx === null || box !== null) return;
      const hit = clickPick(ctx.detail, model, PICK_PX / ppi(), []);
      applyAnnot(clickAnnotation(a, snapped(model), hit, ctx));
      return;
    }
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
      setSelected(shiftPickAt(live.current.detail, model, PICK_PX / ppi(), selected));
      return;
    }
    const hit = pickAt(live.current.detail, model, PICK_PX / ppi(), selected);
    setSelected(hit === null ? [] : [hit]);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (shapeTool === 'polyline') runDraw({ type: 'finish' });
    // EZD-805: a double-click on a dimension with no tool on opens its text box (the typed override).
    if (edit === undefined || shapeTool !== null || penOn || hatchOn || panOn || annotTool !== null)
      return;
    const model = toModel(screenOf(e));
    const id = dimensionAt(live.current.detail, model, PICK_PX / ppi(), shown);
    if (id !== null)
      setBox({
        at: model,
        kind: 'override',
        dimensionId: id,
        initial: overrideOf(live.current.detail, id),
      });
  };

  const commitBox = (value: string) => {
    const b = box;
    setBox(null);
    if (b === null) return;
    if (b.kind === 'override') {
      if (b.dimensionId !== null)
        live.current.edit?.(withDimensionOverride(live.current.detail, b.dimensionId, value));
      return;
    }
    const a = annotRef.current;
    const ctx = annotContext();
    if (a === null || ctx === null) return;
    applyAnnot(commitAnnotationText(a, value, ctx));
  };
  const cancelBox = () => {
    setBox(null);
    const a = annotRef.current;
    if (a !== null) applyAnnot(cancelAnnotation(a));
  };

  const onMove = (e: React.PointerEvent) => {
    const screen = screenOf(e);
    // EZD-2115: two fingers pan (and pinch-zoom) the view; a Pan tool or middle-button drag pans it.
    const touches = touchesRef.current;
    if (touches.size === 2 && touches.has(e.pointerId)) {
      const [a, b] = [...touches.values()] as [Point, Point];
      touches.set(e.pointerId, screen);
      const [c, d] = [...touches.values()] as [Point, Point];
      const v = viewRef.current;
      if (v !== null) setView(twoFingerView(v, [a, b], [c, d], detailZoom100(live.current.detail)));
      return;
    }
    if (touches.has(e.pointerId)) touches.set(e.pointerId, screen);
    const pan = panRef.current;
    if (pan !== null && pan.id === e.pointerId) {
      const v = viewRef.current;
      if (v !== null) setView(panBy(v, screen.x - pan.last.x, screen.y - pan.last.y));
      pan.last = screen;
      return;
    }
    cursorRef.current = { screen, model: toModel(screen) };
    if (shapeTool !== null) showPreview();
    if (annotTool !== null) showAnnotPreview();
    penPointer('move', e);
    // EZD-805: a drag of the selection, its attached leaders following, drawn as it goes and saved on lift.
    const drag = dragRef.current;
    if (drag !== null) {
      if (
        drag.moved === null &&
        Math.hypot(screen.x - drag.screen.x, screen.y - drag.screen.y) < DRAG_PX
      )
        return;
      const model = toModel(screen);
      const d = pointToGrain({ x: model.x - drag.start.x, y: model.y - drag.start.y });
      drag.moved = moveSelection(live.current.detail, drag.ids, d.x, d.y);
      if (drag.moved !== null) {
        rendererRef.current?.draw(drag.moved, shown, rounding);
        const set = new Set(drag.ids);
        rendererRef.current?.select([
          ...drag.moved.shapes.filter((s) => set.has(s.id)),
          ...selectionOutline(drag.moved, drag.ids),
        ]);
      }
    }
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (edit === undefined || shapeTool !== null || penOn || hatchOn || annotTool !== null) return;
    const screen = screenOf(e);
    const model = toModel(screen);
    // An object under the point that is not selected is selected first (the plan's rule).
    const hit = pickAt(live.current.detail, model, PICK_PX / ppi(), []);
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
    setViewTick((n) => n + 1);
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
        // EZD-804: Esc ends the Hatch tool. EZD-2115: and the Pan tool.
        if (live.current.hatchOn || live.current.panOn) {
          live.current.onToolOff?.();
          return;
        }
        // EZD-805: Esc drops the annotation's clicks so far, then ends the tool.
        const a = annotRef.current;
        if (a !== null) {
          const st = cancelAnnotation(a);
          if (st.handled) {
            annotRef.current = st.state;
            rendererRef.current?.previewPath([]);
          } else live.current.onToolOff?.();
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
      if (
        live.current.edit === undefined ||
        drawRef.current !== null ||
        live.current.penOn ||
        annotRef.current !== null
      )
        return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        applyEdit(deleteSelection(live.current.detail, selectedRef.current));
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

  const screenOfModel = (p: Point): Point => {
    const v = viewRef.current ?? { x: 0, y: 0, ppi: 1 };
    return { x: (p.x - v.x) * v.ppi, y: (v.y - p.y) * v.ppi };
  };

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
      data-underlay={ready && underlay !== null ? 'shown' : undefined}
      data-underlay-width-in={
        ready && underlay !== null ? underlay.corners[1].x - underlay.corners[0].x : undefined
      }
      data-tool={
        shapeTool ?? annotTool ?? (penOn ? 'pen' : hatchOn ? 'hatch' : panOn ? 'pan' : undefined)
      }
      data-hatches={detail.hatches.length}
      data-leaders={detail.leaders.length}
      data-texts={detail.texts.length}
      data-dimensions={detail.dimensions.length}
      data-breaks={detail.breaks.length}
      data-keynotes={detail.keynotes.length}
      data-selected={selected.length}
      role="application"
      aria-label={t('office.detail.drawing')}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onPointerMove={onMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onMouseDown={(e) => {
        // EZD-2115: a middle press pans; the browser's own middle-button scroll never starts.
        if (e.button === 1) e.preventDefault();
      }}
      onContextMenu={onContextMenu}
      onWheel={onWheel}
    >
      <canvas ref={canvasRef} className={styles.drawingCanvas} />
      {viewRef.current === null
        ? null
        : warnings.map((w) => {
            const at = screenOfModel(w.at);
            const title = warningTitle(w);
            return (
              <button
                key={w.id}
                type="button"
                className={styles.warningMarker}
                style={{ left: at.x, top: at.y }}
                aria-label={t(title.key, title.params)}
                data-testid="detail-warning-marker"
                onClick={(e) => {
                  e.stopPropagation();
                  onWarning?.(w.id);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                <WarningIcon size={20} />
              </button>
            );
          })}
      {box !== null ? (
        <DetailTextBox
          key={`${box.kind}:${box.at.x},${box.at.y}`}
          box={box}
          screen={screenOfModel(box.at)}
          onCommit={commitBox}
          onCancel={cancelBox}
        />
      ) : null}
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
              applyEdit(deleteSelection(detail, selected));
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

// EZD-805: the in-place text box (Enter commits; Shift+Enter starts a new line of a note; Esc cancels; leaving the box
// commits, as Enter does).
function DetailTextBox({
  box,
  screen,
  onCommit,
  onCancel,
}: {
  box: TextBox;
  screen: Point;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(ref.current?.value ?? '');
    else onCancel();
  };
  return (
    <textarea
      ref={ref}
      data-testid="detail-text-box"
      aria-label={t(`office.detail.box.${box.kind}`)}
      className={styles.textBox}
      style={{ left: screen.x, top: screen.y }}
      defaultValue={box.initial}
      rows={box.kind === 'text' ? 3 : 1}
      maxLength={box.kind === 'override' ? 120 : 500}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        } else if (e.key === 'Enter' && !(e.shiftKey && box.kind === 'text')) {
          e.preventDefault();
          finish(true);
        }
      }}
      onBlur={() => finish(true)}
    />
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
