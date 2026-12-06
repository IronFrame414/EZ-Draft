// EZD-907 (S11 Tool: Pick; vault/build/assumptions/EZD-907.md Settled "Delete and edit": "Pick on a reference entity only
// highlights it and shows {layer} · {type}"): the fixture architect DXF converted as the job does, its layers decoded as
// the worker does (layerGeometry) and added to a real plan controller at the manifest's origin. referenceEntityAt gives
// the entity under a click with its layer, its DXF type and all its segments in the file's inches. Expected entities are
// the fixture's (scripts/fixtures/generate-architect.mjs): A-WALL LINE 102 (240, 180)-(0, 180), and the partition
// LWPOLYLINE 108, closed, (120, 6) (124, 6) (124, 100) (120, 100). Type codes are the converter's (LINE 1, LWPOLYLINE 5).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { layerGeometry } from '../../lib/reference/layer-geometry';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { decodeLayerBuffer, ENTITY_TYPE_CODES } from '../../server/jobs/reference-dxf/format';
import { createModelStore } from '../model/model-store';
import { baseObjects } from '../tools/test-utils/fixtures';
import { createPlanController } from './controller';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');
const GRAY = { r: 0.5, g: 0.5, b: 0.5 };

async function setup() {
  const c = await convertReferenceDxf(new Uint8Array(readFileSync(FIXTURE)));
  const store = createModelStore({ objects: baseObjects() });
  const root = {
    start: vi.fn(async () => {}),
    resize: vi.fn(),
    setCamera: vi.fn(),
    invalidate: vi.fn(),
    stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
    captureFrame: vi.fn(),
    unmount: vi.fn(),
  };
  const plan = createPlanController({ store }, { createRoot: () => root, keys: new EventTarget() });
  plan.setCanvasRect({ left: 0, top: 0, width: 1600, height: 1000 });
  plan.setRegionRect({ left: 16, top: 92, width: 1568, height: 862 });
  plan.handle.setZoomPercent(100);
  plan.setReference(c.manifest.spaces[0]!.origin);
  for (const l of c.manifest.layers) {
    const f = l.files.find((x) => x.space === 0);
    if (!f) continue;
    plan.addReferenceLayer({
      name: l.name,
      color: GRAY,
      ...layerGeometry(decodeLayerBuffer(c.files.get(f.file)!)),
    });
  }
  return plan;
}

describe('EZD-907 Pick on a reference entity', () => {
  it('a click half an inch off A-WALL LINE 102 gives the layer, LINE and its one segment', async () => {
    const plan = await setup();
    // Half an inch is inside 10 px at this zoom.
    expect(0.5 * plan.handle.getPixelsPerInch()).toBeLessThan(10);
    expect(plan.referenceEntityAt({ x: 120, y: 180.5 }, 10)).toEqual({
      layer: 'A-WALL',
      type: ENTITY_TYPE_CODES.LINE,
      segments: [240, 180, 0, 180],
      // EZD-906: its record index in A-WALL's buffer (LINEs 100-108 are the layer's records 0-8, in file order).
      record: 2,
    });
  });

  it('a click by the partition polyline gives the whole closed LWPOLYLINE', async () => {
    const plan = await setup();
    expect(plan.referenceEntityAt({ x: 124.5, y: 50 }, 10)).toEqual({
      layer: 'A-WALL',
      type: ENTITY_TYPE_CODES.LWPOLYLINE,
      segments: [120, 6, 124, 6, 124, 6, 124, 100, 124, 100, 120, 100, 120, 100, 120, 6],
      record: 8,
    });
  });

  it('nothing away from the lines, and nothing while the reference is hidden', async () => {
    const plan = await setup();
    expect(plan.referenceEntityAt({ x: 60, y: 140 }, 10)).toBeNull();
    plan.setReferenceShown(false);
    expect(plan.referenceEntityAt({ x: 120, y: 180.5 }, 10)).toBeNull();
  });
});
