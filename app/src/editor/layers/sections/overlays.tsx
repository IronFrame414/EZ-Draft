// EZD-729 (AC-EZD-729-1; S03 "Layers tab sections: Phase, Overlays, Rooms"; board S03Plan Overlays rows): the
// Overlays section, its icon left of the name as the board's overlay rows: Plumbing, Mechanical, then Dimensions
// (EZD-216, AC-EZD-216-6: its eye hides and shows every dimension). EZD-1916: a registered section, after Phase.
import type { IconName } from '../../../components/icon/icon-names.generated';
import { Icon } from '../../../components/icon/Icon';
import { useT } from '../../../lib/messages';
import styles from '../LeftPanel.module.css';
import type { LayerSetting, LayerState } from '../layer-setting';
import { LayerControls } from './parts/LayerControls';
import type { LeftPanelSection, SectionContext } from './types';

type Overlay = {
  readonly layer: 'plumbing' | 'mechanical' | 'dimensions';
  readonly icon: IconName;
  readonly on: (s: LayerState) => boolean;
  readonly set: (layers: LayerSetting, on: boolean) => void;
};

const OVERLAYS: readonly Overlay[] = [
  {
    layer: 'plumbing',
    icon: 'wash',
    on: (s) => s.plumbingEye,
    set: (l, on) => l.setPlumbingEye(on),
  },
  {
    layer: 'mechanical',
    icon: 'autorenew',
    on: (s) => s.mechanicalEye,
    set: (l, on) => l.setMechanicalEye(on),
  },
  {
    layer: 'dimensions',
    icon: 'straighten',
    on: (s) => s.dimensionsEye,
    set: (l, on) => l.setDimensionsEye(on),
  },
];

function OverlaysSection({ layers, layerState }: SectionContext) {
  const t = useT();
  return (
    <>
      <div className={`${styles.row} ${styles.sectionRow}`}>
        <span className={styles.sectionName}>{t('office.left_panel.section.overlays')}</span>
      </div>
      <div className={styles.list}>
        {OVERLAYS.map((o) => {
          const on = o.on(layerState);
          const name = t(`office.left_panel.layer.${o.layer}`);
          return (
            <div
              key={o.layer}
              className={`${styles.row} ${on ? '' : styles.off}`}
              data-testid={`layer-row-${o.layer}`}
            >
              <Icon name={o.icon} size={18} />
              <span className={styles.name}>{name}</span>
              <LayerControls
                layer={o.layer}
                name={name}
                on={on}
                layers={layers}
                onEye={() => o.set(layers, !on)}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

export const section: LeftPanelSection = { id: 'overlays', order: 200, Section: OverlaysSection };
