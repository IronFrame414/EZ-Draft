'use client';
// EZD-1410 (S17 Tab: Photo "Camera capture, then tap the plan to pin, then add a note. Hidden without Photo notes";
// Layout "Main canvas (per tab): ... photo content; layers button top right; zoom control bottom right; hint bottom
// left"; States "Offline: ... photos ... queue as offline_change and sync on reconnect"; S17 Decision 8 "Photo
// capture-then-pin"; Q-0781 no board; vault/build/assumptions/EZD-1410.md Settled "Capture and pin", "Wording for
// Josh"): the Photo tab, loaded on its first tap (LazyPart.tsx). Take photo opens the camera (a file input with
// `capture`); then a tap on the plan places the pin (a second tap moves it); then an optional note; Save pin queues a
// photo_pin field action with its photo (EZD-1402), which sends at once when online and on reconnect when not. The
// photo is taken in as JPEG, PNG or HEIC; a HEIC, or a JPEG or PNG over the 5 MB the media bucket takes, is made a
// smaller JPEG first, in the photo worker (photo-pins.ts photoIntake).
import { useId, useRef, useState, type ReactElement } from 'react';
import { useFieldSync } from '../components/outbox/OutboxDrain';
import { Icon } from '../components/icon/Icon';
import { useToast } from '../components/states/ToastProvider';
import {
  PHOTO_MAX_JPEG_BYTES,
  sniffPhotoKind,
  type PhotoJob,
  type PhotoJobResult,
  type PhotoKind,
} from '../lib/assistant/photo-rules';
import { useT } from '../lib/messages';
import { FIELD_NOTE_MAX_CHARS, type FieldPhotoExt, type NewFieldAction } from '../lib/outbox/field-action';
import type { FieldSync } from '../lib/outbox/field-sync';
import type { MessageKey } from '../server/messages/catalog';
import { ALL_ROOMS } from './pack-view';
import { LayersButton } from './PlanPanel';
import { MarkSvg, viewBoxOf } from './plan/DrawingSvg';
import { PLAN_MARGIN_IN, PanZoom, PinMarks, shownMarks, type PanTool } from './plan/FieldPlan';
import planCanvas from './plan/FieldPlan.module.css';
import type { FieldLayer } from './plan-layers';
import {
  PIN_PHOTO_ACCEPT,
  photoIntake,
  photoPinOps,
  pinRadius,
  pinsOn,
  screenToModel,
  type ModelPt,
  type PlanPin,
} from './photo-pins';
import type { FieldPack } from './types';
import styles from './PhotoPanel.module.css';

// Makes a photo a JPEG within the media bucket's limit: { ok: false } when it cannot.
export type PhotoShrinker = (file: Blob, kind: PhotoKind) => Promise<{ ok: true; jpeg: Blob } | { ok: false }>;

// The photo worker the office assistant uses (workers/assistant-photo.worker.ts: native decode, heic-to for a HEIC the
// browser cannot read, a JPEG of at most PHOTO_MAX_JPEG_BYTES), one per photo, ended when it answers.
const workerShrink: PhotoShrinker = (file, kind) =>
  new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../workers/assistant-photo.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve({ ok: false });
      return;
    }
    const done = (r: { ok: true; jpeg: Blob } | { ok: false }) => {
      worker.terminate();
      resolve(r);
    };
    worker.onmessage = (e: MessageEvent<PhotoJobResult>) =>
      done(e.data.ok ? { ok: true, jpeg: e.data.jpeg } : { ok: false });
    worker.onerror = () => done({ ok: false });
    worker.onmessageerror = () => done({ ok: false });
    const job: PhotoJob = { id: 1, file, kind };
    worker.postMessage(job);
  });

/** A HEIC, or a JPEG or PNG over the bucket's limit, as a JPEG within it; 'type' when the bytes are not a photo. */
async function shrinkPhoto(file: Blob, shrink: PhotoShrinker): Promise<{ ok: true; jpeg: Blob } | { ok: false; problem: 'type' | 'unreadable' }> {
  let kind: PhotoKind | null;
  try {
    kind = sniffPhotoKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  } catch {
    return { ok: false, problem: 'unreadable' };
  }
  if (kind === null) return { ok: false, problem: 'type' };
  try {
    const r = await shrink(file, kind);
    if (!r.ok || r.jpeg.size === 0 || r.jpeg.size > PHOTO_MAX_JPEG_BYTES) return { ok: false, problem: 'unreadable' };
    return r;
  } catch {
    return { ok: false, problem: 'unreadable' };
  }
}

// A finger that moves less than this many pixels between press and lift is a tap (as the Measure tab).
const TAP_SLOP_PX = 8;
const lower = (s: string) => s.toLowerCase();

// sent: queued with the network on (it goes now); queued: kept on this phone until the network is back; failed: the
// phone could not keep it.
export type PinSaveResult = 'sent' | 'queued' | 'failed';
export type PinSave = (action: NewFieldAction) => Promise<PinSaveResult>;

export type Photo = { blob: Blob; ext: FieldPhotoExt; name: string };
type Problem = 'type' | 'size' | 'unreadable' | 'failed';
const PROBLEM: Record<Problem, MessageKey> = {
  type: 'field.pack.photo.type',
  size: 'field.pack.photo.size',
  unreadable: 'field.pack.photo.unreadable',
  failed: 'field.pack.measure.send_failed',
};

export function PhotoPanel({
  pack,
  projectId,
  room,
  layers,
  onToggle,
  pins,
  save,
  shrink,
  initial,
  fieldSync,
}: {
  pack: FieldPack;
  projectId: string;
  room: string;
  layers: ReadonlySet<FieldLayer>;
  onToggle: (layer: FieldLayer) => void;
  // The pins already placed (drawn while the Photo pins switch is on).
  pins: readonly PlanPin[];
  // Tests give the queue; the app queues through the field sender (useFieldSync).
  save?: PinSave;
  // Tests give the shrinker; the app uses the photo worker.
  shrink?: PhotoShrinker;
  // Tests open a later step as drawn: a photo taken, and the pin placed or not.
  initial?: { photo: Photo; at: ModelPt | null };
  // The screen's field sender, started with the page (so a tab opened just before the network drops still queues);
  // left out, the panel starts its own.
  fieldSync?: FieldSync | null;
}): ReactElement {
  const t = useT();
  const toast = useToast();
  const own = useFieldSync();
  const sync = fieldSync ?? own;
  const noteId = useId();
  const file = useRef<HTMLInputElement | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(initial?.photo ?? null);
  const [at, setAt] = useState<ModelPt | null>(initial?.at ?? null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const queue: PinSave = async (action) => {
    if (sync === null) return 'failed';
    try {
      await sync.add(action);
    } catch {
      return 'failed';
    }
    return globalThis.navigator?.onLine === false ? 'queued' : 'sent';
  };

  const pick = async (f: File | undefined) => {
    if (f === undefined) return;
    setProblem(null);
    const intake = photoIntake(f);
    if (intake.kind === 'problem') return setProblem(intake.problem);
    if (intake.kind === 'direct') {
      setPhoto({ blob: f, ext: intake.ext, name: f.name });
      return;
    }
    setBusy(true);
    const r = await shrinkPhoto(f, shrink ?? workerShrink);
    setBusy(false);
    if (!r.ok) return setProblem(r.problem);
    setPhoto({ blob: r.jpeg, ext: 'jpg', name: f.name });
  };

  const run = () => {
    if (photo === null || at === null || busy) return;
    setBusy(true);
    setProblem(null);
    const action: NewFieldAction = {
      projectId,
      kind: 'photo_pin',
      ops: photoPinOps(pack.issueId, room, at, note),
      photo: { blob: photo.blob, ext: photo.ext },
    };
    void (save ?? queue)(action)
      .catch((): PinSaveResult => 'failed')
      .then((r) => {
        setBusy(false);
        if (r === 'failed') return setProblem('failed');
        setPhoto(null);
        setAt(null);
        setNote('');
        toast.show({
          message: r === 'queued' ? 'field.pack.measure.queued' : 'field.pack.photo.saved',
          tone: r === 'queued' ? 'neutral' : 'success',
        });
      });
  };

  const plan = pack.model?.plan;
  const chosen = plan === undefined || room === ALL_ROOMS ? undefined : plan.rooms.find((r) => lower(r.id) === lower(room));
  const level = chosen?.level ?? plan?.firstLevel ?? null;
  const floor = plan?.floors.find((f) => level !== null && lower(f.level) === lower(level));
  const items = floor === undefined ? [] : shownMarks(floor.items, layers);
  const fit = chosen?.box ?? floor?.bounds ?? null;
  const base = fit === null ? null : viewBoxOf(fit, PLAN_MARGIN_IN);

  // A one-finger tap places (or moves) the pin once there is a photo; a drag pans and two fingers pinch, as the plan.
  const press = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const fingers = useRef(new Set<number>());
  const tool: PanTool = {
    down(e) {
      fingers.current.add(e.pointerId);
      press.current =
        fingers.current.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false } : null;
    },
    move(e) {
      const p = press.current;
      if (p !== null && p.id === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP_PX)
        p.moved = true;
      return false;
    },
    up(e, box) {
      fingers.current.delete(e.pointerId);
      const p = press.current;
      if (p === null || p.id !== e.pointerId) return;
      press.current = null;
      if (e.type !== 'pointerup' || p.moved || photo === null) return;
      setAt(screenToModel(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), box));
    },
    overlay: () =>
      at === null || base === null ? null : (
        <circle
          className={styles.draft}
          cx={at.x}
          cy={-at.y}
          r={pinRadius(base)}
          strokeWidth={pinRadius(base) / 3}
          data-testid="photo-pin-draft"
          data-x={at.x}
          data-y={at.y}
        />
      ),
  };

  const hint =
    photo === null ? null : at === null ? t('field.pack.photo.place_hint') : null;

  return (
    <div className={styles.panel} data-testid="photo-panel" data-step={photo === null ? 'take' : at === null ? 'place' : 'note'}>
      <div className={styles.canvasWrap}>
        <div className={planCanvas.canvas} data-testid="field-plan-canvas">
          {base === null || plan === undefined ? (
            <p className={planCanvas.empty}>{t('field.plan.no_drawing')}</p>
          ) : (
            <PanZoom
              key={`${room}|${level ?? ''}`}
              base={base}
              label={t('field.plan.drawing')}
              testId="photo-svg"
              tool={tool}
            >
              {items.map((item, i) => (
                <MarkSvg key={i} m={item} />
              ))}
              {layers.has('photo_pins') ? <PinMarks pins={pinsOn(pins, plan, level)} r={pinRadius(base)} /> : null}
            </PanZoom>
          )}
        </div>
        <div className={styles.layersAt}>
          <LayersButton layers={layers} onToggle={onToggle} />
        </div>
        {hint !== null ? (
          <p className={styles.hint} data-testid="photo-hint">
            {hint}
          </p>
        ) : null}
      </div>
      <section className={styles.steps} aria-label={t('field.pack.tab.photo')}>
        <button
          type="button"
          className={styles.button}
          data-testid="photo-take"
          data-photo={photo === null ? 'none' : 'taken'}
          disabled={busy}
          aria-busy={busy}
          onClick={() => file.current?.click()}
        >
          <Icon name={photo === null ? 'photo_camera' : 'check'} size={18} />
          <span className={styles.name}>{photo === null || photo.name === '' ? t('field.pack.photo.take') : photo.name}</span>
        </button>
        <input
          ref={file}
          type="file"
          accept={PIN_PHOTO_ACCEPT}
          capture="environment"
          hidden
          data-testid="photo-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void pick(f);
          }}
        />
        {photo !== null && at !== null ? (
          <>
            <div className={styles.fieldRow}>
              <label className={styles.fieldLabel} htmlFor={noteId}>
                {t('field.pack.photo.note')}
              </label>
              <input
                id={noteId}
                className={styles.field}
                type="text"
                autoComplete="off"
                maxLength={FIELD_NOTE_MAX_CHARS}
                data-testid="photo-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              data-testid="photo-save"
              disabled={busy}
              onClick={run}
            >
              <Icon name="check" size={18} />
              {t('field.pack.photo.save')}
            </button>
          </>
        ) : null}
        {problem !== null ? (
          <p className={styles.error} role="alert" data-testid="photo-error">
            {t(PROBLEM[problem])}
          </p>
        ) : null}
      </section>
    </div>
  );
}
