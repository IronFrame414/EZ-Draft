// EZD-218 (S03 Controls left panel; board S03Plan room rows): the room rows of the Layers tab's Rooms section and of
// the Rooms tab; the selected row shows what `children` draws for it. EZD-1916: moved from LeftPanel.tsx unchanged.
import type { ReactElement } from 'react';
import { useT } from '../../../../lib/messages';
import touch from '../../../../styles/touch.module.css';
import type { RoomRow } from '../../rooms';
import styles from '../../LeftPanel.module.css';
import { EmptyState } from '../../../../components/panel/PanelParts';

export function RoomList({
  rows,
  selectedId,
  onPick,
  children,
}: {
  rows: readonly RoomRow[];
  selectedId: string | null;
  onPick: (row: RoomRow) => void;
  children?: (row: RoomRow) => ReactElement | null;
}) {
  const t = useT();
  if (rows.length === 0)
    return (
      <EmptyState size="list" className={styles.none} data-testid="room-list-empty">
        {t('office.left_panel.no_rooms')}
      </EmptyState>
    );
  return (
    <div className={styles.rooms}>
      {rows.map((row) => {
        const selected = selectedId !== null && selectedId.toLowerCase() === row.id.toLowerCase();
        return (
          <div key={row.id}>
            <button
              type="button"
              className={`${styles.room} ${selected ? styles.roomOn : ''} ${touch.target}`}
              data-testid="room-row"
              data-room-id={row.id}
              aria-current={selected ? 'true' : undefined}
              onClick={() => onPick(row)}
            >
              <span className={styles.roomName}>{row.name}</span>
              <span className={styles.area}>
                {t('office.left_panel.area', { area: row.areaSqFt })}
              </span>
            </button>
            {selected && children !== undefined ? children(row) : null}
          </div>
        );
      })}
    </div>
  );
}
