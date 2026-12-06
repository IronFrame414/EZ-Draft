// EZD-906 (S11 Tool: Convert "Click or box-select reference entities to convert"; vault/build/assumptions/EZD-906.md
// Settled "Convert tool": picks are record indexes in EZD-901a's layer buffers, on visible layers only): the fixture
// architect DXF converted as the job does, its layers decoded as the worker does (layerGeometry) and added to a real
// plan controller. A-WALL's records are its entities in file order (scripts/fixtures/generate-architect.mjs): LINEs
// 100-107 are records 0-7 and the partition LWPOLYLINE 108, (120, 6) (124, 6) (124, 100) (120, 100), is record 8.
// A box from (119, 5) to (125, 101) holds only that polyline: LINE 104 (6, 6)-(234, 6) runs past it and the door
// leaf (124, 100)-(124, 132) leaves it at the top.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { layerGeometry } from '../../lib/reference/layer-geometry';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { decodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { createModelStore } from '../model/model-store';
import { baseObjects } from '../tools/test-utils/fixtures';
import { referenceRecordsIn } from '@ezdraft/geometry/detail';
import { createPlanController, type PlanController } from './controller';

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

// The Convert tool's box select (MarkupLayer): the plan's reference index, none while it is not drawn here.
const boxPick = (plan: PlanController, a: { x: number; y: number }, b: { x: number; y: number }) => {
  const shown = plan.handle.referenceSnap?.()?.shownLayers?.();
  return shown ? referenceRecordsIn(shown, a, b) : [];
};

describe('EZD-906 Convert tool picks on the plan', () => {
  it("a click gives A-WALL's record index: LINE 100 is record 0", async () => {
    const plan = await setup();
    expect(plan.referenceEntityAt({ x: 150, y: 0.5 }, 10)).toMatchObject({
      layer: 'A-WALL',
      record: 0,
      segments: [0, 0, 240, 0],
    });
  });

  it('a box picks only the entities wholly inside it', async () => {
    const plan = await setup();
    const hits = boxPick(plan, { x: 119, y: 5 }, { x: 125, y: 101 });
    expect(hits.map((h) => [h.layer, h.record])).toEqual([['A-WALL', 8]]);
  });

  it('nothing while the reference is hidden', async () => {
    const plan = await setup();
    plan.setReferenceShown(false);
    expect(boxPick(plan, { x: -1000, y: -1000 }, { x: 1000, y: 1000 })).toEqual([]);
  });
});
