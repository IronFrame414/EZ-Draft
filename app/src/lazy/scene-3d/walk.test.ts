// EZD-1003 (AC-EZD-1003-1 "holding W in Walk moves the camera along its heading with its height fixed at the
// eye-height setting"; AC-EZD-1003-2 "the touch joystick does the same"; S07 Controls "Walk", "Look up"; Decision 1;
// vault/build/assumptions/EZD-1003.md Settled "Eye height" (registry walk_eye_height 66"), "Look up" (at the target's
// plan point, pitched straight up with heading kept; dragging down returns to level), "Walk keys and U are key-map
// rows"). The model is a 120" x 96" box 96" tall at the origin; Home looks at its centre (60, 48, 48) from the
// south-west, so the camera's heading on the level is atan2(1, 0.6) (north-east).
import { Box3, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BINDINGS, bindingsOf } from '../../lib/defaults/shortcut-keys';
import { checkOverrides, effectiveBindings, refuseKey, usedBy } from '../../lib/defaults/shortcuts';
import { createNavigation } from './navigation';
import { savedCameraOf, viewCameraOf } from './saved-views';
import { WALK_SPEED_IN_PER_S, createWalkDriver, walkDirectionOf } from './walk';

const BOX = new Box3(new Vector3(0, 0, 0), new Vector3(120, 96, 96));
const EYE = 66;
const HOME_HEADING = Math.atan2(1, 0.6);

function made() {
  const onChange = vi.fn();
  const nav = createNavigation({ bounds: () => BOX.clone(), onChange });
  nav.setSize(800, 600);
  nav.home();
  onChange.mockClear();
  return { nav, onChange };
}

const v = (a: readonly number[]) => new Vector3(a[0], a[1], a[2]);
const forwardOf = (nav: ReturnType<typeof made>['nav']) => {
  const s = nav.state();
  return v(s.target).sub(v(s.position)).normalize();
};
const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({
  key: k,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...more,
});

describe('EZD-1003 the walk camera (AC-EZD-1003-1)', () => {
  it('starts at the eye height (5\'-6") at the target\'s plan point, level, facing the way the camera faced', () => {
    const { nav, onChange } = made();
    nav.walk();
    const s = nav.state();
    expect(s.mode).toBe('walk');
    expect(s.projection).toBe('perspective');
    expect(s.eyeHeight).toBe(EYE);
    expect(s.position[0]).toBeCloseTo(60, 6);
    expect(s.position[1]).toBeCloseTo(48, 6);
    expect(s.position[2]).toBeCloseTo(EYE, 6);
    expect(s.heading).toBeCloseTo(HOME_HEADING, 6);
    expect(s.pitch).toBe(0);
    const f = forwardOf(nav);
    expect(f.z).toBeCloseTo(0, 6);
    expect(f.x).toBeCloseTo(Math.cos(HOME_HEADING), 6);
    expect(f.y).toBeCloseTo(Math.sin(HOME_HEADING), 6);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('moves along its heading with the height fixed, even while looking up or down', () => {
    const { nav } = made();
    nav.walk();
    const before = v(nav.state().position);
    nav.move(24, 0);
    const after = v(nav.state().position);
    expect(after.x - before.x).toBeCloseTo(24 * Math.cos(HOME_HEADING), 6);
    expect(after.y - before.y).toBeCloseTo(24 * Math.sin(HOME_HEADING), 6);
    expect(after.z).toBeCloseTo(EYE, 6);
    // Looking down (a drag down of a quarter of the view's height turns the head a quarter of half a turn down).
    nav.look(0, 150);
    expect(nav.state().pitch).toBeCloseTo(-Math.PI / 4, 6);
    nav.move(10, 0);
    expect(nav.state().position[2]).toBeCloseTo(EYE, 6);
    // Right is square to the heading, on the level.
    const p0 = v(nav.state().position);
    nav.move(0, 10);
    const p1 = v(nav.state().position);
    expect(p1.x - p0.x).toBeCloseTo(10 * Math.sin(HOME_HEADING), 6);
    expect(p1.y - p0.y).toBeCloseTo(-10 * Math.cos(HOME_HEADING), 6);
    expect(p1.z).toBeCloseTo(EYE, 6);
  });

  it('a drag turns the head: right turns right, and the pitch stops at straight up and straight down', () => {
    const { nav } = made();
    nav.walk();
    // A drag the view's height (600 px) is half a turn (EZD-1002's orbit rate).
    nav.orbit(300, 0);
    expect(nav.state().heading).toBeCloseTo(HOME_HEADING - Math.PI / 2, 6);
    nav.look(0, -6000);
    expect(nav.state().pitch).toBeCloseTo(Math.PI / 2, 6);
    nav.look(0, 12000);
    expect(nav.state().pitch).toBeCloseTo(-Math.PI / 2, 6);
    expect(nav.state().position[2]).toBeCloseTo(EYE, 6);
  });

  it('pan, zoom and a double-click target leave the walk camera where it is', () => {
    const { nav, onChange } = made();
    nav.walk();
    onChange.mockClear();
    const s = nav.state();
    nav.pan(40, 20);
    nav.zoom(0.5, { x: 0, y: 0 });
    nav.wheel(100, { x: 0.2, y: 0.1 });
    nav.setTarget(new Vector3(10, 10, 10));
    expect(nav.state()).toEqual(s);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('the eye height setting moves the walk camera to it', () => {
    const { nav } = made();
    nav.setEyeHeight(60);
    nav.walk();
    expect(nav.state().position[2]).toBeCloseTo(60, 6);
    nav.setEyeHeight(72);
    expect(nav.state().position[2]).toBeCloseTo(72, 6);
    nav.move(30, 0);
    expect(nav.state().position[2]).toBeCloseTo(72, 6);
    // Not a length: nothing changes.
    nav.setEyeHeight(0);
    nav.setEyeHeight(Number.NaN);
    expect(nav.state().eyeHeight).toBe(72);
  });

  it('Orbit, Home, Fit and a cube press leave Walk', () => {
    for (const leave of ['orbit', 'home', 'fit', 'cube'] as const) {
      const { nav } = made();
      nav.walk();
      if (leave === 'orbit') nav.orbitMode();
      else if (leave === 'cube') nav.cube('top');
      else nav[leave]();
      expect(nav.state().mode, leave).toBe('orbit');
    }
  });
});

describe('EZD-1003 Look up', () => {
  it('is the walk camera at eye height at the target\'s plan point, aimed straight up with the heading kept', () => {
    const { nav } = made();
    nav.lookUp();
    const s = nav.state();
    expect(s.mode).toBe('walk');
    expect(s.position[0]).toBeCloseTo(60, 6);
    expect(s.position[1]).toBeCloseTo(48, 6);
    expect(s.position[2]).toBeCloseTo(EYE, 6);
    expect(s.pitch).toBeCloseTo(Math.PI / 2, 6);
    expect(s.heading).toBeCloseTo(HOME_HEADING, 6);
    const f = forwardOf(nav);
    expect(f.z).toBeCloseTo(1, 6);
    // The top of the view is away from the heading (the camera tipped back), so tipping down faces the heading.
    const up = v(s.up);
    expect(up.x).toBeCloseTo(-Math.cos(HOME_HEADING), 6);
    expect(up.y).toBeCloseTo(-Math.sin(HOME_HEADING), 6);
  });

  it('dragging down returns to level', () => {
    const { nav } = made();
    nav.lookUp();
    // Half a turn per view height: a quarter turn is 300 px of the 600 px view.
    nav.look(0, 300);
    expect(nav.state().pitch).toBeCloseTo(0, 6);
    const f = forwardOf(nav);
    expect(f.z).toBeCloseTo(0, 6);
    expect(Math.atan2(f.y, f.x)).toBeCloseTo(HOME_HEADING, 6);
  });

  it('from Walk, stays where the walker stands', () => {
    const { nav } = made();
    nav.walk();
    nav.move(30, 0);
    const p = nav.state().position;
    nav.lookUp();
    expect(nav.state().position).toEqual(p);
    expect(nav.state().pitch).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('EZD-1003 the walk driver (AC-EZD-1003-1, -2)', () => {
  function driven() {
    const moves: [number, number][] = [];
    let t = 1000;
    const frames: ((t: number) => void)[] = [];
    const cancel = vi.fn();
    const driver = createWalkDriver({
      navigation: { move: (f, r) => void moves.push([f, r]) },
      now: () => t,
      frame: (cb) => frames.push(cb),
      cancel,
    });
    const step = (ms: number) => {
      t += ms;
      const cb = frames.shift();
      cb?.(t);
    };
    return { driver, moves, frames, step, cancel };
  }

  it('holding forward walks the speed times the time held; letting go asks for no more frames', () => {
    const { driver, moves, frames, step } = driven();
    driver.press('KeyW', 'forward');
    expect(frames).toHaveLength(1);
    step(50);
    step(50);
    const walked = moves.reduce((n, [f]) => n + f, 0);
    expect(walked).toBeCloseTo(WALK_SPEED_IN_PER_S * 0.1, 6);
    expect(moves.every(([, r]) => r === 0)).toBe(true);
    driver.release('KeyW');
    step(50);
    expect(frames).toHaveLength(0);
  });

  it('the joystick pushed fully forward walks as far as W; halfway right, half the speed to the right', () => {
    const { driver, moves, frames, step } = driven();
    driver.stick(0, 1);
    step(100);
    expect(moves[0]![0]).toBeCloseTo(WALK_SPEED_IN_PER_S * 0.1, 6);
    driver.stick(0.5, 0);
    step(100);
    expect(moves[1]![0]).toBeCloseTo(0, 6);
    expect(moves[1]![1]).toBeCloseTo(WALK_SPEED_IN_PER_S * 0.05, 6);
    driver.stick(0, 0);
    step(100);
    expect(frames).toHaveLength(0);
  });

  it('two keys together walk no faster than one', () => {
    const { driver, moves, step } = driven();
    driver.press('KeyW', 'forward');
    driver.press('KeyD', 'right');
    step(100);
    expect(Math.hypot(moves[0]![0], moves[0]![1])).toBeCloseTo(WALK_SPEED_IN_PER_S * 0.1, 6);
  });

  it('stop lets go of every key and the joystick', () => {
    const { driver, step, frames } = driven();
    driver.press('KeyW', 'forward');
    driver.stick(1, 0);
    driver.stop();
    expect(driver.moving()).toBe(false);
    step(10);
    expect(frames).toHaveLength(0);
  });
});

describe('EZD-1003 walk keys are key-map rows (Settled "Walk keys and U are key-map rows")', () => {
  it('W, S, A, D and the arrows move; Ctrl or Cmd with a letter does not', () => {
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('w'))).toBe('forward');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('W', { shiftKey: true }))).toBe('forward');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('s'))).toBe('back');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('a'))).toBe('left');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('d'))).toBe('right');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('ArrowUp'))).toBe('forward');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('ArrowDown'))).toBe('back');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('ArrowLeft'))).toBe('left');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('ArrowRight'))).toBe('right');
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('s', { ctrlKey: true }))).toBeNull();
    expect(walkDirectionOf(DEFAULT_BINDINGS, key('u'))).toBeNull();
  });

  it('reads a real key event, whose fields are getters', () => {
    // As a DOM KeyboardEvent: the fields live on the prototype, none is the object's own.
    class Ev {
      get key() {
        return 'w';
      }
      get shiftKey() {
        return false;
      }
      get ctrlKey() {
        return false;
      }
      get metaKey() {
        return false;
      }
      get altKey() {
        return false;
      }
    }
    const e = new Ev();
    expect(walkDirectionOf(DEFAULT_BINDINGS, e)).toBe('forward');
  });

  it('a changed key moves in place of the default', () => {
    const bindings = { ...DEFAULT_BINDINGS, 'walk-forward': 'I' };
    expect(walkDirectionOf(bindings, key('i'))).toBe('forward');
    expect(walkDirectionOf(bindings, key('w'))).toBeNull();
  });

  it('the default map has no clash: W is Wall on the rail and walks forward in Walk', () => {
    const map = effectiveBindings({});
    expect(map['walk-forward']).toBe('W');
    expect(checkOverrides({})).toBeNull();
    expect(usedBy(map, 'walk-forward', 'W')).toBeNull();
    expect(usedBy(map, 'wall', 'W')).toBeNull();
  });

  it('the editor map keeps a walk key the company set; an unset one reads its default', () => {
    expect(walkDirectionOf(bindingsOf({ 'walk-back': 'K' }), key('k'))).toBe('back');
    expect(walkDirectionOf(bindingsOf({ 'walk-back': 'K' }), key('s'))).toBeNull();
    expect(walkDirectionOf(bindingsOf({}), key('d'))).toBe('right');
  });

  it('a walk key clashes with another walk key and with Look up, never with a rail tool', () => {
    const map = effectiveBindings({});
    expect(refuseKey(map, 'walk-forward', 'S')).toBe('used');
    expect(refuseKey(map, 'walk-forward', 'U')).toBe('used');
    expect(refuseKey(map, 'look-up', 'W')).toBe('used');
    expect(refuseKey(map, 'walk-forward', 'C')).toBeNull();
    expect(checkOverrides({ 'walk-back': 'W' })).toBe('used');
  });
});

describe('EZD-1003 a walk view is saved and restored as Walk', () => {
  it('keeps the mode and the eye height, and puts the walker back', () => {
    const { nav } = made();
    nav.setEyeHeight(60);
    nav.walk();
    nav.move(20, 5);
    nav.look(40, -30);
    const saved = viewCameraOf(nav.state());
    expect(saved.mode).toBe('walk');
    expect(saved.eyeHeight).toBe(60);
    const before = nav.state();
    nav.home();
    nav.setEyeHeight(66);
    nav.restore(savedCameraOf(saved));
    const after = nav.state();
    expect(after.mode).toBe('walk');
    expect(after.eyeHeight).toBe(60);
    for (let i = 0; i < 3; i++) expect(after.position[i]).toBeCloseTo(before.position[i]!, 6);
    expect(after.heading).toBeCloseTo(before.heading, 6);
    expect(after.pitch).toBeCloseTo(before.pitch, 6);
  });
});
