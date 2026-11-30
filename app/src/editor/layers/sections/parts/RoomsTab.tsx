// EZD-218 (S03 "Rooms lists the rooms and edits the one selected alone"), EZD-729 and EZD-229 (11 Budgets): the Rooms
// tab's body; the selected room shows its fields once the lazy room-fields module is in (none while it downloads).
// EZD-1916: moved from LeftPanel.tsx unchanged.
import type { ModelStore } from '../../../model/model-store';
import type { roomFieldsModule } from '../../room-fields-module';
import type { RoomRow } from '../../rooms';
import styles from '../../LeftPanel.module.css';
import { RoomList } from './RoomList';

export function RoomsTab({
  rows,
  selectedId,
  pick,
  fields,
  canEdit,
  store,
  projectId,
}: {
  rows: readonly RoomRow[];
  selectedId: string | null;
  pick: (row: RoomRow) => void;
  fields: ReturnType<typeof roomFieldsModule.peek>;
  canEdit: boolean;
  store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
  projectId: string | undefined;
}) {
  return (
    <div className={styles.body} role="tabpanel" data-testid="left-panel-rooms">
      <RoomList rows={rows} selectedId={selectedId} onPick={pick}>
        {(row) =>
          fields === undefined ? null : (
            <fields.RoomFields
              row={row}
              canEdit={canEdit}
              store={store}
              {...(projectId !== undefined ? { projectId } : {})}
            />
          )
        }
      </RoomList>
    </div>
  );
}
