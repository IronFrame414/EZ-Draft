'use client';
// EZD-3116 (2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item in Plan ... and lists
// in the check results"; audit decision "Code checks (reversal 7)"; AC-EZD-3116-1..4): the check markers on the
// working plan. One marker per object with a failing result in the run shown (check-markers.ts), at the object's plan
// point. They follow the results list: they stay after an edit (the pill reads "Check not run"), a deleted object
// loses its marker, and the next run replaces them all. A working-view overlay only: it reads the model and never
// writes it, and sheets never see it (they draw from the model). Placement is written straight onto the elements at
// mount, on a camera change and on each new drawing list, never through React state (11 rule 4: a pan makes no
// commit); only a change in which objects are marked renders. Nothing here takes a pointer.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { CheckResult, Point } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import type { ModelState } from '../model/model-store';
import type { Objects } from '../model/patches';
import { n } from '../tools/overlay';
import {
  checkMarkerTargets,
  markerPoint,
  presentTargets,
  type CheckMarkerTarget,
} from './check-markers';
import type { PlanCanvasHandle } from './controller';
import styles from './CheckMarkers.module.css';

export type CheckMarkersProps = {
  readonly results: readonly CheckResult[];
  readonly store: {
    getState(): Pick<ModelState, 'objects'>;
    subscribe(listener: () => void): () => void;
  };
  readonly handle: Pick<
    PlanCanvasHandle,
    'modelToScreen' | 'onCameraChange' | 'drawnBounds' | 'onDrawn'
  >;
  /** The object's name as the results list shows it; null for an object not in the model. */
  readonly objectName: (id: string) => string | null;
};

// The marker's head is centred above the point by half its height and the stem (CheckMarkers.module.css: 20 + 6 px),
// so the stem's foot touches the point.
export function markerTransform(x: number, y: number): string {
  return `translate(${n(x)}px, ${n(y)}px) translate(-50%, -100%)`;
}

type MarkerElement = { style: { transform: string }; hidden: boolean };

// Writes each marker's place: hidden when the plan draws nothing of its object (another floor, a hidden phase) or
// it has no point.
export function writeMarkers(
  els: ReadonlyMap<string, MarkerElement>,
  points: ReadonlyMap<string, Point | null>,
  toScreen: (p: Point) => Point,
): void {
  for (const [id, el] of els) {
    const p = points.get(id) ?? null;
    if (p === null) {
      el.hidden = true;
      continue;
    }
    const s = toScreen(p);
    el.hidden = false;
    el.style.transform = markerTransform(s.x, s.y);
  }
}

export function markerPoints(
  ids: Iterable<string>,
  objects: Objects,
  handle: Pick<PlanCanvasHandle, 'drawnBounds'>,
): Map<string, Point | null> {
  const out = new Map<string, Point | null>();
  for (const id of ids) {
    const drawn = handle.drawnBounds === undefined ? undefined : handle.drawnBounds(id);
    // A handle that knows what it draws: an object it draws nothing of gets no marker.
    out.set(id, drawn === null ? null : markerPoint(objects, id, drawn ?? null));
  }
  return out;
}

// Places the markers now, on every camera change (the points kept, only the screen places written) and on each new
// drawing list (an edit, a floor or phase switch: the points worked out again, as the marked objects may have moved).
// Returns the unsubscribe.
export function bindMarkerWrites(
  handle: CheckMarkersProps['handle'],
  store: CheckMarkersProps['store'],
  els: ReadonlyMap<string, MarkerElement>,
): () => void {
  let points = new Map<string, Point | null>();
  const place = () => writeMarkers(els, points, (p) => handle.modelToScreen(p));
  const locate = () => {
    points = markerPoints(els.keys(), store.getState().objects, handle);
    place();
  };
  locate();
  const offCamera = handle.onCameraChange(place);
  const offDrawn = handle.onDrawn !== undefined ? handle.onDrawn(locate) : store.subscribe(locate);
  return () => {
    offCamera();
    offDrawn();
  };
}

const encode = (ts: readonly CheckMarkerTarget[]) =>
  ts.map((t) => `${t.count}\u0000${t.objectId}`).join('\u0001');
const decode = (s: string): CheckMarkerTarget[] =>
  s === ''
    ? []
    : s.split('\u0001').map((part) => {
        const i = part.indexOf('\u0000');
        return { count: Number(part.slice(0, i)), objectId: part.slice(i + 1) };
      });

function Marker({
  target,
  name,
  markerRef,
}: {
  target: CheckMarkerTarget;
  name: string;
  markerRef: (el: HTMLSpanElement | null) => void;
}) {
  const t = useT();
  return (
    <span
      ref={markerRef}
      className={styles.marker}
      role="img"
      aria-label={t('office.check.marker', { name, count: target.count })}
      data-testid="check-marker"
      data-object-id={target.objectId}
      data-count={target.count}
      hidden
    >
      <span className={styles.head} aria-hidden="true">
        {target.count}
      </span>
      <span className={styles.stem} aria-hidden="true" />
    </span>
  );
}

export function CheckMarkers({ results, store, handle, objectName }: CheckMarkersProps) {
  const targets = useMemo(() => checkMarkerTargets(results), [results]);
  // Which marked objects are still in the model, as a string, so an edit that deletes none renders nothing.
  const getSnapshot = useCallback(
    () => encode(presentTargets(targets, store.getState().objects)),
    [targets, store],
  );
  const shownKey = useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
  const shown = useMemo(() => decode(shownKey), [shownKey]);
  const els = useRef(new Map<string, HTMLSpanElement>());

  useEffect(() => bindMarkerWrites(handle, store, els.current), [shown, store, handle]);

  const markerRef = useCallback((id: string, el: HTMLSpanElement | null) => {
    if (el === null) els.current.delete(id);
    else els.current.set(id, el);
  }, []);

  if (shown.length === 0) return null;
  return (
    <div className={styles.layer} data-testid="check-markers">
      {shown.map((m) => (
        <Marker
          key={m.objectId}
          target={m}
          name={objectName(m.objectId) ?? m.objectId}
          markerRef={(el) => markerRef(m.objectId, el)}
        />
      ))}
    </div>
  );
}
