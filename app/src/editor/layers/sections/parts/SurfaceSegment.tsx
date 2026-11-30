// EZD-502 (S05 Entry points "left panel segment Ceiling or Both"; S05 Controls "Floor / Ceiling / Both segment";
// board S05Ceiling left panel; AC-EZD-502-1): the segment that tops the left panel for every viewer. EZD-1916: moved
// from LeftPanel.tsx unchanged. EZD-1922 (Q-0799): the kit's segment look, as every Floor / Ceiling / Both style switch.
import { useSyncExternalStore } from 'react';
import { useT } from '../../../../lib/messages';
import touch from '../../../../styles/touch.module.css';
import { PLAN_SURFACES, type PlanSurface, type SurfaceSetting } from '../../../ceiling/surface';
import { SEGMENT_LOOK } from '../../../../components/panel/Tabs';
import styles from '../../LeftPanel.module.css';

const noSubscribe = () => () => {};
const floorShown = () => 'floor' as const;

/** The surface shown now; Floor without a setting. */
export function useShownSurface(surface: SurfaceSetting | undefined): PlanSurface {
  return useSyncExternalStore(
    surface ? surface.subscribe : noSubscribe,
    surface ? () => surface.get().surface : floorShown,
    surface ? () => surface.get().surface : floorShown,
  );
}

export function SurfaceSegment({
  surface,
  shown,
}: {
  surface: SurfaceSetting;
  shown: PlanSurface;
}) {
  const t = useT();
  return (
    <div
      className={`${SEGMENT_LOOK.strip} ${styles.surface}`}
      role="group"
      aria-label={t('office.ceiling.surface.group')}
      data-testid="surface-segment"
    >
      {PLAN_SURFACES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={shown === s}
          className={`${SEGMENT_LOOK.button} ${touch.target}`}
          data-testid={`surface-${s}`}
          onClick={() => surface.setSurface(s)}
        >
          {t(`office.ceiling.surface.${s}`)}
        </button>
      ))}
    </div>
  );
}
