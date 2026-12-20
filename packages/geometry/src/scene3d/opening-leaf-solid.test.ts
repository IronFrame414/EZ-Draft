// EZD-3042 (AC-EZD-3042-2 "turning off Doors and windows hides the door and window meshes";
// vault/build/assumptions/EZD-3042.md Open "Door and window meshes"): the sample kitchen's door and window each give
// one solid filling its opening on the host wall's centre line. Expected sizes come from the sample kitchen's
// openings (door 32 x 80 at sill 0 in the west wall; window 36 x 42 at sill 44 in the north wall), a 1 3/4 in. door
// leaf and the 1/2 in. pane of the assumptions row.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import type { BeamBox } from './ceiling-mesh';
import { codeObjectSolid, DOOR_LEAF_IN, openingLeafSolid, WINDOW_PANE_IN } from './code-object-solids';
import type { SolidSource } from './object-solids';

const model = sampleKitchenModel();
const byId = new Map<string, SolidSource>(model.map((o) => [o.id.toLowerCase(), o]));
const kindOf = (o: SolidSource) => (o.data as { attributes: { kind: string } }).attributes.kind;
const openings = model.filter((o) => o.type === 'opening');
const door = openings.find((o) => kindOf(o) === 'door')!;
const window_ = openings.find((o) => kindOf(o) === 'window')!;
const hostOf = (o: SolidSource) =>
  byId.get((o.data as { geometry: { hostWallId: string } }).geometry.hostWallId.toLowerCase())!;
const thicknessOf = (w: SolidSource) => (w.data as { attributes: { thickness: number } }).attributes.thickness;
const range = (b: BeamBox, i: 0 | 1 | 2) => {
  const v = b.map((p) => p[i]);
  return [Math.min(...v), Math.max(...v)] as const;
};

describe('EZD-3042 door and window solids', () => {
  it('the sample kitchen has one door and one window', () => {
    expect(openings.map(kindOf).sort()).toEqual(['door', 'window']);
  });

  it("a door is a closed leaf 1 3/4 in. thick filling its opening on the wall's centre line", () => {
    expect(DOOR_LEAF_IN).toBe(1.75);
    const s = openingLeafSolid(door, byId)!;
    expect(s.kind).toBe('door');
    expect(s.glass).toEqual([]);
    expect(s.boxes).toHaveLength(1);
    const b = s.boxes[0]!;
    // The west wall runs south to north at x 0, its thickness to the west (outside the room).
    const t = thicknessOf(hostOf(door));
    const [x0, x1] = range(b, 0);
    expect(x1 - x0).toBeCloseTo(1.75, 9);
    expect((x0 + x1) / 2).toBeCloseTo(-t / 2, 9);
    const [y0, y1] = range(b, 1);
    expect([y0, y1].map((y) => +y.toFixed(9))).toEqual([97.75 - 16, 97.75 + 16]);
    expect(range(b, 2)).toEqual([0, 80]);
  });

  it('a window is a see-through pane 1/2 in. thick from its sill to its head', () => {
    expect(WINDOW_PANE_IN).toBe(0.5);
    const s = openingLeafSolid(window_, byId)!;
    expect(s.kind).toBe('window');
    expect(s.boxes).toEqual([]);
    expect(s.glass).toHaveLength(1);
    const b = s.glass[0]!;
    const [x0, x1] = range(b, 0);
    expect([x0, x1].map((x) => +x.toFixed(9))).toEqual([108 - 18, 108 + 18]);
    const [y0, y1] = range(b, 1);
    expect(y1 - y0).toBeCloseTo(0.5, 9);
    expect(range(b, 2)).toEqual([44, 86]);
  });

  it('leaves garage doors and glass block windows to codeObjectSolid, and gives nothing without its wall', () => {
    const attrs = (door.data as { attributes: Record<string, unknown> }).attributes;
    const garage = { ...door, data: { ...(door.data as object), attributes: { ...attrs, kind: 'garage_door' } } };
    expect(openingLeafSolid(garage, byId)).toBeNull();
    expect(codeObjectSolid(garage, byId, { ceilingAt: () => null, heightOf: () => null })!.kind).toBe(
      'garage_door',
    );
    const block = {
      ...window_,
      data: {
        ...(window_.data as object),
        attributes: { ...(window_.data as { attributes: object }).attributes, infill: 'glass_block' },
      },
    };
    expect(openingLeafSolid(block, byId)).toBeNull();
    expect(openingLeafSolid(door, new Map())).toBeNull();
    // codeObjectSolid still ignores ordinary doors and windows.
    expect(codeObjectSolid(door, byId, { ceilingAt: () => null, heightOf: () => null })).toBeNull();
  });
});
