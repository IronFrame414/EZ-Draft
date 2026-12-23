// EZD-3036 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers": "Working views (Plan,
// Elevation, 3D) can show all layers or any combination"; "UI requirements > Screen layout": "Left panel: layers in
// Plan"; AC-EZD-3036-1, -3; vault/build/assumptions/EZD-3036.md): the ten model layers, in the spec's order, one row
// each. A row is a button with the layer's name and an eye; pressed is shown. The header's Show all turns all ten on.
// Plumbing and Dimensions are the old overlay rows (their test ids and locks kept); the other eight have no lock. The
// eyes are the session's shared store (layer-setting.ts attachModelLayers), never saved to the model.
import { MODEL_LAYERS, type ModelLayer } from '@ezdraft/geometry';
import { useSyncExternalStore } from 'react';
import { Icon } from '../../../components/icon/Icon';
import { useT } from '../../../lib/messages';
import touch from '../../../styles/touch.module.css';
import styles from '../LeftPanel.module.css';
import { MODEL_LAYER_NAME_KEYS } from '../model-layer-names';
import type { ModelLayerState } from '../model-layer-state';
import { LockButton } from './parts/LayerControls';
import type { LeftPanelSection, SectionContext } from './types';

// The rows that were the Plumbing and Dimensions overlays keep their ids, their locks and their test ids.
const OVERLAY_LAYERS: ReadonlySet<ModelLayer> = new Set(['plumbing', 'dimensions']);
const lockable = (id: ModelLayer): id is 'plumbing' | 'dimensions' => OVERLAY_LAYERS.has(id);
const rowTestId = (id: ModelLayer) => (lockable(id) ? `layer-row-${id}` : `model-layer-row-${id}`);
const eyeTestId = (id: ModelLayer) => (lockable(id) ? `layer-eye-${id}` : `model-layer-eye-${id}`);

/** A row's press: its eye flips. Display only, never a model edit. */
export const toggleModelLayer = (model: ModelLayerState, id: ModelLayer): void =>
  model.set(id, { visible: !model.get(id).visible });

/** The header's Show all: every one of the ten on. */
export function showAllModelLayers(model: ModelLayerState): void {
  for (const id of MODEL_LAYERS) model.set(id, { visible: true });
}

function ModelLayersSection({ layers }: SectionContext) {
  const t = useT();
  const model = layers.modelLayers();
  // One string of the ten eyes, so the snapshot is stable between changes.
  const read = () => MODEL_LAYERS.map((id) => (model.get(id).visible ? '1' : '0')).join('');
  const bits = useSyncExternalStore(model.subscribe, read, read);
  return (
    <>
      <div className={`${styles.row} ${styles.sectionRow}`}>
        <span className={styles.sectionName}>{t('office.left_panel.section.model_layers')}</span>
        <button
          type="button"
          className={`${styles.showAll} ${touch.target}`}
          data-testid="model-layers-show-all"
          onClick={() => showAllModelLayers(model)}
        >
          {t('office.left_panel.show_all_layers')}
        </button>
      </div>
      <div className={styles.list}>
        {MODEL_LAYERS.map((id, i) => {
          const on = bits[i] === '1';
          const name = t(MODEL_LAYER_NAME_KEYS[id]);
          return (
            <div
              key={id}
              className={`${styles.row} ${on ? '' : styles.off}`}
              data-testid={rowTestId(id)}
            >
              <button
                type="button"
                className={`${styles.layerButton} ${touch.target}`}
                data-testid={eyeTestId(id)}
                data-model-layer={id}
                data-on={on ? 'true' : 'false'}
                aria-pressed={on}
                onClick={() => toggleModelLayer(model, id)}
              >
                <span className={styles.name}>{name}</span>
                <Icon name={on ? 'visibility' : 'visibility_off'} size={18} />
              </button>
              {lockable(id) ? <LockButton layer={id} name={name} layers={layers} /> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

// After Phase (100), before Overlays (200).
export const section: LeftPanelSection = {
  id: 'model-layers',
  order: 150,
  Section: ModelLayersSection,
};
