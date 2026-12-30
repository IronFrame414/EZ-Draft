// EZD-3051 (AC-EZD-3051-1: "Clicking selects; the inspector shows editable fields for the selection"), fixed while
// building EZD-3088a: the session's selection keeps only ids its pick index holds (selection-controller select), and a
// wall device with no stored plan point enters the index only once the hosted-device pick module has loaded
// (pick-index.ts, EZD-3013). A click on a device placed a moment earlier in the Elevation screen, before that load
// landed, was dropped (e2e/elevation-view.spec.ts AC-EZD-3051 failed on the gate). This file runs in its own module
// instance, so the module starts unloaded here. Model: the sample kitchen (packages/geometry/src/fixtures).
import { describe, expect, it, vi } from 'vitest';
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { elevationFaces, faceDevices } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { createPickIndex } from '../../editor/selection/pick-index';
import { createDeviceDrag } from './elevation-drag';
import { placeInElevation } from './ElevationView';

const NEW = 'd0000000-0000-4000-8000-0000000000c1';

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

describe('EZD-3051 a click selects a wall device placed before the hosted pick module loaded', () => {
  it('the press selects it once the module is in, as the session selection keeps only indexed ids', async () => {
    const store = createModelStore({
      objects: new Map(
        sampleKitchenModel().map((o) => [
          o.id,
          { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
        ]),
      ),
    });
    const level = parsed(store).find((o) => o.type === 'floor')!.id;
    const face = elevationFaces(parsed(store), level)[0]!;
    // The session's pick index, kept current with the store, and a selection that keeps only what it holds.
    const index = createPickIndex();
    index.sync(store.getState().objects, level, [], null);
    store.subscribe((s) => index.sync(s.objects, level, s.lastChangedIds, null));
    let ids: readonly string[] = [];
    const selection = {
      select: (want: readonly string[]) => {
        ids = want.filter((id) => index.has(id));
      },
      clear: () => {
        ids = [];
      },
    };
    const drag = createDeviceDrag({ store, selection });
    placeInElevation(face, 40, 'receptacle_duplex', {
      base: {
        store,
        newId: () => NEW,
        newStatus: () => 'new',
        select: () => {},
        onMessage: () => {},
      },
      mounting: {},
    });
    // The premise: until the module loads, the just-placed wall device is not in the index.
    expect(index.has(NEW)).toBe(false);
    const at = faceDevices(parsed(store), face).find((d) => d.objectId === NEW)!.center;
    expect(drag.press(face, faceDevices(parsed(store), face), at, { x: 0, y: 0 }, true)).toBe(NEW);
    drag.release();
    expect(ids).toEqual([]);
    await vi.waitFor(() => expect(ids).toEqual([NEW]));
    expect(index.has(NEW)).toBe(true);
  });

  it('a later press wins: the held select is not made after another press', async () => {
    const store = createModelStore({
      objects: new Map(
        sampleKitchenModel().map((o) => [
          o.id,
          { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
        ]),
      ),
    });
    const level = parsed(store).find((o) => o.type === 'floor')!.id;
    const face = elevationFaces(parsed(store), level)[0]!;
    const calls: string[][] = [];
    const selection = {
      select: (want: readonly string[]) => calls.push(['select', ...want]),
      clear: () => calls.push(['clear']),
    };
    // Fresh module instances: the first test loaded the module in the shared ones.
    vi.resetModules();
    const { createDeviceDrag: freshDrag } = await import('./elevation-drag');
    const drag = freshDrag({ store, selection });
    const device = { objectId: NEW, center: { x: 40, y: 16 } } as ReturnType<typeof faceDevices>[number];
    drag.press(face, [device], { x: 40, y: 16 }, { x: 0, y: 0 }, false);
    // A second press on empty wall before the module lands clears, and the first press's select is not made again.
    drag.press(face, [device], { x: 200, y: 90 }, { x: 0, y: 0 }, false);
    await import('../../editor/electrical/hosted-device-pick');
    await new Promise((done) => setTimeout(done, 50));
    expect(calls).toEqual([['select', NEW], ['clear']]);
  });
});
