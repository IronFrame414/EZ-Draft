// EZD-219 Build step 10 (vault/plans/EZD-219.md Decided "Snap toggles", "Snap increments", "Snap store life",
// "Scale list", "Scale save", "Save failure / offline", "Cursor value"; 03 Q-0664 "View default"; Q-0680; L-062):
// the status bar's view settings without React. Snap settings live for the device session (never stored); the
// plan scale is held per project and saved for an editor, one save at a time, newest choice wins.
import {
  DEFAULT_SNAP_SETTINGS,
  formatLength,
  type Point,
  type SnapSettings,
} from '@ezdraft/geometry';
import { createOnlineSource, type OnlineSource } from '../../lib/network/online';
import { isPlanScale, type PlanScale } from '../../lib/plan/plan-scale';

export const SNAP_INCREMENTS_IN = [0.0625, 0.125, 0.25, 0.5, 1, 6, 12] as const;

export type SnapToggle = 'endpoints' | 'midpoints' | 'angles' | 'faces';

export type SnapSettingsStore = {
  /** The user's stored choices; holding the key never changes them. */
  get(): Readonly<SnapSettings>;
  setToggle(kind: SnapToggle, on: boolean): void;
  setIncrement(inches: number): void;
  subscribe(listener: () => void): () => void;
  /** EZD-3025: whether the snap-off key (Alt, Option on a Mac) is held. */
  held(): boolean;
  setHeld(on: boolean): void;
  /** The settings the tools snap with: every snap off while the key is held, else the stored choices. */
  effective(): Readonly<SnapSettings>;
};

// EZD-3025 (2.5D build spec "Snapping": holding a modifier key turns snapping off): with every snap and the
// increment off, the snap returns the pointer's point as it is, unrounded.
export const SNAP_OFF_SETTINGS: Readonly<SnapSettings> = Object.freeze({
  ...DEFAULT_SNAP_SETTINGS,
  endpoints: false,
  midpoints: false,
  faces: false,
  angles: false,
  increment: false,
});

// The key that turns snapping off while held (vault/build/assumptions/EZD-3025.md).
export const SNAP_HOLD_KEY = 'Alt';

const INCREMENT_LABELS: ReadonlyMap<number, string> = new Map([
  [0.0625, '1/16"'],
  [0.125, '1/8"'],
  [0.25, '1/4"'],
  [0.5, '1/2"'],
  [1, '1"'],
  [6, '6"'],
  [12, '12"'],
]);

function listenerSet() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify() {
      for (const l of [...listeners]) l();
    },
  };
}

export function createSnapSettings(): SnapSettingsStore {
  let settings: Readonly<SnapSettings> = DEFAULT_SNAP_SETTINGS;
  let isHeld = false;
  const ls = listenerSet();
  const change = (next: Partial<SnapSettings>) => {
    settings = Object.freeze({ ...settings, ...next });
    ls.notify();
  };
  return {
    get: () => settings,
    setToggle(kind, on) {
      if (settings[kind] === on) return;
      change({ [kind]: on });
    },
    setIncrement(inches) {
      if (!(SNAP_INCREMENTS_IN as readonly number[]).includes(inches)) return;
      if (settings.incrementIn === inches) return;
      change({ incrementIn: inches });
    },
    subscribe: ls.subscribe,
    held: () => isHeld,
    setHeld(on) {
      if (isHeld === on) return;
      isHeld = on;
      ls.notify();
    },
    effective: () => (isHeld ? SNAP_OFF_SETTINGS : settings),
  };
}

type HoldKeyEvent = { key: string; altKey: boolean };
type HoldTarget = {
  addEventListener(
    type: string,
    listener: (e: Event) => void,
    options?: { capture?: boolean },
  ): void;
  removeEventListener(
    type: string,
    listener: (e: Event) => void,
    options?: { capture?: boolean },
  ): void;
};

// EZD-3025: follows the snap-off key on the window. A key press or release of Alt sets it; any other key or a
// pointer event carries the key's state (so a press missed while the page was not focused is caught); leaving the
// window releases it. Returns the stop.
const CAPTURE = { capture: true };

export function trackSnapHold(
  store: Pick<SnapSettingsStore, 'setHeld'>,
  target: HoldTarget,
): () => void {
  const onKey = (down: boolean) => (e: Event) => {
    const k = e as unknown as HoldKeyEvent;
    store.setHeld(k.key === SNAP_HOLD_KEY ? down : k.altKey === true);
  };
  const onPointer = (e: Event) => store.setHeld((e as unknown as HoldKeyEvent).altKey === true);
  const onBlur = () => store.setHeld(false);
  const keydown = onKey(true);
  const keyup = onKey(false);
  target.addEventListener('keydown', keydown, CAPTURE);
  target.addEventListener('keyup', keyup, CAPTURE);
  target.addEventListener('pointermove', onPointer, CAPTURE);
  target.addEventListener('pointerdown', onPointer, CAPTURE);
  target.addEventListener('blur', onBlur);
  return () => {
    target.removeEventListener('keydown', keydown, CAPTURE);
    target.removeEventListener('keyup', keyup, CAPTURE);
    target.removeEventListener('pointermove', onPointer, CAPTURE);
    target.removeEventListener('pointerdown', onPointer, CAPTURE);
    target.removeEventListener('blur', onBlur);
    store.setHeld(false);
  };
}

// Decided "Snap store life": one instance for the tab, until reload.
export const deviceSnapSettings: SnapSettingsStore = createSnapSettings();

export type ScaleSetting = {
  get(): PlanScale;
  set(scale: PlanScale): void;
  subscribe(listener: () => void): () => void;
  failed(): boolean;
  retry(): void;
  dispose(): void;
};

export function createScaleSetting(o: {
  scale: PlanScale;
  canEdit: boolean;
  save: (scale: PlanScale) => Promise<boolean>;
  online?: OnlineSource;
}): ScaleSetting {
  const online = o.online ?? createOnlineSource();
  const ls = listenerSet();
  let current = o.scale;
  // The newest choice not yet sent (memory only).
  let held: PlanScale | null = null;
  let inFlight = false;
  let isFailed = false;
  let disposed = false;

  const send = () => {
    if (disposed || inFlight || held === null || !online.getSnapshot()) return;
    const value = held;
    held = null;
    inFlight = true;
    if (isFailed) {
      isFailed = false;
      ls.notify();
    }
    o.save(value)
      .then(
        (ok) => ok === true,
        () => false,
      )
      .then((ok) => {
        inFlight = false;
        if (disposed) return;
        if (ok) {
          send();
          return;
        }
        if (held === null) held = value;
        if (online.getSnapshot()) {
          isFailed = true;
          ls.notify();
        }
      });
  };

  const unsubscribeOnline = o.canEdit
    ? online.subscribe(() => {
        if (!isFailed && online.getSnapshot()) send();
      })
    : () => {};

  return {
    get: () => current,
    set(scale) {
      if (disposed || !isPlanScale(scale) || scale === current) return;
      current = scale;
      ls.notify();
      if (!o.canEdit) return;
      held = scale;
      send();
    },
    subscribe: ls.subscribe,
    failed: () => isFailed,
    retry() {
      if (isFailed) send();
    },
    dispose() {
      disposed = true;
      held = null;
      unsubscribeOnline();
    },
  };
}

export const PLAN_SCALE_LABELS: Readonly<Record<PlanScale, string>> = Object.freeze({
  0.125: `1/8" = 1'-0"`,
  0.1875: `3/16" = 1'-0"`,
  0.25: `1/4" = 1'-0"`,
  0.375: `3/8" = 1'-0"`,
  0.5: `1/2" = 1'-0"`,
  0.75: `3/4" = 1'-0"`,
  1: `1" = 1'-0"`,
});

export function snapIncrementLabel(inches: number): string {
  return INCREMENT_LABELS.get(inches) ?? formatLength(inches, 16);
}

function axis(v: number): string {
  const n = Math.floor(Math.abs(v) * 2 + 0.5);
  return `${v < 0 && n > 0 ? '-' : ''}${formatLength(n / 2, 2)}`;
}

// Decided "Cursor value": each axis to 1/2", joined by ` , `; no point is a dash.
export function formatCursor(model: Point | null): string {
  if (model === null) return '—';
  return `${axis(model.x)} , ${axis(model.y)}`;
}
