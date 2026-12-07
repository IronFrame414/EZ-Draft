'use client';
// EZD-1106 (S08 Controls "Step bar: Angle / Style / Generate | Canvas top | Shows progress. Click a done step to go back
// to it. | Step 1 shows check and chosen angle name when done. Steps 2 and 3 locked until an angle is chosen."; board
// S08Render "Angle · Kitchen, fam rm", "2 Style", "3 Generate"; AC-EZD-1106-1): the canvas's step bar. A locked step
// is aria-disabled and its press does nothing.
import { useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { goToStep, STEPS, stepStates, type RenderSetupState, type StepId } from './angle';
import styles from './RenderSetup.module.css';

const LABEL: Record<StepId, MessageKey> = {
  angle: 'office.render_setup.step.angle',
  style: 'office.render_setup.step.style',
  generate: 'office.render_setup.step.generate',
};

export function useSetup(setup: ValueStore<RenderSetupState>): RenderSetupState {
  return useSyncExternalStore(setup.subscribe, setup.get, setup.get);
}

export function StepBar({
  setup,
  angleName,
}: {
  setup: ValueStore<RenderSetupState>;
  angleName: string | null;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const states = stepStates(state);
  return (
    <ol
      className={styles.steps}
      aria-label={t('office.render_setup.steps')}
      data-testid="render-steps"
    >
      {STEPS.map((id, i) => {
        const s = states[id];
        const chosen = id === 'angle' && state.angle !== null;
        return (
          <li key={id} className={styles.step}>
            <button
              type="button"
              className={styles.stepButton}
              data-testid={`render-step-${id}`}
              data-state={s}
              aria-disabled={s === 'locked' ? true : undefined}
              aria-current={s === 'current' ? 'step' : undefined}
              onClick={() => {
                if (s !== 'locked') setup.set(goToStep(setup.get(), id));
              }}
            >
              <span className={styles.stepMark} data-done={chosen ? true : undefined}>
                {chosen ? <Icon name="check" size={14} /> : i + 1}
              </span>
              {t(LABEL[id])}
              {chosen && angleName !== null ? (
                <span className={styles.stepName} data-testid="render-step-angle-name">
                  · {angleName}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
