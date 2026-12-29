// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room. A wall
// picker and previous and next buttons switch walls"; "UI requirements > Screen layout": "Left panel: ... walls and
// layers in Elevation"; AC-EZD-3043-2, -3, -5): the Elevation screen's two parts.
// - The left panel is the wall picker: one button per face (elevationFaces, by wall number then side), the shown one
//   marked current.
// - The canvas has Previous and Next, which step through the list and wrap at its ends, the face's name between them,
//   and the face's drawing: for now the wall's outline at its inside length by its height, in elevation inches (x left
//   to right for the viewer, EZD-3016; y up from the floor). Openings, cabinets, devices and dimensions are EZD-3044
//   to EZD-3047.
// - EZD-3046: the face's devices at true height (faceDevices: each symbol centred on its offset for the viewer and its
//   height to centre), grouped under their model layer (Electrical, Lighting, Plumbing; Demo for a demo device) so
//   the layer panel can hide a group. A demo device's lines are dashed (the demo style).
// - EZD-3044: the face's wall outline (its top cut under a slope), floor line, openings and the room's ceiling outline
//   (wallFaceElevation). The drawing's box grows to the highest point drawn (a tray or a vault's ridge). A demo wall
//   or opening is dashed.
// - Both read the face the page holds (FeaturePage.elevationFace, set by a pick, a step or openElevation); a held face
//   that is no longer in the list shows the first one. A level with no wall faces shows the empty state.
// Words (labels, empty state) are in vault/build/assumptions/EZD-3043.md.
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import type { DrawingItem, ModelLayer } from '@ezdraft/geometry/drawing';
import {
  elevationFaces,
  faceDevices,
  wallFaceElevation,
  type ElevationFace,
  type FaceElevation,
  type FaceDevice,
} from '@ezdraft/geometry/elevations';
import { useMemo, type ReactElement } from 'react';
import type { EditorFeatureContext } from '../../editor/features/types';
import { resolveOpenFloor } from '../../editor/floors/floors';
import type { Objects } from '../../editor/model/patches';
import type { ElevationFaceRef } from '../../editor/shared/feature-page';
import { useStoreValue } from '../../editor/shared/use-store-value';
import { useT } from '../../lib/messages';
import styles from './ElevationView.module.css';

export type ElevationPartName = 'panel' | 'canvas';

/** The feature's props: the part and the feature context (the feature draws a part only once ready, with a page). */
export type ElevationPartInput = {
  readonly part: ElevationPartName;
  readonly ctx: EditorFeatureContext;
};

// The drawing's margin around the outline, inches.
const MARGIN_IN = 12;

// Every object of the model that parses, in model order.
function modelObjects(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

const sameFace = (f: ElevationFace, ref: ElevationFaceRef) =>
  f.side === ref.side && f.wallId.toLowerCase() === ref.wallId.toLowerCase();

/** The faces of the open floor, the index of the one shown (0 when none is held or the held one is gone), and the model. */
function useFaces(ctx: EditorFeatureContext): {
  faces: ElevationFace[];
  at: number;
  model: readonly ModelObject[];
} {
  const store = ctx.ready?.controllers.routed ?? null;
  const objects = useStoreValue(store, (s) => s.getState().objects, null);
  const chosenFloor = useStoreValue(ctx.floors, (f) => f.getState().chosenId, null);
  const held = useStoreValue(ctx.page?.elevationFace, (v) => v.get(), null);
  const { faces, model } = useMemo(() => {
    if (objects === null) return { faces: [], model: [] };
    const all = modelObjects(objects);
    const level = resolveOpenFloor(objects, chosenFloor);
    return { faces: level === null ? [] : elevationFaces(all, level), model: all };
  }, [objects, chosenFloor]);
  const found = held === null ? -1 : faces.findIndex((f) => sameFace(f, held));
  return { faces, at: found < 0 ? 0 : found, model };
}

function useFaceLabel(): (face: ElevationFace) => string {
  const t = useT();
  return (face) =>
    face.number === null
      ? t('office.elevation_view.face_unnumbered', { room: face.roomName })
      : t('office.elevation_view.face', { number: face.number, room: face.roomName });
}

/** The index `by` steps from `at` in a list of `n`, wrapping at both ends. */
export const stepIndex = (at: number, by: 1 | -1, n: number): number => (at + by + n) % n;

const choose = (ctx: EditorFeatureContext, face: ElevationFace) =>
  ctx.page?.elevationFace.set({ wallId: face.wallId, side: face.side });

// Model inches per point of a symbol's letters (the symbol library's default).
const MODEL_IN_PER_PT = 0.5;
// The layers devices fall under, in the spec's order.
const DEVICE_LAYERS: readonly ModelLayer[] = ['demo', 'electrical', 'lighting', 'plumbing'];

// One drawing item of a symbol, in the y-up group. Text is turned back upright about its point.
function Item({ item }: { item: DrawingItem }): ReactElement | null {
  const cls = item.layer === 'demo' ? `${styles.symbol} ${styles.demo}` : styles.symbol;
  switch (item.kind) {
    case 'line':
      return (
        <line
          className={cls}
          x1={item.from.x}
          y1={item.from.y}
          x2={item.to.x}
          y2={item.to.y}
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'arc':
      // The library's elevation marks use full circles only.
      return (
        <circle
          className={cls}
          cx={item.center.x}
          cy={item.center.y}
          r={item.radius}
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'fill':
      return (
        <polygon
          className={styles.symbolFill}
          points={item.points.map((p) => `${p.x},${p.y}`).join(' ')}
        />
      );
    case 'text':
      return (
        <text
          className={styles.symbolText}
          x={item.at.x}
          y={-item.at.y}
          transform="scale(1 -1)"
          fontSize={item.sizePt * MODEL_IN_PER_PT}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {item.text}
        </text>
      );
    default:
      return null;
  }
}

function Devices({ devices }: { devices: readonly FaceDevice[] }): ReactElement {
  return (
    <>
      {DEVICE_LAYERS.map((layer) => {
        const on = devices.filter((d) => d.layer === layer);
        if (on.length === 0) return null;
        return (
          <g key={layer} data-testid="elevation-layer" data-layer={layer}>
            {on.map((d) => (
              <g
                key={d.objectId}
                data-testid="elevation-device"
                data-object-id={d.objectId}
                data-x={d.center.x}
                data-y={d.center.y}
                data-status={d.items[0]?.layer}
              >
                {d.items.map((item, i) => (
                  <Item key={i} item={item} />
                ))}
              </g>
            ))}
          </g>
        );
      })}
    </>
  );
}

const pointsOf = (pts: readonly { x: number; y: number }[]) =>
  pts.map((p) => `${p.x},${p.y}`).join(' ');

// The wall outline, the floor line, the openings and the ceiling outline (with its soffits), in the y-up group.
function FaceDrawing({ e }: { e: FaceElevation }): ReactElement {
  const wallDemo = e.items.some((i) => i.objectId === e.wallId && i.layer === 'demo');
  const soffitIds = new Set(e.ceiling?.soffits.map((s) => s.soffitId.toLowerCase()) ?? []);
  return (
    <>
      <polygon
        className={wallDemo ? `${styles.outline} ${styles.demo}` : styles.outline}
        points={pointsOf(e.outline)}
        vectorEffect="non-scaling-stroke"
        data-testid="elevation-outline"
        data-width={e.insideLength}
        data-height={e.height}
      />
      <line
        className={styles.floor}
        x1={e.floorLine.from.x}
        y1={e.floorLine.from.y}
        x2={e.floorLine.to.x}
        y2={e.floorLine.to.y}
        vectorEffect="non-scaling-stroke"
        data-testid="elevation-floor"
      />
      {e.openings.map((o) => (
        <g
          key={o.objectId}
          data-testid="elevation-opening"
          data-object-id={o.objectId}
          data-kind={o.kind}
          data-status={o.status}
          data-x0={o.x0}
          data-x1={o.x1}
          data-y0={o.y0}
          data-y1={o.y1}
        >
          {o.items.map((item, i) => (
            <Item key={i} item={item} />
          ))}
        </g>
      ))}
      {e.ceiling === null ? null : (
        <g data-testid="elevation-ceiling" data-kind={e.ceiling.kind}>
          <polyline
            className={styles.ceiling}
            points={pointsOf(e.ceiling.profile)}
            vectorEffect="non-scaling-stroke"
            data-testid="elevation-ceiling-line"
            data-points={pointsOf(e.ceiling.profile)}
          />
          {e.items
            .filter((i) => soffitIds.has(i.objectId.toLowerCase()))
            .map((item, i) => (
              <Item key={i} item={item} />
            ))}
        </g>
      )}
    </>
  );
}

function ElevationPanel({ ctx }: { ctx: EditorFeatureContext }): ReactElement {
  const t = useT();
  const label = useFaceLabel();
  const { faces, at } = useFaces(ctx);
  return (
    <nav
      className={styles.panel}
      aria-labelledby="elevation-walls-label"
      data-testid="elevation-picker"
    >
      <h2 className={styles.label} id="elevation-walls-label">
        {t('office.elevation_view.walls')}
      </h2>
      <ul className={styles.list}>
        {faces.map((f, i) => (
          <li key={`${f.wallId}:${f.side}`}>
            <button
              type="button"
              className={styles.face}
              aria-current={i === at ? 'true' : undefined}
              data-testid="elevation-face"
              data-wall-id={f.wallId}
              data-side={f.side}
              onClick={() => choose(ctx, f)}
            >
              {label(f)}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ElevationCanvas({ ctx }: { ctx: EditorFeatureContext }): ReactElement {
  const t = useT();
  const label = useFaceLabel();
  const { faces, at, model } = useFaces(ctx);
  const face = faces[at];
  const devices = useMemo(
    () => (face === undefined ? [] : faceDevices(model, face)),
    [model, face],
  );
  const drawing = useMemo(
    () => (face === undefined ? null : wallFaceElevation(model, face.wallId, face.side)),
    [model, face],
  );
  if (face === undefined) {
    return (
      <section className={styles.screen} data-testid="elevation-screen" data-state="empty">
        <p className={styles.empty} data-testid="elevation-empty">
          {t('office.elevation_view.empty')}
        </p>
      </section>
    );
  }
  const step = (by: 1 | -1) => choose(ctx, faces[stepIndex(at, by, faces.length)]!);
  const name = label(face);
  const L = face.insideLength;
  // The drawing's top: the highest point drawn (a tray or a vault rises over the wall's height).
  const H = Math.max(face.height, drawing?.top ?? 0);
  return (
    <section className={styles.screen} data-testid="elevation-screen" data-state="face">
      <div className={styles.head}>
        <button
          type="button"
          className={styles.step}
          data-testid="elevation-previous"
          onClick={() => step(-1)}
        >
          {t('office.elevation_view.previous')}
        </button>
        <h2 className={styles.title} data-testid="elevation-title" aria-live="polite">
          {name}
        </h2>
        <button
          type="button"
          className={styles.step}
          data-testid="elevation-next"
          onClick={() => step(1)}
        >
          {t('office.elevation_view.next')}
        </button>
      </div>
      <div className={styles.drawing}>
        <svg
          className={styles.svg}
          role="img"
          aria-label={t('office.elevation_view.drawing', { face: name })}
          viewBox={`${-MARGIN_IN} ${-MARGIN_IN} ${L + 2 * MARGIN_IN} ${H + 2 * MARGIN_IN}`}
          preserveAspectRatio="xMidYMid meet"
          data-testid="elevation-drawing"
          data-wall-id={face.wallId}
          data-side={face.side}
        >
          {/* Elevation inches with y up from the floor. */}
          <g transform={`translate(0 ${H}) scale(1 -1)`}>
            {drawing === null ? null : <FaceDrawing e={drawing} />}
            <Devices devices={devices} />
          </g>
        </svg>
      </div>
    </section>
  );
}

export function ElevationPart({ part, ctx }: ElevationPartInput): ReactElement | null {
  if (!ctx.ready || !ctx.page) return null;
  return part === 'panel' ? <ElevationPanel ctx={ctx} /> : <ElevationCanvas ctx={ctx} />;
}
