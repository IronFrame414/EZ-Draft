// EZD-3093: the part of three-edge-projection 0.0.12 (commit 6389f52) the trial uses; the package ships JavaScript
// with JSDoc and no .d.ts (docs/architecture.md Dependencies). API.md of the tag: ProjectionGenerator.generate is a
// generator whose return value is a ProjectionResult; EdgeSet.getLineGeometry answers line pairs on the y = 0 plane.
declare module 'three-edge-projection' {
  type BufferGeometry = import('three/src/Three.js').BufferGeometry;
  type Object3D = import('three/src/Three.js').Object3D;
  class EdgeSet {
    getLineGeometry(meshes?: Object3D[] | null): BufferGeometry;
  }
  class ProjectionResult {
    visibleEdges: EdgeSet;
    hiddenEdges: EdgeSet;
  }
  export class ProjectionGenerator {
    iterationTime: number;
    angleThreshold: number;
    includeIntersectionEdges: boolean;
    generate(
      scene: Object3D | BufferGeometry | Object3D[],
      options?: { onProgress?: (percent: number, message: string) => void },
    ): Generator<unknown, ProjectionResult, void>;
  }
}
