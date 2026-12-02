// EZD-207a Build step 7 (vault/plans/EZD-207a.md Decided "Grid", "Materials", "Upload rule"; C5; 11 rules 2, 4):
// the plan scene. One object per batch, re-uploaded only when its positions change, and a full-screen grid
// shader whose uniforms follow the view, so a pan or zoom rebuilds no buffer. EZD-207b Build step 5
// (vault/plans/EZD-207b.md Decided "Text material", "Text uploads", "Highlight"; C6): one text mesh on one atlas
// texture, and one translucent hover highlight; neither counts as a batch object.
// EZD-208a Build step 4 (vault/plans/EZD-208a.md section 3 A4-A5; section 1 R11): hover lines, and the selection's
// opaque fill, opening bodies and lines; none counts as a batch object.
// EZD-304 (S01 PDF: scale calibration "Required before tracing"; 08 Imports "Underlay for tracing"): one calibrated
// PDF page as a see-through image under the drawing, above the grid; it is not a batch object and is never picked.
// EZD-901b (S11 Canvas; 11 rules 4, 5; vault/build/assumptions/EZD-901b.md Settled "Where the reference draws",
// "One draw call per layer", "Zoom threshold"): the architect reference drawing in its own group, under every model
// batch and over the grid, at the reference opacity, one object per layer and kind (lines, fills, text). Below the
// detail zoom its text is hidden and its pattern-hatch lines are cut off the lines' draw range; no buffer changes.
// The reference objects are drawn into a texture of their own (a cache around the view, clipped to the drawing),
// and the plan draws that texture as one quad at the reference opacity. A pan inside the cache draws one quad, not
// every layer again; a new zoom, size, layer, detail or atlas, or a view past the cache, draws the layers again.
// EZD-2050: except while a zoom is moving: then a cache within 2x of the view's scale is stretched, and the layers
// are drawn sharp once the zoom stops (controller.ts), so the benchmark zoom does not draw 150,000 entities a frame.
// EZD-904 (S11 "Layer eye icon", "Layer swatch", "Reference opacity slider"; AC-EZD-904-1; vault/build/assumptions/
// EZD-904.md Settled "View state"): each reference layer can be hidden (its objects draw nothing, so its draw calls
// go) and recoloured, and the reference opacity set. The hidden names outlive a removal of the drawing, so a layer
// added again (a layout switch, Retry) stays hidden. Each change draws the cache again; the opacity is the quad's.
// EZD-903 (S11 Decisions 2; vault/build/assumptions/EZD-903.md Settled "What two-point align is"): the reference group
// is placed by its alignment (a rotation about the file's (0, 0), then an offset); the cache clips to the placed box.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  CustomBlending,
  LinearFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  Vector2,
  Vector3,
} from 'three';
import type { ReferenceSnapLayer } from '@ezdraft/geometry';
import type { PlanBatch } from './batches';
import { tokenRgb } from './color';
import type { PlanTextBatch } from './glyph-atlas';
import {
  HIGHLIGHT_LINE_RENDER_ORDER,
  HIGHLIGHT_RENDER_ORDER,
  HOVER_FILL_OPACITY,
  type ObjectGeometry,
} from './hover';

export const SELECTION_FILL_RENDER_ORDER = 3.5;
export const SELECTION_LINE_RENDER_ORDER = 3.55;
/** Above the grid (0), under rooms (1) and everything drawn on them. */
export const UNDERLAY_RENDER_ORDER = 0.5;
/** See-through, so the drawing over it stays readable (vault/build/assumptions.md EZD-304). */
export const UNDERLAY_OPACITY = 0.5;

/** EZD-901b: reference objects sit between the grid (0) and the lowest model batch (rooms, 1). */
export const REFERENCE_FILL_RENDER_ORDER = 0.6;
export const REFERENCE_LINE_RENDER_ORDER = 0.7;
export const REFERENCE_TEXT_RENDER_ORDER = 0.8;
/** EZD-905: the layer model objects move to while a reference layout is shown; cameras draw layer 0 only. */
export const MODEL_HIDDEN_LAYER = 31;

/** Board S11 "Reference 60%". */
export const REFERENCE_OPACITY = 0.6;

/**
 * EZD-903 (S11 Decisions 2; vault/build/assumptions/EZD-903.md Settled "What two-point align is"): a rigid placement
 * of the reference's file inches on the plan: rotate by `rotationDeg` (counter-clockwise) about the file's (0, 0),
 * then move by (x, y).
 */
export type ReferencePlacement = { x: number; y: number; rotationDeg: number };

/** EZD-903: a file point placed on the plan. */
export function placeReferencePoint(
  placement: ReferencePlacement | null,
  p: { x: number; y: number },
): { x: number; y: number } {
  if (placement === null) return { x: p.x, y: p.y };
  const t = (placement.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: c * p.x - s * p.y + placement.x, y: s * p.x + c * p.y + placement.y };
}

/** EZD-903: a plan point back in the file's inches (the inverse of placeReferencePoint). */
export function unplaceReferencePoint(
  placement: ReferencePlacement | null,
  p: { x: number; y: number },
): { x: number; y: number } {
  if (placement === null) return { x: p.x, y: p.y };
  const t = (placement.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const dx = p.x - placement.x;
  const dy = p.y - placement.y;
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}

/** One reference layer as the worker built it (lazy/reference/layer-geometry.ts), in the layer's file colour. */
export type ReferenceLayerDraw = {
  name: string;
  color: { r: number; g: number; b: number };
  lines: Float32Array;
  hatchFrom: number;
  fills: Float32Array;
  textPositions: Float32Array;
  textUvs: Float32Array;
  // The box around the layer's vertices (the worker's layerGeometry), or null when it draws nothing.
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  // EZD-902: the layer's snap index (lib/reference/layer-geometry.ts); the plan controller snaps to it.
  snap?: ReferenceSnapLayer;
};

/** A drawn page and the plan positions of its corners: top-left, top-right, bottom-right, bottom-left. */
export type PlanUnderlay = {
  image: HTMLCanvasElement | OffscreenCanvas;
  corners: readonly { x: number; y: number }[];
};

export type PlanScene = {
  group: Group;
  setBatches(batches: PlanBatch[]): number;
  setGrid(g: { originX: number; originY: number; ppi: number; stepIn: number }): void;
  setViewport(v: { dpr: number; bufferHeight: number }): void;
  setAtlas(image: HTMLCanvasElement | OffscreenCanvas): void;
  setText(batch: PlanTextBatch): number;
  setHighlight(fill: Float32Array, segments?: Float32Array): number;
  setSelection(g: ObjectGeometry): number;
  setUnderlay(u: PlanUnderlay | null): void;
  // EZD-901b: the reference drawing. `setReferenceOrigin(null)` removes it; layers are added one at a time.
  setReferenceOrigin(origin: { x: number; y: number } | null): void;
  // EZD-903: where the file's inches sit on the plan (R(rotationDeg) * p + (x, y)); null is not aligned (the file's
  // inches are plan inches). Kept across setReferenceOrigin; moving it never reloads a layer.
  setReferencePlacement(placement: ReferencePlacement | null): void;
  addReferenceLayer(layer: ReferenceLayerDraw): void;
  setReferenceDetail(show: boolean): void;
  referenceDrawCalls(): number;
  // EZD-902 (S03 "Overlay: Architect DXF" eye): a hidden reference keeps its layers and draws nothing.
  setReferenceShown(shown: boolean): void;
  // EZD-904: one layer shown or hidden (by name; also for layers not added yet), its colour, and the reference opacity
  // (0..1, REFERENCE_OPACITY by default).
  setReferenceLayerShown(name: string, shown: boolean): void;
  setReferenceLayerColor(name: string, color: { r: number; g: number; b: number }): void;
  setReferenceOpacity(opacity: number): void;
  referenceOpacity(): number;
  // EZD-904: what one layer draws now: its visible objects and its colour (null when no object of it is added).
  referenceLayerDrawn(name: string): {
    drawCalls: number;
    color: { r: number; g: number; b: number } | null;
  };
  // EZD-2050: while a zoom is moving, a cache drawn within REFERENCE_ZOOM_BAND of the view's scale is reused
  // (stretched) rather than drawn again; turning it off answers whether the cache needs drawing at the view's scale.
  setReferenceZooming(on: boolean): boolean;
  // EZD-905: while a reference layout (paper space) is shown, every object but the grid and the reference is hidden
  // (paper space is not aligned to the model).
  setModelHidden(hidden: boolean): void;
  modelHidden(): boolean;
  objectCount(): number;
  dispose(): void;
};

// EZD-901b: the cache reaches a quarter of the view past each side, so a short pan needs no new drawing.
const REFERENCE_CACHE_MARGIN = 0.25;
const REFERENCE_CACHE_MAX_PX = 8192;
/** EZD-2050: how far (as a scale ratio) a moving zoom stretches the reference cache before drawing it again. */
export const REFERENCE_ZOOM_BAND = 2;
// The cache holds what the layers drew, colour already times coverage (linear); the quad writes it in sRGB at the
// reference opacity, as one layer drawn straight onto the plan would be.
const REFERENCE_COMPOSITE_VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const REFERENCE_COMPOSITE_FRAGMENT = `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055, step(vec3(0.0031308), c));
}
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a <= 0.0) discard;
  vec3 rgb = toSrgb(clamp(t.rgb / t.a, 0.0, 1.0)) * t.a;
  gl_FragColor = vec4(rgb, t.a) * uOpacity;
}`;

type Rect = { minX: number; minY: number; maxX: number; maxY: number };
const intersect = (a: Rect, b: Rect): Rect | null => {
  const r = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  };
  return r.minX < r.maxX && r.minY < r.maxY ? r : null;
};
const inside = (a: Rect, b: Rect) =>
  a.minX >= b.minX && a.minY >= b.minY && a.maxX <= b.maxX && a.maxY <= b.maxY;

const GRID_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const GRID_FRAGMENT = `
uniform vec2 uOrigin; uniform float uPpi; uniform float uStep; uniform float uDpr; uniform float uBufferHeight; uniform vec3 uColor;
void main() {
  vec2 css = vec2(gl_FragCoord.x, uBufferHeight - gl_FragCoord.y) / uDpr;
  vec2 m = vec2(uOrigin.x + css.x / uPpi, uOrigin.y - css.y / uPpi);
  float dx = (m.x / uStep - floor(m.x / uStep)) * uStep * uPpi;
  float dy = (ceil(m.y / uStep) - m.y / uStep) * uStep * uPpi;
  if (dx >= 1.0 && dy >= 1.0) discard;
  gl_FragColor = vec4(uColor, 1.0);
}
`;

type Entry = { object: LineSegments | Mesh; positions: Float32Array };

function samePositions(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function geometryOf(positions: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  return geometry;
}

function makeObject(batch: PlanBatch): LineSegments | Mesh {
  const color = new Color().setRGB(batch.color.r, batch.color.g, batch.color.b, SRGBColorSpace);
  const geometry = geometryOf(batch.positions);
  const object =
    batch.kind === 'segments'
      ? new LineSegments(
          geometry,
          new LineBasicMaterial({ color, toneMapped: false, depthTest: false, depthWrite: false }),
        )
      : new Mesh(
          geometry,
          new MeshBasicMaterial({
            color,
            side: DoubleSide,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
          }),
        );
  object.renderOrder = batch.order;
  return object;
}

function disposeObject(object: LineSegments | Mesh): void {
  object.geometry.dispose();
  (object.material as LineBasicMaterial | MeshBasicMaterial).dispose();
}

export function createPlanScene(): PlanScene {
  const group = new Group();
  const grid = tokenRgb('--ez-canvas-grid');
  const uniforms = {
    uOrigin: { value: new Vector2(0, 0) },
    uPpi: { value: 1 },
    uStep: { value: 12 },
    uDpr: { value: 1 },
    uBufferHeight: { value: 0 },
    uColor: { value: new Vector3(grid.r, grid.g, grid.b) },
  };
  const gridMaterial = new ShaderMaterial({
    vertexShader: GRID_VERTEX,
    fragmentShader: GRID_FRAGMENT,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
  const gridGeometry = new PlaneGeometry(2, 2);
  const gridMesh = new Mesh(gridGeometry, gridMaterial);
  gridMesh.renderOrder = 0;
  gridMesh.frustumCulled = false;
  group.add(gridMesh);

  const entries = new Map<string, Entry>();

  let atlas: CanvasTexture<HTMLCanvasElement | OffscreenCanvas> | null = null;
  let text: { mesh: Mesh; batch: PlanTextBatch } | null = null;
  const removeText = () => {
    if (text === null) return;
    group.remove(text.mesh);
    disposeObject(text.mesh);
    text = null;
  };
  const cobalt = tokenRgb('--ez-cobalt');
  const cobaltTint = tokenRgb('--ez-cobalt-tint');
  let highlight: { mesh: Mesh; positions: Float32Array } | null = null;
  const removeHighlight = () => {
    if (highlight === null) return;
    group.remove(highlight.mesh);
    disposeObject(highlight.mesh);
    highlight = null;
  };
  let highlightLines: { object: LineSegments; positions: Float32Array } | null = null;
  const removeHighlightLines = () => {
    if (highlightLines === null) return;
    group.remove(highlightLines.object);
    disposeObject(highlightLines.object);
    highlightLines = null;
  };

  type Slot = { object: LineSegments | Mesh; positions: Float32Array } | null;
  const selection: { body: Slot; fill: Slot; segments: Slot } = {
    body: null,
    fill: null,
    segments: null,
  };
  const removeSlot = (key: keyof typeof selection) => {
    const slot = selection[key];
    if (slot === null) return;
    group.remove(slot.object);
    disposeObject(slot.object);
    selection[key] = null;
  };
  const makeSelectionObject = (
    key: keyof typeof selection,
    positions: Float32Array,
  ): LineSegments | Mesh => {
    if (key === 'segments') {
      const object = new LineSegments(
        geometryOf(positions),
        new LineBasicMaterial({
          color: new Color().setRGB(cobalt.r, cobalt.g, cobalt.b, SRGBColorSpace),
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      object.renderOrder = SELECTION_LINE_RENDER_ORDER;
      return object;
    }
    const c = key === 'body' ? cobaltTint : cobalt;
    const object = new Mesh(
      geometryOf(positions),
      new MeshBasicMaterial({
        color: new Color().setRGB(c.r, c.g, c.b, SRGBColorSpace),
        side: DoubleSide,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    object.renderOrder = SELECTION_FILL_RENDER_ORDER;
    return object;
  };
  const setSlot = (key: keyof typeof selection, positions: Float32Array): number => {
    const slot = selection[key];
    if (positions.length === 0) {
      if (slot === null) return 0;
      removeSlot(key);
      return 1;
    }
    if (slot === null) {
      const object = makeSelectionObject(key, positions);
      group.add(object);
      selection[key] = { object, positions };
      return 1;
    }
    if (samePositions(slot.positions, positions)) return 0;
    const old = slot.object.geometry;
    slot.object.geometry = geometryOf(positions);
    old.dispose();
    slot.positions = positions;
    return 1;
  };

  let underlay: Mesh | null = null;
  const removeUnderlay = () => {
    if (underlay === null) return;
    group.remove(underlay);
    const material = underlay.material as MeshBasicMaterial;
    material.map?.dispose();
    disposeObject(underlay);
    underlay = null;
  };

  // EZD-901b: the reference drawing's group, moved to its origin, in a scene of its own that is drawn into the
  // cache texture; its objects keep their own uvs and colours. The plan draws the cache as one quad.
  const reference = new Group();
  reference.name = 'reference-layers';
  const refScene = new Scene();
  refScene.add(reference);
  const refCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  const refTarget = new WebGLRenderTarget(1, 1, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  const compositeMaterial = new ShaderMaterial({
    vertexShader: REFERENCE_COMPOSITE_VERTEX,
    fragmentShader: REFERENCE_COMPOSITE_FRAGMENT,
    uniforms: { uMap: { value: refTarget.texture }, uOpacity: { value: REFERENCE_OPACITY } },
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
  });
  const compositeGeometry = new PlaneGeometry(1, 1);
  const composite = new Mesh(compositeGeometry, compositeMaterial);
  composite.name = 'reference';
  composite.renderOrder = REFERENCE_FILL_RENDER_ORDER;
  composite.frustumCulled = false;
  composite.raycast = () => {};
  // In the plan only while a reference has something to draw.
  composite.visible = false;
  // EZD-902: whether a reference is placed (it has an origin) and whether its overlay eye is on.
  let refPlaced = false;
  let refShown = true;
  // What the cache holds: the layers' version, the scale and buffer size it was drawn at, and the plan rect it covers.
  let refVersion = 0;
  let refBounds: Rect | null = null;
  // EZD-903: the layers' bounds in their own coordinates, the space's origin and the placement; refBounds is the
  // plan box of the placed local box.
  let refLocal: Rect | null = null;
  let refOrigin = { x: 0, y: 0 };
  let refPlacement: ReferencePlacement | null = null;
  const placeReference = () => {
    const at = placeReferencePoint(refPlacement, refOrigin);
    reference.position.set(at.x, at.y, 0);
    reference.rotation.set(0, 0, ((refPlacement?.rotationDeg ?? 0) * Math.PI) / 180);
    reference.updateMatrixWorld();
    if (refLocal === null) {
      refBounds = null;
      return;
    }
    const l = refLocal;
    const corners = [
      { x: l.minX, y: l.minY },
      { x: l.maxX, y: l.minY },
      { x: l.minX, y: l.maxY },
      { x: l.maxX, y: l.maxY },
    ].map((q) => placeReferencePoint(refPlacement, { x: q.x + refOrigin.x, y: q.y + refOrigin.y }));
    refBounds = {
      minX: Math.min(...corners.map((q) => q.x)),
      minY: Math.min(...corners.map((q) => q.y)),
      maxX: Math.max(...corners.map((q) => q.x)),
      maxY: Math.max(...corners.map((q) => q.y)),
    };
  };
  let cached: { version: number; scale: number; w: number; h: number; rect: Rect } | null = null;
  // EZD-2050: a zoom in motion, and the scale the plan last drew at (to know whether the cache is stretched).
  let zooming = false;
  let lastScale: number | null = null;
  const dirty = () => {
    refVersion += 1;
  };
  const bufferSize = new Vector2();
  const clearColor = new Color();
  composite.onBeforeRender = (renderer, _scene, camera) => {
    if (!(camera instanceof OrthographicCamera) || refBounds === null) return;
    renderer.getDrawingBufferSize(bufferSize);
    const halfW = (camera.right - camera.left) / 2 / camera.zoom;
    const halfH = (camera.top - camera.bottom) / 2 / camera.zoom;
    if (!(halfW > 0 && halfH > 0 && bufferSize.x > 0 && bufferSize.y > 0)) return;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const view = { minX: cx - halfW, minY: cy - halfH, maxX: cx + halfW, maxY: cy + halfH };
    const needed = intersect(view, refBounds);
    if (needed === null) {
      // Nothing of the drawing in view: the quad shrinks to nothing and the next view in reach draws again.
      composite.scale.set(0, 0, 1);
      composite.updateMatrixWorld();
      cached = null;
      return;
    }
    const scale = bufferSize.x / (2 * halfW);
    lastScale = scale;
    if (
      cached !== null &&
      cached.version === refVersion &&
      (cached.scale === scale ||
        (zooming &&
          scale <= cached.scale * REFERENCE_ZOOM_BAND &&
          scale >= cached.scale / REFERENCE_ZOOM_BAND)) &&
      cached.w === bufferSize.x &&
      cached.h === bufferSize.y &&
      inside(needed, cached.rect)
    ) {
      return;
    }
    // The view and its margin, clipped to the drawing, on the view's pixel grid, at most the texture limit.
    const cap = Math.min(renderer.capabilities.maxTextureSize, REFERENCE_CACHE_MAX_PX);
    const mx = 2 * halfW * REFERENCE_CACHE_MARGIN;
    const my = 2 * halfH * REFERENCE_CACHE_MARGIN;
    const pad = 2 / scale;
    let r = intersect(
      { minX: view.minX - mx, minY: view.minY - my, maxX: view.maxX + mx, maxY: view.maxY + my },
      {
        minX: refBounds.minX - pad,
        minY: refBounds.minY - pad,
        maxX: refBounds.maxX + pad,
        maxY: refBounds.maxY + pad,
      },
    )!;
    const snap = (v: number, o: number) => o + Math.floor((v - o) * scale) / scale;
    const snapUp = (v: number, o: number) => o + Math.ceil((v - o) * scale) / scale;
    r = {
      minX: snap(r.minX, view.minX),
      minY: snap(r.minY, view.minY),
      maxX: snapUp(r.maxX, view.minX),
      maxY: snapUp(r.maxY, view.minY),
    };
    let w = Math.round((r.maxX - r.minX) * scale);
    let h = Math.round((r.maxY - r.minY) * scale);
    if (w > cap) {
      const mid = snap((view.minX + view.maxX) / 2, view.minX);
      w = cap;
      r = { ...r, minX: mid - cap / 2 / scale, maxX: mid + cap / 2 / scale };
    }
    if (h > cap) {
      const mid = snap((view.minY + view.maxY) / 2, view.minY);
      h = cap;
      r = { ...r, minY: mid - cap / 2 / scale, maxY: mid + cap / 2 / scale };
    }
    w = Math.max(1, w);
    h = Math.max(1, h);
    refTarget.setSize(w, h);
    refCamera.left = r.minX;
    refCamera.right = r.maxX;
    refCamera.top = r.maxY;
    refCamera.bottom = r.minY;
    refCamera.position.set(0, 0, 100);
    refCamera.updateProjectionMatrix();
    composite.position.set((r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2, 0);
    composite.scale.set(r.maxX - r.minX, r.maxY - r.minY, 1);
    composite.updateMatrixWorld();
    // Drawn inside the plan's frame: the frame count stays one per plan frame; the layers' draw calls add to it.
    const previous = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    const autoReset = renderer.info.autoReset;
    const frame = renderer.info.render.frame;
    renderer.info.autoReset = false;
    renderer.setRenderTarget(refTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(refScene, refCamera);
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clearColor, alpha);
    renderer.info.autoReset = autoReset;
    renderer.info.render.frame = frame;
    cached = { version: refVersion, scale, w: bufferSize.x, h: bufferSize.y, rect: r };
  };
  type RefLines = { object: LineSegments; vertices: number; hatchFrom: number; name: string };
  let refLines: RefLines[] = [];
  let refTexts: Mesh[] = [];
  let refDetail = true;
  // EZD-904: the hidden layers' names, kept while the drawing is removed and added again; each object's layer.
  const refHidden = new Set<string>();
  const layerOf = new Map<Object3D, string>();
  const refHiddenObject = (o: Object3D) => refHidden.has(layerOf.get(o) ?? '');
  // Drawn whole into the cache; the quad applies the reference opacity once. Text keeps its atlas coverage.
  const refMaterial = (c: { r: number; g: number; b: number }, transparent = false) => ({
    color: new Color().setRGB(c.r, c.g, c.b, SRGBColorSpace),
    transparent,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const applyLineRange = (l: RefLines) => {
    const count = refDetail ? l.vertices : l.hatchFrom;
    l.object.geometry.setDrawRange(0, count);
    l.object.visible = count > 0 && !refHidden.has(l.name);
  };
  const applyTextVisible = (t: Mesh) => {
    t.visible = refDetail && atlas !== null && !refHiddenObject(t);
  };
  const clearReference = () => {
    for (const child of [...reference.children]) {
      reference.remove(child);
      const o = child as LineSegments | Mesh;
      o.geometry.dispose();
      (o.material as LineBasicMaterial | MeshBasicMaterial).dispose();
    }
    refLines = [];
    refTexts = [];
    layerOf.clear();
    refBounds = null;
    refLocal = null;
    composite.visible = false;
    group.remove(composite);
    cached = null;
    dirty();
  };
  const refObject = <T extends LineSegments | Mesh>(
    o: T,
    order: number,
    name: string,
    layer: string,
  ): T => {
    o.renderOrder = order;
    o.name = name;
    layerOf.set(o, layer);
    o.visible = !refHidden.has(layer);
    o.frustumCulled = false;
    o.raycast = () => {};
    reference.add(o);
    return o;
  };

  // EZD-905: hidden objects move to a layer no camera draws (and no raycaster picks), so the visibility other code
  // sets on them is never touched; an object added while hidden is hidden as it arrives.
  let hideModel = false;
  const applyHidden = (o: Object3D) => {
    if (o === gridMesh || o === composite) return;
    o.layers.set(hideModel ? MODEL_HIDDEN_LAYER : 0);
  };
  group.addEventListener('childadded', (e) => applyHidden(e.child));

  return {
    group,
    setModelHidden(hidden) {
      if (hidden === hideModel) return;
      hideModel = hidden;
      for (const child of group.children) applyHidden(child);
    },
    modelHidden: () => hideModel,
    setReferenceOrigin(origin) {
      clearReference();
      refPlaced = origin !== null;
      reference.visible = refPlaced && refShown;
      if (origin !== null) {
        refOrigin = { x: origin.x, y: origin.y };
        placeReference();
      }
    },
    setReferencePlacement(placement) {
      refPlacement =
        placement === null
          ? null
          : { x: placement.x, y: placement.y, rotationDeg: placement.rotationDeg };
      placeReference();
      cached = null;
      dirty();
    },
    setReferenceShown(shown) {
      if (shown === refShown) return;
      refShown = shown;
      reference.visible = refPlaced && shown;
      composite.visible = shown && refBounds !== null;
      dirty();
    },
    addReferenceLayer(layer) {
      dirty();
      if (layer.bounds !== null && refPlaced) {
        const b = layer.bounds;
        refLocal =
          refLocal === null
            ? { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY }
            : {
                minX: Math.min(refLocal.minX, b.minX),
                minY: Math.min(refLocal.minY, b.minY),
                maxX: Math.max(refLocal.maxX, b.maxX),
                maxY: Math.max(refLocal.maxY, b.maxY),
              };
        placeReference();
        composite.visible = refShown;
        if (composite.parent !== group) group.add(composite);
      }
      if (layer.lines.length > 0) {
        const o = refObject(
          new LineSegments(
            geometryOf(layer.lines),
            new LineBasicMaterial(refMaterial(layer.color)),
          ),
          REFERENCE_LINE_RENDER_ORDER,
          `reference-lines:${layer.name}`,
          layer.name,
        );
        const l = {
          object: o,
          vertices: layer.lines.length / 3,
          hatchFrom: layer.hatchFrom,
          name: layer.name,
        };
        applyLineRange(l);
        refLines.push(l);
      }
      if (layer.fills.length > 0) {
        refObject(
          new Mesh(
            geometryOf(layer.fills),
            new MeshBasicMaterial({ ...refMaterial(layer.color), side: DoubleSide }),
          ),
          REFERENCE_FILL_RENDER_ORDER,
          `reference-fills:${layer.name}`,
          layer.name,
        );
      }
      if (layer.textPositions.length > 0) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(layer.textPositions, 3));
        geometry.setAttribute('uv', new BufferAttribute(layer.textUvs, 2));
        const mesh = refObject(
          new Mesh(
            geometry,
            new MeshBasicMaterial({
              ...refMaterial(layer.color, true),
              alphaMap: atlas,
              side: DoubleSide,
            }),
          ),
          REFERENCE_TEXT_RENDER_ORDER,
          `reference-text:${layer.name}`,
          layer.name,
        );
        applyTextVisible(mesh);
        refTexts.push(mesh);
      }
    },
    setReferenceDetail(show) {
      if (show === refDetail) return;
      refDetail = show;
      dirty();
      for (const l of refLines) applyLineRange(l);
      for (const t of refTexts) applyTextVisible(t);
    },
    setReferenceLayerShown(name, shown) {
      if (shown === !refHidden.has(name)) return;
      if (shown) refHidden.delete(name);
      else refHidden.add(name);
      dirty();
      for (const l of refLines) if (l.name === name) applyLineRange(l);
      for (const t of refTexts) if (layerOf.get(t) === name) applyTextVisible(t);
      for (const [o, layer] of layerOf) {
        if (layer === name && !(o instanceof LineSegments) && !refTexts.includes(o as Mesh))
          o.visible = shown;
      }
    },
    setReferenceLayerColor(name, c) {
      let changed = false;
      for (const [o, layer] of layerOf) {
        if (layer !== name) continue;
        const material = (o as LineSegments | Mesh).material as
          LineBasicMaterial | MeshBasicMaterial;
        material.color.setRGB(c.r, c.g, c.b, SRGBColorSpace);
        changed = true;
      }
      if (changed) dirty();
    },
    setReferenceOpacity(opacity) {
      compositeMaterial.uniforms.uOpacity!.value = Math.min(1, Math.max(0, opacity));
    },
    referenceOpacity: () => compositeMaterial.uniforms.uOpacity!.value as number,
    referenceLayerDrawn(name) {
      let drawCalls = 0;
      let color: { r: number; g: number; b: number } | null = null;
      for (const [o, layer] of layerOf) {
        if (layer !== name) continue;
        if (o.visible && reference.visible) drawCalls += 1;
        if (color === null) {
          const m = (o as LineSegments | Mesh).material as LineBasicMaterial | MeshBasicMaterial;
          const srgb = m.color.clone().convertLinearToSRGB();
          color = { r: srgb.r, g: srgb.g, b: srgb.b };
        }
      }
      return { drawCalls, color };
    },
    referenceDrawCalls() {
      if (!reference.visible) return 0;
      return reference.children.filter((c) => c.visible).length;
    },
    setReferenceZooming(on) {
      zooming = on;
      return (
        !on &&
        composite.visible &&
        cached !== null &&
        lastScale !== null &&
        cached.scale !== lastScale
      );
    },
    setUnderlay(u) {
      removeUnderlay();
      if (u === null || u.corners.length !== 4) return;
      const [tl, tr, br, bl] = u.corners;
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        'position',
        new BufferAttribute(
          new Float32Array([tl.x, tl.y, 0, tr.x, tr.y, 0, br.x, br.y, 0, bl.x, bl.y, 0]),
          3,
        ),
      );
      // The texture keeps flipY, so v = 1 is the image's top row.
      geometry.setAttribute(
        'uv',
        new BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2),
      );
      geometry.setIndex([0, 3, 1, 1, 3, 2]);
      const texture = new CanvasTexture<HTMLCanvasElement | OffscreenCanvas>(u.image);
      texture.colorSpace = SRGBColorSpace;
      const mesh = new Mesh(
        geometry,
        new MeshBasicMaterial({
          map: texture,
          transparent: true,
          opacity: UNDERLAY_OPACITY,
          side: DoubleSide,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      mesh.name = 'pdf-underlay';
      mesh.renderOrder = UNDERLAY_RENDER_ORDER;
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      group.add(mesh);
      underlay = mesh;
    },
    setBatches(batches) {
      let uploads = 0;
      const seen = new Set<string>();
      for (const batch of batches) {
        seen.add(batch.key);
        const entry = entries.get(batch.key);
        if (entry === undefined) {
          const object = makeObject(batch);
          group.add(object);
          entries.set(batch.key, { object, positions: batch.positions });
          uploads += 1;
        } else if (!samePositions(entry.positions, batch.positions)) {
          const old = entry.object.geometry;
          entry.object.geometry = geometryOf(batch.positions);
          old.dispose();
          entry.positions = batch.positions;
          uploads += 1;
        }
      }
      for (const [key, entry] of entries) {
        if (seen.has(key)) continue;
        group.remove(entry.object);
        disposeObject(entry.object);
        entries.delete(key);
      }
      return uploads;
    },
    setGrid(g) {
      uniforms.uOrigin.value.set(g.originX, g.originY);
      uniforms.uPpi.value = g.ppi;
      uniforms.uStep.value = g.stepIn;
    },
    setViewport(v) {
      uniforms.uDpr.value = v.dpr;
      uniforms.uBufferHeight.value = v.bufferHeight;
    },
    setAtlas(image) {
      atlas?.dispose();
      const texture = new CanvasTexture<HTMLCanvasElement | OffscreenCanvas>(image);
      texture.flipY = false;
      atlas = texture;
      dirty();
      for (const t of refTexts) {
        const material = t.material as MeshBasicMaterial;
        material.alphaMap = texture;
        material.needsUpdate = true;
      }
      for (const t of refTexts) applyTextVisible(t);
      if (text !== null) {
        const material = text.mesh.material as MeshBasicMaterial;
        material.alphaMap = texture;
        material.needsUpdate = true;
      }
    },
    setText(batch) {
      if (atlas === null) throw new Error('glyph atlas not set');
      if (batch.glyphs === 0) {
        removeText();
        return 0;
      }
      if (
        text !== null &&
        samePositions(text.batch.positions, batch.positions) &&
        samePositions(text.batch.uvs, batch.uvs) &&
        samePositions(text.batch.colors, batch.colors)
      ) {
        return 0;
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(batch.positions, 3));
      geometry.setAttribute('uv', new BufferAttribute(batch.uvs, 2));
      geometry.setAttribute('color', new BufferAttribute(batch.colors, 3));
      if (text === null) {
        const mesh = new Mesh(
          geometry,
          new MeshBasicMaterial({
            alphaMap: atlas,
            vertexColors: true,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        mesh.renderOrder = 5;
        group.add(mesh);
        text = { mesh, batch };
      } else {
        const old = text.mesh.geometry;
        text.mesh.geometry = geometry;
        old.dispose();
        text.batch = batch;
      }
      return 1;
    },
    setHighlight(positions, segments) {
      let uploaded = 0;
      if (positions.length === 0) {
        removeHighlight();
      } else if (highlight === null || !samePositions(highlight.positions, positions)) {
        if (highlight === null) {
          const mesh = new Mesh(
            geometryOf(positions),
            new MeshBasicMaterial({
              color: new Color().setRGB(cobalt.r, cobalt.g, cobalt.b, SRGBColorSpace),
              transparent: true,
              opacity: HOVER_FILL_OPACITY,
              side: DoubleSide,
              depthTest: false,
              depthWrite: false,
              toneMapped: false,
            }),
          );
          mesh.renderOrder = HIGHLIGHT_RENDER_ORDER;
          group.add(mesh);
          highlight = { mesh, positions };
        } else {
          const old = highlight.mesh.geometry;
          highlight.mesh.geometry = geometryOf(positions);
          old.dispose();
          highlight.positions = positions;
        }
        uploaded = 1;
      }
      if (segments === undefined || segments.length === 0) {
        removeHighlightLines();
      } else if (highlightLines === null || !samePositions(highlightLines.positions, segments)) {
        if (highlightLines === null) {
          const object = new LineSegments(
            geometryOf(segments),
            new LineBasicMaterial({
              color: new Color().setRGB(cobalt.r, cobalt.g, cobalt.b, SRGBColorSpace),
              transparent: true,
              opacity: HOVER_FILL_OPACITY,
              depthTest: false,
              depthWrite: false,
              toneMapped: false,
            }),
          );
          object.renderOrder = HIGHLIGHT_LINE_RENDER_ORDER;
          group.add(object);
          highlightLines = { object, positions: segments };
        } else {
          const old = highlightLines.object.geometry;
          highlightLines.object.geometry = geometryOf(segments);
          old.dispose();
          highlightLines.positions = segments;
        }
        uploaded = 1;
      }
      return uploaded;
    },
    setSelection(g) {
      const body = setSlot('body', g.body);
      const fill = setSlot('fill', g.fill);
      const segments = setSlot('segments', g.segments);
      return body + fill + segments > 0 ? 1 : 0;
    },
    objectCount() {
      return entries.size;
    },
    dispose() {
      clearReference();
      compositeGeometry.dispose();
      compositeMaterial.dispose();
      refTarget.dispose();
      removeUnderlay();
      removeText();
      removeHighlight();
      removeHighlightLines();
      removeSlot('body');
      removeSlot('fill');
      removeSlot('segments');
      atlas?.dispose();
      atlas = null;
      for (const entry of entries.values()) {
        group.remove(entry.object);
        disposeObject(entry.object);
      }
      entries.clear();
      group.remove(gridMesh);
      gridGeometry.dispose();
      gridMaterial.dispose();
    },
  };
}
