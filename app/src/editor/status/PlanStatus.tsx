'use client';
// EZD-219 Build step 14 (vault/plans/EZD-219.md Decided "Popover", "Options", "Status markup", "Readouts", "Zoom
// field", "Messages", "Failed banner"; section 3; S03 Controls — status bar; 09m; Q-0664; Q-0680 (b); 11 rule 4):
// the plan's status bar items. Scale and Snap open popovers; Cursor and Zoom are readouts written through a ref
// from the handle's listeners, never React state; a click on Zoom swaps in a typed-zoom field.
// EZD-214 (S03 Controls — status bar "View"; board S03Plan footer; 05 Q-0664 "Views and permissions"; Q-0670 (b)):
// the View control before Scale, for every viewer, and its own "Changes not saved" banner.
// EZD-3038b: the Original layout step takes that place; the View control and its banner are gone.
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useStore } from 'zustand';
import { StatusItem } from '../../components/shell/StatusBar';
import { Tab, Tabs } from '../../components/panel/Tabs';
import { InlineError } from '../../components/states/InlineError';
import { useT } from '../../lib/messages';
import type { OutboxSync } from '../../lib/outbox/outbox-sync';
import { PLAN_SCALES } from '../../lib/plan/plan-scale';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import type { PlanCanvasHandle } from '../plan/controller';
import { parseZoomPercent } from '../plan/view';
import styles from './PlanStatus.module.css';
import { useConfirm } from '../../components/states/ConfirmProvider';
import type { OriginalLayoutAction } from '../../lib/plan/original-layout';
import {
  ORIGINAL_ACTION_LABEL,
  confirmOriginalLayout,
  type OriginalLayoutSetting,
} from './original-layout-setting';
import {
  PLAN_SCALE_LABELS,
  SNAP_INCREMENTS_IN,
  formatCursor,
  snapIncrementLabel,
  type ScaleSetting,
  type SnapSettingsStore,
  type SnapToggle,
} from './view-settings';

const SNAP_TOGGLES: ReadonlyArray<{ kind: SnapToggle; label: MessageKey }> = [
  { kind: 'endpoints', label: 'office.status.snap_endpoints' },
  { kind: 'midpoints', label: 'office.status.snap_midpoints' },
  // EZD-3025: angles snap to the four square directions only.
  { kind: 'angles', label: 'office.status.snap_angles_square' },
  { kind: 'faces', label: 'office.status.snap_faces' },
];

const triggerClass = `${styles.trigger} ${touch.hitArea}`;
const optionClass = `${styles.option} ${touch.target}`;
const switchClass = `${styles.switchRow} ${touch.hitArea}`;

// Decided "Popover": a trigger and a dialog rendered only while open, inside the item. Document listeners only
// while open: Escape (focus back to the trigger), a press outside the item, focus moving outside the item.
// EZD-922a: exported for the reference's Not drawn readout (lazy/reference/ReferenceStatusItems.tsx).
export function StatusPopover({
  testId,
  label,
  value,
  dialogLabel,
  focusSelector,
  children,
}: {
  testId: string;
  label: MessageKey;
  value: string;
  dialogLabel: MessageKey;
  focusSelector: string;
  children: (close: () => void) => ReactNode;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const itemRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  // A choice closes the popover and focuses the trigger (ARCH Menus); the focus is moved in an effect.
  const [focusRequest, setFocusRequest] = useState(0);
  const closeAfterChoice = () => {
    setOpen(false);
    setFocusRequest((n) => n + 1);
  };

  useEffect(() => {
    if (focusRequest > 0) triggerRef.current?.focus();
  }, [focusRequest]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>(focusSelector)?.focus();
    const outside = (target: EventTarget | null) =>
      !(target instanceof Node) || !(itemRef.current?.contains(target) ?? false);
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (outside(e.target)) setOpen(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (outside(e.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open, focusSelector]);

  return (
    <div ref={itemRef} className={styles.item} data-status-item="">
      <button
        ref={triggerRef}
        type="button"
        className={triggerClass}
        data-testid={testId}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.label} data-status-label="">
          {t(label)}
        </span>
        <span className={styles.value} data-status-value="">
          {value}
        </span>
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={t(dialogLabel)}
          className={styles.popover}
          data-testid={`${testId}-popover`}
        >
          {children(closeAfterChoice)}
        </div>
      ) : null}
    </div>
  );
}

// EZD-3038b (decision row 2, Josh 2026-12-19; AC-EZD-3038b-2; wording in vault/build/assumptions/EZD-3038b.md): the
// Original layout step, where EZD-3037 left the new-work control. Before it is set, and while it is reopened, a button
// sets it (after a confirm); once set, the item reads Set with a Reopen button. A view-only user sees the state only.
const ORIGINAL_STATE: Readonly<Record<'none' | 'set' | 'reopened', MessageKey>> = {
  none: 'office.original_layout.not_set',
  set: 'office.original_layout.set_state',
  reopened: 'office.original_layout.reopened',
};

const actionClass = `${styles.trigger} ${styles.action} ${touch.hitArea}`;

export function OriginalLayoutControl(props: { originalLayout: OriginalLayoutSetting }): ReactElement {
  const t = useT();
  const confirm = useConfirm();
  const { originalLayout } = props;
  const view = useSyncExternalStore(
    originalLayout.subscribe,
    originalLayout.get,
    originalLayout.get,
  );
  const { layout } = view;
  const state = layout.versionId === null ? 'none' : layout.reopened ? 'reopened' : 'set';
  const action: OriginalLayoutAction = state === 'set' ? 'reopen' : 'set';
  return (
    <div
      className={styles.item}
      data-status-item=""
      data-testid="status-original-layout"
      data-state={state}
    >
      <span className={styles.label} data-status-label="">
        {t('office.original_layout.label')}
      </span>
      <span className={styles.value} data-status-value="" data-testid="status-original-layout-state">
        {view.busy ? t('office.original_layout.saving') : t(ORIGINAL_STATE[state])}
      </span>
      {view.canEdit ? (
        <button
          type="button"
          className={actionClass}
          data-testid={`status-original-layout-${action}`}
          disabled={view.busy}
          onClick={() => void confirmOriginalLayout(originalLayout, confirm, action)}
        >
          {t(ORIGINAL_ACTION_LABEL[action])}
        </button>
      ) : null}
      {view.error !== null ? (
        <span className={styles.error} role="alert" data-testid="status-original-layout-error">
          {t(view.error)}
        </span>
      ) : null}
    </div>
  );
}

export function PlanStatusStart(props: {
  scale: ScaleSetting;
  snap: SnapSettingsStore;
  originalLayout?: OriginalLayoutSetting;
}): ReactElement {
  const t = useT();
  const { scale: scaleSetting, snap } = props;
  const scale = useSyncExternalStore(scaleSetting.subscribe, scaleSetting.get, scaleSetting.get);
  const settings = useSyncExternalStore(snap.subscribe, snap.get, snap.get);
  // EZD-3025: while Alt is held the readout shows snapping as off; the stored choices are unchanged.
  const held = useSyncExternalStore(snap.subscribe, snap.held, snap.held);
  return (
    <>
      {props.originalLayout ? <OriginalLayoutControl originalLayout={props.originalLayout} /> : null}
      <StatusPopover
        testId="status-scale"
        label="office.status.scale"
        value={PLAN_SCALE_LABELS[scale]}
        dialogLabel="office.status.scale_title"
        focusSelector='[role="radio"][aria-checked="true"]'
      >
        {(close) => (
          <Tabs kind="radio" className={styles.group} label={t('office.status.scale_title')}>
            {PLAN_SCALES.map((s) => (
              <Tab
                key={s}
                selected={s === scale}
                data-value={String(s)}
                className={optionClass}
                onClick={() => {
                  scaleSetting.set(s);
                  close();
                }}
              >
                {PLAN_SCALE_LABELS[s]}
              </Tab>
            ))}
          </Tabs>
        )}
      </StatusPopover>
      <StatusPopover
        testId="status-snap"
        label="office.status.snap"
        value={held ? t('office.status.snap_held') : snapIncrementLabel(settings.incrementIn)}
        dialogLabel="office.status.snap_title"
        focusSelector='[role="switch"]'
      >
        {() => (
          <>
            <div className={styles.group}>
              {SNAP_TOGGLES.map(({ kind, label }) => (
                <button
                  key={kind}
                  type="button"
                  role="switch"
                  aria-checked={settings[kind]}
                  data-testid={`status-snap-${kind}`}
                  className={switchClass}
                  onClick={() => snap.setToggle(kind, !settings[kind])}
                >
                  <span>{t(label)}</span>
                  <span className={styles.knob} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className={styles.heading}>{t('office.status.snap_increment')}</div>
            <Tabs kind="radio" className={styles.group} label={t('office.status.snap_increment')}>
              {SNAP_INCREMENTS_IN.map((inches) => (
                <Tab
                  key={inches}
                  selected={inches === settings.incrementIn}
                  data-value={String(inches)}
                  className={optionClass}
                  onClick={() => snap.setIncrement(inches)}
                >
                  {snapIncrementLabel(inches)}
                </Tab>
              ))}
            </Tabs>
          </>
        )}
      </StatusPopover>
    </>
  );
}

export function PlanStatusEnd(props: {
  handle: Pick<
    PlanCanvasHandle,
    'onCursorChange' | 'onCameraChange' | 'getZoomPercent' | 'setZoomPercent'
  >;
}): ReactElement {
  const t = useT();
  const { handle } = props;
  const cursorRef = useRef<HTMLSpanElement>(null);
  const zoomButtonRef = useRef<HTMLButtonElement>(null);
  const zoomValueRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  // The field closes once: Enter, Escape or blur, whichever comes first.
  const closedRef = useRef(false);

  useEffect(() => {
    const el = cursorRef.current;
    if (el === null) return;
    const none = t('office.status.cursor_none');
    // EZD-2031 (Q-0807; AC-EZD-2031-2): the reading is also the tooltip, for when the cell is cut with an ellipsis.
    const write = (text: string) => {
      el.textContent = text;
      el.title = text;
    };
    write(none);
    return handle.onCursorChange((model) => write(model === null ? none : formatCursor(model)));
  }, [handle, t]);

  useEffect(() => {
    if (editing) return;
    const write = () => {
      const percent = handle.getZoomPercent();
      const name = t('office.status.zoom', { percent });
      if (zoomValueRef.current !== null) zoomValueRef.current.textContent = `${percent}%`;
      zoomButtonRef.current?.setAttribute('aria-label', name);
      zoomButtonRef.current?.setAttribute('title', name);
    };
    write();
    return handle.onCameraChange(write);
  }, [handle, t, editing]);

  useEffect(() => {
    if (!editing) return;
    const input = inputRef.current;
    if (input === null) return;
    input.focus();
    input.select();
  }, [editing]);

  const close = (apply: boolean) => {
    if (closedRef.current) return;
    closedRef.current = true;
    if (apply && inputRef.current !== null) {
      const percent = parseZoomPercent(inputRef.current.value);
      if (percent !== null) handle.setZoomPercent(percent);
    }
    setEditing(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close(false);
    }
  };

  return (
    <>
      <StatusItem label="office.status.cursor">
        <span ref={cursorRef} data-testid="status-cursor" />
      </StatusItem>
      <div className={styles.item} data-status-item="">
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            className={styles.zoomInput}
            data-testid="status-zoom-input"
            aria-label={t('office.status.zoom_input')}
            defaultValue={String(handle.getZoomPercent())}
            onKeyDown={onKeyDown}
            onBlur={() => close(false)}
          />
        ) : (
          <button
            ref={zoomButtonRef}
            type="button"
            className={triggerClass}
            data-testid="status-zoom"
            onClick={() => {
              closedRef.current = false;
              setEditing(true);
            }}
          >
            <span ref={zoomValueRef} className={styles.value} data-status-value="" />
          </button>
        )}
      </div>
    </>
  );
}

export function PlanScaleFailedBanner(props: {
  scale: ScaleSetting;
  sync: OutboxSync;
}): ReactElement | null {
  const failed = useSyncExternalStore(
    props.scale.subscribe,
    props.scale.failed,
    props.scale.failed,
  );
  const status = useStore(props.sync, (s) => s.status);
  if (!failed || status === 'error') return null;
  return (
    <div data-testid="scale-save-failed-banner">
      <InlineError message="office.editor.save_failed" onRetry={() => props.scale.retry()} />
    </div>
  );
}
