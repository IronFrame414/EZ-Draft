// EZD-902 (AC-EZD-902-2; S11 States "Read-only reference"; vault/build/assumptions/EZD-902.md Settled "What locked
// under the model means"): the reference is never picked (it is not in the selection's pick index), and every Select
// click tells the editor where it was and whether it picked anything, so a click on reference geometry only shows the
// read-only notice. The editor's wiring (session/create-controllers.ts) is reproduced with the real plan controller.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Point } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { layerGeometry } from '../../lib/reference/layer-geometry';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { decodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { createModelStore } from '../model/model-store';
import { createPlanController } from '../plan/controller';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { baseObjects, uid, withWalls } from '../tools/test-utils/fixtures';
import { createSelectionController } from './selection-controller';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');
const pt = (x: number, y: number): Point => ({ x, y });

async function setup() {
  // One model wall away from the reference: (300, 0) to (400, 0) (the fixture draws from x = -24 to 240).
  const store = createModelStore({ objects: withWalls(baseObjects(), 1, [pt(300, 0), pt(400, 0)], false) });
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
  const c = await convertReferenceDxf(new Uint8Array(readFileSync(FIXTURE)));
  plan.setReference(c.manifest.spaces[0]!.origin);
  for (const l of c.manifest.layers) {
    const f = l.files.find((x) => x.space === 0);
    if (f) {
      const g = layerGeometry(decodeLayerBuffer(c.files.get(f.file)!));
      plan.addReferenceLayer({ name: l.name, color: { r: 0.5, g: 0.5, b: 0.5 }, ...g });
    }
  }
  let receiver: PlanPointerReceiver | null = null;
  const clicks: Array<{ model: Point; picked: boolean }> = [];
  const selection = createSelectionController({
    handle: plan.handle,
    store,
    drawing: null,
    setReceiver: (r) => void (receiver = r),
    onClick: (model, toleranceIn, picked) => {
      clicks.push({ model, picked });
      plan.setReferenceNotice(!picked && plan.handle.referenceAt?.(model, toleranceIn) === true);
    },
  });
  const click = (p: Point) => {
    const e = (kind: PlanPointerEvent['kind']): PlanPointerEvent => ({
      kind,
      model: p,
      screen: plan.handle.modelToScreen(p),
      pointerType: 'mouse',
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
    });
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(e('down'));
    receiver(e('up'));
  };
  return { plan, selection, click, clicks };
}

describe('EZD-902 the reference is read only under Select', () => {
  it('AC-EZD-902-2 a Select click on a reference line selects nothing and shows the read-only notice', async () => {
    const { plan, selection, click, clicks } = await setup();
    // On A-WALL LINE 100, (0,0)-(240,0).
    click(pt(150, 0.2));
    expect(selection.getUi().ids).toEqual([]);
    expect(clicks).toEqual([{ model: pt(150, 0.2), picked: false }]);
    expect(plan.referenceNotice()).toBe(true);
  });

  it('a click on a model object picks it and takes the notice away; so does a click on nothing', async () => {
    const { plan, selection, click } = await setup();
    click(pt(150, 0.2));
    expect(plan.referenceNotice()).toBe(true);
    click(pt(350, 0));
    expect(selection.getUi().ids).toEqual([uid(1)]);
    expect(plan.referenceNotice()).toBe(false);
    click(pt(150, 0.2));
    expect(plan.referenceNotice()).toBe(true);
    // Far from every line: no pick, no notice.
    click(pt(150, -80));
    expect(selection.getUi().ids).toEqual([]);
    expect(plan.referenceNotice()).toBe(false);
  });
});
