'use client';
// EZD-903 (S11 Decisions 2 "Alignment ... Offset and rotation fields sit in the Files tab"; S11 Files tab; S11
// "Aligned readout"; S11 Permissions; AC-EZD-903-1; vault/build/assumptions/EZD-903.md Settled "What two-point align
// is", "Who may align, lock, undo", "Floor", "Aligned readout"; Q-0781 no board: built in the S11 panel's style): the
// Files tab's alignment. Everyone sees the readout; with Upload references (`align` given) also:
// - the method, 2 points (default) or 1 point;
// - Pick points: the next canvas clicks pick the reference points, then the model points (the prompt names each), and
//   the alignment is worked out (alignment.ts) and saved at once; Cancel stops the pick;
// - Offset X, Offset Y and Rotation, each saved when entered (a typed placement is saved as one point, residual 0);
// - Floor: the floor the reference draws on (the saved one, else the open floor).
// Saves go to the alignment route; no edit lock and no undo (the reference is not model data). A failed save shows
// one line and changes nothing.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { Point } from '@ezdraft/geometry';
import { LengthInput } from '../../components/panel/LengthInput';
import { PanelButton } from '../../components/panel/PanelParts';
import type { ModelStore } from '../../editor/model/model-store';
import type { PlanController } from '../../editor/plan/controller';
import { listFloors, resolveOpenFloor, type FloorChoice } from '../../editor/floors/floors';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import {
  alignedReadout,
  onePointAlignment,
  readRotation,
  readSignedLength,
  rotationText,
  signedLengthText,
  twoPointAlignment,
  type AlignMethod,
  type ReferenceAlignment,
} from './alignment';
import type { ReferenceView } from './reference-view';
import styles from './ReferencePanel.module.css';

export type ReferenceAlign = {
  projectId: string;
  plan: Pick<PlanController, 'pickPoint'>;
  floors: FloorChoice | null;
  // Saves through the route; true when saved. Defaults to the alignment route.
  save?: (alignment: ReferenceAlignment | null, floorId: string | null) => Promise<boolean>;
};

/** PUT /api/projects/{project}/references/{reference}/alignment; true on 200. */
export async function saveAlignment(
  projectId: string,
  referenceId: string,
  alignment: ReferenceAlignment | null,
  floorId: string | null,
): Promise<boolean> {
  try {
    const res = await fetch(`/api/projects/${projectId}/references/${referenceId}/alignment`, {
      method: 'PUT',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alignment, floorId }),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

// The prompts of each step of a pick, in order.
const STEPS: Record<AlignMethod, Array<{ target: 'reference' | 'model'; prompt: MessageKey }>> = {
  two_point: [
    { target: 'reference', prompt: 'office.reference.align_ref_1' },
    { target: 'reference', prompt: 'office.reference.align_ref_2' },
    { target: 'model', prompt: 'office.reference.align_model_1' },
    { target: 'model', prompt: 'office.reference.align_model_2' },
  ],
  one_point: [
    { target: 'reference', prompt: 'office.reference.align_ref_one' },
    { target: 'model', prompt: 'office.reference.align_model_one' },
  ],
};

const noStore = () => () => {};
const noObjects = () => null;

export function AlignmentSection(props: {
  view: ReferenceView;
  align: ReferenceAlign | null;
  store: Pick<ModelStore, 'getState' | 'subscribe'> | null;
}): ReactElement {
  const t = useT();
  const { view, align, store } = props;
  const s = useSyncExternalStore(view.subscribe, view.get, view.get);
  const objects = useSyncExternalStore(
    store?.subscribe ?? noStore,
    store ? () => store.getState().objects : noObjects,
    store ? () => store.getState().objects : noObjects,
  );
  const floors = align?.floors ?? null;
  const chosen = useSyncExternalStore(
    floors?.subscribe ?? noStore,
    floors ? () => floors.getState().chosenId : () => null,
    floors ? () => floors.getState().chosenId : () => null,
  );
  const [method, setMethod] = useState<AlignMethod>(s.alignment?.method ?? 'two_point');
  // The pick under way: the step reached and the points picked so far.
  const [step, setStep] = useState<number | null>(null);
  const picked = useRef<Point[]>([]);
  const cancelPick = useRef<(() => void) | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  useEffect(() => () => cancelPick.current?.(), []);

  const readout = alignedReadout(s.alignment);
  const readoutText =
    readout.key === 'office.reference.not_aligned'
      ? t(readout.key)
      : t(readout.key, readout.params);
  const floorList = objects ? listFloors(objects) : [];
  const openFloor = objects ? resolveOpenFloor(objects, chosen) : null;
  const floorId = s.floorId ?? openFloor;

  const save = async (alignment: ReferenceAlignment | null, floor: string | null) => {
    if (align === null || s.referenceId === null) return;
    const referenceId = s.referenceId;
    const ok = await (align.save ?? ((a, f) => saveAlignment(align.projectId, referenceId, a, f)))(
      alignment,
      floor,
    );
    if (ok) {
      setProblem(null);
      if (view.get().referenceId === referenceId) view.setAlignment(alignment, floor);
    } else setProblem('office.reference.align_failed');
  };

  const stopPick = () => {
    cancelPick.current?.();
    cancelPick.current = null;
    picked.current = [];
    setStep(null);
  };

  const pickFrom = (i: number, m: AlignMethod) => {
    if (align === null) return;
    const steps = STEPS[m];
    setStep(i);
    cancelPick.current = align.plan.pickPoint(steps[i]!.target, (p) => {
      picked.current = [...picked.current, p];
      if (i + 1 < steps.length) {
        pickFrom(i + 1, m);
        return;
      }
      const pts = picked.current;
      cancelPick.current = null;
      picked.current = [];
      setStep(null);
      const rotation = s.alignment?.rotation_deg ?? 0;
      const a =
        m === 'two_point'
          ? twoPointAlignment(pts[0]!, pts[1]!, pts[2]!, pts[3]!)
          : onePointAlignment(pts[0]!, pts[1]!, rotation);
      if (a === null) {
        setProblem('office.reference.align_same_points');
        return;
      }
      void save(a, floorId);
    });
  };

  // A typed offset or rotation: the placement as typed, saved as one point.
  const typed = (
    patch: Partial<Pick<ReferenceAlignment, 'offset_x' | 'offset_y' | 'rotation_deg'>>,
  ) => {
    const base = s.alignment;
    void save(
      {
        method: 'one_point',
        offset_x: base?.offset_x ?? 0,
        offset_y: base?.offset_y ?? 0,
        rotation_deg: base?.rotation_deg ?? 0,
        ...patch,
        residual_in: 0,
      },
      floorId,
    );
  };

  return (
    <div className={styles.align} data-testid="reference-align">
      <span className={styles.lbl}>{t('office.reference.align_title')}</span>
      <div className={styles.fileRow} data-testid="reference-align-readout">
        {readoutText}
      </div>
      {align !== null ? (
        <div className={styles.alignBody}>
          <div
            className={styles.methods}
            role="group"
            aria-label={t('office.reference.align_title')}
          >
            {(['two_point', 'one_point'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`${styles.method} ${touch.target}`}
                aria-pressed={method === m}
                data-testid={`reference-align-method-${m}`}
                disabled={step !== null}
                onClick={() => setMethod(m)}
              >
                {t(
                  m === 'two_point'
                    ? 'office.reference.align_two_points'
                    : 'office.reference.align_one_point',
                )}
              </button>
            ))}
          </div>
          {step === null ? (
            <PanelButton
              size="panel"
              data-testid="reference-align-pick"
              onClick={() => {
                setProblem(null);
                picked.current = [];
                pickFrom(0, method);
              }}
            >
              {t('office.reference.align_pick')}
            </PanelButton>
          ) : (
            <div className={styles.prompt} role="status" data-testid="reference-align-prompt">
              <span>{t(STEPS[method][step]!.prompt)}</span>
              <PanelButton size="panel" data-testid="reference-align-cancel" onClick={stopPick}>
                {t('office.reference.align_cancel')}
              </PanelButton>
            </div>
          )}
          <label className={styles.field}>
            <span>{t('office.reference.offset_x')}</span>
            <LengthInput
              value={signedLengthText(s.alignment?.offset_x ?? 0)}
              data-testid="reference-align-offset-x"
              onText={(text) => {
                const v = readSignedLength(text);
                if (v === null) return 'office.length.refused';
                typed({ offset_x: v });
                return null;
              }}
            />
          </label>
          <label className={styles.field}>
            <span>{t('office.reference.offset_y')}</span>
            <LengthInput
              value={signedLengthText(s.alignment?.offset_y ?? 0)}
              data-testid="reference-align-offset-y"
              onText={(text) => {
                const v = readSignedLength(text);
                if (v === null) return 'office.length.refused';
                typed({ offset_y: v });
                return null;
              }}
            />
          </label>
          <label className={styles.field}>
            <span>{t('office.reference.rotation')}</span>
            <LengthInput
              value={`${rotationText(s.alignment?.rotation_deg ?? 0)}°`}
              data-testid="reference-align-rotation"
              onText={(text) => {
                const v = readRotation(text);
                if (v === null) return 'office.reference.align_bad_rotation';
                typed({ rotation_deg: v });
                return null;
              }}
            />
          </label>
          {floorList.length > 0 ? (
            <label className={styles.field}>
              <span>{t('office.reference.floor')}</span>
              <select
                className={styles.select}
                data-testid="reference-align-floor"
                value={floorId ?? ''}
                onChange={(e) => void save(s.alignment, e.target.value)}
              >
                {floorList.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {problem !== null ? (
            <p className={styles.problem} role="alert" data-testid="reference-align-problem">
              {t(problem)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
