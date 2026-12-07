'use client';
// EZD-6001 Build step 11 (vault/plans/EZD-6001.md Decided D-Switcher, D-Keys, D-Add, D-Rename, D-Rename-UI,
// D-Delete; section 3; Q-0509; Q-0508; Q-0666; Q-0667; Q-0630 tablet rule): the Floor control at the left end of the
// status bar. Its list shows every floor with the open one marked; choosing one shows that floor. With Edit model the
// list also has Add floor, Rename floor and Delete floor; a view-only user only switches. Styled as the status bar's
// Scale and Snap popovers (PlanStatus.module.css).
// EZD-1022 (Q-0776; vault/build/assumptions/EZD-1022.md Settled "Floor-to-floor height storage", "Wording for Josh"):
// with Edit model the list also has Floor-to-floor height: the open floor's height to the floor above, typed in the
// Q-0561 length formats in the control's place as Rename does ("Tallest wall" when none is typed). An empty field
// clears it; a refused entry keeps the field open with the length field's own message. The two fields and the delete
// are the lazy module `floor-tools` (FloorHeightField.tsx, floor-tools.tsx), loaded when one of the three items is
// first pressed (11 Budgets: the editor's first download). The edit items of the list (Add, Rename, Floor-to-floor
// height, Delete) and the list itself (`FloorMenu`: the floors, the edit items, its keys and its close on a press
// outside) are in that module too; it is fetched on the first press or key in the page, so the list is there when the
// control is pressed.
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { useConfirm } from '../../components/states/ConfirmProvider';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import type { ModelStore } from '../model/model-store';
import status from '../status/PlanStatus.module.css';
import { lazyPart, preloadOnFirstInput } from '../shared/lazy-part';
import { newObjectId } from '../tools/model-changes';
import styles from './FloorSwitcher.module.css';
import {
  listFloors,
  resolveOpenFloor,
  type FloorView,
} from './floors';

// EZD-1022: the fields and the delete, loaded on their first use.
const floorTools = lazyModule(() => import('../../lazy/floor-tools'));
const LazyHeightField = lazyPart(floorTools, 'FloorHeightField');
const LazyNameField = lazyPart(floorTools, 'FloorNameField');
const LazyMenu = lazyPart(floorTools, 'FloorMenu');

export type FloorSwitcherProps = {
  store: ModelStore;
  floors: FloorView;
  canEdit: boolean;
  newId?: () => string;
};

const triggerClass = `${status.trigger} ${styles.trigger} ${touch.hitArea}`;

export function FloorSwitcher({
  store,
  floors,
  canEdit,
  newId = newObjectId,
}: FloorSwitcherProps): ReactElement | null {
  const t = useT();
  const confirm = useConfirm();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const chosen = useSyncExternalStore(
    floors.subscribe,
    () => floors.getState().chosenId,
    () => floors.getState().chosenId,
  );
  const list = listFloors(objects);
  const openId = resolveOpenFloor(objects, chosen);
  const open = list.find((f) => f.id === openId) ?? null;

  const [expanded, setExpanded] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const itemRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
  // EZD-1022: the floor-to-floor height field shows in the control's place.
  const [heightOpen, setHeightOpen] = useState(false);

  useEffect(() => {
    if (focusTrigger > 0) triggerRef.current?.focus();
  }, [focusTrigger]);

  // EZD-1022: the list's module, fetched on the first input.
  useEffect(() => preloadOnFirstInput(window, floorTools), []);

  const closeToTrigger = () => {
    setExpanded(false);
    setFocusTrigger((n) => n + 1);
  };

  const startRename = () => {
    if (open === null) return;
    setExpanded(false);
    setRenaming(true);
  };
  const closeRename = () => {
    setRenaming(false);
    setFocusTrigger((n) => n + 1);
  };

  const startHeight = () => {
    if (open === null) return;
    setExpanded(false);
    setHeightOpen(true);
  };
  const closeHeight = () => {
    setHeightOpen(false);
    setFocusTrigger((n) => n + 1);
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setExpanded(true);
    }
  };

  if (open === null) return null;
  const label = t('office.floors.label');

  return (
    <div ref={itemRef} className={status.item} data-status-item="" data-testid="floor-control">
      <span className={status.label} data-status-label="">
        {label}
      </span>
      {heightOpen ? (
        <LazyHeightField store={store} floorId={open.id} onClose={closeHeight} />
      ) : renaming ? (
        <LazyNameField store={store} floorId={open.id} name={open.name} onClose={closeRename} />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className={triggerClass}
          data-testid="floor-switcher"
          data-floor-id={open.id}
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          onKeyDown={onTriggerKey}
        >
          <span className={`${status.value} ${styles.name}`} data-status-value="">
            {open.name}
          </span>
        </button>
      )}
      {expanded ? (
        <LazyMenu
          store={store}
          floors={floors}
          list={list}
          open={open}
          canEdit={canEdit}
          newId={newId}
          confirm={confirm}
          label={label}
          within={itemRef}
          onClose={(toTrigger) => (toTrigger ? closeToTrigger() : setExpanded(false))}
          onRename={startRename}
          onHeight={startHeight}
        />
      ) : null}
    </div>
  );
}
