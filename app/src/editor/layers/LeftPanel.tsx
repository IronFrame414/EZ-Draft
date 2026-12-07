'use client';
// EZD-218 (S03 Controls — left panel; board S03Plan left panel; S03 Decisions "The layer filter is a lock icon on each
// layer row"; Q-0673 (c) tabs Layers and Rooms only until EZD-122; Q-0674 (b) no Overlays section while no overlay kind
// exists; Q-0675 (a) lock look; 05 Q-0664 "Views and permissions"; AC-EZD-218-1 to -5): the plan editor's left panel.
// Layers shows the Phase rows and the Rooms layer with its rooms; Rooms lists the rooms and edits the one selected
// alone. Eyes and locks are the device session's (LayerSetting); room edits are one model edit each.
// EZD-729 (AC-EZD-729-1; S03 "Layers tab sections: Phase, Overlays, Rooms"; board S03Plan Overlays rows): the Overlays
// section with the Plumbing row, its icon left of the name as the board's overlay rows. The room fields load lazily
// (`roomFieldsModule`, 11 Budgets) when the Rooms tab is opened (a failed download is tried again on the next open);
// none show while it downloads.
// EZD-216 (S03 Controls — left panel "Overlay: Dimensions (eye)"; board S03Plan Overlays row "Dimensions" with the
// straighten icon; AC-EZD-216-6): the Dimensions row, after Mechanical; its eye hides and shows every dimension.
// EZD-122 (Q-0673 (c) "Layers and Rooms only until EZD-122"; S03 "tabs Layers, Rooms, Versions"; board S20; S20 Entry
// points; AC-EZD-122-2, -8): the Versions tab, shown when the editor passes its content. The editor may hold the tab
// (`tab`, `onTab`), so the header's version text can open Versions.
// EZD-502 (S05 Entry points "left panel segment Ceiling or Both"; S05 Controls "Floor / Ceiling / Both segment ...
// Available in view only"; board S05Ceiling left panel; AC-EZD-502-1): the segment tops the panel for every viewer; on
// Ceiling or Both the floor tabs give way to the ceiling sections, which arrive with EZD-503, EZD-508 to EZD-510.
// EZD-601 (S06 Entry points "Left panel tabs Circuits / Devices / Panel once in electrical mode"; S06 Layout): in
// electrical mode, on the floor, the editor passes the electrical panel, which takes the floor tabs' place.
// EZD-508 (S05 Controls "Fixture schedule rows"; AC-EZD-508-1): on Ceiling or Both the body shows what the editor
// passes as `ceiling`, the fixture schedule (loaded with the RCP drawing, 11 Budgets).
// EZD-1916 (editor plan 5.3 "layers/sections/"; AC-EZD-1916-1): the Layers tab maps the registered sections
// (sections/index.generated.ts: Phase, Overlays, Rooms); the ceiling, electrical and versions content and the segment's
// setting arrive from their features (features/ceiling.tsx, electrical.tsx, versions.tsx leftPanelProps).
// EZD-904 (S11 Layout; EZD-904.md Settled "Reference mode shell"): in reference mode the reference panel takes the
// floor tabs' place, after electrical mode.
import type { FloorChoice } from '../floors/floors';
import { useChosenFloor } from '../floors/use-chosen-floor';
import type { RoomObject } from '@ezdraft/geometry';
import { useMemo, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Tab, Tabs } from '../../components/panel/Tabs';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import type { ModelStore } from '../model/model-store';
import { openFloorId } from '../plan/batches';
import type { SelectionController } from '../selection/selection-controller';
import type { SurfaceSetting } from '../ceiling/surface';
import type { LayerSetting } from './layer-setting';
import { roomFieldsModule } from './room-fields-module';
import { roomRows, type RoomRow } from './rooms';
import { sections } from './sections/index.generated';
import { RoomsTab } from './sections/parts/RoomsTab';
import { SurfaceSegment, useShownSurface } from './sections/parts/SurfaceSegment';
import styles from './LeftPanel.module.css';

export type LeftPanelProps = {
  store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
  layers: LayerSetting;
  selection: Pick<SelectionController, 'getUi' | 'subscribe' | 'select'>;
  showObject: (id: string) => boolean;
  canEdit: boolean;
  roomArea?: (room: RoomObject) => number;
  // The tab shown first; Layers unless a test asks for Rooms.
  initialTab?: Tab;
  // EZD-6001 D-Wire: the floor the user chose; the Rooms tab lists its rooms. Without it the lowest floor.
  floors?: FloorChoice;
  // EZD-229 (AC-EZD-229-5): the project a room photo is sent to; without it photos show but are not added.
  projectId?: string;
  // EZD-122: the tab shown, when the editor holds it, and what a tab press asks for.
  tab?: Tab;
  onTab?: (tab: Tab) => void;
  // EZD-122: the Versions tab's content; without it there is no Versions tab.
  versions?: ReactNode;
  tasks?: ReactNode; // EZD-1420 (Q-0664): the Tasks tab's content, after Versions; without it no Tasks tab.
  takeoff?: ReactNode; // EZD-1613 (Q-0664): the Takeoff tab's content, after Tasks; without it no Takeoff tab.
  // EZD-502: the plan's surface; without it there is no Floor / Ceiling / Both segment.
  surface?: SurfaceSetting;
  // EZD-601: the electrical panel while electrical mode is on; it replaces the floor tabs.
  electrical?: ReactNode;
  // EZD-508: the ceiling sections shown on Ceiling or Both (the fixture schedule).
  ceiling?: ReactNode;
  reference?: ReactNode; // EZD-904: the reference panel, in reference mode.
};

export type Tab = 'layers' | 'rooms' | 'versions' | 'tasks' | 'takeoff';

// EZD-229: the same lazy module also holds the plan marks of the existing details and floor transitions, which the
// plan controller loads through this one handle (room-fields-module.ts).
export { roomFieldsModule };

export function LeftPanel({
  store,
  layers,
  selection,
  showObject,
  canEdit,
  roomArea,
  initialTab = 'layers',
  floors,
  projectId,
  tab: heldTab,
  onTab,
  takeoff,
  versions,
  tasks,
  surface,
  electrical,
  ceiling,
  reference,
}: LeftPanelProps): ReactElement {
  const chosen = useChosenFloor(floors);
  const t = useT();
  const shownSurface = useShownSurface(surface);
  const [ownTab, setOwnTab] = useState<Tab>(initialTab);
  const tab = heldTab ?? ownTab;
  const readObjects = () => store.getState().objects;
  const objects = useSyncExternalStore(store.subscribe, readObjects, readObjects);
  const layerState = useSyncExternalStore(layers.subscribe, layers.get, layers.get);
  const eyes = useSyncExternalStore(layers.subscribe, layers.eyes, layers.eyes);
  const ui = useSyncExternalStore(selection.subscribe, selection.getUi, selection.getUi);
  const rows = useMemo(
    () => roomRows(objects, openFloorId(objects, chosen), roomArea),
    [objects, roomArea, chosen],
  );
  const selectedId = ui.ids.length === 1 ? ui.ids[0]! : null;
  const [fields, setFields] = useState(roomFieldsModule.peek);

  // A room row selects the room and zooms to it; a hidden room's eyes are turned on first (as Show does, EZD-214).
  const pick = (row: RoomRow) => {
    if (!layerState.roomsEye) layers.setRoomsEye(true);
    if (!eyes[row.status]) layers.setEye(row.status, true);
    selection.select([row.id]);
    showObject(row.id);
  };
  const tabButton = (id: Tab) => (
    <Tab
      selected={tab === id}
      className={touch.target}
      data-testid={`left-panel-tab-${id}`}
      onClick={() => {
        setOwnTab(id);
        onTab?.(id);
        if (id === 'rooms') roomFieldsModule.load().then(setFields, () => {});
      }}
    >
      {t(`office.left_panel.tab.${id}`)}
    </Tab>
  );
  const segment =
    surface === undefined ? null : <SurfaceSegment surface={surface} shown={shownSurface} />;

  if (shownSurface !== 'floor')
    return (
      <div className={styles.panel} data-testid="left-panel" data-surface={shownSurface}>
        {segment}
        <div className={styles.body} data-testid="left-panel-ceiling">
          {ceiling}
        </div>
      </div>
    );

  if (electrical !== undefined || reference)
    return (
      <div
        className={styles.panel}
        data-testid="left-panel"
        data-surface="floor"
        data-mode={electrical !== undefined ? 'electrical' : 'reference'}
      >
        {segment}
        {electrical ?? reference}
      </div>
    );

  const ctx = { layers, layerState, eyes, rows, selectedId, pick };
  const given: Partial<Record<Tab, ReactNode>> = { versions, tasks, takeoff };
  const body =
    tab === 'layers' ? sections.map(({ id, Section }) => <Section key={id} {...ctx} />) : given[tab];
  return (
    <div className={styles.panel} data-testid="left-panel" data-tab={tab} data-surface="floor">
      {segment}
      <Tabs look="tabs" label={t('office.left_panel.tabs')}>
        {tabButton('layers')}
        {tabButton('rooms')}
        {versions === undefined ? null : tabButton('versions')}
        {tasks && tabButton('tasks')}
        {takeoff && tabButton('takeoff')}
      </Tabs>
      {body !== undefined ? (
        <div className={styles.body} role="tabpanel" data-testid={`left-panel-${tab}`}>
          {body}
        </div>
      ) : (
        <RoomsTab
          rows={rows}
          selectedId={selectedId}
          pick={pick}
          fields={fields}
          canEdit={canEdit}
          store={store}
          projectId={projectId}
        />
      )}
    </div>
  );
}
