'use client';
// EZD-1406 (S17 Tab: Measure; Layout "Bottom sheet (Measure tab): result, comparison, tolerance notice, actions";
// Controls "Plan canvas: tap point", "Plan canvas: drag point", "Measured value field", "Highlighted object",
// "Measurement labels", "Measurement readout", "Tolerance notice"; States "Within tolerance" / "Over tolerance";
// AC-EZD-1406-1; vault/build/assumptions/EZD-1406.md Settled rows; board S17Field): the Measure tab, loaded on its
// first tap (LazyPart.tsx). The plan canvas (the Plan tab's drawing, following the room chip and the Layers switches)
// takes two taps, A then B, each snapped to a wall or cabinet (measure.ts); a third tap starts over and a placed point
// drags. The sheet under it reads the object and code when both points are on one object, the measured value (typed
// in the Measured field, else the tapped span), the drawing value and the delta pill, amber with the notice when the
// delta is over the company tolerance. No laser (Q-0759). Send measurement, Flag conflict (EZD-1407) and Save PDF
// (EZD-1411) join the sheet with their tickets.
// EZD-1411 (S17 Controls "Save PDF | Bottom sheet | Downloads the field pack PDF (in the user's language) to the phone
// | Works offline from the cached pack"; States "Error: PDF ... failure with Retry"; board S17Field): Save PDF at the
// foot of the sheet, shown when the screen names the pack's PDF (`pdf`: a pack has been issued). The tap hands the
// stored copy to the phone (pdf-copy.ts) and, once saved, queues a pdf_saved field action (View projects), which the
// field-actions route records as field_pack.pdf_saved. Offline with no stored copy it says so; a failure says so
// with Retry. All of it is here, in the part loaded on the Measure tab's first tap, not in the page's first download.
// EZD-1424 (S17 Tab: Measure "A Field measure button at the top of the tab opens 17b for room shapes"; S17b Entry
// points "Field pack → Measure tab → Field measure"; AC-EZD-1424-1; vault/build/assumptions/EZD-1424.md Settled): a
// Field measure button at the top of the tab, shown whenever the screen names the project (`fieldMeasure`), opens
// the project's Field measure screen (EZD-1419 route). It needs View projects, as the tab does; 17b decides Send.
// EZD-1407 (S17 Controls "Send measurement | Bottom sheet | Sends the field-verified measurement (object, points,
// value, drawing value, optional photo and note) to the office. Toast "Sent to office for approval" | Separate from
// Flag conflict. Model changes only after office approval. Queued offline"; "Flag conflict to office | Bottom sheet |
// Creates a conflict flag ... with location, measurement, optional photo and note; notifies office | Queued offline";
// Permissions "Controls the user lacks are hidden"; AC-EZD-1407-1, -2; board S17Field: Flag conflict beside Save PDF,
// Send measurement under them): with a measurement on the sheet, a member who holds Send field measurement gets
// Send measurement and one who holds Flag conflict gets Flag conflict, with Add photo and a note above them. Each is
// a queued field action (`measurement`, `conflict_flag`; lib/outbox/field-action.ts FieldMeasureOps), so it works
// with no network; the server writes the row and notifies the office when it syncs. Nothing here edits the model.
import Link from 'next/link';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { Icon } from '../components/icon/Icon';
import { useFieldSync } from '../components/outbox/OutboxDrain';
import { useToast } from '../components/states/ToastProvider';
import {
  FIELD_NOTE_MAX_CHARS,
  FIELD_PHOTO_MAX_BYTES,
  photoExtOf,
  type FieldMeasureOps,
  type FieldPhotoExt,
} from '../lib/outbox/field-action';
import type { Language } from '../lib/messages/types';
import { pdfPath, savePdf as savePackPdf, type SavePdfResult } from './pdf-copy';
import { useT } from '../lib/messages';
import { DEFAULT_MEASUREMENT_TOLERANCE_IN } from '../lib/imports/measurement-tolerance';
import {
  NO_POINTS,
  SNAP_CAPTURE_PX,
  compare,
  dragPoint,
  drawingSpan,
  formatDelta,
  formatMeasure,
  measuredTarget,
  readMeasured,
  snapPoint,
  tapPoints,
  type MeasurePoints,
} from './measure';
import { ALL_ROOMS } from './pack-view';
import { LayersButton } from './PlanPanel';
import { MarkSvg, viewBoxOf, type ViewBox } from './plan/DrawingSvg';
import { PLAN_MARGIN_IN, PanZoom, shownMarks, type PanTool } from './plan/FieldPlan';
import planCanvas from './plan/FieldPlan.module.css';
import type { FieldPlanData } from './plan/plan-drawing';
import type { FieldLayer } from './plan-layers';
import type { FieldPack, FieldPackModel, MeasureTarget, SendCan } from './types';
import planStyles from './PlanPanel.module.css';
import styles from './MeasurePanel.module.css';

// A press within this many pixels of a placed point drags it.
const GRAB_PX = 22;
// A finger that moves less than this many pixels between press and lift is a tap.
const TAP_SLOP_PX = 8;

type ModelPt = { x: number; y: number };
const lower = (s: string) => s.toLowerCase();

/** The floor the plan shows for a room chip (null for All): the room's floor, else the first floor (as FieldPlan). */
function planFloorLevel(plan: FieldPlanData, room: string | null): string | null {
  const chosen = room === null ? undefined : plan.rooms.find((r) => lower(r.id) === lower(room));
  return chosen?.level ?? plan.firstLevel;
}

// A screen point to model inches (y up), through the box as drawn (preserveAspectRatio xMidYMid meet).
function toModel(e: ReactPointerEvent<SVGSVGElement>, box: ViewBox): ModelPt {
  const r = e.currentTarget.getBoundingClientRect();
  if (r.width === 0 || r.height === 0)
    return { x: box.x + box.width / 2, y: -(box.y + box.height / 2) };
  const k = Math.min(r.width / box.width, r.height / box.height);
  const ox = r.left + (r.width - box.width * k) / 2;
  const oy = r.top + (r.height - box.height * k) / 2;
  return { x: box.x + (e.clientX - ox) / k, y: -(box.y + (e.clientY - oy) / k) };
}

// Model inches per screen pixel for the drawn box.
function uppOf(e: ReactPointerEvent<SVGSVGElement>, box: ViewBox): number {
  const r = e.currentTarget.getBoundingClientRect();
  return r.width === 0 || r.height === 0
    ? box.width / 360
    : Math.max(box.width / r.width, box.height / r.height);
}

type CanvasTool = {
  onTap: (at: ModelPt, upp: number) => void;
  grab: (at: ModelPt, upp: number) => 'a' | 'b' | null;
  onDrag: (which: 'a' | 'b', at: ModelPt, upp: number) => void;
  overlay: (upp: number) => ReactElement;
};

// The Measure canvas: the Plan tab's drawing of the chosen room in the same pan and zoom, where a one-finger tap goes
// to the tool, a press on a placed point drags it, any other one-finger drag pans and two fingers pinch.
function MeasureCanvas({
  plan,
  room,
  layers,
  tool,
}: {
  plan: FieldPlanData;
  room: string | null;
  layers: ReadonlySet<string>;
  tool: CanvasTool;
}): ReactElement {
  const t = useT();
  const level = planFloorLevel(plan, room);
  const chosen = room === null ? undefined : plan.rooms.find((r) => lower(r.id) === lower(room));
  const floor = plan.floors.find((f) => level !== null && lower(f.level) === lower(level));
  const items = floor === undefined ? [] : shownMarks(floor.items, layers);
  const fit = chosen?.box ?? floor?.bounds ?? null;
  const base = fit === null ? null : viewBoxOf(fit, PLAN_MARGIN_IN);
  const fingers = useRef(new Set<number>());
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
    grab: 'a' | 'b' | null;
  } | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize(r.width > 0 && r.height > 0 ? { w: r.width, h: r.height } : null);
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const pan: PanTool = {
    down(e, box) {
      fingers.current.add(e.pointerId);
      press.current =
        fingers.current.size === 1
          ? {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              moved: false,
              grab: tool.grab(toModel(e, box), uppOf(e, box)),
            }
          : // A second finger: a pinch, not a tap or a drag.
            null;
    },
    move(e, box) {
      const p = press.current;
      if (p === null || p.id !== e.pointerId) return false;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP_PX) p.moved = true;
      if (p.grab === null) return false;
      tool.onDrag(p.grab, toModel(e, box), uppOf(e, box));
      return true;
    },
    up(e, box) {
      fingers.current.delete(e.pointerId);
      const p = press.current;
      if (p === null || p.id !== e.pointerId) return;
      press.current = null;
      if (e.type === 'pointerup' && !p.moved && p.grab === null)
        tool.onTap(toModel(e, box), uppOf(e, box));
    },
    // Before the first layout: the phone canvas's width, about 360 px.
    overlay: (box) =>
      tool.overlay(
        size === null ? box.width / 360 : Math.max(box.width / size.w, box.height / size.h),
      ),
  };
  return (
    <div ref={wrap} className={planCanvas.canvas} data-testid="field-plan-canvas">
      {base === null ? (
        <p className={planCanvas.empty}>{t('field.plan.no_drawing')}</p>
      ) : (
        <PanZoom
          key={`${room ?? 'all'}|${level ?? ''}`}
          base={base}
          label={t('field.plan.drawing')}
          testId="measure-svg"
          tool={pan}
        >
          {items.map((item, i) => (
            <MarkSvg key={i} m={item} />
          ))}
        </PanZoom>
      )}
    </div>
  );
}

export function MeasurePanel({
  model,
  room,
  layers,
  onToggle,
  tolerance = DEFAULT_MEASUREMENT_TOLERANCE_IN,
  initialPoints = NO_POINTS,
  initialTyped = '',
  pdf = null,
  savePdf = null,
  fieldMeasure = null,
  send = null,
  submit = null,
}: {
  model: FieldPackModel | undefined;
  room: string;
  layers: ReadonlySet<FieldLayer>;
  onToggle: (layer: FieldLayer) => void;
  // The company tolerance the pack carries (inches); 1/2" for a pack stored before EZD-1406.
  tolerance?: number;
  // Tests start with points placed and a value typed.
  initialPoints?: MeasurePoints;
  initialTyped?: string;
  // EZD-1411: the pack's PDF; null (no project or no pack) hides Save PDF.
  pdf?: PackPdf | null;
  // Tests give the save itself.
  savePdf?: (() => Promise<SavePdfResult>) | null;
  // EZD-1424: the project's Field measure address; null (no project) hides the button.
  fieldMeasure?: string | null;
  // EZD-1407: the pack the measurement is sent against and which of the two buttons this member holds; null (no
  // project) hides both.
  send?: MeasureSend | null;
  // Tests give the send itself.
  submit?: MeasureSubmit | null;
}): ReactElement {
  const t = useT();
  const roomId = room === ALL_ROOMS ? null : room;
  const level = model?.plan === undefined ? null : planFloorLevel(model.plan, roomId);
  const targets = useMemo<MeasureTarget[]>(
    () => (level === null ? [] : (model?.measure?.[level.toLowerCase()] ?? [])),
    [model, level],
  );
  // Cabinets the plan's drawing leaves out (the A3.0 drawing list draws no cabinet boxes yet) are outlined with their
  // code on the Measure canvas, so the crew sees what a point snaps to.
  const undrawn = useMemo<MeasureTarget[]>(() => {
    const floor = model?.plan.floors.find(
      (f) => level !== null && f.level.toLowerCase() === level.toLowerCase(),
    );
    const drawn = new Set((floor?.items ?? []).map((m) => m.id.toLowerCase()));
    return targets.filter((x) => x.name !== 'wall' && !drawn.has(x.id.toLowerCase()));
  }, [model, level, targets]);
  const [points, setPoints] = useState<MeasurePoints>(initialPoints);
  const [typed, setTyped] = useState(initialTyped);
  const field = useRef<HTMLInputElement | null>(null);
  const fieldId = useId();
  const errorId = useId();

  // A new room or floor starts over.
  const where = `${room}|${level ?? ''}`;
  const [shownWhere, setShownWhere] = useState(where);
  if (shownWhere !== where) {
    setShownWhere(where);
    setPoints(NO_POINTS);
    setTyped('');
  }

  const both = points.a !== null && points.b !== null;
  // "Focused after A and B are set".
  const bSet = points.b !== null;
  useEffect(() => {
    if (bSet) field.current?.focus();
  }, [bSet]);

  const onTap = (at: ModelPt, upp: number) => {
    const next = tapPoints(points, snapPoint(targets, at, SNAP_CAPTURE_PX * upp));
    // A third tap starts a new measurement: the typed value goes with the old one.
    if (next.b === null) setTyped('');
    setPoints(next);
  };
  const grab = (at: ModelPt, upp: number): 'a' | 'b' | null => {
    const near = (p: ModelPt | undefined) =>
      p !== undefined && Math.hypot(p.x - at.x, p.y - at.y) <= GRAB_PX * upp;
    if (near(points.b?.at)) return 'b';
    if (near(points.a?.at)) return 'a';
    return null;
  };
  const onDrag = (which: 'a' | 'b', at: ModelPt, upp: number) => {
    setPoints((s) => dragPoint(s, which, snapPoint(targets, at, SNAP_CAPTURE_PX * upp)));
  };

  const span = drawingSpan(points);
  const read = readMeasured(typed);
  const measured = span === null ? null : typeof read === 'number' ? read : span;
  const result = span === null || measured === null ? null : compare(span, measured, tolerance);
  const targetId = measuredTarget(points);
  const target =
    targetId === null
      ? undefined
      : targets.find((x) => x.id.toLowerCase() === targetId.toLowerCase());

  const tool: CanvasTool = {
    onTap,
    grab,
    onDrag,
    overlay: (upp) => (
      <MeasureOverlay points={points} target={target} result={result} undrawn={undrawn} upp={upp} />
    ),
  };

  const entry =
    fieldMeasure === null ? null : (
      <div className={styles.entryAt}>
        <Link className={styles.entry} href={fieldMeasure} data-testid="field-measure-entry">
          <Icon name="straighten" size={18} />
          {t('field.measure.title')}
        </Link>
      </div>
    );

  if (model?.plan === undefined) {
    return (
      <div className={styles.panel} data-testid="measure-panel" data-state="no-drawing">
        {entry}
        <p className={styles.note}>{t('field.plan.no_drawing')}</p>
      </div>
    );
  }

  const label = [
    ...(target === undefined ? [] : [t(`field.pack.measure.object.${target.name}`)]),
    ...(target?.code ? [target.code] : []),
    t('field.pack.measure.a_to_b'),
  ].join(' · ');

  return (
    <div className={styles.panel} data-testid="measure-panel" data-state="ready">
      {entry}
      <div className={styles.canvasAt}>
        <MeasureCanvas plan={model.plan} room={roomId} layers={layers} tool={tool} />
        <div className={planStyles.layersAt}>
          <LayersButton layers={layers} onToggle={onToggle} />
        </div>
        <p className={styles.hint} data-testid="measure-hint">
          {t('field.pack.measure.hint')}
        </p>
      </div>
      <section
        className={styles.sheet}
        data-testid="measure-sheet"
        data-state={both ? 'measured' : 'empty'}
      >
        <span className={styles.grabber} aria-hidden="true" />
        {result === null ? (
          <p className={styles.empty}>{t('field.pack.measure.hint')}</p>
        ) : (
          <>
            <div className={styles.readout}>
              <div className={styles.result}>
                <p className={styles.label} data-testid="measure-label">
                  {label}
                </p>
                <p className={styles.value} data-testid="measure-value">
                  {formatMeasure(result.measured)}
                </p>
              </div>
              <div className={styles.compare}>
                <p className={styles.drawing} data-testid="measure-drawing">
                  {t('field.pack.measure.drawing')} <strong>{formatMeasure(result.drawing)}</strong>
                </p>
                <span
                  className={result.over ? `${styles.delta} ${styles.deltaOver}` : styles.delta}
                  data-testid="measure-delta"
                  data-over={result.over ? 'true' : 'false'}
                >
                  {formatDelta(result.delta)}
                </span>
              </div>
            </div>
            {result.over ? (
              <div className={styles.notice} role="status" data-testid="tolerance-notice">
                <Icon name="info" size={18} />
                <p className={styles.noticeText}>
                  {t('field.pack.measure.notice', { tolerance: formatMeasure(tolerance) })}
                </p>
              </div>
            ) : null}
          </>
        )}
        <div className={styles.fieldRow}>
          <label className={styles.fieldLabel} htmlFor={fieldId}>
            {t('field.pack.measure.measured')}
          </label>
          <input
            ref={field}
            id={fieldId}
            className={styles.field}
            type="text"
            autoComplete="off"
            spellCheck={false}
            data-testid="measured-field"
            disabled={!both}
            value={typed}
            aria-invalid={read === 'refused'}
            aria-describedby={read === 'refused' ? errorId : undefined}
            placeholder={span === null ? undefined : formatMeasure(span)}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        {read === 'refused' ? (
          <p className={styles.error} id={errorId} role="alert" data-testid="measured-refused">
            {t('field.pack.measure.refused')}
          </p>
        ) : null}
        {(() => {
          const ops =
            send === null || result === null || read === 'refused'
              ? null
              : measureOps(send.issueId, roomId, target?.id ?? null, points, result);
          const save =
            savePdf !== null ? (
              <SavePdfButton save={savePdf} />
            ) : pdf !== null ? (
              <PackPdfButton pdf={pdf} />
            ) : null;
          // Board S17Field: Flag conflict sits beside Save PDF, Send measurement under them.
          return send !== null && result !== null && (send.canSend || send.canFlag) ? (
            <SendActions key={where} send={send} ops={ops} submit={submit} savePdf={save} />
          ) : (
            save
          );
        })()}
      </section>
    </div>
  );
}

// EZD-1407: the Measure tab as the field pack screen opens it: the panel with this pack's PDF, the project's Field
// measure address, the company tolerance and the member's two buttons. Made here, in the part that loads with the tab.
export function MeasureTab({
  pack,
  projectId,
  language,
  room,
  layers,
  onToggle,
  sendCan,
}: {
  pack: FieldPack;
  // '' when the screen names no project (tests): no PDF, no Field measure button, no Send or Flag.
  projectId: string;
  language: Language;
  room: string;
  layers: ReadonlySet<FieldLayer>;
  onToggle: (layer: FieldLayer) => void;
  sendCan?: SendCan | undefined;
}): ReactElement {
  const named = projectId !== '';
  return (
    <MeasurePanel
      model={pack.model}
      room={room}
      layers={layers}
      onToggle={onToggle}
      {...(pack.tolerance === undefined ? {} : { tolerance: pack.tolerance })}
      pdf={named ? { projectId, issueId: pack.issueId, language } : null}
      fieldMeasure={named ? `/projects/${projectId}/field-measure` : null}
      send={
        named
          ? {
              projectId,
              issueId: pack.issueId,
              canSend: sendCan?.canSend ?? false,
              canFlag: sendCan?.canFlag ?? false,
            }
          : null
      }
    />
  );
}

// EZD-1411: the issue's PDF in the user's language.
export type PackPdf = { projectId: string; issueId: string; language: Language };

// EZD-1411: saves the stored copy (or downloads it while online); a saved file is queued as a pdf_saved field action.
function PackPdfButton({ pdf }: { pdf: PackPdf }): ReactElement {
  const sync = useFieldSync();
  const { projectId, issueId, language } = pdf;
  const save = async (): Promise<SavePdfResult> => {
    const r = await savePackPdf(pdfPath(projectId, issueId, language), {
      online: globalThis.navigator?.onLine !== false,
    });
    if (r === 'saved' && sync !== null)
      void sync.add({ projectId, kind: 'pdf_saved', ops: { issueId, language } }).catch(() => {});
    return r;
  };
  return <SavePdfButton save={save} />;
}

// EZD-1411: Save PDF and what came of the last try.
function SavePdfButton({ save }: { save: () => Promise<SavePdfResult> }): ReactElement {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SavePdfResult | null>(null);
  const run = () => {
    setBusy(true);
    setResult(null);
    void save()
      .catch((): SavePdfResult => 'failed')
      .then((r) => {
        setResult(r);
        setBusy(false);
      });
  };
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className={styles.savePdf}
        data-testid="save-pdf"
        disabled={busy}
        aria-busy={busy}
        onClick={run}
      >
        <Icon name="download" size={18} />
        {t('field.pack.save_pdf')}
      </button>
      {result === 'not_saved' ? (
        <p className={styles.error} role="alert" data-testid="save-pdf-not-saved">
          {t('field.pack.pdf_not_saved')}
        </p>
      ) : null}
      {result === 'failed' ? (
        <p className={styles.error} role="alert" data-testid="save-pdf-failed">
          {t('field.pack.pdf_failed')}{' '}
          <button type="button" className={styles.retry} onClick={run} disabled={busy}>
            {t('common.retry')}
          </button>
        </p>
      ) : null}
    </div>
  );
}

// EZD-1407: what the two buttons need.
export type MeasureSend = { projectId: string; issueId: string; canSend: boolean; canFlag: boolean };
export type MeasureSendKind = 'measurement' | 'conflict_flag';
// sent: queued with the network on (it goes now); queued: kept on this phone until the network is back; failed: the
// phone could not keep it.
export type MeasureSendResult = 'sent' | 'queued' | 'failed';
export type MeasureSubmit = (
  kind: MeasureSendKind,
  ops: FieldMeasureOps,
  photo: { blob: Blob; ext: FieldPhotoExt } | null,
) => Promise<MeasureSendResult>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuidOrNull = (v: string | null): string | null =>
  v !== null && UUID.test(v.toLowerCase()) ? v.toLowerCase() : null;

/** The ops of the measurement on the sheet, without its note; null when there is nothing to send (no length). */
export function measureOps(
  issueId: string,
  roomId: string | null,
  objectId: string | null,
  points: MeasurePoints,
  result: { measured: number; drawing: number },
): FieldMeasureOps | null {
  const a = points.a?.at;
  const b = points.b?.at;
  if (a === undefined || b === undefined || !(result.measured > 0)) return null;
  return {
    issueId,
    roomId: uuidOrNull(roomId),
    objectId: uuidOrNull(objectId),
    a: { x: a.x, y: a.y },
    b: { x: b.x, y: b.y },
    measured: result.measured,
    drawing: result.drawing,
    note: null,
  };
}

// EZD-1407: the look of the buttons below (board S17Field: Flag conflict amber, Send measurement primary). Each is a
// .savePdf button with these changes, kept here and not in the style sheet, because the page downloads the style sheet
// on opening and this part only when the Measure tab is tapped (CLAUDE.md rule 11; 11 Budgets download.field-pack).
const ADD_PHOTO_STYLE: CSSProperties = { borderStyle: 'dashed', minWidth: 0 };
const PHOTO_NAME_STYLE: CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
const ACTION_ROW_STYLE: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 8 };
const FLAG_STYLE: CSSProperties = {
  flex: 1,
  justifyContent: 'center',
  fontWeight: 600,
  borderColor: 'var(--ez-amber-border)',
  background: 'var(--ez-amber-tint)',
  color: 'var(--ez-amber-strong)',
};
const SEND_STYLE: CSSProperties = {
  alignSelf: 'stretch',
  justifyContent: 'center',
  fontWeight: 600,
  borderColor: 'var(--ez-cobalt)',
  background: 'var(--ez-cobalt)',
  color: 'var(--ez-surface)',
};

// EZD-1407: Add photo, the note, Flag conflict beside Save PDF and Send measurement under them. `ops` is null while the sheet holds nothing that
// can be sent (a typed value that does not read, or no length), which disables the two buttons.
function SendActions({
  send,
  ops,
  submit,
  savePdf,
}: {
  send: MeasureSend;
  ops: FieldMeasureOps | null;
  submit: MeasureSubmit | null;
  // Save PDF (EZD-1411), or null when the screen names no PDF.
  savePdf: ReactElement | null;
}): ReactElement {
  const t = useT();
  const toast = useToast();
  const sync = useFieldSync();
  const noteId = useId();
  const file = useRef<HTMLInputElement | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<{ blob: Blob; ext: FieldPhotoExt; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'type' | 'size' | 'failed' | null>(null);

  const queue: MeasureSubmit = async (kind, body, picked) => {
    if (sync === null) return 'failed';
    try {
      await sync.add({ projectId: send.projectId, kind, ops: body, photo: picked });
    } catch {
      return 'failed';
    }
    return globalThis.navigator?.onLine === false ? 'queued' : 'sent';
  };

  const run = (kind: MeasureSendKind) => {
    if (ops === null || busy) return;
    setBusy(true);
    setError(null);
    const text = note.trim();
    const body: FieldMeasureOps = { ...ops, note: text === '' ? null : text };
    void (submit ?? queue)(kind, body, photo === null ? null : { blob: photo.blob, ext: photo.ext })
      .catch((): MeasureSendResult => 'failed')
      .then((r) => {
        setBusy(false);
        if (r === 'failed') {
          setError('failed');
          return;
        }
        setNote('');
        setPhoto(null);
        toast.show({
          message:
            r === 'queued'
              ? 'field.pack.measure.queued'
              : kind === 'measurement'
                ? 'field.pack.measure.sent'
                : 'field.pack.measure.flagged',
          tone: r === 'queued' ? 'neutral' : 'success',
        });
      });
  };

  const pick = (f: File | undefined) => {
    if (f === undefined) return;
    const ext = photoExtOf(f.type);
    if (ext === null) return setError('type');
    if (f.size > FIELD_PHOTO_MAX_BYTES) return setError('size');
    setError(null);
    setPhoto({ blob: f, ext, name: f.name });
  };

  return (
    <div className={styles.actions} data-testid="measure-send-actions">
      <div className={styles.fieldRow}>
        <button
          type="button"
          className={styles.savePdf}
          style={ADD_PHOTO_STYLE}
          data-testid="measure-add-photo"
          data-photo={photo === null ? 'none' : 'added'}
          onClick={() => file.current?.click()}
        >
          <Icon name={photo === null ? 'add_photo_alternate' : 'check'} size={18} />
          <span style={PHOTO_NAME_STYLE}>
            {photo === null || photo.name === '' ? t('field.pack.measure.add_photo') : photo.name}
          </span>
        </button>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          hidden
          data-testid="measure-photo-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            pick(f);
          }}
        />
      </div>
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor={noteId}>
          {t('field.pack.measure.note')}
        </label>
        <input
          id={noteId}
          className={styles.field}
          type="text"
          autoComplete="off"
          maxLength={FIELD_NOTE_MAX_CHARS}
          data-testid="measure-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {error !== null ? (
        <p className={styles.error} role="alert" data-testid="measure-send-error">
          {t(
            error === 'type'
              ? 'field.tasks.photo_type'
              : error === 'size'
                ? 'field.tasks.photo_size'
                : 'field.pack.measure.send_failed',
          )}
        </p>
      ) : null}
      <div style={ACTION_ROW_STYLE}>
        {savePdf}
        {send.canFlag ? (
          <button
            type="button"
            className={styles.savePdf}
            style={FLAG_STYLE}
            data-testid="flag-conflict"
            disabled={ops === null || busy}
            onClick={() => run('conflict_flag')}
          >
            <Icon name="report" size={18} />
            {t('field.pack.measure.flag')}
          </button>
        ) : null}
      </div>
      {send.canSend ? (
        <button
          type="button"
          className={styles.savePdf}
          style={SEND_STYLE}
          data-testid="send-measurement"
          disabled={ops === null || busy}
          onClick={() => run('measurement')}
        >
          <Icon name="arrow_forward" size={18} />
          {t('field.pack.measure.send')}
        </button>
      ) : null}
    </div>
  );
}

// The measure drawn over the plan (SVG space, y down): the measured object outlined blue dashed, the line from A to
// B with its two points, the measured value pill and the drawing value under it (board S17Field).
function svgPoints(t: MeasureTarget): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < t.outline.length; i += 2)
    out.push(`${t.outline[i]},${-t.outline[i + 1]!}`);
  return out;
}

function MeasureOverlay({
  points,
  target,
  result,
  undrawn,
  upp,
}: {
  points: MeasurePoints;
  target: MeasureTarget | undefined;
  result: ReturnType<typeof compare> | null;
  undrawn: readonly MeasureTarget[];
  upp: number;
}): ReactElement {
  const t = useT();
  const px = (v: number) => v * upp;
  const outline = target === undefined ? [] : svgPoints(target);
  const a = points.a?.at;
  const b = points.b?.at;
  const mid =
    a !== undefined && b !== undefined ? { x: (a.x + b.x) / 2, y: -(a.y + b.y) / 2 } : null;
  const valueText = result === null ? '' : formatMeasure(result.measured);
  const pillW = px(12 + valueText.length * 7.5);
  return (
    <g data-testid="measure-overlay" pointerEvents="none">
      {undrawn.map((c) => {
        const v = svgPoints(c);
        const xs = c.outline.filter((_, i) => i % 2 === 0);
        const ys = c.outline.filter((_, i) => i % 2 === 1);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cy = -(Math.min(...ys) + Math.max(...ys)) / 2;
        return (
          <g key={c.id} data-testid="measure-cabinet" data-object-id={c.id}>
            <polygon className={styles.cabinet} points={v.join(' ')} strokeWidth={px(1)} />
            {c.code === null ? null : (
              <text
                className={styles.cabinetCode}
                x={cx}
                y={cy + px(3)}
                fontSize={px(8)}
                textAnchor="middle"
              >
                {c.code}
              </text>
            )}
          </g>
        );
      })}
      {outline.length > 0 ? (
        <polygon
          className={styles.target}
          data-testid="measure-target"
          points={outline.join(' ')}
          strokeWidth={px(1.5)}
          strokeDasharray={`${px(4)} ${px(3)}`}
        />
      ) : null}
      {a !== undefined && b !== undefined ? (
        <line className={styles.line} x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} strokeWidth={px(1.5)} />
      ) : null}
      {(
        [
          ['a', a],
          ['b', b],
        ] as const
      ).map(([k, p]) =>
        p === undefined ? null : (
          <g key={k} data-testid={`measure-point-${k}`} data-x={p.x} data-y={p.y}>
            <circle className={styles.point} cx={p.x} cy={-p.y} r={px(8)} strokeWidth={px(1.5)} />
            <line
              className={styles.line}
              x1={p.x - px(8)}
              y1={-p.y}
              x2={p.x + px(8)}
              y2={-p.y}
              strokeWidth={px(1)}
            />
            <line
              className={styles.line}
              x1={p.x}
              y1={-p.y - px(8)}
              x2={p.x}
              y2={-p.y + px(8)}
              strokeWidth={px(1)}
            />
            <text
              className={styles.pointLabel}
              x={p.x}
              y={-p.y - px(12)}
              fontSize={px(10)}
              textAnchor="middle"
            >
              {t(k === 'a' ? 'field.pack.measure.point_a' : 'field.pack.measure.point_b')}
            </text>
          </g>
        ),
      )}
      {mid !== null && result !== null ? (
        <g data-testid="measure-labels">
          <rect
            className={styles.pill}
            x={mid.x - pillW / 2}
            y={mid.y + px(10)}
            width={pillW}
            height={px(18)}
            rx={px(9)}
          />
          <text
            className={styles.pillText}
            x={mid.x}
            y={mid.y + px(23)}
            fontSize={px(11)}
            textAnchor="middle"
          >
            {valueText}
          </text>
          <text
            className={styles.dwgText}
            x={mid.x}
            y={mid.y + px(40)}
            fontSize={px(9)}
            textAnchor="middle"
          >
            {t('field.pack.measure.dwg', { value: formatMeasure(result.drawing) })}
          </text>
        </g>
      ) : null}
    </g>
  );
}
