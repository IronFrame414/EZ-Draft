'use client';
// EZD-1405 (S17 Tab: Plan "Dimensioned room plan (A3.0 Proposed by default), elevations, selected finishes, detail
// callouts" / "Tapping a detail bubble opens the detail"; Controls "Plan canvas: pinch / two-finger drag" Zoom / pan,
// "Zoom + / −" canvas bottom right; AC-EZD-1405-1, -2; vault/build/assumptions/EZD-1405.md Settled rows): the
// field pack's Plan tab as SVG. The server builds the drawing (plan-drawing.ts fieldPlanData, sent with the pack and
// kept on the phone), so the phone only draws its marks: the chosen room's floor, fitted to the room (All fits the
// first floor); the layers the Layers sheet turns off are not drawn.
// A detail bubble opens that detail read only (EZD-801's printed drawing); under the plan the room's elevations
// (EZD-707) open read only the same way, with pan and zoom, and its selected finishes are listed, with no prices.
// The opened view (PlanViews.tsx) loads on the first tap (LazyPart.tsx), so the page's first download leaves it out.
// EZD-1406: the Measure tab (MeasurePanel.tsx, loaded on its tap) draws the plan in the same PanZoom with a `tool`
// that sees the pointer first and draws over the plan; its logic stays in its own chunk.
// EZD-1410 (S17 Photo pin "Tap opens photo + note"; Layers "Photo pins"): the photo pins on the shown floor are drawn
// over the plan while the Photo pins switch is on (PinMarks); a tap on one goes to `onPin`.
import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import { LazyPart, planViewsModule } from '../LazyPart';
import { MarkSvg, viewBoxOf, viewBoxText, type ViewBox } from './DrawingSvg';
import type { Mark } from './marks';
import { MAX_SCALE, ZOOM_STEP, ZoomButtons } from './ZoomButtons';
import type { FieldPlanData } from './plan-drawing';
import { PIN_TAP_RADII, pinAt, pinRadius, pinsOn, type PlanPin } from '../photo-pins';
import styles from './FieldPlan.module.css';

export type FieldPlanProps = {
  readonly plan: FieldPlanData;
  // The room chip: a room id, or null for All.
  readonly room: string | null;
  // The Layers sheet's switches that are on (field-pack/plan-layers.ts).
  readonly layers: ReadonlySet<string>;
  // Tests open a detail or an elevation as drawn after a tap.
  readonly initialDetail?: string | null;
  readonly initialElevation?: string | null;
  // EZD-1410: the photo pins (all floors; the shown floor's are drawn) and what a tap on one does.
  readonly pins?: readonly PlanPin[];
  readonly onPin?: (pin: PlanPin) => void;
};

const MIN_SCALE = 0.25;
// The plan's margin around the room or floor, model inches (the auto dimensions stand 18" and 36" off the walls).
export const PLAN_MARGIN_IN = 48;

const lower = (s: string) => s.toLowerCase();

/** The marks a set of layer toggles shows (AC-EZD-1405-2: each toggle off hides its objects). */
export function shownMarks(marks: readonly Mark[], on: ReadonlySet<string>): Mark[] {
  return marks.filter((m) => m.g === undefined || m.g === 'always' || on.has(m.g));
}

type Open = { kind: 'detail'; id: string } | { kind: 'elevation'; key: string } | null;

export function FieldPlan({
  plan,
  room,
  layers,
  initialDetail = null,
  initialElevation = null,
  pins = [],
  onPin,
}: FieldPlanProps): ReactElement {
  const t = useT();
  const chosen = room === null ? undefined : plan.rooms.find((r) => lower(r.id) === lower(room));
  const level = chosen?.level ?? plan.firstLevel;
  const floor = plan.floors.find((f) => level !== null && lower(f.level) === lower(level));
  const items = floor === undefined ? [] : shownMarks(floor.items, layers);
  const elevations =
    floor === undefined
      ? []
      : chosen === undefined
        ? floor.elevations
        : floor.elevations.filter((e) => chosen.elevations.includes(e.key));
  const finishes = chosen?.finishes ?? (room === null ? plan.finishes : []);
  const [open, setOpen] = useState<Open>(
    initialDetail !== null
      ? { kind: 'detail', id: initialDetail }
      : initialElevation !== null
        ? { kind: 'elevation', key: initialElevation }
        : null,
  );
  const fit = chosen?.box ?? floor?.bounds ?? null;
  const base = fit === null ? null : viewBoxOf(fit, PLAN_MARGIN_IN);
  const detail = open?.kind === 'detail' ? (plan.details.find((d) => lower(d.id) === lower(open.id)) ?? null) : null;
  const elevation = open?.kind === 'elevation' ? elevations.find((e) => e.key === open.key) : undefined;

  return (
    <div className={styles.plan} data-testid="field-plan" data-level={level ?? ''}>
      <div className={styles.canvas} data-testid="field-plan-canvas">
        {base === null ? (
          <p className={styles.empty}>{t('field.plan.no_drawing')}</p>
        ) : (
          <PanZoom key={`${room ?? 'all'}|${level ?? ''}`} base={base} label={t('field.plan.drawing')} testId="field-plan-svg">
            {items.map((item, i) => (
              <MarkSvg key={i} m={item} />
            ))}
            {(floor?.callouts ?? []).map((c) => (
              <g
                key={c.id}
                role="button"
                tabIndex={0}
                className={styles.bubble}
                aria-label={t('field.plan.detail', { n: c.label })}
                data-testid="detail-bubble"
                data-detail-id={c.detailId}
                onClick={() => setOpen({ kind: 'detail', id: c.detailId })}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  setOpen({ kind: 'detail', id: c.detailId });
                }}
              >
                {/* The tap target: the bubble, at least a finger wide at any zoom the plan opens at. */}
                <circle cx={c.at.x} cy={-c.at.y} r={c.radius * 1.5} fill="transparent" stroke="none" />
              </g>
            ))}
            {layers.has('photo_pins') ? (
              <PinMarks pins={pinsOn(pins, plan, level)} r={pinRadius(base)} onPin={onPin} />
            ) : null}
          </PanZoom>
        )}
      </div>
      <section className={styles.list} aria-labelledby="field-plan-elevations">
        <h2 id="field-plan-elevations" className={styles.heading}>
          {t('field.plan.elevations')}
        </h2>
        {elevations.length === 0 ? (
          <p className={styles.none}>{t('field.plan.no_elevations')}</p>
        ) : (
          <ul className={styles.rows}>
            {elevations.map((e) => (
              <li key={e.key}>
                <button
                  type="button"
                  className={`${styles.row} ${touch.target}`}
                  data-testid="elevation-row"
                  onClick={() => setOpen({ kind: 'elevation', key: e.key })}
                >
                  {e.title}
                  <Icon name="chevron_right" size={20} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.list} aria-labelledby="field-plan-finishes" data-testid="field-plan-finishes">
        <h2 id="field-plan-finishes" className={styles.heading}>
          {t('field.plan.finishes')}
        </h2>
        {finishes.length === 0 ? (
          <p className={styles.none}>{t('field.plan.no_finishes')}</p>
        ) : (
          <dl className={styles.finishes}>
            {finishes.map((f, i) => (
              <div key={i} className={styles.finish}>
                <dt>{t(`field.plan.where.${f.where}`)}</dt>
                <dd>{f.name}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {detail !== null || elevation !== undefined ? (
        <LazyPart module={planViewsModule} failed="field.plan.load_failed">
          {(m) =>
            detail !== null ? (
              <m.PlanView
                title={t('field.plan.detail', { n: detail.number })}
                subtitle={detail.title}
                marks={detail.marks}
                box={detail.box}
                pieces={detail.pieces}
                testId="detail"
                onClose={() => setOpen(null)}
              />
            ) : elevation !== undefined ? (
              <m.PlanView
                title={elevation.title}
                subtitle={null}
                marks={elevation.marks}
                box={elevation.box}
                testId="elevation"
                onClose={() => setOpen(null)}
              />
            ) : null
          }
        </LazyPart>
      ) : null}
    </div>
  );
}

/** EZD-1410: photo pins as markers of radius `r` (model inches); with `onPin` each is a button that opens the pin. */
export function PinMarks({
  pins,
  r,
  onPin,
}: {
  pins: readonly PlanPin[];
  r: number;
  onPin?: ((pin: PlanPin) => void) | undefined;
}): ReactElement {
  const t = useT();
  return (
    <>
      {pins.map((p) => {
        const local = p.source.kind === 'local';
        const open = onPin === undefined ? undefined : () => onPin(p);
        // EZD-2124: where tap circles overlap, the tap opens the pin whose centre is nearer the tap point, not the one
        // drawn last. The circle's own matrix turns the screen point into drawing units (y down) at any zoom or pan.
        // A click with no pointer behind it (keyboard, screen reader) opens this pin.
        const tap =
          onPin === undefined
            ? undefined
            : (e: ReactMouseEvent<SVGGElement>) => {
                const m = e.detail === 0 ? null : (e.currentTarget.querySelector('circle')?.getScreenCTM() ?? null);
                if (m === null) return onPin(p);
                const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
                onPin(pinAt(pins, { x: at.x, y: -at.y }, r * PIN_TAP_RADII) ?? p);
              };
        return (
          <g
            key={p.key}
            className={open === undefined ? styles.pinStill : styles.pin}
            data-testid="photo-pin"
            data-pin={p.key}
            data-state={local ? 'queued' : 'synced'}
            data-x={p.xy.x}
            data-y={p.xy.y}
            {...(open === undefined
              ? { 'aria-hidden': true }
              : {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': t('field.pack.photo.pin'),
                  onClick: tap,
                  onKeyDown: (e: { key: string; preventDefault: () => void }) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    open();
                  },
                })}
          >
            {/* The tap target: at least 44 px across at the opening zoom on a phone (EZD-2124). */}
            <circle
              data-testid="photo-pin-tap"
              cx={p.xy.x}
              cy={-p.xy.y}
              r={r * PIN_TAP_RADII}
              fill="transparent"
              stroke="none"
            />
            <circle
              cx={p.xy.x}
              cy={-p.xy.y}
              r={r}
              fill={local ? 'var(--ez-amber-strong)' : 'var(--ez-cobalt)'}
              stroke="var(--ez-surface)"
              strokeWidth={r / 3}
            />
          </g>
        );
      })}
    </>
  );
}

// The plan's own view: the fitted box, scaled about its middle and panned. One finger drags it, two fingers pinch it
// (S17 "Plan canvas: pinch / two-finger drag"), and the + and − buttons step the zoom.
/** EZD-1406: a tool over the plan: it sees each pointer first (`move` true keeps the plan from panning). */
export type PanTool = {
  down: (e: ReactPointerEvent<SVGSVGElement>, box: ViewBox) => void;
  move: (e: ReactPointerEvent<SVGSVGElement>, box: ViewBox) => boolean;
  up: (e: ReactPointerEvent<SVGSVGElement>, box: ViewBox) => void;
  overlay: (box: ViewBox) => ReactNode;
};

export function PanZoom({
  base,
  label,
  testId,
  tool,
  children,
}: {
  base: ViewBox;
  label: string;
  testId: string;
  tool?: PanTool;
  children: ReactNode;
}): ReactElement {
  const [view, setView] = useState({ scale: 1, dx: 0, dy: 0 });
  const svg = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const w = base.width / view.scale;
  const h = base.height / view.scale;
  const box: ViewBox = {
    x: base.x + base.width / 2 - w / 2 + view.dx,
    y: base.y + base.height / 2 - h / 2 + view.dy,
    width: w,
    height: h,
  };
  const unitsPerPx = () => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return 1;
    // preserveAspectRatio meet: the larger ratio is the one in use.
    return Math.max(w / r.width, h / r.height);
  };
  const zoomBy = (f: number) =>
    setView((v) => ({ ...v, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * f)) }));
  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tool?.down(e, box);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const was = pointers.current.get(e.pointerId);
    if (was === undefined) return;
    const now = { x: e.clientX, y: e.clientY };
    if (tool?.move(e, box)) {
      pointers.current.set(e.pointerId, now);
      return;
    }
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    if (others.length === 1) {
      const o = others[0]!;
      const before = Math.hypot(was.x - o.x, was.y - o.y);
      const after = Math.hypot(now.x - o.x, now.y - o.y);
      if (before > 0) zoomBy(after / before);
    } else if (others.length === 0) {
      const k = unitsPerPx();
      const mx = (now.x - was.x) * k;
      const my = (now.y - was.y) * k;
      if (mx !== 0 || my !== 0) setView((v) => ({ ...v, dx: v.dx - mx, dy: v.dy - my }));
    }
    pointers.current.set(e.pointerId, now);
  };
  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    tool?.up(e, box);
  };
  return (
    <>
      <svg
        ref={svg}
        className={styles.svg}
        role="group"
        aria-label={label}
        data-testid={testId}
        viewBox={viewBoxText(box)}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={onUp}
      >
        {children}
        {tool?.overlay(box)}
      </svg>
      <ZoomButtons onIn={() => zoomBy(ZOOM_STEP)} onOut={() => zoomBy(1 / ZOOM_STEP)} styles={styles} />
    </>
  );
}
