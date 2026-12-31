// EZD-3049 · AC-EZD-3049-3: faceOffsetAt turns an elevation click's x back into the wall's offset, undoing EZD-3016's
// mirroring. Expected values: the AC row (a mirrored face of inside length 120", x 30 stores offset 90) and the
// orientation rule (2.5D build spec "Elevation orientation": x = offset, or inside length - offset when mirrored).
// The round trip reads faceDevices, so a device placed at x is drawn at x. The sample kitchen
// (fixtures/sample-kitchen.ts): the north wall's room face is not mirrored, the east wall's is.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject } from '../schema';
import { faceDevices } from './face-devices';
import { faceDragPlace, faceOffsetAt } from './face-offset';
import { elevationFaces } from './faces';

function kitchen(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(o.id);
    return r.object;
  });
}

describe('EZD-3049 faceOffsetAt', () => {
  it('AC-EZD-3049-3: on a mirrored face with inside length 120", x 30 is offset 90', () => {
    expect(faceOffsetAt({ insideLength: 120, frame: { offset: 120, along: -1 } }, 30)).toBe(90);
  });

  it('on a face that is not mirrored the offset is x', () => {
    expect(faceOffsetAt({ insideLength: 120, frame: { offset: 0, along: 1 } }, 30)).toBe(30);
  });

  it('an x outside the inside length is on no part of the face; both ends are on it', () => {
    const mirrored = { insideLength: 120, frame: { offset: 120, along: -1 as const } };
    const plain = { insideLength: 120, frame: { offset: 0, along: 1 as const } };
    for (const f of [mirrored, plain]) {
      expect(faceOffsetAt(f, -0.5)).toBeNull();
      expect(faceOffsetAt(f, 120.5)).toBeNull();
      expect(faceOffsetAt(f, Number.NaN)).toBeNull();
    }
    expect(faceOffsetAt(plain, 0)).toBe(0);
    expect(faceOffsetAt(plain, 120)).toBe(120);
    expect(faceOffsetAt(mirrored, 0)).toBe(120);
    expect(faceOffsetAt(mirrored, 120)).toBe(0);
  });

  it('a device stored at the offset of x is drawn at x, on a plain and a mirrored kitchen face', () => {
    const model = kitchen();
    const level = model.find((o) => o.type === 'floor')!.id;
    const faces = elevationFaces(model, level);
    const plain = faces.find((f) => !f.mirrored)!;
    const mirrored = faces.find((f) => f.mirrored)!;
    expect(plain).toBeDefined();
    expect(mirrored).toBeDefined();
    for (const face of [plain, mirrored]) {
      const x = 30;
      const offset = faceOffsetAt(face, x)!;
      const r = parseStoredObject({
        id: 'd0000000-0000-4000-8000-0000000000f1',
        type: 'device',
        schema_version: CURRENT_SCHEMA_VERSION,
        data: {
          geometry: { host: { kind: 'wall', wallId: face.wallId, side: face.side, offset, height: 48 } },
          status: 'new',
          level,
          attributes: { kind: 'switch_single' },
        },
      });
      if (!r.ok) throw new Error(r.issue.issue);
      const drawn = faceDevices([...model, r.object], face).find((d) => d.objectId === r.object.id);
      expect(drawn?.center).toEqual({ x: 30, y: 48 });
    }
    expect(faceOffsetAt(mirrored, 30)).toBe(mirrored.insideLength - 30);
  });
});

// EZD-3051 · AC-EZD-3051-1, -3: faceDragPlace, a device's place after a drag on its face in 1" steps, held inside the
// face. Expected values: the AC rows (offset 30, height 16 dragged 5.4" along and 26.6" up stores 35 and 43; past the
// wall's end stops at the inside length; below the floor stops at 1") and the orientation rule (on a mirrored face the
// offset runs against x). The sample kitchen's north face is 145 1/2" inside by 96" high.
describe('EZD-3051 faceDragPlace', () => {
  const plain = { insideLength: 120, height: 96, frame: { offset: 0, along: 1 as const } };
  const mirrored = { insideLength: 120, height: 96, frame: { offset: 120, along: -1 as const } };

  it('AC-EZD-3051-1: (30, 16) dragged 5.4" along and 26.6" up is (35, 43)', () => {
    expect(faceDragPlace(plain, { offset: 30, height: 16 }, 5.4, 26.6)).toEqual({ offset: 35, height: 43 });
  });

  it('on a mirrored face a drag to the viewer\'s right lowers the offset', () => {
    expect(faceDragPlace(mirrored, { offset: 30, height: 16 }, 5.4, 26.6)).toEqual({ offset: 25, height: 43 });
  });

  it('AC-EZD-3051-3: past the wall\'s end stops at the inside length, before its start at 0, below the floor at 1"', () => {
    expect(faceDragPlace(plain, { offset: 30, height: 16 }, 500, 0)).toEqual({ offset: 120, height: 16 });
    expect(faceDragPlace(plain, { offset: 30, height: 16 }, -500, -40)).toEqual({ offset: 0, height: 1 });
    expect(faceDragPlace(mirrored, { offset: 30, height: 16 }, 500, 0)).toEqual({ offset: 0, height: 16 });
  });

  it('on a face 145 1/2" inside a drag past the end stores 145 1/2", not a rounded 146', () => {
    const north = { ...plain, insideLength: 145.5 };
    expect(faceDragPlace(north, { offset: 100, height: 16 }, 300, 0).offset).toBe(145.5);
  });

  it('the height stays below the wall\'s height: 95" on a 96" wall, 95" on a 95 1/2" wall', () => {
    expect(faceDragPlace(plain, { offset: 30, height: 16 }, 0, 200).height).toBe(95);
    expect(faceDragPlace({ ...plain, height: 95.5 }, { offset: 30, height: 16 }, 0, 200).height).toBe(95);
  });
});
