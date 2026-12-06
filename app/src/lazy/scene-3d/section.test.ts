// EZD-1004 (AC-EZD-1004-1 "Flip reverses the kept side"; S07 Controls "Section"; S07 Decision 2;
// vault/build/assumptions/EZD-1004.md Settled "Plane before alignment; Flip", "A cube face click while Section is on").
// The model's box is x 0..120, y 0..96, z 0..96 in an 800 x 600 viewport, so the orbit target at Home is its centre
// (60, 48, 48) and the Home camera sits to the south-west, above (EZD-1002 HOME_DIRECTION -0.6, -1, 0.8). Its
// horizontal direction is therefore (0.6, 1, 0) normalised.
import { Box3, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createNavigation } from './navigation';
import { HANDLE_EDGE, createSection } from './section';

const W = 800;
const H = 600;

function make() {
  const onChange = vi.fn();
  const nav = createNavigation({
    bounds: () => new Box3(new Vector3(0, 0, 0), new Vector3(120, 96, 96)),
    onChange: () => {},
  });
  nav.setSize(W, H);
  nav.home();
  const section = createSection({
    navigation: nav,
    size: () => ({ width: W, height: H }),
    onChange,
  });
  return { nav, section, onChange };
}

const HORIZONTAL = [0.6 / Math.hypot(0.6, 1), 1 / Math.hypot(0.6, 1), 0];
// On the camera's side of the target (south-west) and on the far side (north-east).
const NEAR_SIDE = new Vector3(10, 10, 48);
const FAR_SIDE = new Vector3(110, 86, 48);

const close = (a: readonly number[], b: readonly number[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
};

describe('EZD-1004 the section plane', () => {
  it('there is no section until Section is pressed, and everything is kept', () => {
    const { section } = make();
    expect(section.on()).toBe(false);
    expect(section.state()).toBeNull();
    expect(section.handle()).toBeNull();
    expect(section.keeps(NEAR_SIDE)).toBe(true);
    expect(section.keeps(FAR_SIDE)).toBe(true);
  });

  it('Section places a vertical plane through the orbit target, facing the camera\'s horizontal direction, and cuts away the camera\'s side', () => {
    const { nav, section, onChange } = make();
    section.toggle();
    expect(section.on()).toBe(true);
    const s = section.state()!;
    close(s.normal, HORIZONTAL);
    // Vertical: the normal has no height.
    expect(s.normal[2]).toBe(0);
    expect(s.point).toEqual(nav.state().target);
    close(s.point, [60, 48, 48]);
    // Through the target.
    expect(section.plane.distanceToPoint(new Vector3(60, 48, 48))).toBeCloseTo(0, 9);
    expect(section.keeps(NEAR_SIDE)).toBe(false);
    expect(section.keeps(FAR_SIDE)).toBe(true);
    expect(s.flipped).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('AC-EZD-1004-1 Flip reverses the kept side and leaves the plane where it is; Flip again gives it back', () => {
    const { section } = make();
    section.toggle();
    const before = section.state()!;
    section.flip();
    const s = section.state()!;
    expect(s.flipped).toBe(true);
    close(s.normal, HORIZONTAL.map((v) => -v));
    expect(s.constant).toBeCloseTo(-before.constant, 9);
    expect(s.point).toEqual(before.point);
    expect(section.plane.distanceToPoint(new Vector3(60, 48, 48))).toBeCloseTo(0, 9);
    expect(section.keeps(NEAR_SIDE)).toBe(true);
    expect(section.keeps(FAR_SIDE)).toBe(false);

    section.flip();
    expect(section.flipped()).toBe(false);
    expect(section.keeps(NEAR_SIDE)).toBe(false);
    expect(section.keeps(FAR_SIDE)).toBe(true);
  });

  it('Section again clears it; the next section is placed afresh, not flipped', () => {
    const { nav, section } = make();
    section.toggle();
    section.flip();
    section.move(20);
    section.toggle();
    expect(section.on()).toBe(false);
    expect(section.state()).toBeNull();
    expect(section.keeps(NEAR_SIDE)).toBe(true);
    section.toggle();
    expect(section.flipped()).toBe(false);
    expect(section.state()!.point).toEqual(nav.state().target);
  });

  it('Flip, a face and a move do nothing with no section', () => {
    const { section, onChange } = make();
    section.flip();
    section.align('front');
    section.move(10);
    section.drag(10, 10);
    expect(section.state()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('looking straight down, the plane faces the top of the screen (north in the TOP view)', () => {
    const { nav, section } = make();
    nav.cube('top');
    section.toggle();
    close(section.state()!.normal, [0, 1, 0]);
    expect(section.keeps(new Vector3(60, 10, 0))).toBe(false);
    expect(section.keeps(new Vector3(60, 90, 0))).toBe(true);
  });

  it('a view cube face aligns the plane to that face through its point and does not move the camera', () => {
    const { nav, section } = make();
    section.toggle();
    section.flip();
    const camera = nav.state();
    const point = section.state()!.point;

    // FRONT is seen from the south looking north: the south side is cut away.
    section.align('front');
    close(section.state()!.normal, [0, 1, 0]);
    expect(section.state()!.point).toEqual(point);
    expect(section.flipped()).toBe(false);
    expect(section.keeps(new Vector3(60, 10, 48))).toBe(false);
    expect(section.keeps(new Vector3(60, 90, 48))).toBe(true);
    // RIGHT is seen from the east looking west.
    section.align('right');
    close(section.state()!.normal, [-1, 0, 0]);
    expect(section.keeps(new Vector3(110, 48, 48))).toBe(false);
    expect(section.keeps(new Vector3(10, 48, 48))).toBe(true);
    // TOP is seen from above looking down.
    section.align('top');
    close(section.state()!.normal, [0, 0, -1]);
    expect(section.keeps(new Vector3(60, 48, 90))).toBe(false);
    expect(section.keeps(new Vector3(60, 48, 10))).toBe(true);
    expect(section.state()!.point).toEqual(point);

    expect(nav.state()).toEqual(camera);
  });

  it('a move carries the plane along its direction; a flip does not turn that direction', () => {
    const { section } = make();
    section.toggle();
    section.align('right');
    section.move(10);
    close(section.state()!.point, [50, 48, 48]);
    expect(section.keeps(new Vector3(55, 48, 48))).toBe(false);
    section.flip();
    section.move(10);
    close(section.state()!.point, [40, 48, 48]);
    expect(section.keeps(new Vector3(55, 48, 48))).toBe(true);
  });

  it('dragging the handle along its arrow moves the plane by the same distance on screen', () => {
    const { nav, section } = make();
    nav.cube('top');
    section.toggle();
    // The TOP view is orthographic: the viewport's 600 px show twice the half height, in inches.
    const pxPerInch = H / (2 * nav.state().halfHeight);
    // North is up the screen: 10" north is a drag up.
    section.drag(0, -10 * pxPerInch);
    close(section.state()!.point, [60, 58, 48]);
    // A drag across the arrow does not move it.
    section.drag(40, 0);
    close(section.state()!.point, [60, 58, 48]);
    section.drag(15, 4 * pxPerInch);
    close(section.state()!.point, [60, 54, 48]);
  });

  it('seen end on (FRONT view, plane facing north), dragging up moves the plane away', () => {
    const { nav, section } = make();
    nav.cube('front');
    section.toggle();
    close(section.state()!.normal, [0, 1, 0]);
    const pxPerInch = H / (2 * nav.state().halfHeight);
    expect(section.handle()!.angle).toBe(-90);
    section.drag(0, -12 * pxPerInch);
    close(section.state()!.point, [60, 60, 48]);
    section.drag(0, 6 * pxPerInch);
    close(section.state()!.point, [60, 54, 48]);
  });

  it('the handle sits on the plane\'s point, its arrow along the plane\'s direction, and stays inside the viewport', () => {
    const { nav, section } = make();
    nav.cube('top');
    section.toggle();
    // The target is the middle of the view; north is up the screen (-90 degrees as CSS turns).
    let h = section.handle()!;
    expect(h.x).toBeCloseTo(0, 9);
    expect(h.y).toBeCloseTo(0, 9);
    expect(h.angle).toBeCloseTo(-90, 6);
    section.move(10);
    h = section.handle()!;
    expect(h.y).toBeCloseTo(10 / nav.state().halfHeight, 9);
    // RIGHT faces west: left on the screen.
    section.align('right');
    expect(Math.abs(section.handle()!.angle)).toBeCloseTo(180, 6);
    // Far outside the view, the handle waits at the edge.
    section.move(-100000);
    expect(section.handle()!.x).toBe(HANDLE_EDGE);
  });

  it('tells its listeners of every change, until they leave', () => {
    const { section } = make();
    const listener = vi.fn();
    const off = section.subscribe(listener);
    section.toggle();
    section.flip();
    section.align('front');
    section.move(5);
    expect(listener).toHaveBeenCalledTimes(4);
    off();
    section.toggle();
    expect(listener).toHaveBeenCalledTimes(4);
  });
});
