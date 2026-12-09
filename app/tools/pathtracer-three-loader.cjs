// EZD-1105 (AC-EZD-1105-3; 11 Budgets "editor before its lazy parts 500 KB"; CLAUDE.md rule 11): the app build's loader
// for the source files of three-gpu-pathtracer and three-mesh-bvh. three's build is one module shared with the editor
// entry, so every three class a lazy chunk names is bundled into the editor's first download; these two libraries name
// five the editor does not use (Line3, Clock, DataUtils, WebGLArrayRenderTarget, Source: 4,007 bytes, 1,544
// compressed, measured). The loader points their `from 'three'` imports at three's source modules
// (`three/src/Three.js`, the copy app/src/lazy/pathtracer/index.ts imports too), so the path tracer and all the three
// code it uses stay in its own lazy chunk. Registered in app/next.config.ts (turbopack.rules).
module.exports = function pathtracerThreeLoader(source) {
  return source.replace(/from\s+(['"])three\1/g, "from 'three/src/Three.js'");
};
