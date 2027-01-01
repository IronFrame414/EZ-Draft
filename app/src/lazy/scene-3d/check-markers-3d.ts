// EZD-3117 (2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item in Plan, Elevation
// and 3D"; audit decision "Code checks (reversal 7)"; AC-EZD-3117-2, -3): the check markers in the 3D scene. One marker
// object per marked object (EZD-3116's targets: one per object with a failing result in the run the list shows) that
// the scene draws now, at the middle of that object's box. An object the scene does not draw has none: a demo item
// while Demo is off (the 3D view shows the proposed condition), one on a hidden row or floor, one hidden for the
// session, one deleted. The markers are placed again after each sync and each change of what is shown, so a marker
// follows its object after an edit. Only the editor's scene is given targets (lazy/scene-3d/index.ts attach): a scene
// made for a sheet, an export or the render setup starts and stays empty. The markers are never picked, snapped to or
// counted in the scene's box or stats, and draw over the model (no depth test) so one inside a wall still shows.
import { Box3, Color, Mesh, MeshBasicMaterial, Object3D, SphereGeometry, Vector3 } from 'three';

export type CheckMarkTarget = { readonly objectId: string; readonly count: number };

/** One marker as the scene holds it: the object's id (the store's key), its count and where it stands (inches). */
export type CheckMark3d = {
  readonly objectId: string;
  readonly count: number;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
};

export type CheckMarks3d = {
  readonly group: Object3D;
  set(targets: readonly CheckMarkTarget[]): void;
  /** Places each marker again: on its object's box, hidden when its object is not drawn now. */
  place(): void;
  /** The markers shown now, in the order they were first made. */
  list(): CheckMark3d[];
  dispose(): void;
};

/** The marker's radius, inches. */
export const CHECK_MARK_RADIUS_IN = 3;

export function createCheckMarks3d(o: {
  /** The scene's root: the markers' group is in it only while it holds a marker (an export of a scene with none
   * gains no node). */
  readonly parent: Object3D;
  /** The store's keys, to find a target's object whatever its id's case. */
  readonly ids: () => Iterable<string>;
  readonly meshOf: (id: string) => Object3D | undefined;
  /** Whether the node and every group above it are shown. */
  readonly drawn: (node: Object3D) => boolean;
  readonly color: Color;
  readonly invalidate: () => void;
}): CheckMarks3d {
  const group = new Object3D();
  group.name = 'scene-3d-check-markers';
  // Nothing under the group is hit by a ray (a pick, a snap, the Measure tool).
  group.raycast = () => {};
  const geometry = new SphereGeometry(CHECK_MARK_RADIUS_IN, 16, 12);
  const material = new MeshBasicMaterial({ color: o.color, depthTest: false, toneMapped: false });
  let targets: readonly CheckMarkTarget[] = [];
  const marks = new Map<string, Mesh>();

  const clear = () => {
    for (const m of marks.values()) group.remove(m);
    marks.clear();
    o.parent.remove(group);
  };

  const place = () => {
    if (targets.length === 0) {
      if (marks.size > 0) {
        clear();
        o.invalidate();
      }
      return;
    }
    const keys = new Map<string, string>();
    for (const k of o.ids()) keys.set(k.toLowerCase(), k);
    const want = new Set<string>();
    const box = new Box3();
    const centre = new Vector3();
    for (const t of targets) {
      const id = keys.get(t.objectId.toLowerCase());
      const mesh = id === undefined ? undefined : o.meshOf(id);
      if (id === undefined || mesh === undefined || !o.drawn(mesh)) continue;
      mesh.updateWorldMatrix(true, true);
      box.setFromObject(mesh);
      if (box.isEmpty()) continue;
      box.getCenter(centre);
      want.add(id);
      let m = marks.get(id);
      if (m === undefined) {
        m = new Mesh(geometry, material);
        m.name = `check-marker:${id}`;
        m.raycast = () => {};
        m.renderOrder = 10;
        m.frustumCulled = false;
        group.add(m);
        marks.set(id, m);
      }
      m.userData.checkMarker = { objectId: id, count: t.count };
      m.position.copy(centre);
    }
    for (const [id, m] of [...marks]) {
      if (want.has(id)) continue;
      group.remove(m);
      marks.delete(id);
    }
    if (marks.size === 0) o.parent.remove(group);
    else if (group.parent === null) o.parent.add(group);
    o.invalidate();
  };

  return {
    group,
    set(next) {
      targets = next;
      place();
    },
    place,
    list() {
      const out: CheckMark3d[] = [];
      for (const m of group.children) {
        const d = m.userData.checkMarker as { objectId: string; count: number } | undefined;
        if (d === undefined) continue;
        out.push({ ...d, position: { x: m.position.x, y: m.position.y, z: m.position.z } });
      }
      return out;
    },
    dispose() {
      clear();
      geometry.dispose();
      material.dispose();
    },
  };
}
