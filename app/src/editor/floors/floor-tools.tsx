'use client';
// EZD-6001 Build step 11 (D-Rename, D-Rename-UI, D-Delete), moved unchanged out of FloorSwitcher.tsx by EZD-1022 so
// they load on first use (11 Budgets: the editor's first download): the Rename floor field, drawn in the Floor
// control's place, and Delete floor with its question.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from 'react';
import type { useConfirm } from '../../components/states/ConfirmProvider';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import type { ModelStore } from '../model/model-store';
import status from '../status/PlanStatus.module.css';
import styles from './FloorSwitcher.module.css';
import {
  addFloorChange,
  deleteFloorChanges,
  nextFloorOrder,
  renameFloorChange,
  resolveOpenFloor,
  type FloorEntry,
  type FloorView,
} from './floors';

const itemClass = `${status.option} ${styles.item} ${touch.target}`;

export function FloorNameField({
  store,
  floorId,
  name,
  onClose,
}: {
  store: ModelStore;
  floorId: string;
  name: string;
  onClose: () => void;
}): ReactElement {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  // The field's blur after Enter or Escape ends nothing more.
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const end = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    onClose();
    if (!commit) return;
    const change = renameFloorChange(store.getState().objects, floorId, draft);
    if (change !== null) store.applyEdit([change]);
  };
  return (
    <input
      ref={ref}
      type="text"
      className={styles.input}
      data-testid="floor-name-input"
      aria-label={t('office.floors.name_label')}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => end(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          end(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          end(false);
        }
      }}
    />
  );
}

// D-Delete: asks first when the floor has objects, then deletes them with it and opens the lowest floor.
export async function removeFloor(
  store: ModelStore,
  floors: FloorView,
  open: { id: string; name: string },
  confirm: ReturnType<typeof useConfirm>,
): Promise<void> {
  const first = deleteFloorChanges(store.getState().objects, open.id);
  if (first === null) return;
  // EZD-216: the auto dimensions go with the floor but are not counted; the user did not place them.
  const objects = store.getState().objects;
  const count =
    first.filter((c) => {
      const v = objects.get(c.id);
      return !(v?.type === 'dimension' && (v.data.attributes as { auto?: unknown })?.auto != null);
    }).length - 1;
  if (count > 0) {
    const choice = await confirm({
      title: 'office.floors.delete_title',
      message: 'office.floors.delete_message',
      params: { name: open.name, count },
      confirmLabel: 'office.floors.delete_confirm',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
  }
  // The model may have changed while the question was open; the floor and its objects are read again.
  const changes = deleteFloorChanges(store.getState().objects, open.id);
  if (changes === null) return;
  store.applyEdit(changes);
  floors.setOpenFloor(resolveOpenFloor(store.getState().objects, null));
}

// D-Switcher: the edit items under the floor list (Edit model only). EZD-1022 adds Floor-to-floor height.
function FloorActions({
  store,
  floors,
  open,
  lastFloor,
  newId,
  confirm,
  onClose,
  onRename,
  onHeight,
}: {
  store: ModelStore;
  floors: FloorView;
  open: { id: string; name: string };
  lastFloor: boolean;
  newId: () => string;
  confirm: ReturnType<typeof useConfirm>;
  onClose: () => void;
  onRename: () => void;
  onHeight: () => void;
}): ReactElement {
  const t = useT();
  const add = () => {
    const now = store.getState().objects;
    const id = newId();
    const name = t('office.floors.default_name', { n: nextFloorOrder(now) });
    store.applyEdit([addFloorChange(now, id, name)]);
    floors.setOpenFloor(id);
    onClose();
  };
  const remove = () => {
    if (lastFloor) return;
    onClose();
    void removeFloor(store, floors, open, confirm);
  };
  const item = (testId: string, label: string, onClick: () => void, off = false) => (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={itemClass}
      data-testid={testId}
      aria-disabled={off ? true : undefined}
      aria-describedby={off ? 'floor-delete-reason' : undefined}
      onClick={onClick}
    >
      {label}
    </button>
  );
  return (
    <div className={styles.actions} role="none">
      {item('floor-add', t('office.floors.add'), add)}
      {item('floor-rename', t('office.floors.rename'), onRename)}
      {item('floor-height', t('office.floors.height'), onHeight)}
      {item('floor-delete', t('office.floors.delete'), remove, lastFloor)}
      {lastFloor ? (
        <p id="floor-delete-reason" className={styles.reason} data-testid="floor-delete-reason">
          {t('office.floors.last_floor')}
        </p>
      ) : null}
    </div>
  );
}

// D-Switcher, D-Keys: the open list: every floor with the open one marked, then the edit items. It opens on the open
// floor's option; arrows, Home and End move; Escape closes to the control; a press or focus outside `within` closes.
export function FloorMenu({
  store,
  floors,
  list,
  open,
  canEdit,
  newId,
  confirm,
  label,
  within,
  onClose,
  onRename,
  onHeight,
}: {
  store: ModelStore;
  floors: FloorView;
  list: readonly FloorEntry[];
  open: FloorEntry;
  canEdit: boolean;
  newId: () => string;
  confirm: ReturnType<typeof useConfirm>;
  label: string;
  within: RefObject<HTMLElement | null>;
  // `toTrigger`: the control takes the focus back.
  onClose: (toTrigger: boolean) => void;
  onRename: () => void;
  onHeight: () => void;
}): ReactElement {
  const menuRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const menuItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);

  useEffect(() => {
    const items = menuItems();
    (items.find((el) => el.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
    const outside = (target: EventTarget | null) =>
      !(target instanceof Node) || !(within.current?.contains(target) ?? false);
    const onPointerDown = (e: PointerEvent) => {
      if (outside(e.target)) closeRef.current(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (outside(e.target)) closeRef.current(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [within]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = menuItems();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Escape') onClose(true);
    else if (e.key === 'Tab') {
      onClose(false);
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      className={status.popover}
      data-testid="floor-list"
      onKeyDown={onMenuKey}
    >
      {list.map((f) => (
        <button
          key={f.id}
          type="button"
          role="menuitemradio"
          tabIndex={-1}
          aria-checked={f.id === open.id}
          className={itemClass}
          data-testid="floor-option"
          data-floor-id={f.id}
          onClick={() => {
            floors.setOpenFloor(f.id);
            onClose(true);
          }}
        >
          <span className={styles.name}>{f.name}</span>
        </button>
      ))}
      {canEdit ? (
        <FloorActions
          store={store}
          floors={floors}
          open={open}
          lastFloor={list.length <= 1}
          newId={newId}
          confirm={confirm}
          onClose={() => onClose(true)}
          onRename={onRename}
          onHeight={onHeight}
        />
      ) : null}
    </div>
  );
}
