// EZD-1004 (S07 Controls "Section": "Places a vertical section plane through the orbit target. Drag its arrow handle
// to move it; click a view cube face to align it; Flip reverses the kept side; press Section again to clear. Display
// only."; S07 Decision 2; AC-EZD-1004-1; vault/build/assumptions/EZD-1004.md Settled rows): the 3D section plane.
// Units are model inches, +z up, +y north.
// - Placing: a vertical plane through the orbit target, facing the camera's horizontal direction. The side the camera
//   is on is cut away, so the model behind the plane shows. Looking straight down or up there is no horizontal
//   direction; the plane then faces the top of the screen.
// - `plane` is the clipping plane the scene's materials take: the kept side is where normal · p + constant >= 0.
// - Flip negates the normal: the plane stays where it is and the other side is kept.
// - A view cube face turns the plane square to that face's view (FRONT faces north, RIGHT faces west, TOP faces
//   down), through the point it is at, cutting away the side that view looks from. The camera does not move.
// - The arrow handle sits on the plane's point and moves it along the direction the plane was placed or aligned
//   with; a flip does not turn that direction.
// Nothing here is saved: the plane is display state of the open 3D view.
import { Plane, Vector3 } from 'three';
import { cubeDirection, type Navigation, type ViewFace } from './navigation';

type Xyz = readonly [number, number, number];

export type SectionState = {
  flipped: boolean;
  // The clipping plane: unit normal and constant. A point p is kept when normal · p + constant >= 0.
  normal: Xyz;
  constant: number;
  // The point on the plane the handle sits at.
  point: Xyz;
};

// Where the handle is drawn: normalised device coordinates (-1..1, +y up), and the direction on screen the handle's
// arrow points (degrees clockwise from screen right, as CSS rotates).
export type SectionHandle = { x: number; y: number; angle: number };

export type Section = {
  readonly plane: Plane;
  on(): boolean;
  flipped(): boolean;
  // Null while there is no section.
  state(): SectionState | null;
  // Section pressed: places the plane, or clears it when there is one.
  toggle(): void;
  flip(): void;
  align(face: ViewFace): void;
  // Moves the plane along its direction, in inches.
  move(inches: number): void;
  // Moves the plane by a drag of its handle, in pixels (+x right, +y down).
  drag(dx: number, dy: number): void;
  handle(): SectionHandle | null;
  // Whether a model point is on the kept side (everything is kept with no section).
  keeps(point: Vector3): boolean;
  subscribe(listener: () => void): () => void;
};

// The handle stays this far inside the viewport's edge when the plane's point is outside it.
export const HANDLE_EDGE = 0.9;
// A plane whose direction is this close to the line of sight (its screen length under this share of a same-length
// step across the screen) is moved by dragging up and down instead.
const END_ON = 0.2;

export function createSection(o: {
  navigation: Navigation;
  size: () => { width: number; height: number };
  onChange: () => void;
}): Section {
  const nav = o.navigation;
  const plane = new Plane(new Vector3(0, 1, 0), 0);
  let on = false;
  let flipped = false;
  // The direction the plane was placed or aligned with (unit), and the point on it.
  const dir = new Vector3(0, 1, 0);
  const point = new Vector3();
  const listeners = new Set<() => void>();

  const changed = () => {
    plane.normal.copy(dir).multiplyScalar(flipped ? -1 : 1);
    plane.constant = -plane.normal.dot(point);
    o.onChange();
    for (const l of [...listeners]) l();
  };

  // The camera's horizontal direction; the top of the screen when it looks straight down or up.
  const placeDirection = (): Vector3 => {
    const s = nav.state();
    const f = new Vector3(s.target[0] - s.position[0], s.target[1] - s.position[1], 0);
    if (f.length() > 1e-6 * Math.max(1, s.distance)) return f.normalize();
    const up = new Vector3(s.up[0], s.up[1], 0);
    if (up.lengthSq() > 1e-12) return up.normalize();
    return new Vector3(0, 1, 0);
  };

  // The screen step, in pixels (+y down), of a model step `v` from the plane's point; null when the point is not in
  // front of the camera.
  const onScreen = () => {
    const cam = nav.camera;
    const { width, height } = o.size();
    const a = point.clone().project(cam);
    if (!(a.z >= -1 && a.z <= 1) || width <= 0 || height <= 0) return null;
    const step = (v: Vector3): [number, number] => {
      const b = point.clone().add(v).project(cam);
      return [((b.x - a.x) * width) / 2, (-(b.y - a.y) * height) / 2];
    };
    const along = step(dir);
    // One inch across the screen at the point, for scale.
    const across = step(new Vector3(0, 1, 0).transformDirection(cam.matrixWorld));
    const perInch = Math.hypot(across[0], across[1]);
    const length = Math.hypot(along[0], along[1]);
    const endOn = length < END_ON * perInch;
    // End on, the handle points up when the plane's direction goes away from the camera, down when toward it.
    const away = dir.dot(cam.getWorldDirection(new Vector3())) >= 0 ? 1 : -1;
    return { a, along, length, perInch, endOn, away };
  };

  const section: Section = {
    plane,
    on: () => on,
    flipped: () => flipped,
    state() {
      if (!on) return null;
      return {
        flipped,
        normal: [plane.normal.x, plane.normal.y, plane.normal.z],
        constant: plane.constant,
        point: [point.x, point.y, point.z],
      };
    },
    toggle() {
      if (on) on = false;
      else {
        on = true;
        dir.copy(placeDirection());
        const t = nav.state().target;
        point.set(t[0], t[1], t[2]);
      }
      flipped = false;
      changed();
    },
    flip() {
      if (!on) return;
      flipped = !flipped;
      changed();
    },
    align(face) {
      if (!on) return;
      dir.copy(cubeDirection(face).from.negate());
      flipped = false;
      changed();
    },
    move(inches) {
      if (!on || !Number.isFinite(inches) || inches === 0) return;
      point.addScaledVector(dir, inches);
      changed();
    },
    drag(dx, dy) {
      if (!on) return;
      const s = onScreen();
      if (s === null || s.perInch <= 0) return;
      if (s.endOn) section.move((-dy / s.perInch) * s.away);
      else section.move((dx * s.along[0] + dy * s.along[1]) / (s.length * s.length));
    },
    handle() {
      if (!on) return null;
      const s = onScreen();
      if (s === null) return null;
      const clamp = (v: number) => Math.max(-HANDLE_EDGE, Math.min(HANDLE_EDGE, v));
      const angle = s.endOn
        ? -90 * s.away
        : (Math.atan2(s.along[1], s.along[0]) * 180) / Math.PI;
      return { x: clamp(s.a.x), y: clamp(s.a.y), angle };
    },
    keeps: (p) => !on || plane.distanceToPoint(p) >= 0,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return section;
}
