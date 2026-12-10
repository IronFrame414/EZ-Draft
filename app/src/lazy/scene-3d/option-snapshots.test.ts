// EZD-1206 (vault/build/assumptions/EZD-1206.md Settled "The 3D layout snapshot per option": "Each is a 1600 px
// long-edge JPEG plus a 400 px thumb ... from the current 3D camera. If the composer was opened from the header Share,
// it uses the 3D Home view"): the option pictures' sizes and the drawing of each option, with stand-ins for the frame
// read and the JPEG making.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createOptionView } from './option-view';
import { captureOptionShots, longEdge, type ShotDeps } from './option-snapshots';

const G1 = '70000000-0000-4000-8000-000000000001';
const G2 = '70000000-0000-4000-8000-000000000002';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const C = '80000000-0000-4000-8000-00000000000c';
const X = '80000000-0000-4000-8000-0000000000f1';

const opt = (group: string, groupName: string, label: 'A' | 'B' | 'C', name: string): ObjectValue => ({
  type: 'design_option',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { groupId: group, groupName, label, name, status: 'draft', modelDelta: [] },
});

describe('EZD-1206 longEdge', () => {
  it('scales a landscape frame to 1600 x 900 and 400 x 225, a portrait one to 900 x 1600', () => {
    expect(longEdge(1920, 1080, 1600)).toEqual({ width: 1600, height: 900 });
    expect(longEdge(1920, 1080, 400)).toEqual({ width: 400, height: 225 });
    expect(longEdge(1080, 1920, 1600)).toEqual({ width: 900, height: 1600 });
    expect(longEdge(800, 800, 400)).toEqual({ width: 400, height: 400 });
  });
});

describe('EZD-1206 captureOptionShots', () => {
  function setup() {
    const store = createModelStore({
      objects: new Map([
        [A, opt(G1, 'Ceiling beams', 'A', 'Box beams')],
        [B, opt(G1, 'Ceiling beams', 'B', 'Solid beams')],
        [C, opt(G1, 'Ceiling beams', 'C', 'Faux beams')],
        [X, opt(G2, 'Wall color', 'A', 'White')],
      ]),
    });
    const view = createOptionView(store);
    const shown: string[] = [];
    const nav = {
      state: () => ({
        projection: 'perspective',
        snapped: null,
        position: [1, 2, 3],
        target: [0, 0, 0],
        up: [0, 0, 1],
        distance: 4,
        halfHeight: 10,
        fov: 50,
        mode: 'orbit',
        eyeHeight: 60,
      }),
      home: vi.fn(),
      restore: vi.fn(),
    };
    const deps: ShotDeps = {
      scene: { afterFrame: vi.fn(), navigation: nav } as unknown as ShotDeps['scene'],
      view,
      specOf: (_g, o) => `spec ${o.data.label}`,
      frame: async () => {
        shown.push(view.getChoice().option!.data.name);
        return { width: 1920, height: 1080 } as ImageData;
      },
      jpeg: async (_f, edge) => new Blob([String(edge)], { type: 'image/jpeg' }),
    };
    return { view, nav, deps, shown };
  }

  it('draws A, B and C of the asked group in turn, each with a 1600 and a 400 picture and its spec line', async () => {
    const { view, nav, deps, shown } = setup();
    view.openGroup(G2);
    const shots = await captureOptionShots(deps, G1, 'current');
    expect(shown).toEqual(['Box beams', 'Solid beams', 'Faux beams']);
    expect(shots?.map((s) => [s.label, s.spec])).toEqual([
      ['A', 'spec A'],
      ['B', 'spec B'],
      ['C', 'spec C'],
    ]);
    expect(await shots![0]!.full.text()).toBe('1600');
    expect(await shots![0]!.thumb.text()).toBe('400');
    // From the current camera: the camera is not moved. The group shown before is shown again.
    expect(nav.home).not.toHaveBeenCalled();
    expect(nav.restore).not.toHaveBeenCalled();
    expect(view.getChoice().group?.id).toBe(G2);
    view.dispose();
  });

  it('from the Home view: Home first, then the camera put back; the option shown before is shown again', async () => {
    const { view, nav, deps } = setup();
    view.select(B);
    const shots = await captureOptionShots(deps, G1, 'home');
    expect(shots).toHaveLength(3);
    expect(nav.home).toHaveBeenCalledTimes(1);
    expect(nav.restore).toHaveBeenCalledTimes(1);
    expect(view.getChoice().option?.id).toBe(B);
    view.dispose();
  });

  it('null for a group not in the model, or when a picture cannot be made', async () => {
    const { view, deps } = setup();
    expect(await captureOptionShots(deps, '70000000-0000-4000-8000-0000000000ff', 'current')).toBeNull();
    expect(await captureOptionShots({ ...deps, jpeg: async () => null }, G1, 'current')).toBeNull();
    view.dispose();
  });
});
