// EZD-906 (vault/build/assumptions/EZD-906.md "Only model space is converted; a paper-space layout is never read";
// Settled "Convert tool": the job reads only the picked entities, as model-space records): while a paper-space layout
// is shown, the plan's reference index holds the layout's buffers, whose record indexes are not model-space records.
// Their entities carry no record, so a click or a box picks nothing to convert. The fixture's layout A1.0 (space 1)
// has the sheet border on A-TTLB: LINE 11B (0, 0)-(36, 0) and three more (scripts/fixtures/generate-architect.mjs).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { referenceRecordsIn } from '@ezdraft/geometry/detail';
import { addPicks } from '../../lazy/reference/convert';
import { layerGeometry } from '../../lib/reference/layer-geometry';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { decodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { createModelStore } from '../model/model-store';
import { baseObjects } from '../tools/test-utils/fixtures';
import { createPlanController } from './controller';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');
const GRAY = { r: 0.5, g: 0.5, b: 0.5 };
const LAYOUT = 1;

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
  plan.setReference(c.manifest.spaces[LAYOUT]!.origin);
  const geometries = [];
  for (const l of c.manifest.layers) {
    for (const f of l.files.filter((x) => x.space === LAYOUT)) {
      const g = layerGeometry(decodeLayerBuffer(c.files.get(f.file)!), LAYOUT);
      geometries.push({ name: l.name, g });
      plan.addReferenceLayer({ name: l.name, color: GRAY, ...g });
    }
  }
  return { plan, geometries };
}

describe('EZD-906 Convert tool while a paper-space layout is shown', () => {
  it("a layout's layer geometry has linework but no record indexes", async () => {
    const { geometries } = await setup();
    const border = geometries.find((x) => x.name === 'A-TTLB')!;
    expect(border.g.snap?.segments).toBe(4);
    expect(geometries.every((x) => x.g.snap?.entityRecord === undefined)).toBe(true);
  });

  it('a click on the sheet border finds the entity without a record, and the tool picks nothing', async () => {
    const { plan } = await setup();
    const shown = plan.handle.referenceSnap!()!.shownLayers!()!;
    // The middle of LINE 11B (0, 0)-(36, 0), in plan coordinates.
    const hit = plan.referenceEntityAt({ x: shown.origin.x + 18, y: shown.origin.y }, 10);
    expect(hit).toMatchObject({ layer: 'A-TTLB' });
    expect(hit!.record).toBeUndefined();
    expect(addPicks(new Map(), [hit!], false).size).toBe(0);
  });

  it('a box around the whole sheet picks nothing', async () => {
    const { plan } = await setup();
    const shown = plan.handle.referenceSnap!()!.shownLayers!()!;
    expect(referenceRecordsIn(shown, { x: -1e6, y: -1e6 }, { x: 1e6, y: 1e6 })).toEqual([]);
  });
});
