'use client';

// EZD-3154 (spec "Starting a model" item 2: "The image or PDF is placed under the plan at a scale the user sets from
// one known dimension. Walls are ... detected automatically and then confirmed"; AC-EZD-3154-3): starting wall
// detection on a plan image underlay. The user picks Hand sketch or Drawn to scale. Drawn to scale is offered only
// when the underlay has a scale; without one the dialog says so and Set scale sends the user to the set-scale step.
// Before detection starts it shows the read's estimated cost to a member with See company costs, or the no-key
// message (EZD-3155's GET /api/projects/[id]/imports/layout-read). Start detection opens the layout review.
// Rides in the pdf-underlay lazy module, so nothing here is in the editor's first load.
import { Dialog } from 'radix-ui';
import { useEffect, useState, type ReactElement } from 'react';
import { formatUsd } from '../../lib/assistant/cost';
import {
  layoutDetectModes,
  loadLayoutReadInfo,
  startLayoutDetect,
  type LayoutReadInfo,
  type LayoutDetectMode,
} from '../../lib/imports/layout-detect';
import { useT } from '../../lib/messages';
import { appNavigate } from '../../lib/nav/app-navigate';
import type { MessageKey } from '../../server/messages/catalog';
import shell from '../../components/projects/NewProject.module.css';
import { StateButton } from '../../components/states/StateButton';

const MODE_LABEL: Record<LayoutDetectMode, MessageKey> = {
  hand_sketch: 'office.pdf_scale.detect_hand_sketch',
  to_scale: 'office.pdf_scale.detect_to_scale',
};
const MODE_HINT: Record<LayoutDetectMode, MessageKey> = {
  hand_sketch: 'office.pdf_scale.detect_hand_sketch_hint',
  to_scale: 'office.pdf_scale.detect_to_scale_hint',
};

export type LayoutDetectDialogProps = {
  projectId: string;
  sourceFileId: string;
  name: string;
  /** Whether the underlay has a scale (source_file.scale_calibration). */
  hasScale: boolean;
  /** Closes this dialog and opens the set-scale step. */
  onSetScale: () => void;
  onClose: () => void;
  fetchImpl?: typeof fetch;
  /** Opens the layout review; the app's router when not given. */
  navigate?: (href: string) => void;
};

export function LayoutDetectDialog({
  projectId,
  sourceFileId,
  name,
  hasScale,
  onSetScale,
  onClose,
  fetchImpl,
  navigate = appNavigate,
}: LayoutDetectDialogProps): ReactElement {
  const t = useT();
  const modes = layoutDetectModes(hasScale);
  const [mode, setMode] = useState<LayoutDetectMode>(hasScale ? 'to_scale' : 'hand_sketch');
  const [start, setStart] = useState<LayoutReadInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    let live = true;
    void loadLayoutReadInfo(projectId, fetchImpl).then((s) => {
      if (live) setStart(s);
    });
    return () => {
      live = false;
    };
  }, [projectId, fetchImpl]);

  const noKey = start?.aiKey === 'not_set';
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await startLayoutDetect(projectId, sourceFileId, mode, fetchImpl);
    if (r.ok) {
      navigate(`/projects/${projectId}/import/${r.jobId}`);
      return;
    }
    setError(r.messageKey);
    setBusy(false);
  };

  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className={shell.overlay} />
        <Dialog.Content
          data-testid="layout-detect"
          lang={t.language}
          className={shell.content}
          onEscapeKeyDown={() => {
            if (!busy) onClose();
          }}
        >
          <div className={shell.header}>
            <div className={shell.headText}>
              <Dialog.Title className={shell.title}>
                {t('office.pdf_scale.detect_title', { name })}
              </Dialog.Title>
              <Dialog.Description className={shell.subtitle}>
                {t('office.pdf_scale.detect_sub')}
              </Dialog.Description>
            </div>
          </div>
          <div className={shell.body}>
            <fieldset className={shell.field} data-testid="layout-detect-modes">
              <legend>{t('office.pdf_scale.detect_mode')}</legend>
              {modes.map((m) => (
                <label key={m} data-testid="layout-detect-mode" data-mode={m}>
                  <input
                    type="radio"
                    name="layout-detect-mode"
                    value={m}
                    checked={mode === m}
                    disabled={busy}
                    onChange={() => setMode(m)}
                  />{' '}
                  {t(MODE_LABEL[m])}
                  <span className={shell.hint}> {t(MODE_HINT[m])}</span>
                </label>
              ))}
            </fieldset>
            {!hasScale ? (
              <p data-testid="layout-detect-no-scale" className={shell.hint}>
                {t('office.pdf_scale.detect_no_scale')}{' '}
                <StateButton data-testid="layout-detect-set-scale" compact disabled={busy} onClick={onSetScale}>
                  {t('office.pdf_scale.banner_action')}
                </StateButton>
              </p>
            ) : null}
            {noKey ? (
              <p data-testid="layout-read-no-key" role="alert" className={shell.error}>
                {t('error.layout_ai_key_not_set')}
              </p>
            ) : start?.costUsd !== undefined ? (
              <p data-testid="layout-read-cost" className={shell.hint}>
                {t('office.pdf_scale.detect_cost', {
                  cost: formatUsd(Math.round(start.costUsd * 1_000_000)),
                })}
              </p>
            ) : null}
            {error !== null ? (
              <p data-testid="layout-detect-error" role="alert" className={shell.error}>
                {t(error)}
              </p>
            ) : null}
          </div>
          <div className={shell.footer}>
            <span className={shell.spacer} />
            <StateButton data-testid="layout-detect-cancel" disabled={busy} onClick={onClose}>
              {t('office.pdf_scale.detect_cancel')}
            </StateButton>
            <StateButton
              data-testid="layout-detect-start"
              variant="primary"
              className={shell.createButton}
              disabled={busy || noKey}
              onClick={() => void go()}
            >
              {t(busy ? 'office.pdf_scale.detect_starting' : 'office.pdf_scale.detect_start')}
            </StateButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
