// EZD-813 (AC-EZD-813-1; S10 Extrude to 3D "a simple 3D piece the crew can rotate"; vault/build/assumptions/EZD-813.md
// Settled "The 3D viewer": "a scene in the editor's shared renderer (no new WebGL context), using three's
// ExtrudeGeometry and OrbitControls ... Drag to orbit; drawn only on change"): the detail's 3D pieces. Each stored
// extrusion's profile, in detail inches (x right, y up), is extruded along +z by its length: a 10" × 1 3/4" profile
// extruded 48" is a 10 × 1 3/4 × 48 box. No bevel (three's default bevel would pad the piece). Loaded with import() by
// the viewer card only, so three stays out of the detail page's first download (CLAUDE.md rule 11).
import {
  AmbientLight,
  Box3,
  BufferGeometry,
  DirectionalLight,
  EdgesGeometry,
  ExtrudeGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  Shape,
  Vector2,
  Vector3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { DetailData, Point } from '@ezdraft/geometry';
import { shownExtrusions } from './detail-extrude';

/** One extrusion's solid: the profile polygon swept `length` inches along +z, without bevels. */
export function extrusionGeometry(polygon: readonly Point[], length: number): BufferGeometry {
  const shape = new Shape(polygon.map((p) => new Vector2(p.x, p.y)));
  return new ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1, curveSegments: 1 });
}

/** A piece to show: its profile polygon in detail inches and its length (detail-extrude.ts shownExtrusions). */
export type SolidPiece = { id: string; polygon: readonly Point[]; length: number };

/** The detail's pieces as meshes, one per stored extrusion whose profile still closes. */
export function extrusionMeshes(d: DetailData): Mesh[] {
  return pieceMeshes(shownExtrusions(d));
}

/** EZD-1405: the meshes of pieces already worked out (the field pack's read-only detail view gets them from the server). */
export function pieceMeshes(shown: readonly SolidPiece[]): Mesh[] {
  return shown.map((e) => {
    const mesh = new Mesh(extrusionGeometry(e.polygon, e.length), new MeshLambertMaterial({ color: 0xd9c7a3 }));
    mesh.name = e.id;
    return mesh;
  });
}

export type SolidView = {
  scene: Scene;
  camera: PerspectiveCamera;
  /** Puts the detail's pieces in the scene and frames them (an orbit already made is kept). */
  show(d: DetailData): void;
  /** EZD-1405: the same for pieces already worked out. */
  showPieces(shown: readonly SolidPiece[]): void;
  /** Drag to orbit on `element`; `onChange` asks for a frame. Returns the stop. */
  orbit(element: HTMLElement, onChange: () => void): () => void;
  dispose(): void;
};

export function createSolidView(): SolidView {
  const scene = new Scene();
  scene.add(new AmbientLight(0xffffff, 1.2));
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(1, 2, 3);
  scene.add(sun);
  const pieces = new Group();
  scene.add(pieces);
  const camera = new PerspectiveCamera(35, 1, 0.1, 10000);
  let controls: OrbitControls | null = null;
  const center = new Vector3();
  let framed = false;

  const clear = () => {
    for (const child of [...pieces.children]) {
      pieces.remove(child);
      const m = child as Mesh | LineSegments;
      m.geometry.dispose();
      (m.material as { dispose(): void }).dispose();
    }
  };

  return {
    scene,
    camera,
    show(d) {
      this.showPieces(shownExtrusions(d));
    },
    showPieces(shown) {
      clear();
      for (const mesh of pieceMeshes(shown)) {
        pieces.add(mesh);
        const edges = new LineSegments(
          new EdgesGeometry(mesh.geometry),
          new LineBasicMaterial({ color: 0x3a3a3a }),
        );
        pieces.add(edges);
      }
      const box = new Box3().setFromObject(pieces);
      if (box.isEmpty()) return;
      box.getCenter(center);
      const radius = box.getSize(new Vector3()).length() / 2;
      if (!framed) {
        // A three-quarter view from the front, right and above.
        const dir = new Vector3(1, 0.8, 1.4).normalize();
        camera.position.copy(center).addScaledVector(dir, radius * 3.2);
        framed = true;
      }
      camera.near = Math.max(0.01, radius / 100);
      camera.far = radius * 100;
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      if (controls !== null) {
        controls.target.copy(center);
        controls.update();
      }
    },
    orbit(element, onChange) {
      controls?.dispose();
      const c = new OrbitControls(camera, element);
      c.enablePan = false;
      c.target.copy(center);
      c.update();
      c.addEventListener('change', onChange);
      controls = c;
      return () => {
        c.removeEventListener('change', onChange);
        c.dispose();
        if (controls === c) controls = null;
      };
    },
    dispose() {
      controls?.dispose();
      controls = null;
      clear();
    },
  };
}
