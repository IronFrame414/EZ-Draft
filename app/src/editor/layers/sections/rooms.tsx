// EZD-218 (S03 "Layers tab sections: Phase, Overlays, Rooms"; board S03Plan left panel): the Rooms section, the Rooms
// layer's row (lock and eye) over its room rows; a row selects the room and zooms to it. EZD-1916: a registered
// section, last.
import { useT } from '../../../lib/messages';
import styles from '../LeftPanel.module.css';
import { LayerControls } from './parts/LayerControls';
import { RoomList } from './parts/RoomList';
import type { LeftPanelSection, SectionContext } from './types';

function RoomsSection({ layers, layerState, rows, selectedId, pick }: SectionContext) {
  const t = useT();
  return (
    <>
      <div
        className={`${styles.row} ${styles.sectionRow} ${layerState.roomsEye ? '' : styles.off}`}
        data-testid="layer-row-rooms"
      >
        <span className={styles.sectionName}>{t('office.left_panel.section.rooms')}</span>
        <LayerControls
          layer="rooms"
          name={t('office.left_panel.layer.rooms')}
          on={layerState.roomsEye}
          layers={layers}
          onEye={() => layers.setRoomsEye(!layerState.roomsEye)}
        />
      </div>
      <RoomList rows={rows} selectedId={selectedId} onPick={pick} />
    </>
  );
}

export const section: LeftPanelSection = { id: 'rooms', order: 300, Section: RoomsSection };
