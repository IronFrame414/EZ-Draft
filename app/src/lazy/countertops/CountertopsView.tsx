'use client';
// EZD-412 (S04b Layout "Canvas: tool bar card (Trace cabinets, Draw outline, Seam, Cutout), hint text ...; countertop
// plan over dashed cabinets"; S04b Controls "Trace cabinets", "Draw outline", "Click piece", "Drag outline vertex",
// "Undo / redo, Esc"; S04b States "No cabinets: Trace cabinets disabled with hint"; S04b Permissions "View projects:
// view pieces ... Edit model: Trace cabinets, Draw outline ... Requires the edit lock"; board S04bCountertops;
// AC-EZD-412-1; vault/build/assumptions.md EZD-412): the countertop screen over the plan while the Countertops tool is
// on. Drawn as one SVG in inches, model y up (the SVG's y is the model's y turned over). The left panel and status bar
// are EZD-416, the inspector EZD-414 to EZD-417. Loaded through lazyModule on first use.
// EZD-413 (S04b Controls "Seam | Click across a piece to split it; seam drawn red dashed | Pieces relabel (A, B, C)",
// "Cutout | Place a sink or cooktop cutout"; board S04bCountertops legend "Cutout", "Seam"; AC-EZD-413-1, -2;
// vault/build/assumptions.md EZD-413): the Seam and Cutout tools, seams drawn red dashed, cutouts dashed with their
// kind, and the typed W × D of a cutout.
// EZD-414 (S04b Controls "Click edge | Canvas | Selects that edge; inspector highlights the side | Hint: "Click any
// edge, then pick its overhang"", "Overhang chip on edge | Canvas | Click to type a value | Seating overhang shows as
// filled chip"; board S04bCountertops chips "1 1/2", "12" seating"; AC-EZD-414-1; vault/build/assumptions.md
// EZD-414): a click near an edge picks it; every exposed edge carries its overhang chip, typed into with Edit model
// and the lock.
// EZD-2113 (S04b Controls "Delete / Backspace | Global | Deletes selected piece, seam or cutout"; AC-EZD-2113-1 to
// -3; vault/build/assumptions/EZD-2113.md): with Edit model and the lock, Delete or Backspace removes the picked
// cutout, else the seam whose edge is picked, else the selected piece, each one undo step. A click on a cutout picks
// it with no tool on as well.
// EZD-2169 (audit 2026-12-17 N4; AC-EZD-2169-1, -2; vault/build/assumptions/EZD-2169.md): with Edit model and the
// lock, the screen hands the tablet edit bar (screen-edit.ts) its Undo, Redo and Delete: Delete is the key's own
// delete, Undo and Redo the keys' own.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import {
  cabinetFootprints,
  COUNTERTOP_CUTOUT_DEFAULT_SIZE,
  countertopSeamLines,
  cutoutCorners,
  parseLength,
  wallFaceLines,
  countertopEdgeSegment,
  type CountertopCutout,
  type CountertopCutoutKind,
  type ModelObject,
  type Point,
  type SeamChord,
} from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import type { ModelStore } from '../../editor/model/model-store';
import type { Change } from '../../editor/model/patches';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import type { FloorChoice } from '../../editor/floors/floors';
import type { CountertopSelectionStore } from '../../editor/countertops/selection-store';
import {
  canTraceCabinets,
  countertopPieceAt,
  countertopTraceChanges,
  countertopTraceDefaults,
  type CountertopPiece,
} from '../../editor/countertops/trace-tool';
import {
  countertopOutlineChanges,
  countertopVertexChanges,
  INITIAL_OUTLINE_STATE,
  outlineInput,
  outlineSnapTargets,
  type OutlineInput,
  type OutlineToolState,
} from '../../editor/countertops/outline-tool';
import { countertopSeamChanges, seamPreviewAt } from '../../editor/countertops/seam-tool';
import {
  countertopCutoutAt,
  countertopCutoutChanges,
  countertopCutoutSizeChanges,
} from '../../editor/countertops/cutout-tool';
import {
  countertopEdgeAt,
  countertopSupportSettings,
  countertopTypedChanges,
} from '../../editor/countertops/overhang-tool';
import {
  countertopCanDelete,
  countertopCutoutDeleteChanges,
  countertopPieceDeleteChanges,
  countertopSeamDeleteChanges,
  countertopSeamOfEdge,
} from '../../editor/countertops/delete-tool';
import { formatInches } from '../../lib/catalog/catalog';
import { idKey, sameId } from '../../editor/shared/ids';
import { inchText } from '../../editor/shared/inch-text';
import { useStoreValue } from '../../editor/shared/use-store-value';
import { countertopIncrement, useCountertopFloor } from './use-countertop-floor';
import {
  edgeOfferPillChoice,
  edgeOfferPillState,
  type EdgeOffer,
  type EdgeOffersLoad,
  type EdgeProfile,
} from '../../editor/countertops/edge-profile';
import { EdgeProfilePill, useEdgeOffers, useEdgeProfileLibrary, useProjectId } from './EdgeProfileCard';
import { useSupportDetailLink } from '../../editor/details/use-support-detail';
import { isInsideInlineDialog } from '../../a11y/InlineDialog';
import styles from './CountertopsView.module.css';
import { screenEdit } from '../../editor/selection/screen-edit';
import { LengthInput } from '../../components/panel/LengthInput';

export type CountertopsViewProps = {
  store: ModelStore;
  floors?: FloorChoice;
  // Edit model and holding the lock; without it the screen only reads.
  canEdit?: boolean;
  newId?: () => string;
  // The effective Defaults (overhang_standard, overhang_against_wall, countertop_increment); null while not read.
  defaults?: Readonly<Record<string, unknown>> | null;
  // EZD-416: the selection shared with the left panel and the inspector; without it the screen keeps its own.
  selection?: CountertopSelectionStore;
  // EZD-417 (S04b "Edge profile status pill"): the project (else the editor route's id) and its offers' load; tests
  // may pass the offers already read.
  projectId?: string | null;
  loadOffers?: EdgeOffersLoad;
  offers?: readonly EdgeOffer[];
  // EZD-1209: the profile library for the pill's chosen profile name; tests may pass it already read.
  profiles?: readonly EdgeProfile[];
};

// The pick, snap and close radius on screen.
const PICK_PX = 10;
// Room around the drawing, in inches.
const MARGIN = 24;

const svgPt = (p: Point) => `${p.x},${-p.y}`;
const svgPoints = (ps: readonly Point[]) => ps.map(svgPt).join(' ');

type Drag = { id: string; index: number; from: Point; at: Point };
// The Seam or Cutout tool, when one is on (Draw outline keeps its own state).
type PlaceTool = 'seam' | 'cutout' | null;
type CutoutPick = { pieceId: string; cutoutId: string };
// EZD-414: the overhang chip being typed into.
type ChipTyping = { pieceId: string; edge: number; text: string };
type Picked = { pieceId: string | null; edge: number | null };
const NOTHING: Picked = { pieceId: null, edge: null };

// A size as typed back into the W × D fields: decimal inches without trailing zeros.
const sizeText = (n: number) => String(Math.round(n * 10000) / 10000);

export function CountertopsView({
  store,
  floors,
  canEdit = false,
  newId,
  defaults = null,
  selection,
  projectId: givenProjectId,
  loadOffers,
  offers: givenOffers,
  profiles: givenProfiles,
}: CountertopsViewProps): ReactElement {
  const t = useT();
  // EZD-417: the project's edge offers, shared with the inspector (a save there updates the pill).
  const projectId = useProjectId(givenProjectId);
  const sharedOffers = useEdgeOffers(givenOffers === undefined ? projectId : null, loadOffers);
  const offers = givenOffers ?? sharedOffers;
  // EZD-1209 (S18b Events: the pill "updates to the chosen profile"): the library is read only once a top on the
  // project has a client choice.
  const library = useEdgeProfileLibrary(givenProfiles === undefined && (offers ?? []).some((o) => o.chosenKey));
  const profiles = givenProfiles ?? library;
  // The floor the screen shows: the open floor, or (with no floor list) the floor of the first run or top.
  const { parsed, level, pieces } = useCountertopFloor(store, floors);
  const cabinets = useMemo(
    () => (level === null ? [] : cabinetFootprints(parsed, level)),
    [parsed, level],
  );
  const walls = useMemo(() => wallBodies(parsed, level), [parsed, level]);
  const traceable = useMemo(() => canTraceCabinets(parsed, level), [parsed, level]);
  const targets = useMemo(() => outlineSnapTargets(parsed, level), [parsed, level]);
  const increment = useMemo(() => countertopIncrement(defaults), [defaults]);

  // EZD-416: the selection is the editor's when it passes one (the left panel shares it), else the screen's own.
  const [own, setOwn] = useState<Picked>(NOTHING);
  const shared = useStoreValue(selection, (s) => s.getState().selection, NOTHING);
  const picked = selection ? shared : own;
  const selected = picked.pieceId;
  const pillKey = edgeOfferPillChoice(
    offers,
    pieces.map((p) => p.id),
    selected,
  );
  const pillName = pillKey === null ? null : (profiles?.find((p) => p.key === pillKey)?.name ?? null);
  // EZD-414: a piece and, when one was clicked, its edge.
  const select = useCallback(
    (id: string | null, edge: number | null = null) =>
      selection
        ? selection.getState().select(id, edge)
        : setOwn(id === null ? NOTHING : { pieceId: id, edge }),
    [selection],
  );
  const setSelected = useCallback((id: string | null) => select(id), [select]);
  const [typing, setTyping] = useState<ChipTyping | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [outline, setOutline] = useState<OutlineToolState>(INITIAL_OUTLINE_STATE);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [lengthText, setLengthText] = useState('');
  const [scale, setScale] = useState(1);
  const [placeTool, setPlaceTool] = useState<PlaceTool>(null);
  const [seamPreview, setSeamPreview] = useState<SeamChord | null>(null);
  const [cutKind, setCutKind] = useState<CountertopCutoutKind>('sink');
  const [cutW, setCutW] = useState(sizeText(COUNTERTOP_CUTOUT_DEFAULT_SIZE.sink.width));
  const [cutD, setCutD] = useState(sizeText(COUNTERTOP_CUTOUT_DEFAULT_SIZE.sink.depth));
  const [cutPick, setCutPick] = useState<CutoutPick | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const editing = canEdit && level !== null;
  const draw = drawing && editing;
  const seamOn = placeTool === 'seam' && editing && !draw;
  const cutoutOn = placeTool === 'cutout' && editing && !draw;

  const box = useMemo(() => viewBox(walls, cabinets, pieces), [walls, cabinets, pieces]);

  // EZD-2113: a picked cutout counts as picked only while its top is the selection (the left panel may pick another).
  const livePick =
    cutPick !== null && selected !== null && sameId(selected, cutPick.pieceId) ? cutPick : null;
  // The seam whose edge is picked, if the picked edge is one.
  const pickedSeam = countertopSeamOfEdge(parsed, picked.pieceId, picked.edge);

  // Inches per screen pixel, read when the drawing is laid out or resized.
  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;
    const read = () => {
      const w = svg.getBoundingClientRect().width;
      const h = svg.getBoundingClientRect().height;
      if (w > 0 && h > 0) setScale(Math.max(box.w / w, box.h / h));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(svg);
    return () => ro.disconnect();
  }, [box]);

  const ctx = useMemo(
    () => ({ targets, increment, radius: PICK_PX * scale }),
    [targets, increment, scale],
  );

  // EZD-814 (Settled "Which detail the support brackets go to"): a change that gives a top support brackets makes or
  // updates its support detail in the same edit.
  const linkSupport = useSupportDetailLink(projectId, canEdit);
  const apply = useCallback(
    (changes: Change[]) =>
      changes.length === 0 ? [] : store.applyEdit(linkSupport(store.getState().objects, changes)),
    [store, linkSupport],
  );
  const makeId = useCallback(() => (newId ?? (() => crypto.randomUUID()))(), [newId]);

  const toModel = (e: { clientX: number; clientY: number }): Point | null => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (svg === null || svg === undefined || m === null || m === undefined) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: -p.y };
  };

  const step = (i: OutlineInput) => {
    const r = outlineInput(outline, i, ctx);
    setOutline(r.state);
    if (r.closed !== null) {
      const made = countertopOutlineChanges(parsed, level, r.closed, makeId);
      if (apply(made.changes).length > 0 && made.id !== null) setSelected(made.id);
      setDrawing(false);
    }
  };

  const stopDrawing = () => {
    setDrawing(false);
    setOutline(INITIAL_OUTLINE_STATE);
    setLengthText('');
  };

  const trace = () => {
    if (!editing) return;
    const r = countertopTraceChanges(parsed, level, countertopTraceDefaults(defaults), makeId);
    if (apply(r.changes).length > 0) setSelected(r.ids[0] ?? null);
  };

  // EZD-2113: Delete / Backspace remove the picked cutout, else the picked seam, else the selected piece, in one
  // edit (one undo step). False when nothing is picked or there is nothing to change (the key then goes on).
  const deleteSelected = useCallback((): boolean => {
    if (!editing || drawing || typing !== null || drag !== null) return false;
    if (livePick !== null) {
      const done = apply(countertopCutoutDeleteChanges(parsed, livePick.pieceId, livePick.cutoutId)).length > 0;
      if (done) setCutPick(null);
      return done;
    }
    if (pickedSeam !== null) {
      const r = countertopSeamDeleteChanges(parsed, level, pickedSeam, countertopSupportSettings(defaults));
      if (apply(r.changes).length === 0) return false;
      select(r.id);
      return true;
    }
    if (selected === null) return false;
    const changes = countertopPieceDeleteChanges(parsed, level, selected, countertopSupportSettings(defaults));
    if (apply(changes).length === 0) return false;
    select(null);
    return true;
  }, [editing, drawing, typing, drag, livePick, pickedSeam, selected, parsed, level, defaults, apply, select]);

  // EZD-2169: the tablet edit bar's Undo, Redo and Delete while this screen is open with Edit model and the lock.
  const canUndo = useStoreValue(store, (s) => s.getState().past.length > 0, false);
  const canRedo = useStoreValue(store, (s) => s.getState().future.length > 0, false);
  const canDelete = countertopCanDelete({
    editing,
    busy: drawing || typing !== null || drag !== null,
    cutout: livePick !== null,
    seam: pickedSeam !== null,
    piece: selected !== null,
  });
  const deleteRef = useRef(deleteSelected);
  useEffect(() => {
    deleteRef.current = deleteSelected;
  }, [deleteSelected]);
  const barDelete = useCallback(() => {
    deleteRef.current();
  }, []);
  const barUndo = useCallback(() => {
    store.undo();
  }, [store]);
  const barRedo = useCallback(() => {
    store.redo();
  }, [store]);
  useEffect(() => {
    screenEdit.set(
      canEdit
        ? { canUndo, canRedo, canDelete, undo: barUndo, redo: barRedo, delete: barDelete }
        : null,
    );
  }, [canEdit, canUndo, canRedo, canDelete, barUndo, barRedo, barDelete]);
  useEffect(() => () => screenEdit.set(null), []);

  // Esc ends the outline being drawn, then a drag, then clears the selection; with nothing left it reaches the rail
  // and ends the tool. With Edit model: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z undo and redo (the plan's keys are off here).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // EZD-2004 (audit A28): Escape inside an open picker or schedule closes that layer only.
      if (e.key === 'Escape' && isInsideInlineDialog(e.target)) return;
      if (e.key === 'Escape') {
        if (typing !== null) {
          setTyping(null);
        } else if (drawing) {
          setDrawing(false);
          setOutline(INITIAL_OUTLINE_STATE);
          setLengthText('');
        } else if (placeTool !== null) {
          setPlaceTool(null);
          setSeamPreview(null);
          setCutPick(null);
        } else if (drag !== null) setDrag(null);
        else if (selected !== null) {
          setSelected(null);
          setCutPick(null);
        } else return;
        e.preventDefault();
        return;
      }
      if (!canEdit || isTypingTarget(e.target)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (deleteSelected()) e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [typing, drawing, placeTool, drag, selected, setSelected, canEdit, store, deleteSelected]);

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const at = toModel(e);
    if (at === null) return;
    if (draw) {
      step({ type: 'click', at });
      return;
    }
    if (seamOn) {
      const r = countertopSeamChanges(parsed, level, at, increment, makeId, countertopSupportSettings(defaults));
      if (apply(r.changes).length > 0 && r.ids !== null) setSelected(r.ids[0]);
      setSeamPreview(null);
      return;
    }
    if (cutoutOn) {
      const hit = countertopCutoutAt(pieces, at);
      if (hit !== null) {
        pickCutout(hit.pieceId, hit.cutout);
        return;
      }
      const w = parseLength(cutW, 'positive');
      const d = parseLength(cutD, 'positive');
      const size = COUNTERTOP_CUTOUT_DEFAULT_SIZE[cutKind];
      const r = countertopCutoutChanges(
        parsed,
        level,
        at,
        { kind: cutKind, width: w.ok ? w.inches : size.width, depth: d.ok ? d.inches : size.depth },
        makeId,
        increment,
      );
      if (apply(r.changes).length > 0 && r.pieceId !== null && r.cutout !== null)
        pickCutout(r.pieceId, r.cutout);
      return;
    }
    // EZD-414: a click near an edge picks that edge (and its top); elsewhere on a top, the top.
    // EZD-2113: a click on a seam picks the seam's edge; on a cutout, the cutout and its top.
    const edgeHit = countertopEdgeAt(pieces, at, PICK_PX * scale);
    const cutHit = edgeHit === null ? countertopCutoutAt(pieces, at) : null;
    if (edgeHit !== null) select(edgeHit.pieceId, edgeHit.edge);
    else if (cutHit !== null) pickCutout(cutHit.pieceId, cutHit.cutout);
    else setSelected(countertopPieceAt(pieces, at));
    if (cutHit === null) setCutPick(null);
    setTyping(null);
  };

  // EZD-414: a chip picks its edge; with Edit model and the lock it opens for typing.
  const chipDown = (e: ReactPointerEvent, pieceId: string, edge: number, overhang: number) => {
    // While Draw outline, Seam or Cutout is on, the click is theirs.
    if (draw || seamOn || cutoutOn) return;
    e.stopPropagation();
    // Keeps the browser's mousedown from taking focus back off the chip's field as it opens.
    e.preventDefault();
    if (e.button !== 0) return;
    select(pieceId, edge);
    setTyping(editing && !draw ? { pieceId, edge, text: formatInches(overhang) } : null);
  };
  const typedChip = () => {
    if (typing === null) return;
    const r = parseLength(typing.text, 'other');
    if (r.ok && r.inches >= 0)
      apply(
        countertopTypedChanges(pieces, typing.pieceId, typing.edge, r.inches, countertopSupportSettings(defaults)),
      );
    setTyping(null);
  };

  // A cutout picked (placed or clicked): it and its top are selected and the W × D fields show its size.
  const pickCutout = (pieceId: string, c: CountertopCutout) => {
    setSelected(pieceId);
    setCutPick({ pieceId, cutoutId: c.id });
    setCutKind(c.kind);
    setCutW(sizeText(c.width));
    setCutD(sizeText(c.depth));
  };

  // Enter in the W × D fields: the picked cutout takes the typed size; with none picked, the next one placed does.
  const typedSize = () => {
    const w = parseLength(cutW, 'positive');
    const d = parseLength(cutD, 'positive');
    if (!w.ok || !d.ok || cutPick === null) return;
    apply(countertopCutoutSizeChanges(parsed, cutPick.pieceId, cutPick.cutoutId, w.inches, d.inches));
  };

  const chooseKind = (k: CountertopCutoutKind) => {
    setCutKind(k);
    setCutPick(null);
    setCutW(sizeText(COUNTERTOP_CUTOUT_DEFAULT_SIZE[k].width));
    setCutD(sizeText(COUNTERTOP_CUTOUT_DEFAULT_SIZE[k].depth));
  };

  const togglePlace = (which: 'seam' | 'cutout') => {
    if (drawing) stopDrawing();
    setSeamPreview(null);
    setCutPick(null);
    setPlaceTool(placeTool === which ? null : which);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const at = toModel(e);
    if (at === null) return;
    if (drag !== null) setDrag({ ...drag, at: snapDrag(at, targets, ctx.radius, increment) });
    else if (draw) step({ type: 'move', at });
    else if (seamOn) setSeamPreview(seamPreviewAt(parsed, level, at, increment)?.chord ?? null);
  };

  const onPointerUp = () => {
    if (drag === null) return;
    // A press and release in place changes nothing (no undo step, no save).
    if (drag.at.x !== drag.from.x || drag.at.y !== drag.from.y)
      apply(countertopVertexChanges(parsed, drag.id, drag.index, drag.at, countertopSupportSettings(defaults)));
    setDrag(null);
  };

  const typed = () => {
    const r = parseLength(lengthText, 'positive');
    if (!r.ok) return;
    step({ type: 'typed', length: r.inches });
    setLengthText('');
  };

  const hint = draw
    ? t('office.countertops.hint_draw')
    : seamOn
      ? t('office.countertops.hint_seam')
      : cutoutOn
        ? t('office.countertops.hint_cutout')
        : !traceable
          ? t('office.countertops.hint_no_cabinets')
          : pieces.length > 0
            ? t('office.countertops.hint_edge')
            : null;
  const seams = countertopSeamLines(pieces.map((p) => p.data));

  const shownOutline = (p: CountertopPiece): Point[] =>
    drag !== null && drag.id === p.id
      ? p.data.geometry.outline.map((q, i) => (i === drag.index ? drag.at : q))
      : p.data.geometry.outline;

  const draftPts = outline.draft.points;
  const rubber = draw && outline.cursor !== null ? [...draftPts, outline.cursor] : draftPts;

  return (
    <section
      className={styles.screen}
      data-testid="countertops"
      aria-label={t('office.countertops.region')}
    >
      <div className={styles.bar}>
        <div className={styles.tools} role="toolbar" aria-label={t('office.countertops.tools')}>
          <button
            type="button"
            className={styles.tool}
            data-testid="countertop-trace"
            disabled={!editing || !traceable}
            onClick={trace}
          >
            <Icon name="auto_awesome" size={18} />
            {t('office.countertops.trace')}
          </button>
          <button
            type="button"
            className={styles.tool}
            data-testid="countertop-draw"
            aria-pressed={draw}
            disabled={!editing}
            onClick={() => {
              if (draw) stopDrawing();
              else {
                setPlaceTool(null);
                setSeamPreview(null);
                setCutPick(null);
                setDrawing(true);
              }
            }}
          >
            <Icon name="draw" size={18} />
            {t('office.countertops.draw')}
          </button>
          <button
            type="button"
            className={styles.tool}
            data-testid="countertop-seam-tool"
            aria-pressed={seamOn}
            disabled={!editing || pieces.length === 0}
            onClick={() => togglePlace('seam')}
          >
            <Icon name="view_column_2" size={18} />
            {t('office.countertops.seam')}
          </button>
          <button
            type="button"
            className={styles.tool}
            data-testid="countertop-cutout-tool"
            aria-pressed={cutoutOn}
            disabled={!editing || pieces.length === 0}
            onClick={() => togglePlace('cutout')}
          >
            <Icon name="crop_square" size={18} />
            {t('office.countertops.cutout')}
          </button>
        </div>
        {hint !== null ? (
          <p className={styles.hint} data-testid="countertop-hint">
            {hint}
          </p>
        ) : null}
        {cutoutOn ? (
          <form
            className={styles.cutoutForm}
            data-testid="countertop-cutout-form"
            onSubmit={(e) => {
              e.preventDefault();
              typedSize();
            }}
          >
            <div className={styles.kinds} role="group" aria-label={t('office.countertops.cutout_kind')}>
              {(['sink', 'cooktop'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={styles.kind}
                  data-testid={`countertop-cutout-${k}`}
                  aria-pressed={cutKind === k}
                  onClick={() => chooseKind(k)}
                >
                  {t(k === 'sink' ? 'office.countertops.cutout_sink' : 'office.countertops.cutout_cooktop')}
                </button>
              ))}
            </div>
            <label>
              {t('office.countertops.cutout_width')}
              <LengthInput
                data-testid="countertop-cutout-width"
                value={cutW}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => setCutW(e.target.value)}
              />
            </label>
            <label>
              {t('office.countertops.cutout_depth')}
              <LengthInput
                data-testid="countertop-cutout-depth"
                value={cutD}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => setCutD(e.target.value)}
              />
            </label>
            <button type="submit" hidden />
          </form>
        ) : null}
        {draw && draftPts.length > 0 ? (
          <form
            className={styles.length}
            onSubmit={(e) => {
              e.preventDefault();
              typed();
            }}
          >
            <label>
              {t('office.countertops.length')}
              <LengthInput
                data-testid="countertop-length"
                value={lengthText}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => setLengthText(e.target.value)}
              />
            </label>
          </form>
        ) : null}
        {/* EZD-417 (S04b "Edge profile status pill ... Shows Open, Chosen states"; board "Edge profile: client
            choosing"): the selected top's state, else the tops' on this floor. */}
        {pieces.length > 0 ? (
          <span className={styles.pillSlot}>
            <EdgeProfilePill
              state={edgeOfferPillState(
                offers,
                pieces.map((p) => p.id),
                selected,
              )}
              name={pillName}
            />
          </span>
        ) : null}
      </div>
      <svg
        ref={svgRef}
        className={styles.plan}
        data-testid="countertop-plan"
        data-drawing={draw ? 'true' : 'false'}
        data-place={seamOn ? 'seam' : cutoutOn ? 'cutout' : 'none'}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        {walls.map((w, i) => (
          <polygon key={`w${i}`} className={styles.wall} points={svgPoints(w)} />
        ))}
        {cabinets.map((c) => (
          <polygon
            key={c.id}
            className={styles.cabinet}
            data-testid="countertop-cabinet"
            points={svgPoints(c.outline)}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {pieces.map((p) => {
          const pts = shownOutline(p);
          const c = centre(pts);
          const on = selected !== null && sameId(p.id, selected);
          return (
            <g
              key={p.id}
              data-testid="countertop-piece"
              data-id={p.id}
              data-label={p.data.attributes.label}
              data-selected={on ? 'true' : 'false'}
            >
              <polygon
                className={on ? styles.pieceOn : styles.piece}
                points={svgPoints(pts)}
                vectorEffect="non-scaling-stroke"
              />
              <text
                className={styles.label}
                x={c.x}
                y={-c.y}
                fontSize={10 * scale}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {p.data.attributes.name.length > 0
                  ? `${p.data.attributes.label} · ${p.data.attributes.name}`
                  : p.data.attributes.label}
              </text>
              {on && editing && !draw
                ? pts.map((q, i) => (
                    <circle
                      key={i}
                      className={styles.vertex}
                      data-testid="countertop-vertex"
                      cx={q.x}
                      cy={-q.y}
                      r={5 * scale}
                      vectorEffect="non-scaling-stroke"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (e.button !== 0) return;
                        (e.currentTarget.ownerSVGElement ?? e.currentTarget).setPointerCapture?.(
                          e.pointerId,
                        );
                        setDrag({ id: p.id, index: i, from: q, at: q });
                      }}
                    />
                  ))
                : null}
            </g>
          );
        })}
        {pieces.flatMap((p) =>
          (p.data.attributes.cutouts ?? []).map((c) => {
            const on =
              livePick !== null && sameId(livePick.cutoutId, c.id) && sameId(livePick.pieceId, p.id);
            return (
              <g
                key={c.id}
                data-testid="countertop-cutout"
                data-id={c.id}
                data-kind={c.kind}
                data-width={c.width}
                data-depth={c.depth}
                data-selected={on ? 'true' : 'false'}
              >
                <polygon
                  className={on ? styles.cutoutOn : styles.cutout}
                  points={svgPoints(cutoutCorners(c))}
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  className={styles.cutoutLabel}
                  x={c.center.x}
                  y={-c.center.y}
                  fontSize={8 * scale}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {t(
                    c.kind === 'sink'
                      ? 'office.countertops.cutout_label_sink'
                      : 'office.countertops.cutout_label_cooktop',
                  )}
                </text>
              </g>
            );
          }),
        )}
        {pieces.flatMap((p) => {
          const pts = shownOutline(p);
          const isOn = selected !== null && sameId(p.id, selected);
          const ccw = signedArea(pts) > 0;
          return p.data.attributes.edges.flatMap((edge, i) => {
            const out: ReactElement[] = [];
            const [a, b] = countertopEdgeSegment(pts, i);
            if (isOn && picked.edge === i)
              out.push(
                <line
                  key={`on${p.id}${i}`}
                  className={styles.edgeOn}
                  data-testid="countertop-edge-selected"
                  data-id={p.id}
                  data-edge={i}
                  x1={a.x}
                  y1={-a.y}
                  x2={b.x}
                  y2={-b.y}
                  vectorEffect="non-scaling-stroke"
                />,
              );
            if (edge.kind === 'wall') return out;
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            if (!(len > 0)) return out;
            const nx = ((b.y - a.y) / len) * (ccw ? 1 : -1);
            const ny = (-(b.x - a.x) / len) * (ccw ? 1 : -1);
            const seating = edge.kind === 'seating';
            // Seating chips sit inside the top over the overhang (board "12" seating"); others just outside.
            const off = (seating ? -14 : 12) * scale;
            const cx = (a.x + b.x) / 2 + nx * off;
            const cy = (a.y + b.y) / 2 + ny * off;
            const text = seating
              ? t('office.countertops.chip_seating', { value: inchText(edge.overhang) })
              : formatInches(edge.overhang);
            const w = (text.length * 6.5 + 16) * scale;
            const h = 18 * scale;
            const isTyping =
              typing !== null && typing.pieceId === p.id && typing.edge === i;
            out.push(
              <g
                key={`chip${p.id}${i}`}
                data-testid="countertop-overhang-chip"
                data-id={p.id}
                data-label={p.data.attributes.label}
                data-edge={i}
                data-kind={edge.kind}
                className={styles.chipHit}
                onPointerDown={(e) => chipDown(e, p.id, i, edge.overhang)}
              >
                {isTyping ? (
                  <foreignObject x={cx - 36 * scale} y={-cy - h / 2} width={72 * scale} height={h}>
                    <form
                      className={styles.chipForm}
                      onSubmit={(e) => {
                        e.preventDefault();
                        typedChip();
                      }}
                    >
                      <input
                        className={styles.chipInput}
                        data-testid="countertop-overhang-input"
                        aria-label={t('office.countertops.overhang_input')}
                        style={{ fontSize: `${11 * scale}px` }}
                        value={typing.text}
                        inputMode="decimal"
                        autoComplete="off"
                        autoFocus
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => setTyping({ ...typing, text: e.target.value })}
                        onBlur={() => setTyping(null)}
                      />
                    </form>
                  </foreignObject>
                ) : (
                  <>
                    <rect
                      className={seating ? styles.chipSeating : styles.chip}
                      x={cx - w / 2}
                      y={-cy - h / 2}
                      width={w}
                      height={h}
                      rx={h / 2}
                      vectorEffect="non-scaling-stroke"
                    />
                    <text
                      className={seating ? styles.chipSeatingText : styles.chipText}
                      x={cx}
                      y={-cy}
                      fontSize={10 * scale}
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      {text}
                    </text>
                  </>
                )}
              </g>,
            );
            return out;
          });
        })}
        {seams.map((s) => (
          <g
            key={`${s.seamId}${s.a.x},${s.a.y}`}
            data-testid="countertop-seam"
            data-id={s.seamId}
            data-selected={pickedSeam !== null && sameId(pickedSeam, s.seamId) ? 'true' : 'false'}
          >
            <line
              className={styles.seam}
              x1={s.a.x}
              y1={-s.a.y}
              x2={s.b.x}
              y2={-s.b.y}
              vectorEffect="non-scaling-stroke"
            />
            <text
              className={styles.seamLabel}
              x={(s.a.x + s.b.x) / 2}
              y={-(s.a.y + s.b.y) / 2}
              dy={-6 * scale}
              fontSize={8 * scale}
              textAnchor="middle"
            >
              {t('office.countertops.seam_label')}
            </text>
          </g>
        ))}
        {seamOn && seamPreview !== null ? (
          <line
            className={styles.seamPreview}
            data-testid="countertop-seam-preview"
            x1={seamPreview.a.x}
            y1={-seamPreview.a.y}
            x2={seamPreview.b.x}
            y2={-seamPreview.b.y}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {draw && rubber.length > 0 ? (
          <g data-testid="countertop-draft">
            <polyline
              className={styles.draft}
              points={svgPoints(rubber)}
              vectorEffect="non-scaling-stroke"
            />
            {draftPts.map((q, i) => (
              <circle key={i} className={styles.draftPoint} cx={q.x} cy={-q.y} r={3 * scale} />
            ))}
          </g>
        ) : null}
      </svg>
    </section>
  );
}

// A dragged corner snaps to another corner within the radius, else to the increment grid.
function snapDrag(at: Point, targets: readonly Point[], radius: number, increment: number): Point {
  let best: Point | null = null;
  let d = radius;
  for (const q of targets) {
    const e = Math.hypot(q.x - at.x, q.y - at.y);
    if (e <= d) {
      best = q;
      d = e;
    }
  }
  if (best !== null) return { x: best.x, y: best.y };
  return {
    x: Math.round(at.x / increment) * increment,
    y: Math.round(at.y / increment) * increment,
  };
}

function signedArea(pts: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function centre(pts: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return pts.length === 0 ? { x: 0, y: 0 } : { x: x / pts.length, y: y / pts.length };
}

function wallBodies(objects: readonly ModelObject[], level: string | null): Point[][] {
  if (level === null) return [];
  const key = idKey(level);
  return objects.flatMap((o) => {
    if (o.type !== 'wall' || idKey(o.data.level) !== key) return [];
    const { left, right } = wallFaceLines(o.data);
    return [[left.start, left.end, right.end, right.start]];
  });
}

// The SVG view box (SVG y = −model y) around every wall, cabinet and top, with a margin; a 20' square with none.
function viewBox(
  walls: readonly Point[][],
  cabinets: readonly { outline: Point[] }[],
  pieces: readonly CountertopPiece[],
): { x: number; y: number; w: number; h: number } {
  const pts = [
    ...walls.flat(),
    ...cabinets.flatMap((c) => c.outline),
    ...pieces.flatMap((p) => p.data.geometry.outline),
  ];
  if (pts.length === 0)
    return { x: -MARGIN, y: -240 - MARGIN, w: 240 + 2 * MARGIN, h: 240 + 2 * MARGIN };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => -p.y);
  const minX = Math.min(...xs) - MARGIN;
  const minY = Math.min(...ys) - MARGIN;
  return {
    x: minX,
    y: minY,
    w: Math.max(...xs) + MARGIN - minX,
    h: Math.max(...ys) + MARGIN - minY,
  };
}
