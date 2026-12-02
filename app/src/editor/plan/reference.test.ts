// EZD-901b (11 rules 4, 5; vault/build/assumptions/EZD-901b.md Settled "One draw call per layer", "Zoom
// threshold", "Where the reference draws"): the reference layer geometry the worker builds, and the plan's reference
// objects. Expected draw calls are counted by hand from the fixture generator's declarations
// (scripts/fixtures/generate-architect.mjs `architectDrawing('plan')`, model space only), never from a run:
//   A-WALL lines (8 LINE, 1 LWPOLYLINE); A-DOOR lines (LINE, ARC); A-GLAZ lines (2 LINE);
//   A-FURN lines (2 INSERT of LWPOLYLINE/LINE/CIRCLE blocks, CIRCLE, ELLIPSE, SPLINE);
//   A-PATT lines (the ANSI31 pattern hatch) and fills (the SOLID hatch);
//   A-ANNO-TEXT text (2 TEXT, 1 MTEXT); A-ANNO-DIMS lines, fills (SOLID arrowheads) and text (MTEXT values) from the
//   *D1 and *D2 blocks; A-ANNO-NOTE text (the TEXT; its LEADER is not read); A-TTLB and layer 0 nothing in model space.
// At or above 25% that is 4 + 2 + 1 + 3 + 1 = 11 objects; below it the 3 text objects go and A-PATT's lines are only
// pattern-hatch lines, so 11 - 3 - 1 = 7.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import {
  REFERENCE_ATLAS,
  layerGeometry,
  referenceGlyphCell,
} from '../../lib/reference/layer-geometry';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { decodeLayerBuffer, encodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { createModelStore } from '../model/model-store';
import { REFERENCE_DETAIL_MIN_ZOOM_PERCENT, createPlanController } from './controller';
import {
  ATLAS_BASELINE_PX,
  ATLAS_CELL_PX,
  ATLAS_CHARS,
  ATLAS_COLUMNS,
  ATLAS_FONT_PX,
  ATLAS_PAD_PX,
  ATLAS_SIZE_PX,
  atlasCell,
} from './glyph-atlas';
import { REFERENCE_OPACITY, createPlanScene, type ReferenceLayerDraw } from './scene';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');

const GRAY = { r: 0.5, g: 0.5, b: 0.5 };

async function fixtureLayers(): Promise<ReferenceLayerDraw[]> {
  const c = await convertReferenceDxf(new Uint8Array(readFileSync(FIXTURE)));
  return c.manifest.layers.flatMap((l) => {
    const f = l.files.find((x) => x.space === 0);
    if (!f) return [];
    const g = layerGeometry(decodeLayerBuffer(c.files.get(f.file)!));
    return [{ name: l.name, color: GRAY, ...g }];
  });
}

describe('EZD-901b reference geometry', () => {
  it('EZD-901b the worker copy of the atlas cells equals the plan atlas (DM Mono 400)', () => {
    expect(REFERENCE_ATLAS).toEqual({
      sizePx: ATLAS_SIZE_PX,
      cellPx: ATLAS_CELL_PX,
      columns: ATLAS_COLUMNS,
      fontPx: ATLAS_FONT_PX,
      padPx: ATLAS_PAD_PX,
      baselinePx: ATLAS_BASELINE_PX,
    });
    for (const ch of ATLAS_CHARS) {
      const cell = referenceGlyphCell(ch.codePointAt(0)!);
      if (ch === ' ') expect(cell).toBeNull();
      else expect(cell, ch).toEqual(atlasCell('dm-mono-400', ch));
    }
    expect(referenceGlyphCell(0xb0)).toBeNull();
  });

  it('EZD-901b a layer buffer becomes xyz lines with the pattern-hatch lines last, fills and baseline text quads', () => {
    // A LINE (one segment), a HATCH (two pattern segments, one fill triangle) and a TEXT of "A " (one glyph drawn,
    // the space has no cell), all in model space, plus one paper-space LINE that is not drawn.
    const bytes = encodeLayerBuffer({
      entities: [
        {
          type: 'HATCH',
          space: 0,
          segStart: 0,
          segCount: 2,
          triStart: 0,
          triCount: 1,
          glyphStart: 0,
          glyphCount: 0,
        },
        {
          type: 'LINE',
          space: 0,
          segStart: 2,
          segCount: 1,
          triStart: 0,
          triCount: 0,
          glyphStart: 0,
          glyphCount: 0,
        },
        {
          type: 'TEXT',
          space: 0,
          segStart: 0,
          segCount: 0,
          triStart: 0,
          triCount: 0,
          glyphStart: 0,
          glyphCount: 2,
        },
        {
          type: 'LINE',
          space: 1,
          segStart: 3,
          segCount: 1,
          triStart: 0,
          triCount: 0,
          glyphStart: 0,
          glyphCount: 0,
        },
      ],
      segments: new Float32Array([0, 0, 1, 1, 2, 2, 3, 3, 10, 0, 20, 0, 5, 5, 6, 6]),
      triangles: new Float32Array([0, 0, 4, 0, 0, 4]),
      glyphs: new Float32Array([100, 50, 8, 0, 0x41, 104, 50, 8, 0, 0x20]),
      snapGrid: { originX: 0, originY: 0, cellSize: 1, cols: 1, rows: 1 },
      snapCells: new Uint32Array([0, 0]),
      snapPoints: new Float32Array(0),
    });
    const g = layerGeometry(decodeLayerBuffer(bytes));
    expect(Array.from(g.lines)).toEqual([10, 0, 0, 20, 0, 0, 0, 0, 0, 1, 1, 0, 2, 2, 0, 3, 3, 0]);
    expect(g.hatchFrom).toBe(2);
    expect(Array.from(g.fills)).toEqual([0, 0, 0, 4, 0, 0, 0, 4, 0]);
    expect(g.glyphs).toBe(1);
    // Em 8 on the baseline at (100, 50): x from -12/40 em to 52/40 em, y from -18/40 em to 46/40 em.
    const p = Array.from(g.textPositions);
    expect(p).toHaveLength(18);
    const [x0, y0, , x1, , , , y1] = [p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]];
    expect(x0).toBeCloseTo(100 - (12 / 40) * 8, 5);
    expect(y0).toBeCloseTo(50 - (18 / 40) * 8, 5);
    expect(x1).toBeCloseTo(100 + (52 / 40) * 8, 5);
    expect(y1).toBeCloseTo(50 + (46 / 40) * 8, 5);
    const cell = atlasCell('dm-mono-400', 'A')!;
    expect(Array.from(g.textUvs.slice(0, 2))).toEqual(
      [cell.u0, cell.v1].map((v) => Math.fround(v)),
    );
    // Bounds over every drawn vertex: lines and fills reach (0, 0); the glyph quad reaches 100 + 52/40 x 8 = 110.4 and
    // 50 + 46/40 x 8 = 59.2. The paper-space LINE is not drawn.
    expect(g.bounds!.minX).toBe(0);
    expect(g.bounds!.minY).toBe(0);
    expect(g.bounds!.maxX).toBeCloseTo(110.4, 4);
    expect(g.bounds!.maxY).toBeCloseTo(59.2, 4);
  });
});

describe('EZD-901b reference objects in the plan scene', () => {
  it('EZD-901b one object per visible layer and kind: 11 for the fixture, 7 below the detail zoom', async () => {
    const scene = createPlanScene();
    scene.setAtlas({ width: 1024, height: 1024 } as unknown as HTMLCanvasElement);
    scene.setReferenceOrigin({ x: 0, y: 0 });
    for (const l of await fixtureLayers()) scene.addReferenceLayer(l);
    expect(scene.referenceDrawCalls()).toBe(11);
    scene.setReferenceDetail(false);
    expect(scene.referenceDrawCalls()).toBe(7);
    scene.setReferenceDetail(true);
    expect(scene.referenceDrawCalls()).toBe(11);
    // The layers draw into the reference cache; the plan draws the cache as one quad under every model batch (rooms
    // are 1) and over the grid (0), at the board's 60%.
    const quads = scene.group.children.filter((c) => c.name.startsWith('reference'));
    expect(quads).toHaveLength(1);
    const quad = quads[0]!;
    expect(quad.visible).toBe(true);
    expect(quad.renderOrder).toBeGreaterThan(0);
    expect(quad.renderOrder).toBeLessThan(1);
    expect(
      (quad as unknown as { material: { uniforms: { uOpacity: { value: number } } } }).material
        .uniforms.uOpacity.value,
    ).toBe(REFERENCE_OPACITY);
    expect(REFERENCE_OPACITY).toBe(0.6);
    expect(scene.group.children.some((c) => c.name.startsWith('reference-'))).toBe(false);
    scene.setReferenceOrigin(null);
    expect(scene.referenceDrawCalls()).toBe(0);
    expect(scene.group.children.includes(quad)).toBe(false);
    scene.dispose();
  });

  it('EZD-901b the controller hides reference text and hatch lines below 25% and keeps them from 25%', async () => {
    const F1 = '00000000-0000-4000-8000-000000000002';
    const store = createModelStore({
      objects: new Map<string, ObjectValue>([
        [
          F1,
          {
            type: 'floor',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: { name: 'Floor 1', order: 1 },
          },
        ],
      ]),
    });
    const root = {
      start: vi.fn(async () => {}),
      resize: vi.fn(),
      setCamera: vi.fn(),
      invalidate: vi.fn(),
      stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
      captureFrame: vi.fn(),
      unmount: vi.fn(),
    };
    const controller = createPlanController(
      { store },
      { createRoot: () => root, keys: new EventTarget() },
    );
    controller.setCanvasRect({ left: 0, top: 0, width: 1600, height: 1000 });
    controller.setRegionRect({ left: 16, top: 92, width: 1568, height: 862 });
    expect(REFERENCE_DETAIL_MIN_ZOOM_PERCENT).toBe(25);
    controller.handle.setZoomPercent(100);
    controller.setReference({ x: 0, y: 0 });
    for (const l of await fixtureLayers()) controller.addReferenceLayer(l);
    expect(controller.referenceStats()).toMatchObject({ layers: 8, detail: true });
    controller.handle.setZoomPercent(25);
    expect(controller.referenceStats()).toMatchObject({ detail: true });
    controller.handle.setZoomPercent(24);
    expect(controller.referenceStats()).toMatchObject({ detail: false });
    controller.handle.setZoomPercent(30);
    expect(controller.referenceStats()).toMatchObject({ detail: true });
    controller.setReference(null);
    expect(controller.referenceStats()).toMatchObject({ layers: 0, drawCalls: 0 });
    controller.dispose();
  });
});

// EZD-902 (S11 "Snap to reference"; vault/build/assumptions/EZD-902.md Settled "Snap, measure, dimension"): the worker
// also builds each layer's snap index: the linework only (pattern-hatch lines are never snapped), a middle snap only
// on straight entities (a LINE or polyline, not an ARC's chords), and the buffer's own snap points and grid.
describe('EZD-902 reference snap index from the worker', () => {
  it('EZD-902 the snap index covers the linework, marks straight segments and keeps the buffer snap points', () => {
    const rec = (type: 'LINE' | 'ARC' | 'HATCH', segStart: number, segCount: number) => ({
      type,
      space: 0,
      segStart,
      segCount,
      triStart: 0,
      triCount: 0,
      glyphStart: 0,
      glyphCount: 0,
    });
    // A HATCH (one pattern segment), a LINE (one segment) and an ARC drawn as two chords.
    const bytes = encodeLayerBuffer({
      entities: [rec('HATCH', 0, 1), rec('LINE', 1, 1), rec('ARC', 2, 2)],
      segments: new Float32Array([0, 50, 240, 50, 0, 0, 240, 0, 10, 0, 7, 7, 7, 7, 0, 10]),
      triangles: new Float32Array(0),
      glyphs: new Float32Array(0),
      snapGrid: { originX: 0, originY: 0, cellSize: 240, cols: 1, rows: 1 },
      snapCells: new Uint32Array([0, 3]),
      snapPoints: new Float32Array([0, 0, 240, 0, 0, 0]),
    });
    const g = layerGeometry(decodeLayerBuffer(bytes));
    const snap = g.snap!;
    expect(snap.lines).toBe(g.lines);
    // The LINE and the two chords are snapped (3 = hatchFrom / 2); the hatch segment comes after them.
    expect(snap.segments).toBe(3);
    expect(g.hatchFrom).toBe(6);
    expect(Array.from(snap.straight)).toEqual([1, 0, 0]);
    expect(Array.from(snap.points)).toEqual([0, 0, 240, 0, 0, 0]);
    expect(Array.from(snap.pointCells)).toEqual([0, 3]);
    expect(snap.pointGrid).toEqual({ originX: 0, originY: 0, cellSize: 240, cols: 1, rows: 1 });
    // Every snapped segment is in the segment grid, the hatch segment (number 3) in none of its cells.
    const items = new Set(snap.segmentGrid.items);
    expect([...items].sort()).toEqual([0, 1, 2]);
  });
});

// EZD-904 (S11 "Layer eye icon", "Layer swatch", "Reference opacity slider"; AC-EZD-904-1; vault/build/assumptions/
// EZD-904.md Settled "Test for AC-1/-2"): hiding one layer removes exactly its objects, counted by hand in this file's
// header: A-DOOR draws lines only (1 object), A-ANNO-DIMS lines, fills and text (3). Of the 7 objects below the detail
// zoom A-ANNO-DIMS keeps its lines and fills (2); its text stays hidden there even when the layer is shown again.
describe('EZD-904 reference layers shown, hidden and recoloured', () => {
  it('EZD-904 hiding a layer removes its objects from the drawing; showing it brings them back', async () => {
    const scene = createPlanScene();
    scene.setAtlas({ width: 1024, height: 1024 } as unknown as HTMLCanvasElement);
    scene.setReferenceOrigin({ x: 0, y: 0 });
    for (const l of await fixtureLayers()) scene.addReferenceLayer(l);
    expect(scene.referenceDrawCalls()).toBe(11);
    scene.setReferenceLayerShown('A-DOOR', false);
    expect(scene.referenceDrawCalls()).toBe(10);
    expect(scene.referenceLayerDrawn('A-DOOR').drawCalls).toBe(0);
    scene.setReferenceLayerShown('A-ANNO-DIMS', false);
    expect(scene.referenceDrawCalls()).toBe(7);
    scene.setReferenceDetail(false);
    // 7 below the detail zoom, less A-DOOR's lines and A-ANNO-DIMS's lines and fills.
    expect(scene.referenceDrawCalls()).toBe(4);
    scene.setReferenceLayerShown('A-ANNO-DIMS', true);
    expect(scene.referenceDrawCalls()).toBe(6);
    scene.setReferenceDetail(true);
    expect(scene.referenceDrawCalls()).toBe(10);
    scene.setReferenceLayerShown('A-DOOR', true);
    expect(scene.referenceDrawCalls()).toBe(11);
    expect(scene.referenceLayerDrawn('A-DOOR').drawCalls).toBe(1);
    expect(scene.referenceLayerDrawn('A-ANNO-DIMS').drawCalls).toBe(3);
    scene.dispose();
  });

  it('EZD-904 a layer hidden before it arrives, or added again after the drawing is removed, stays hidden', async () => {
    const scene = createPlanScene();
    scene.setAtlas({ width: 1024, height: 1024 } as unknown as HTMLCanvasElement);
    scene.setReferenceLayerShown('A-DOOR', false);
    scene.setReferenceOrigin({ x: 0, y: 0 });
    for (const l of await fixtureLayers()) scene.addReferenceLayer(l);
    expect(scene.referenceDrawCalls()).toBe(10);
    scene.setReferenceOrigin(null);
    scene.setReferenceOrigin({ x: 0, y: 0 });
    for (const l of await fixtureLayers()) scene.addReferenceLayer(l);
    expect(scene.referenceDrawCalls()).toBe(10);
    scene.dispose();
  });

  // Colours go through three.js's linear working space and back, so they are compared to 4 places.
  it('EZD-904 a layer takes a new colour, and the reference a new opacity', async () => {
    const scene = createPlanScene();
    scene.setReferenceOrigin({ x: 0, y: 0 });
    for (const l of await fixtureLayers()) scene.addReferenceLayer(l);
    const gray = scene.referenceLayerDrawn('A-DOOR').color!;
    expect(gray.r).toBeCloseTo(GRAY.r, 4);
    expect(gray.g).toBeCloseTo(GRAY.g, 4);
    scene.setReferenceLayerColor('A-DOOR', { r: 0, g: 0.5, b: 0 });
    const green = scene.referenceLayerDrawn('A-DOOR').color!;
    expect(green.r).toBeCloseTo(0, 4);
    expect(green.g).toBeCloseTo(0.5, 4);
    expect(green.b).toBeCloseTo(0, 4);
    // Other layers keep theirs.
    expect(scene.referenceLayerDrawn('A-WALL').color!.r).toBeCloseTo(GRAY.r, 4);
    expect(scene.referenceOpacity()).toBe(REFERENCE_OPACITY);
    scene.setReferenceOpacity(0.35);
    expect(scene.referenceOpacity()).toBe(0.35);
    const quad = scene.group.children.find((c) => c.name === 'reference')!;
    expect(
      (quad as unknown as { material: { uniforms: { uOpacity: { value: number } } } }).material
        .uniforms.uOpacity.value,
    ).toBe(0.35);
    expect(scene.referenceLayerDrawn('NO-SUCH')).toEqual({ drawCalls: 0, color: null });
    scene.dispose();
  });
});
