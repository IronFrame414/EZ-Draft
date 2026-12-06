// EZD-1002 (S07 Controls "Orbit", "Left-drag", "Right-drag or Shift-drag", "Scroll", "One-finger drag", "Two-finger
// drag", "Pinch", "Double-click object", "View cube face or corner", "Home", "Fit to screen"; AC-EZD-1002-1, -2, -3;
// vault/build/assumptions/EZD-1002.md Settled rows): the 3D camera and how it moves. Units are model inches, +z up,
// +y north.
// - Orbit is trackball style about the target: the camera's offset from the target and its up vector turn together,
//   so it goes over the top and underneath with no locked angle and no polar clamp.
// - Pan moves the camera and the target together, so the point under the cursor follows it.
// - Zoom scales about the point under the cursor on the plane through the target, so that point stays put.
// - A view cube face or corner snaps to that view in orthographic projection, fitted to the model; the same face
//   again returns to the free perspective orbit at the camera from before the snap.
// - Home is EZD-1001a's default camera (the model seen from the south-west, above); Fit keeps the view direction
//   and moves the camera until every corner of the visible model's box is in the view.
// Every change asks for one frame through `onChange`; there is no frame loop.
// EZD-1006 (AC-EZD-1006-1 "A saved view restores the same camera"; assumptions EZD-1006 Settled "Restores the same
// camera"): `restore` puts back a saved camera as it was: projection, position, target, up, field of view and, for an
// ortho view, its half height. It leaves any cube snap, so the next cube press snaps afresh.
// EZD-1003 (S07 Controls "Walk", "Look up"; Decision 1; AC-EZD-1003-1; vault/build/assumptions/EZD-1003.md Settled
// "Eye height", "Look up"): the walk camera. It stands at the eye height (the company's walk_eye_height, 66" unless
// set; the status bar edits it for this session) and keeps a heading and a pitch: a drag turns the head, a move goes
// along the heading on the level, so its height never changes. Walk starts at the orbit target's plan point facing
// the way the camera faced. Look up is that camera pitched straight up with its heading kept; a drag down brings it
// back to level. Home, Fit, a cube press and Orbit leave it; pan, zoom and a double-click target do nothing in it.
import {
  Box3,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  type Camera,
} from 'three';

export type ViewFace = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';
export type ViewCorner = `${'front' | 'back'}-${'left' | 'right'}-${'top' | 'bottom'}`;
export type CubeView = ViewFace | ViewCorner;
export type Projection = 'perspective' | 'ortho';
// EZD-1003: the free orbit (and its snapped views), or the walk camera.
export type CameraMode = 'orbit' | 'walk';
type Xyz = readonly [number, number, number];

export type CameraState = {
  projection: Projection;
  // The cube view the camera is snapped to; null in the free orbit.
  snapped: CubeView | null;
  position: Xyz;
  target: Xyz;
  up: Xyz;
  // Perspective: the camera's distance to the target. Ortho: the half height of the view, in inches.
  distance: number;
  halfHeight: number;
  // EZD-1006: the perspective camera's vertical field of view, in degrees.
  fov: number;
  // EZD-1003: orbit or walk; the walk camera's eye height (inches); its heading (radians from +x, counter-clockwise)
  // and pitch (radians up from level), both 0 in the orbit.
  mode: CameraMode;
  eyeHeight: number;
  heading: number;
  pitch: number;
};

// EZD-1006: a camera as a saved view keeps it. `halfHeight` is the ortho view's half height (null in perspective).
export type SavedCamera = {
  projection: Projection;
  position: Xyz;
  target: Xyz;
  up: Xyz;
  fov: number;
  halfHeight: number | null;
  // EZD-1003: a walk view: the eye height it was saved at.
  walk?: { eyeHeight: number } | null;
};

export type Navigation = {
  // The camera drawn now: the perspective camera, or the orthographic one while snapped.
  readonly camera: Camera;
  state(): CameraState;
  setSize(width: number, height: number): void;
  // Pixels of pointer movement.
  orbit(dx: number, dy: number): void;
  pan(dx: number, dy: number): void;
  // `factor` below 1 zooms in. `ndc` is the cursor in normalised device coordinates (-1..1, +y up).
  zoom(factor: number, ndc: { x: number; y: number }): void;
  // A mouse wheel's deltaY (pixels) at the cursor.
  wheel(deltaY: number, ndc: { x: number; y: number }): void;
  cube(view: CubeView): void;
  home(): void;
  fit(): void;
  setTarget(point: Vector3): void;
  // EZD-1006: puts back a saved camera.
  restore(saved: SavedCamera): void;
  // EZD-1003: the walk camera. `walk` starts it (at the target's plan point, heading kept); `orbitMode` leaves it,
  // orbiting about the point it looked at. `look` turns the head by pixels of drag; `move` steps along the heading
  // (forward) and square to it (right), in inches, on the level. `lookUp` is the Look up preset.
  walk(): void;
  orbitMode(): void;
  look(dx: number, dy: number): void;
  move(forward: number, right: number): void;
  lookUp(): void;
  // This session's eye height, in inches; the walk camera moves to it.
  setEyeHeight(inches: number): void;
  subscribe(listener: () => void): () => void;
};

export const FOV_DEG = 50;
// A drag the viewport's height turns the camera half a turn.
export const ORBIT_RADIANS_PER_HEIGHT = Math.PI;
// One wheel notch (deltaY 100) zooms by 2^(100/500), about 15%.
export const WHEEL_PIXELS_PER_DOUBLING = 500;
// The camera keeps this far from its target, and an ortho view at least this tall, in inches.
export const MIN_DISTANCE_IN = 6;
// Fit and the snapped views leave this much room round the model.
export const FIT_MARGIN = 1.05;
// EZD-1001a's default camera: from the south-west, above, at least a 12" radius.
export const HOME_DIRECTION: Xyz = [-0.6, -1, 0.8];
const HOME_MIN_RADIUS_IN = 12;
const NEAR = 1;
const FAR = 100000;
// EZD-1003: the company default eye height (registry walk_eye_height, 5'-6") until the editor gives the setting.
export const DEFAULT_EYE_HEIGHT_IN = 66;
// The walk camera's target sits this far ahead of the eye, so Orbit from Walk turns about a point in the room.
export const WALK_TARGET_IN = 120;

const Z_UP = new Vector3(0, 0, 1);
const NORTH = new Vector3(0, 1, 0);

// The camera's offset from the target (where it sits) and its up vector, for each face (assumptions Settled "Cube
// face directions": FRONT looks north from the south, RIGHT looks west from the east, TOP looks down with north up).
const FACE: Record<ViewFace, { from: Vector3; up: Vector3 }> = {
  top: { from: new Vector3(0, 0, 1), up: NORTH },
  bottom: { from: new Vector3(0, 0, -1), up: NORTH },
  front: { from: new Vector3(0, -1, 0), up: Z_UP },
  back: { from: new Vector3(0, 1, 0), up: Z_UP },
  right: { from: new Vector3(1, 0, 0), up: Z_UP },
  left: { from: new Vector3(-1, 0, 0), up: Z_UP },
};

export function cubeDirection(view: CubeView): { from: Vector3; up: Vector3 } {
  if (!view.includes('-')) {
    const f = FACE[view as ViewFace];
    return { from: f.from.clone(), up: f.up.clone() };
  }
  const [ns, ew, ud] = view.split('-');
  const from = new Vector3(
    ew === 'right' ? 1 : -1,
    ns === 'front' ? -1 : 1,
    ud === 'top' ? 1 : -1,
  ).normalize();
  return { from, up: Z_UP.clone() };
}

const xyz = (v: Vector3): Xyz => [v.x, v.y, v.z];
const HALF_PI = Math.PI / 2;
const clampPitch = (p: number) => Math.min(HALF_PI, Math.max(-HALF_PI, p));

// EZD-1003: the walk camera's forward, right and up for a heading and pitch. Right is level (square to the heading),
// so the pose holds straight up and straight down.
export function walkBasis(heading: number, pitch: number) {
  const level = new Vector3(Math.cos(heading), Math.sin(heading), 0);
  const forward = level
    .clone()
    .multiplyScalar(Math.cos(pitch))
    .add(new Vector3(0, 0, Math.sin(pitch)));
  const right = new Vector3(Math.sin(heading), -Math.cos(heading), 0);
  const up = right.clone().cross(forward).normalize();
  return { level, forward, right, up };
}

// The 8 corners of a box.
export function boxCorners(box: Box3): Vector3[] {
  const out: Vector3[] = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) out.push(new Vector3(x, y, z));
  return out;
}

export function createNavigation(o: { bounds: () => Box3; onChange: () => void }): Navigation {
  const perspective = new PerspectiveCamera(FOV_DEG, 1, NEAR, FAR);
  perspective.up.copy(Z_UP);
  const ortho = new OrthographicCamera(-1, 1, 1, -1, NEAR, FAR);
  // The shared renderer leaves a `manual` camera's frustum alone (render-root.ts); this one is sized here.
  (ortho as OrthographicCamera & { manual?: boolean }).manual = true;
  ortho.up.copy(Z_UP);

  let width = 1;
  let height = 1;
  let projection: Projection = 'perspective';
  let fov = FOV_DEG;
  let snapped: CubeView | null = null;
  // The perspective pose before the first snap, given back by a second press of the same view.
  let preSnap: { position: Vector3; target: Vector3; up: Vector3 } | null = null;
  const target = new Vector3();
  // The ortho view's half height, and how far its camera sits back from the target (outside the model).
  let halfHeight = 120;
  let orthoBack = 1000;
  const listeners = new Set<() => void>();
  // EZD-1003: the walk camera's state.
  let mode: CameraMode = 'orbit';
  let eyeHeight = DEFAULT_EYE_HEIGHT_IN;
  let heading = 0;
  let pitch = 0;

  const tanHalf = () => Math.tan((fov * Math.PI) / 360);
  const aspect = () => (height > 0 ? width / height : 1);
  const current = (): PerspectiveCamera | OrthographicCamera =>
    projection === 'perspective' ? perspective : ortho;

  const changed = () => {
    o.onChange();
    for (const l of [...listeners]) l();
  };

  const applyOrtho = () => {
    const a = aspect();
    ortho.left = -halfHeight * a;
    ortho.right = halfHeight * a;
    ortho.top = halfHeight;
    ortho.bottom = -halfHeight;
    ortho.zoom = 1;
    ortho.updateProjectionMatrix();
  };

  // The camera's basis: forward (to the target), up (square to forward) and right.
  const basis = (cam: Camera) => {
    const forward = target.clone().sub(cam.position).normalize();
    if (forward.lengthSq() === 0) forward.set(0, 1, 0);
    const up = cam.up.clone().addScaledVector(forward, -cam.up.dot(forward));
    if (up.lengthSq() < 1e-12) up.copy(Math.abs(forward.z) < 0.99 ? Z_UP : NORTH);
    up.normalize();
    const right = forward.clone().cross(up).normalize();
    return { forward, up, right };
  };

  const place = (cam: Camera, position: Vector3, up: Vector3) => {
    cam.position.copy(position);
    cam.up.copy(up);
    cam.lookAt(target);
    cam.updateMatrixWorld(true);
  };

  // The box of the visible model; around the target when there is none.
  const modelBox = (): Box3 => {
    const b = o.bounds();
    if (!b.isEmpty()) return b;
    return new Box3(
      target.clone().subScalar(HOME_MIN_RADIUS_IN),
      target.clone().addScalar(HOME_MIN_RADIUS_IN),
    );
  };

  // Fits `box` in a view along `forward` (with `up`): the perspective distance that puts every corner in the
  // frustum, or the ortho half height that does.
  const fitBox = (box: Box3, forward: Vector3, upHint: Vector3) => {
    const center = box.getCenter(new Vector3());
    const right = forward.clone().cross(upHint).normalize();
    const up = right.clone().cross(forward).normalize();
    const t = tanHalf();
    const a = aspect();
    let distance = MIN_DISTANCE_IN;
    let half = MIN_DISTANCE_IN;
    let depth = 0;
    for (const c of boxCorners(box)) {
      const rel = c.clone().sub(center);
      const x = Math.abs(rel.dot(right));
      const y = Math.abs(rel.dot(up));
      const z = rel.dot(forward);
      distance = Math.max(distance, x / (t * a) - z, y / t - z, NEAR - z);
      half = Math.max(half, y, x / a);
      depth = Math.max(depth, Math.abs(z));
    }
    return { center, distance: distance * FIT_MARGIN, half: half * FIT_MARGIN, back: depth + 120 };
  };

  const setPerspective = (position: Vector3, up: Vector3) => {
    projection = 'perspective';
    place(perspective, position, up);
  };

  // EZD-1003: puts the perspective camera at the walk pose: the eye at (x, y, eye height), turned by heading and
  // pitch, its target WALK_TARGET_IN ahead.
  const placeWalk = (x: number, y: number) => {
    const { forward, right, up } = walkBasis(heading, pitch);
    projection = 'perspective';
    perspective.position.set(x, y, eyeHeight);
    perspective.up.copy(up);
    perspective.quaternion.setFromRotationMatrix(
      new Matrix4().makeBasis(right, up, forward.clone().negate()),
    );
    perspective.updateMatrixWorld(true);
    target.copy(perspective.position).addScaledVector(forward, WALK_TARGET_IN);
  };

  // The heading the camera faces: its forward on the level, or its up's when it looks straight down or up.
  const headingNow = (): number => {
    const { forward, up } = basis(current());
    const flat = Math.hypot(forward.x, forward.y) > 1e-6 ? forward : up.multiplyScalar(-Math.sign(forward.z));
    return Math.hypot(flat.x, flat.y) > 1e-6 ? Math.atan2(flat.y, flat.x) : HALF_PI;
  };

  // Starts the walk camera at the target's plan point (keeping the heading), unless it already walks.
  const startWalk = () => {
    if (mode === 'walk') return;
    heading = headingNow();
    pitch = 0;
    mode = 'walk';
    snapped = null;
    preSnap = null;
    placeWalk(target.x, target.y);
  };
  const leaveWalk = () => {
    if (mode !== 'walk') return;
    mode = 'orbit';
    heading = 0;
    pitch = 0;
  };

  const setOrthoView = (forward: Vector3, up: Vector3) => {
    projection = 'ortho';
    applyOrtho();
    place(ortho, target.clone().addScaledVector(forward, -orthoBack), up);
  };

  const nav: Navigation = {
    get camera() {
      return current();
    },
    state() {
      const cam = current();
      return {
        projection,
        snapped,
        position: xyz(cam.position),
        target: xyz(target),
        up: xyz(cam.up),
        distance: cam.position.distanceTo(target),
        halfHeight:
          projection === 'ortho' ? halfHeight : cam.position.distanceTo(target) * tanHalf(),
        fov,
        mode,
        eyeHeight,
        heading,
        pitch,
      };
    },
    setSize(w, h) {
      if (w <= 0 || h <= 0) return;
      width = w;
      height = h;
      perspective.aspect = aspect();
      perspective.updateProjectionMatrix();
      applyOrtho();
      changed();
    },
    orbit(dx, dy) {
      if (dx === 0 && dy === 0) return;
      // EZD-1003: in Walk a drag turns the head.
      if (mode === 'walk') return nav.look(dx, dy);
      // The free orbit is perspective: an orbit from a snapped view leaves it at the same direction and scale.
      if (projection === 'ortho') {
        const { forward, up } = basis(ortho);
        const d = Math.max(halfHeight / tanHalf(), MIN_DISTANCE_IN);
        setPerspective(target.clone().addScaledVector(forward, -d), up);
        snapped = null;
        preSnap = null;
      }
      const { up, right } = basis(perspective);
      const k = ORBIT_RADIANS_PER_HEIGHT / height;
      const q = new Quaternion()
        .setFromAxisAngle(up, -dx * k)
        .multiply(new Quaternion().setFromAxisAngle(right, -dy * k));
      const offset = perspective.position.clone().sub(target).applyQuaternion(q);
      const newUp = perspective.up.clone().applyQuaternion(q);
      setPerspective(target.clone().add(offset), newUp);
      changed();
    },
    pan(dx, dy) {
      if ((dx === 0 && dy === 0) || mode === 'walk') return;
      const cam = current();
      const { up, right } = basis(cam);
      const perPixel =
        projection === 'ortho'
          ? (2 * halfHeight) / height
          : (2 * cam.position.distanceTo(target) * tanHalf()) / height;
      const move = right.multiplyScalar(-dx * perPixel).addScaledVector(up, dy * perPixel);
      target.add(move);
      cam.position.add(move);
      cam.updateMatrixWorld(true);
      changed();
    },
    zoom(factor, ndc) {
      if (!(factor > 0) || factor === 1 || mode === 'walk') return;
      const cam = current();
      const { forward, up, right } = basis(cam);
      if (projection === 'ortho') {
        const s = Math.max(factor, MIN_DISTANCE_IN / halfHeight);
        const p = target
          .clone()
          .addScaledVector(right, ndc.x * halfHeight * aspect())
          .addScaledVector(up, ndc.y * halfHeight);
        target.copy(p.clone().add(target.clone().sub(p).multiplyScalar(s)));
        halfHeight *= s;
        applyOrtho();
        place(ortho, target.clone().addScaledVector(forward, -orthoBack), up);
      } else {
        const d = cam.position.distanceTo(target);
        const s = Math.max(factor, MIN_DISTANCE_IN / d);
        const t = tanHalf();
        // The point under the cursor on the plane through the target, square to the view.
        const ray = forward
          .clone()
          .addScaledVector(right, ndc.x * t * aspect())
          .addScaledVector(up, ndc.y * t);
        const p = cam.position.clone().addScaledVector(ray, d);
        target.copy(p.clone().add(target.clone().sub(p).multiplyScalar(s)));
        cam.position.copy(p.clone().add(cam.position.clone().sub(p).multiplyScalar(s)));
        cam.updateMatrixWorld(true);
      }
      changed();
    },
    wheel(deltaY, ndc) {
      nav.zoom(2 ** (deltaY / WHEEL_PIXELS_PER_DOUBLING), ndc);
    },
    cube(view) {
      leaveWalk();
      if (snapped === view && preSnap !== null) {
        const back = preSnap;
        snapped = null;
        preSnap = null;
        target.copy(back.target);
        setPerspective(back.position, back.up);
        changed();
        return;
      }
      if (snapped === null && projection === 'perspective')
        preSnap = {
          position: perspective.position.clone(),
          target: target.clone(),
          up: perspective.up.clone(),
        };
      const { from, up } = cubeDirection(view);
      const forward = from.clone().negate();
      const fitted = fitBox(modelBox(), forward, up);
      target.copy(fitted.center);
      halfHeight = fitted.half;
      orthoBack = fitted.back;
      snapped = view;
      setOrthoView(forward, up);
      changed();
    },
    home() {
      leaveWalk();
      const box = modelBox();
      const center = box.getCenter(new Vector3());
      const radius = Math.max(box.getSize(new Vector3()).length() / 2, HOME_MIN_RADIUS_IN);
      const distance = radius / Math.sin((fov * Math.PI) / 360);
      target.copy(center);
      snapped = null;
      preSnap = null;
      setPerspective(
        center.clone().addScaledVector(new Vector3(...HOME_DIRECTION).normalize(), distance),
        Z_UP,
      );
      changed();
    },
    fit() {
      leaveWalk();
      const cam = current();
      const { forward, up } = basis(cam);
      const fitted = fitBox(modelBox(), forward, up);
      target.copy(fitted.center);
      if (projection === 'ortho') {
        halfHeight = fitted.half;
        orthoBack = fitted.back;
        setOrthoView(forward, up);
      } else setPerspective(fitted.center.clone().addScaledVector(forward, -fitted.distance), up);
      changed();
    },
    setTarget(point) {
      if (mode === 'walk') return;
      const cam = current();
      const { up } = basis(cam);
      if (projection === 'ortho') {
        const { forward } = basis(cam);
        target.copy(point);
        place(ortho, target.clone().addScaledVector(forward, -orthoBack), up);
      } else {
        if (point.distanceTo(cam.position) < MIN_DISTANCE_IN) return;
        target.copy(point);
        const { up: square } = basis(cam);
        place(cam, cam.position.clone(), square);
      }
      changed();
    },
    restore(saved) {
      const position = new Vector3(...saved.position);
      const up = new Vector3(...saved.up);
      snapped = null;
      preSnap = null;
      leaveWalk();
      target.set(...saved.target);
      fov = saved.fov;
      perspective.fov = fov;
      perspective.updateProjectionMatrix();
      // EZD-1003: a walk view stands at its eye height, facing its target.
      if (saved.walk != null && saved.projection === 'perspective') {
        const forward = target.clone().sub(position).normalize();
        eyeHeight = saved.walk.eyeHeight;
        mode = 'walk';
        pitch = clampPitch(Math.asin(Math.max(-1, Math.min(1, forward.z))));
        const flat = Math.hypot(forward.x, forward.y) > 1e-6 ? forward : up.clone().multiplyScalar(-Math.sign(forward.z));
        heading = Math.atan2(flat.y, flat.x);
        placeWalk(position.x, position.y);
        changed();
        return;
      }
      if (saved.projection === 'ortho' && saved.halfHeight !== null && saved.halfHeight > 0) {
        projection = 'ortho';
        halfHeight = saved.halfHeight;
        orthoBack = Math.max(position.distanceTo(target), NEAR);
        applyOrtho();
        place(ortho, position, up);
      } else setPerspective(position, up);
      changed();
    },
    walk() {
      if (mode === 'walk') return;
      startWalk();
      changed();
    },
    orbitMode() {
      if (mode !== 'walk') return;
      leaveWalk();
      changed();
    },
    look(dx, dy) {
      if (mode !== 'walk' || (dx === 0 && dy === 0)) return;
      const k = ORBIT_RADIANS_PER_HEIGHT / height;
      heading -= dx * k;
      pitch = clampPitch(pitch - dy * k);
      placeWalk(perspective.position.x, perspective.position.y);
      changed();
    },
    move(forward, right) {
      if (mode !== 'walk' || (forward === 0 && right === 0)) return;
      const { level, right: side } = walkBasis(heading, pitch);
      const x = perspective.position.x + level.x * forward + side.x * right;
      const y = perspective.position.y + level.y * forward + side.y * right;
      placeWalk(x, y);
      changed();
    },
    lookUp() {
      startWalk();
      pitch = HALF_PI;
      placeWalk(perspective.position.x, perspective.position.y);
      changed();
    },
    setEyeHeight(inches) {
      if (!(inches > 0) || !Number.isFinite(inches) || inches === eyeHeight) return;
      eyeHeight = inches;
      if (mode === 'walk') placeWalk(perspective.position.x, perspective.position.y);
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return nav;
}
