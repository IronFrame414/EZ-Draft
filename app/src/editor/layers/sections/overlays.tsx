// EZD-729 (AC-EZD-729-1; S03 "Layers tab sections: Phase, Overlays, Rooms"; board S03Plan Overlays rows): the
// Overlays section, its icon left of the name as the board's overlay rows: Plumbing, Mechanical, then Dimensions
// (EZD-216, AC-EZD-216-6: its eye hides and shows every dimension). EZD-1916: a registered section, after Phase.
// EZD-902 (S03 "Overlay: Architect DXF (REF, eye)"; vault/build/assumptions/EZD-902.md Settled "S03 Overlay row"):
// with a drawn reference, an "Architect DXF" row with its REF tag and an eye (no lock: the reference is always read
// only). The eye hides the reference drawing and its snaps. Its words are the lazy reference module's (screen
// "reference"), so the editor's first load carries none of them; the row shows once that module is in.
// EZD-3073 (AC-EZD-3073-3; vault/build/assumptions/EZD-3073.md): with a scaled plan PDF or plan image under the plan
// (the editor's underlay part sets `underlay`), an "Underlay" row, built as the Architect DXF row: its name and an eye
// that hides and shows it (no lock: the underlay is never picked). Its name is a set-scale word (office.pdf_scale.,
// which the editor page already sends).
// EZD-3036 (ticket "The old Plumbing and Dimensions overlay rows become the Plumbing and Dimensions layers, not second
// rows"): the Plumbing and Dimensions rows moved to the model layers section (model-layers.tsx); Mechanical, the
// Architect DXF and the Underlay rows stay here as they were.
import type { IconName } from '../../../components/icon/icon-names.generated';
import { Icon } from '../../../components/icon/Icon';
import touch from '../../../styles/touch.module.css';
import { useT } from '../../../lib/messages';
import styles from '../LeftPanel.module.css';
import type { LayerSetting, LayerState } from '../layer-setting';
import { referenceModule } from '../../plan/ReferenceDrawing';
import { LayerControls } from './parts/LayerControls';
import type { LeftPanelSection, SectionContext } from './types';

type Overlay = {
  readonly layer: 'mechanical';
  readonly icon: IconName;
  readonly on: (s: LayerState) => boolean;
  readonly set: (layers: LayerSetting, on: boolean) => void;
};

const OVERLAYS: readonly Overlay[] = [
  {
    layer: 'mechanical',
    icon: 'autorenew',
    on: (s) => s.mechanicalEye,
    set: (l, on) => l.setMechanicalEye(on),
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
        <ReferenceRow layers={layers} reference={layerState.reference} on={layerState.referenceEye} />
        <UnderlayRow layers={layers} underlay={layerState.underlay} on={layerState.underlayEye} />
      </div>
    </>
  );
}

// The row is the reference module's; `reference` is set only once that module is in (plan/ReferenceDrawing.tsx).
function ReferenceRow(props: { layers: SectionContext['layers']; reference: boolean; on: boolean }) {
  const mod = referenceModule.peek();
  if (!props.reference || mod === undefined) return null;
  return <mod.ReferenceOverlayRow layers={props.layers} on={props.on} />;
}

export function UnderlayRow(props: {
  layers: Pick<SectionContext['layers'], 'setUnderlayEye'>;
  underlay: boolean;
  on: boolean;
}) {
  const t = useT();
  if (!props.underlay) return null;
  const { on } = props;
  const name = t('office.pdf_scale.underlay');
  return (
    <div className={`${styles.row} ${on ? '' : styles.off}`} data-testid="layer-row-underlay">
      <Icon name="photo_library" size={18} />
      <span className={styles.name}>{name}</span>
      <button
        type="button"
        className={`${styles.icon} ${touch.target}`}
        data-testid="layer-eye-underlay"
        data-on={on ? 'true' : 'false'}
        aria-pressed={on}
        aria-label={t(on ? 'office.left_panel.hide' : 'office.left_panel.show', { layer: name })}
        onClick={() => props.layers.setUnderlayEye(!on)}
      >
        <Icon name={on ? 'visibility' : 'visibility_off'} size={18} />
      </button>
    </div>
  );
}

export const section: LeftPanelSection = { id: 'overlays', order: 200, Section: OverlaysSection };
