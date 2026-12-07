// EZD-1003 (S07 Controls "Walk": "Desktop: W/A/S/D or arrow keys move. iPad: on-screen joystick bottom left moves";
// Decision 1; AC-EZD-1003-1, -2; vault/build/assumptions/EZD-1003.md): what moves the walk camera. Held movement keys
// and the joystick's push give a direction; while one is held, each animation frame steps the camera by
// WALK_SPEED_IN_PER_S times the time since the last frame, so the distance walked follows the time held, not the
// key repeat. No frame is asked for while nothing is held (11 rule 6: idle draws nothing).
import { keyOfEvent, type KeyEventLike, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { WALK_DEFAULT_KEYS, type WalkKeyId } from '../../lib/defaults/walk-keys';
import type { Navigation } from './navigation';

// A walking pace: 4 feet a second (vault/build/assumptions/EZD-1003.md Open "Walk speed").
export const WALK_SPEED_IN_PER_S = 48;
// A frame longer than this (a hidden tab, a long task) steps only this long, so the camera never jumps.
const MAX_STEP_S = 0.1;

export type WalkDirection = 'forward' | 'back' | 'left' | 'right';

// The key-map rows (lib/defaults/walk-keys.ts WALK_DEFAULT_KEYS) and the arrow keys, which always move too.
const WALK_COMMANDS: Record<string, WalkDirection> = {
  'walk-forward': 'forward',
  'walk-back': 'back',
  'walk-left': 'left',
  'walk-right': 'right',
};
const ARROWS: Record<string, WalkDirection> = {
  ArrowUp: 'forward',
  ArrowDown: 'back',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

// The direction a key event moves, or null. A shifted letter moves as the plain letter; Ctrl, Cmd and Alt never move.
export function walkDirectionOf(bindings: ShortcutBindings, e: KeyEventLike): WalkDirection | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const arrow = ARROWS[e.key];
  if (arrow !== undefined) return arrow;
  // Read field by field: a DOM event's fields are getters a spread would not copy.
  const key = keyOfEvent({ key: e.key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
  if (key === null) return null;
  for (const [id, dir] of Object.entries(WALK_COMMANDS))
    if ((bindings[id] ?? WALK_DEFAULT_KEYS[id as WalkKeyId]) === key) return dir;
  return null;
}

export type WalkDriver = {
  press(code: string, dir: WalkDirection): void;
  release(code: string): void;
  // The joystick's push: x to the right, y forward, each -1..1.
  stick(x: number, y: number): void;
  // Lets go of every key and the joystick.
  stop(): void;
  moving(): boolean;
};

export function createWalkDriver(o: {
  navigation: Pick<Navigation, 'move'>;
  now?: () => number;
  frame?: (cb: (t: number) => void) => number;
  cancel?: (id: number) => void;
}): WalkDriver {
  const now = o.now ?? (() => performance.now());
  const frame = o.frame ?? ((cb) => requestAnimationFrame(cb));
  const cancel = o.cancel ?? ((id) => cancelAnimationFrame(id));
  const held = new Map<string, WalkDirection>();
  let push = { x: 0, y: 0 };
  let pending: number | null = null;
  let last = 0;

  const direction = () => {
    let forward = push.y;
    let right = push.x;
    for (const d of held.values()) {
      if (d === 'forward') forward += 1;
      else if (d === 'back') forward -= 1;
      else if (d === 'right') right += 1;
      else right -= 1;
    }
    // Two keys together (W and D) walk no faster than one.
    const length = Math.hypot(forward, right);
    return length > 1 ? { forward: forward / length, right: right / length } : { forward, right };
  };
  const moving = () => held.size > 0 || push.x !== 0 || push.y !== 0;

  const tick = (at: number) => {
    pending = null;
    if (!moving()) return;
    const t = Number.isFinite(at) && at > 0 ? at : now();
    const dt = Math.min(Math.max((t - last) / 1000, 0), MAX_STEP_S);
    last = t;
    const d = direction();
    if (dt > 0) o.navigation.move(d.forward * WALK_SPEED_IN_PER_S * dt, d.right * WALK_SPEED_IN_PER_S * dt);
    pending = frame(tick);
  };
  const start = () => {
    if (pending !== null || !moving()) return;
    last = now();
    pending = frame(tick);
  };
  const halt = () => {
    if (pending !== null && !moving()) {
      cancel(pending);
      pending = null;
    }
  };

  return {
    press(code, dir) {
      held.set(code, dir);
      start();
    },
    release(code) {
      held.delete(code);
      halt();
    },
    stick(x, y) {
      push = { x, y };
      if (moving()) start();
      else halt();
    },
    stop() {
      held.clear();
      push = { x: 0, y: 0 };
      halt();
    },
    moving,
  };
}
