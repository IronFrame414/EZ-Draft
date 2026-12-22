'use client';
// EZD-702a (S13 Layout "Canvas: sheet label and position; prev/next + zoom; sheet preview; thumbnail strip at
// bottom"; S13 Controls "Previous / Next sheet", "Sheet canvas", "Thumbnail"; board S13Sheets; AC-EZD-702a-1): the open
// sheet at its set's paper size with the draft watermark, and a strip with one thumbnail per sheet that opens it
// (active outlined, open items in amber). The sheet's drawing and the thumbnail images come with the sheet renderer
// (EZD-702b); until then the page shows its frame and title block number only.
// EZD-702b (AC-EZD-702b-1): a plan sheet's drawing is the sheet renderer's SVG markup (paper inches, the same
// viewBox), drawn inside the page once the worker answers. The markup is built by sheetSvg, which escapes every text.
// EZD-710 (AC-EZD-710-1): every sheet draws the project's title block in its title block column (SheetTitleBlock);
// until the title block has loaded the column shows the sheet number and title as before.
// EZD-706 (AC-EZD-706-1; S13 Decision 8): the sheet's symbol key at the top of the notes column (sheetNotesColumn),
// when the set's placement gives this sheet one and it uses any symbol.
// EZD-728 (AC-EZD-728-1): the cover (A0.0) draws its project block, scope of work, sheet index from the set and notes
// (CoverSheet); the notes start under the key when the cover carries it. EZD-619: and the work-area plan (Q-0787).
// EZD-703: the drawing is the open sheet's viewports (sheets-screen-store); the title block prints their scale.
// EZD-704 (S13 Rail controls; AC-EZD-704-1): the sheet's notes over the drawing and its KEYNOTES box at the foot of the
// notes column (SheetAnnotations). The rail's tool decides what a press on the sheet does: Select picks a note (Delete
// or Backspace removes it, with Edit model and the lock), Pan drags the sheet, Revision cloud drags a cloud's box, and
// Text, Keynote and Callout open a small form at the press that places the note (PlaceForm).
// EZD-722 (S13 States "Empty: default set listed with blank viewports and a note to draw or import first"): with no
// wall or room in the model the set and its sheets show as ever, with a note over the sheet.
// EZD-718 (09h Revision rules; Q-0200; board S13Sheets "Clouds {n}"): the draft revision's clouds over the drawing
// (RevisionCloudsLayer), and the bar's Clouds tool: this sheet's clouds, each with Remove cloud (Edit model and the
// lock; an automatic cloud is hidden for the draft revision, a manual one removed).
// EZD-3095 (AC-EZD-3095-2): each 3D line drawing on the sheet draws its fitted segments as SVG lines in the dark pen
// (sheet-viewport-3d.ts), inside its viewport's column; one whose saved view was deleted draws empty.
import { appNavigate } from '../../lib/nav/app-navigate';
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type Ref,
} from 'react';
import type { Point, SheetAnnotation } from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { SheetTitleBlock } from '../../components/sheets/SheetTitleBlock';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import { useT } from '../../lib/messages';
import {
  draftRevision,
  draftWatermark,
  neighbourSheet,
  paperInches,
  sheetFrame,
  sheetNotesColumn,
  sheetPosition,
  type Sheet,
  type SheetSetSummary,
} from '../../lib/sheets/sheet-set';
import type { SheetSize } from '@ezdraft/geometry';
import { COVER_SHEET, sheetKeyHeight, type SheetKey } from './sheet-key';
import { CoverSheet } from './CoverSheet';
import { coverLayout } from './cover-sheet';
import type { WorkAreaPlan } from './work-area-plan';
import type { SetNotes } from '../../lib/sheets/sheet-set';
import { sheetMarks } from './sheet-labels';
import { sheetScaleLabel } from '../../lib/sheets/viewport';
import { SymbolKey } from './SymbolKey';
import { KeynotesBlock, RevisionCloudsLayer, SheetAnnotationsLayer } from './SheetAnnotations';
import type { SheetCloud } from '../../lib/sheets/revision-clouds';
import { PlaceForm, type PlaceRequest } from './PlaceForm';
import { cloudFromDrag, paperPoint } from './sheet-annotations';
import type { SheetsScreen } from './sheets-screen-store';
import { useSheetsScreen } from './use-sheets-screen';
import { detailAt } from './sheet-detail-open';
import { calloutHref, detailHref } from '../../editor/details/detail-rail';
import { elevationAt, elevationSectionRequest, type SheetElevation } from './sheet-elevation-section';
import { VIEW3D_INK, VIEW3D_PEN_IN, type View3dItem } from './sheet-viewport-3d';

// EZD-2035: a press that moves less than this (screen px) before its lift is a click, as the plan tool (EZD-811).
const SECTION_DRAG_PX = 6;
import styles from './SheetsScreen.module.css';

export type SheetsCanvasProps = { screen: SheetsScreen; canEdit?: boolean };

// EZD-704: the placing form's width (SheetsScreen.module.css .placeForm) and its tallest height (the callout form on
// a touch screen), CSS pixels.
const PLACE_FORM_W = 262;
const PLACE_FORM_H = 260;

// CSS pixels per printed inch: a zoom of 100% shows the sheet at its printed size.
const PX_PER_IN = 96;

export function zoomPercent(zoom: number | null): string {
  return zoom === null ? '' : `${Math.round(zoom * 100)}%`;
}

function SheetPage({
  sheet,
  set,
  size,
  watermark,
  drawing,
  titleBlock,
  symbolKey,
  setNotes,
  workArea,
  scale,
  annotations,
  selected,
  draft,
  svgRef,
  pan,
  clouds,
  views3d,
}: {
  views3d: readonly View3dItem[];
  clouds: readonly SheetCloud[];
  annotations: readonly SheetAnnotation[];
  selected: string | null;
  draft: Point[] | null;
  svgRef: Ref<SVGSVGElement>;
  pan: { x: number; y: number };
  sheet: Sheet;
  set: SheetSetSummary;
  size: SheetSize;
  watermark: string | null;
  drawing: string | null;
  titleBlock: ProjectTitleBlock | null;
  symbolKey: SheetKey | null;
  setNotes: SetNotes | null;
  workArea: WorkAreaPlan | null;
  scale: string | null;
}): ReactElement {
  const { width: w, height: h } = paperInches(size);
  const notes = sheetNotesColumn(size);
  // Board S13Sheets: a border inset from the paper edge and the title block column on the right with the number.
  const { margin: m, titleBlock: tb } = sheetFrame(size);
  return (
    <svg
      ref={svgRef}
      style={pan.x !== 0 || pan.y !== 0 ? { transform: `translate(${pan.x}px, ${pan.y}px)` } : undefined}
      className={styles.page}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${sheet.number} ${sheet.title}`}
      data-testid="sheet-preview"
      data-sheet={sheet.number}
    >
      <rect x={0} y={0} width={w} height={h} className={styles.paper} />
      <rect x={m} y={m} width={w - 2 * m} height={h - 2 * m} className={styles.frame} />
      <line x1={w - m - tb} y1={m} x2={w - m - tb} y2={h - m} className={styles.frame} />
      {drawing !== null ? (
        <g data-testid="sheet-drawing" dangerouslySetInnerHTML={{ __html: drawing }} />
      ) : null}
      {views3d.map((v) => (
        <g
          key={`${v.index}-${v.savedView}`}
          data-testid="sheet-3d-drawing"
          data-viewport-index={v.index}
          data-saved-view={v.savedView}
          data-missing={v.missing ? '' : undefined}
          fill="none"
          stroke={VIEW3D_INK}
          strokeWidth={VIEW3D_PEN_IN}
          strokeLinecap="round"
        >
          {v.lines.map((l, i) => (
            <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
          ))}
        </g>
      ))}
      {sheet.number === COVER_SHEET ? (
        <CoverSheet
          layout={coverLayout({
            size,
            sheets: set.sheets,
            titleBlock,
            notes: setNotes,
            workArea,
            keyHeight: symbolKey === null ? null : sheetKeyHeight(symbolKey),
          })}
        />
      ) : null}
      {symbolKey !== null ? <SymbolKey sheetKey={symbolKey} x={notes.x} y={notes.y} width={notes.width} /> : null}
      <KeynotesBlock annotations={annotations} size={size} />
      <SheetAnnotationsLayer annotations={annotations} selected={selected} />
      <RevisionCloudsLayer clouds={clouds} />
      {draft !== null ? (
        <polygon
          points={draft.map((p) => `${p.x},${p.y}`).join(' ')}
          className={styles.noteDraft}
          data-testid="sheet-cloud-draft"
        />
      ) : null}
      {watermark !== null ? (
        <text x={m * 2} y={m * 2.6} className={styles.watermark} fontSize={h / 90} data-testid="sheet-watermark">
          {watermark}
        </text>
      ) : null}
      {titleBlock !== null ? (
        <SheetTitleBlock titleBlock={titleBlock} set={set} sheet={sheet} size={size} today={new Date()} scale={scale} />
      ) : (
        <>
          <text
            x={w - m - tb / 2}
            y={h - m * 4}
            textAnchor="middle"
            className={styles.pageNumber}
            fontSize={h / 18}
          >
            {sheet.number}
          </text>
          <text x={w - m - tb / 2} y={h - m * 8} textAnchor="middle" className={styles.pageTitle} fontSize={h / 70}>
            {sheet.title.toUpperCase()}
          </text>
        </>
      )}
    </svg>
  );
}

function CloudsTool({
  clouds,
  canEdit,
  onRemove,
}: {
  clouds: readonly SheetCloud[];
  canEdit: boolean;
  onRemove: (id: string) => void;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.cloudsTool}>
      <button
        type="button"
        className={styles.cloudsButton}
        aria-expanded={open}
        data-testid="sheet-clouds-tool"
        onClick={() => setOpen(!open)}
      >
        {t('office.sheets.clouds', { n: clouds.length })}
      </button>
      {open ? (
        <div className={styles.cloudsList} data-testid="sheet-clouds-list">
          {clouds.length === 0 ? (
            <p className={styles.cloudsEmpty}>{t('office.sheets.clouds_none')}</p>
          ) : (
            <ul>
              {clouds.map((c, i) => (
                <li
                  key={`${c.source}-${c.id}-${i}`}
                  className={styles.cloudsRow}
                  data-testid="sheet-clouds-row"
                >
                  <span className={styles.delta}>{c.rev === null ? '—' : `Δ${c.rev}`}</span>
                  {canEdit ? (
                    <button
                      type="button"
                      className={styles.cloudsRemove}
                      data-testid="sheet-cloud-remove"
                      onClick={() => onRemove(c.id)}
                    >
                      {t('office.sheets.remove_cloud')}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

type Drag =
  | { kind: 'pan'; pointer: number; x: number; y: number; from: { x: number; y: number } }
  | { kind: 'cloud'; pointer: number; from: Point; to: Point }
  // EZD-2035: a Callout press on an elevation view: a click opens the place form (`place`), a drag a section line.
  | {
      kind: 'section';
      pointer: number;
      from: Point;
      to: Point;
      client: { x: number; y: number };
      moved: boolean;
      elevation: SheetElevation;
      place: PlaceRequest;
    };

export function SheetsCanvas({ screen, canEdit = false }: SheetsCanvasProps): ReactElement {
  const t = useT();
  const state = useSheetsScreen(screen);
  const set = state.sets.find((s) => s.kind === state.kind) ?? null;
  const sheets = set?.sheets ?? [];
  const sheet = sheets.find((s) => s.number === state.open) ?? null;
  const pos = sheet === null ? null : sheetPosition(sheets, sheet.number);
  const prev = sheet === null ? null : neighbourSheet(sheets, sheet.number, -1);
  const next = sheet === null ? null : neighbourSheet(sheets, sheet.number, 1);
  const size = set?.size ?? null;

  // The preview fits its area; the zoom readout is the shown width over the printed width.
  const areaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = areaRef.current;
    if (el === null || size === null || typeof ResizeObserver === 'undefined') return;
    const paper = paperInches(size);
    const measure = () => {
      const { clientWidth: cw, clientHeight: ch } = el;
      if (cw <= 0 || ch <= 0) return;
      const shown = Math.min(cw, (ch * paper.width) / paper.height);
      screen.setZoom(shown / (paper.width * PX_PER_IN));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [screen, size]);

  const watermark = set === null ? null : draftWatermark(draftRevision(set));

  // EZD-704: what a press on the sheet does with the rail's tool.
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [place, setPlace] = useState<PlaceRequest | null>(null);
  const tool = state.tool;
  // A new tool, sheet or edit right drops a form or drag in progress (set while rendering, as React advises).
  const resetKey = `${tool}|${state.open ?? ''}|${canEdit}`;
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPlace(null);
    setDrag(null);
  }
  const selected = state.selected;
  useEffect(() => {
    if (selected === null || !canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
      const t = e.target as HTMLElement | null;
      if (t !== null && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))
        return;
      e.preventDefault();
      screen.removeAnnotation(selected);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, canEdit, screen]);
  const pointOf = (e: { clientX: number; clientY: number }): Point | null => {
    const el = svgRef.current;
    if (el === null || size === null) return null;
    const r = el.getBoundingClientRect();
    return paperPoint(e.clientX, e.clientY, r, size);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || sheet === null || size === null) return;
    if ((e.target as Element).closest?.('[data-place-form]')) return;
    if (tool === 'pan') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({ kind: 'pan', pointer: e.pointerId, x: e.clientX, y: e.clientY, from: state.pan });
      return;
    }
    if (tool === 'select') {
      const hit = (e.target as Element).closest?.('[data-annotation-id]');
      const picked = hit?.getAttribute('data-annotation-id') ?? null;
      // EZD-811 (Settled "Sheet callouts"): a click on a placed detail (its title bubble or drawing) opens it; a click
      // on a callout that names a detail selects it, and a click on it once selected opens the detail (so Delete
      // still reaches a selected callout; Open row "Sheet callout click").
      const placed = picked === null ? detailAt(svgRef.current, e.target, e.clientX, e.clientY) : null;
      const named = picked !== null && picked === state.selected ? screen.detailFor(picked) : null;
      // EZD-2035: a click on a section callout drawn on an elevation view opens its detail.
      const drawnId =
        picked === null && placed === null
          ? ((e.target as Element).closest?.('[data-object-id]')?.getAttribute('data-object-id') ?? null)
          : null;
      const cut = drawnId === null ? null : screen.detailOfCallout(drawnId);
      const detailId = placed ?? named ?? cut;
      if (detailId !== null) {
        appNavigate(detailHref(screen.projectId, detailId));
        return;
      }
      screen.selectAnnotation(picked);
      return;
    }
    if (!canEdit) return;
    const at = pointOf(e);
    if (at === null) return;
    if (tool === 'cloud') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({ kind: 'cloud', pointer: e.pointerId, from: at, to: at });
      return;
    }
    const area = areaRef.current?.getBoundingClientRect();
    // The form opens at the press, kept inside the canvas so Place is never cut off near its right or bottom edge.
    const clamp = (v: number, room: number, size: number) => Math.max(0, Math.min(v, room - size));
    const request: PlaceRequest = {
      kind: tool,
      at,
      left: area === undefined ? 0 : clamp(e.clientX - area.left, area.width, PLACE_FORM_W),
      top: area === undefined ? 0 : clamp(e.clientY - area.top, area.height, PLACE_FORM_H),
    };
    // EZD-2035: with Callout over an elevation view, the form waits for the lift: a drag there is a section line.
    const elevation = tool === 'callout' ? elevationAt(svgRef.current, e.target, e.clientX, e.clientY) : null;
    if (elevation !== null) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({
        kind: 'section',
        pointer: e.pointerId,
        from: at,
        to: at,
        client: { x: e.clientX, y: e.clientY },
        moved: false,
        elevation,
        place: request,
      });
      return;
    }
    setPlace(request);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag === null || e.pointerId !== drag.pointer) return;
    if (drag.kind === 'pan') {
      screen.setPan({ x: drag.from.x + e.clientX - drag.x, y: drag.from.y + e.clientY - drag.y });
      return;
    }
    const to = pointOf(e);
    if (drag.kind === 'section') {
      const moved = drag.moved || Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) >= SECTION_DRAG_PX;
      setDrag({ ...drag, to: to ?? drag.to, moved });
      return;
    }
    if (to !== null) setDrag({ ...drag, to });
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag === null || e.pointerId !== drag.pointer) return;
    setDrag(null);
    if (drag.kind === 'section') {
      const to = pointOf(e) ?? drag.to;
      const moved = drag.moved || Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) >= SECTION_DRAG_PX;
      if (!moved) setPlace(drag.place);
      else appNavigate(calloutHref(screen.projectId, elevationSectionRequest(drag.elevation, drag.from, to)));
      return;
    }
    if (drag.kind !== 'cloud') return;
    const to = pointOf(e) ?? drag.to;
    const boundary = cloudFromDrag(drag.from, to);
    if (boundary !== null) screen.placeAnnotation({ kind: 'cloud', boundary });
  };
  const draft =
    drag?.kind === 'cloud'
      ? cloudFromDrag(drag.from, drag.to)
      : drag?.kind === 'section' && drag.moved
        ? [drag.from, { x: drag.from.x, y: drag.to.y }]
        : null;

  return (
    <div className={styles.canvas} data-testid="sheets-canvas" data-sheet-renders={state.renders}>
      <div className={styles.bar}>
        <div className={styles.label} data-testid="sheets-label">
          {sheet !== null ? (
            <>
              <span className={styles.labelNumber}>{sheet.number}</span>
              <span className={styles.labelTitle}>{sheet.title}</span>
              {pos !== null ? (
                <span className={styles.labelPos} data-testid="sheets-position">
                  {t('office.sheets.position', { index: pos.index, of: pos.of })}
                </span>
              ) : null}
            </>
          ) : null}
        </div>
        {state.kind === 'permit' && state.revision.rev !== null && sheet !== null ? (
          <CloudsTool
            clouds={state.revision.clouds}
            canEdit={canEdit}
            onRemove={(id) => screen.removeCloud(id)}
          />
        ) : null}
        <div className={styles.nav}>
          <button
            type="button"
            className={styles.navButton}
            aria-label={t('office.sheets.previous')}
            disabled={prev === null}
            data-testid="sheets-previous"
            onClick={() => prev !== null && screen.open(prev.number)}
          >
            <Icon name="chevron_left" size={20} />
          </button>
          <span className={styles.zoom} data-testid="sheets-zoom">
            {zoomPercent(state.zoom)}
          </span>
          <button
            type="button"
            className={styles.navButton}
            aria-label={t('office.sheets.next')}
            disabled={next === null}
            data-testid="sheets-next"
            onClick={() => next !== null && screen.open(next.number)}
          >
            <Icon name="chevron_right" size={20} />
          </button>
        </div>
      </div>
      <div
        className={styles.area}
        ref={areaRef}
        data-testid="sheet-area"
        data-tool={tool}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        {sheet !== null && set !== null && size !== null ? (
          <SheetPage
            svgRef={svgRef}
            pan={state.pan}
            annotations={state.annotations}
            clouds={state.kind === 'permit' ? state.revision.clouds : []}
            views3d={
              state.views3d !== null && state.views3d.sheet === sheet.number && state.views3d.size === size
                ? state.views3d.items
                : []
            }
            selected={state.selected}
            draft={draft}
            sheet={sheet}
            set={set}
            size={size}
            titleBlock={state.titleBlock}
            watermark={watermark}
            setNotes={state.notes}
            workArea={state.workArea}
            scale={sheetScaleLabel(state.viewports)}
            symbolKey={
              state.key !== null && state.key.kind === set.kind && state.key.sheet === sheet.number
                ? state.key.key
                : null
            }
            drawing={
              state.drawing !== null &&
              state.drawing.sheet === sheet.number &&
              state.drawing.size === size
                ? state.drawing.markup
                : null
            }
          />
        ) : null}
        {state.empty && sheet !== null ? (
          <p className={styles.emptyNote} role="status" data-testid="sheets-empty">
            {t('office.sheets.empty')}
          </p>
        ) : null}
        {place !== null && set !== null && sheet !== null ? (
          <PlaceForm
            request={place}
            sheets={set.sheets}
            sheet={sheet.number}
            onCancel={() => setPlace(null)}
            onPlace={(input) => {
              if (screen.placeAnnotation(input)) setPlace(null);
            }}
          />
        ) : null}
      </div>
      <nav className={styles.strip} aria-label={t('office.sheets.strip')} data-testid="sheets-strip">
        {sheets.map((s) => {
          const active = s.number === state.open;
          const amber = sheetMarks(s).openItems > 0;
          const cls = [styles.thumb, active ? styles.thumbOn : '', amber ? styles.thumbAmber : '']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={s.number}
              type="button"
              className={cls}
              aria-current={active ? 'page' : undefined}
              aria-label={`${s.number} ${s.title}`}
              data-testid={`sheet-thumb-${s.number}`}
              onClick={() => screen.open(s.number)}
            >
              <span className={styles.thumbPage} aria-hidden="true" />
              <span className={styles.thumbNumber}>{s.number}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
