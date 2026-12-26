// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room. A wall
// picker and previous and next buttons switch walls"; "UI requirements > Screen layout": "Left panel: ... walls and
// layers in Elevation"; AC-EZD-3043-2, -3, -5): the Elevation screen's two parts.
// - The left panel is the wall picker: one button per face (elevationFaces, by wall number then side), the shown one
//   marked current.
// - The canvas has Previous and Next, which step through the list and wrap at its ends, the face's name between them,
//   and the face's drawing: for now the wall's outline at its inside length by its height, in elevation inches (x left
//   to right for the viewer, EZD-3016; y up from the floor). Openings, cabinets, devices and dimensions are EZD-3044
//   to EZD-3047.
// - Both read the face the page holds (FeaturePage.elevationFace, set by a pick, a step or openElevation); a held face
//   that is no longer in the list shows the first one. A level with no wall faces shows the empty state.
// Words (labels, empty state) are in vault/build/assumptions/EZD-3043.md.
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { elevationFaces, type ElevationFace } from '@ezdraft/geometry/elevations';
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

/** The faces of the open floor and the index of the one shown (0 when none is held or the held one is gone). */
function useFaces(ctx: EditorFeatureContext): { faces: ElevationFace[]; at: number } {
  const store = ctx.ready?.controllers.routed ?? null;
  const objects = useStoreValue(store, (s) => s.getState().objects, null);
  const chosenFloor = useStoreValue(ctx.floors, (f) => f.getState().chosenId, null);
  const held = useStoreValue(ctx.page?.elevationFace, (v) => v.get(), null);
  const faces = useMemo(() => {
    if (objects === null) return [];
    const level = resolveOpenFloor(objects, chosenFloor);
    return level === null ? [] : elevationFaces(modelObjects(objects), level);
  }, [objects, chosenFloor]);
  const found = held === null ? -1 : faces.findIndex((f) => sameFace(f, held));
  return { faces, at: found < 0 ? 0 : found };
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
  const { faces, at } = useFaces(ctx);
  const face = faces[at];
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
  const H = face.height;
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
            <rect
              className={styles.outline}
              x={0}
              y={0}
              width={L}
              height={H}
              vectorEffect="non-scaling-stroke"
              data-testid="elevation-outline"
              data-width={L}
              data-height={H}
            />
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
