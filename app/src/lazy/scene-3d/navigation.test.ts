// EZD-1002 (AC-EZD-1002-1 "Clicking the TOP face snaps to top view and clicking again returns to free orbit";
// AC-EZD-1002-2 "Scripted drag orbits, right-drag pans, wheel zooms"; AC-EZD-1002-3 "Home and Fit reset"; S07 Controls
// "Orbit ... Free 360° in any direction, over the top and underneath, no locked angles", "Scroll ... Zoom toward
// cursor"; vault/build/assumptions/EZD-1002.md Settled rows "Free orbit", "Cube face directions", "What a face click
// does", "Home and Fit"). The model is a 120" x 96" box 96" tall at the origin. Expected values come from those rows:
// +y is north, FRONT looks north from the south, RIGHT looks west from the east, TOP looks down with north up; Home
// is EZD-1001a's default camera (direction (-0.6, -1, 0.8), distance radius / sin(fov / 2), fov 50°); Fit keeps the
// view direction and has every corner of the model's box in the view.
import { Box3, Vector3, type Camera } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { boxCorners, createNavigation, type CubeView } from './navigation';

const BOX = new Box3(new Vector3(0, 0, 0), new Vector3(120, 96, 96));
const CENTER = new Vector3(60, 48, 48);
const W = 800;
const H = 600;

function made() {
  const onChange = vi.fn();
  const nav = createNavigation({ bounds: () => BOX.clone(), onChange });
  nav.setSize(W, H);
  nav.home();
  onChange.mockClear();
  return { nav, onChange };
}

const v = (a: readonly number[]) => new Vector3(a[0], a[1], a[2]);
const forwardOf = (nav: ReturnType<typeof made>['nav']) => {
  const s = nav.state();
  return v(s.target).sub(v(s.position)).normalize();
};
const ndcOf = (camera: Camera, p: Vector3) => {
  camera.updateMatrixWorld(true);
  return p.clone().project(camera);
};
const close = (a: Vector3, b: Vector3, digits = 6) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
};

describe('EZD-1002 Home (AC-EZD-1002-3)', () => {
  it("is EZD-1001a's default camera: from the south-west, above, at radius / sin(25°)", () => {
    const { nav } = made();
    const s = nav.state();
    // Half the box's diagonal: sqrt(120² + 96² + 96²) / 2.
    const radius = Math.sqrt(120 * 120 + 96 * 96 + 96 * 96) / 2;
    const distance = radius / Math.sin((25 * Math.PI) / 180);
    const expected = CENTER.clone().addScaledVector(
      new Vector3(-0.6, -1, 0.8).normalize(),
      distance,
    );
    expect(s.projection).toBe('perspective');
    expect(s.snapped).toBeNull();
    close(v(s.target), CENTER);
    close(v(s.position), expected, 4);
  });

  it('resets after orbit, pan, zoom and a snap', () => {
    const { nav } = made();
    const home = nav.state();
    nav.orbit(130, -70);
    nav.pan(40, 25);
    nav.wheel(-300, { x: 0.3, y: -0.2 });
    nav.cube('front');
    nav.home();
    const s = nav.state();
    expect(s.projection).toBe('perspective');
    expect(s.snapped).toBeNull();
    close(v(s.position), v(home.position), 4);
    close(v(s.target), v(home.target), 6);
    close(v(s.up), new Vector3(0, 0, 1));
  });
});

describe('EZD-1002 view cube (AC-EZD-1002-1)', () => {
  it('TOP snaps to an orthographic view looking straight down with north up, and TOP again returns to the orbit', () => {
    const { nav, onChange } = made();
    nav.orbit(90, 40);
    const before = nav.state();
    const perspective = nav.camera;
    nav.cube('top');
    const top = nav.state();
    expect(onChange).toHaveBeenCalled();
    expect(top.projection).toBe('ortho');
    expect(top.snapped).toBe('top');
    expect(nav.camera).not.toBe(perspective);
    close(forwardOf(nav), new Vector3(0, 0, -1));
    close(v(top.up), new Vector3(0, 1, 0));
    // The model's centre is the middle of the view and north is up the screen.
    close(ndcOf(nav.camera, CENTER).setZ(0), new Vector3(0, 0, 0));
    expect(ndcOf(nav.camera, new Vector3(60, 96, 48)).y).toBeGreaterThan(0);
    expect(ndcOf(nav.camera, new Vector3(120, 48, 48)).x).toBeGreaterThan(0);

    nav.cube('top');
    const back = nav.state();
    expect(back.projection).toBe('perspective');
    expect(back.snapped).toBeNull();
    expect(nav.camera).toBe(perspective);
    close(v(back.position), v(before.position));
    close(v(back.target), v(before.target));
    close(v(back.up), v(before.up));
  });

  it.each<[CubeView, [number, number, number], [number, number, number]]>([
    // [view, where the camera sits from the target, up]
    ['front', [0, -1, 0], [0, 0, 1]],
    ['back', [0, 1, 0], [0, 0, 1]],
    ['right', [1, 0, 0], [0, 0, 1]],
    ['left', [-1, 0, 0], [0, 0, 1]],
    ['bottom', [0, 0, -1], [0, 1, 0]],
    ['front-right-top', [1, -1, 1], [0, 0, 1]],
  ])('%s looks from %j', (view, from, up) => {
    const { nav } = made();
    nav.cube(view);
    const s = nav.state();
    expect(s.projection).toBe('ortho');
    close(forwardOf(nav), v(from).normalize().negate());
    // Up on the screen is the face's up, squared to the view.
    const f = forwardOf(nav);
    const screenUp = v(up).addScaledVector(f, -v(up).dot(f)).normalize();
    close(v(s.up).addScaledVector(f, -v(s.up).dot(f)).normalize(), screenUp);
  });

  it('another face while snapped keeps the camera from before the first snap', () => {
    const { nav } = made();
    const before = nav.state();
    nav.cube('top');
    nav.cube('front');
    expect(nav.state().snapped).toBe('front');
    nav.cube('front');
    const s = nav.state();
    expect(s.projection).toBe('perspective');
    close(v(s.position), v(before.position));
  });

  it('a snapped view shows every corner of the model', () => {
    const { nav } = made();
    for (const view of ['top', 'front', 'right', 'front-right-top'] as const) {
      nav.cube(view);
      for (const c of boxCorners(BOX)) {
        const p = ndcOf(nav.camera, c);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.z)).toBeLessThanOrEqual(1);
      }
      nav.home();
    }
  });
});

describe('EZD-1002 orbit, pan and zoom (AC-EZD-1002-2)', () => {
  it('a drag orbits about the target at the same distance', () => {
    const { nav, onChange } = made();
    const before = nav.state();
    nav.orbit(120, 0);
    const s = nav.state();
    expect(onChange).toHaveBeenCalled();
    close(v(s.target), v(before.target));
    expect(s.distance).toBeCloseTo(before.distance, 6);
    expect(v(s.position).distanceTo(v(before.position))).toBeGreaterThan(1);
  });

  it('goes over the top and underneath with no locked angle', () => {
    const { nav } = made();
    const start = nav.state();
    // Upward drags carry the camera over the top: at some point it looks straight down, then past it.
    let lowest = 1;
    for (let i = 0; i < 40; i += 1) {
      nav.orbit(0, H / 20);
      lowest = Math.min(lowest, forwardOf(nav).z);
    }
    expect(lowest).toBeLessThan(-0.999);
    // Two half turns' worth of drag (2 x the viewport height at a half turn each) brings it all the way round: a
    // clamp would have stopped it at the top.
    const round = nav.state();
    close(v(round.position), v(start.position), 3);
    // And underneath: the camera goes below the model.
    let lowestZ = Infinity;
    for (let i = 0; i < 20; i += 1) {
      nav.orbit(0, -H / 20);
      lowestZ = Math.min(lowestZ, nav.state().position[2]);
    }
    expect(lowestZ).toBeLessThan(0);
  });

  it('a pan moves the camera and the target together, square to the view', () => {
    const { nav } = made();
    const before = nav.state();
    const f = forwardOf(nav);
    nav.pan(50, -30);
    const s = nav.state();
    const moved = v(s.target).sub(v(before.target));
    expect(moved.length()).toBeGreaterThan(1);
    expect(moved.dot(f)).toBeCloseTo(0, 6);
    close(v(s.position).sub(v(s.target)), v(before.position).sub(v(before.target)));
    // The target point follows the cursor: drag right moves it right on the screen.
    expect(ndcOf(nav.camera, v(before.target)).x).toBeGreaterThan(0);
  });

  it('the wheel zooms toward the cursor: the point under it stays put', () => {
    const { nav } = made();
    const before = nav.state();
    const cursor = { x: 0.4, y: -0.3 };
    nav.wheel(-200, cursor);
    const s = nav.state();
    expect(s.distance).toBeLessThan(before.distance);
    // Scroll back out by the same amount gives the same distance.
    nav.wheel(200, cursor);
    expect(nav.state().distance).toBeCloseTo(before.distance, 6);
    // The model point under the cursor (on the plane through the target) keeps its place on the screen.
    nav.home();
    const cam = nav.camera;
    const f = forwardOf(nav);
    const p = new Vector3(cursor.x, cursor.y, 0.5).unproject(cam);
    const dir = p.sub(cam.position).normalize();
    const t = v(nav.state().target).sub(cam.position).dot(f) / dir.dot(f);
    const under = cam.position.clone().addScaledVector(dir, t);
    nav.wheel(-200, cursor);
    const now = ndcOf(nav.camera, under);
    expect(now.x).toBeCloseTo(cursor.x, 6);
    expect(now.y).toBeCloseTo(cursor.y, 6);
  });

  it('pan and zoom in a snapped view keep it snapped; an orbit goes back to the free perspective orbit', () => {
    const { nav } = made();
    nav.cube('top');
    const half = nav.state().halfHeight;
    nav.wheel(-200, { x: 0, y: 0 });
    expect(nav.state().halfHeight).toBeLessThan(half);
    nav.pan(20, 20);
    expect(nav.state().snapped).toBe('top');
    nav.orbit(30, 0);
    expect(nav.state().projection).toBe('perspective');
    expect(nav.state().snapped).toBeNull();
  });
});

describe('EZD-1002 Fit (AC-EZD-1002-3)', () => {
  const inView = (nav: ReturnType<typeof made>['nav']) => {
    let edge = 0;
    for (const c of boxCorners(BOX)) {
      const p = ndcOf(nav.camera, c);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(1);
      edge = Math.max(edge, Math.abs(p.x), Math.abs(p.y));
    }
    return edge;
  };

  it('keeps the view direction and brings every corner of the model into the view', () => {
    const { nav } = made();
    nav.orbit(200, 90);
    nav.wheel(-1500, { x: 0.6, y: 0.6 });
    nav.pan(300, 100);
    const f = forwardOf(nav);
    nav.fit();
    close(forwardOf(nav), f);
    // Fitted, not merely far away: the model reaches near the edge of the view.
    expect(inView(nav)).toBeGreaterThan(0.85);
  });

  it('fits a snapped view the same way and stays snapped', () => {
    const { nav } = made();
    nav.cube('front');
    nav.wheel(-1500, { x: 0.8, y: 0.1 });
    nav.fit();
    expect(nav.state().snapped).toBe('front');
    close(forwardOf(nav), new Vector3(0, 1, 0));
    expect(inView(nav)).toBeGreaterThan(0.85);
  });
});

describe('EZD-1002 orbit target (Settled "Touch": double-click or double-tap sets the orbit target)', () => {
  it('setTarget aims the camera at the point without moving it, and the orbit turns about it', () => {
    const { nav } = made();
    const before = nav.state();
    const point = new Vector3(10, 20, 30);
    nav.setTarget(point);
    const s = nav.state();
    close(v(s.target), point);
    close(v(s.position), v(before.position));
    nav.orbit(60, 20);
    expect(nav.state().distance).toBeCloseTo(s.distance, 6);
    close(v(nav.state().target), point);
  });
});
