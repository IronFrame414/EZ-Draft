// EZD-3016: the cabinet run layout reads the one elevation orientation rule. Its `elevation` frame puts the run's own
// x (along its axis from its start) into the face's viewer frame, the same frame elevationFrame gives the face with
// or without the run (AC-EZD-3016-2). Hand figures from the sample kitchen (fixtures/sample-kitchen.ts): the east
// wall runs south to north (0 to 169 1/2") with the room to its west, so the viewer faces east with north on their
// left (mirrored: x = 169 1/2 - offset); the refrigerator run starts 24 3/4" from the north inside end and runs south,
// so its run x 0 is offset 169 1/2 - 24 3/4 and elevation x 24 3/4: elevation x = 24 3/4 + run x.
import { describe, expect, it } from 'vitest';
import { cabinetRunLayout } from '../cabinets/elevation';
import type { CabinetRun } from '../cabinets/run';
import { SAMPLE_KITCHEN_PROTOTYPE_OFFSETS, sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import { elevationFrame } from './wall-elevation';

const lower = (s: string) => s.toLowerCase();

function kitchen(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}
const runNamed = (objects: ModelObject[], name: string) =>
  objects.find(
    (o): o is CabinetRun => o.type === 'cabinet_run' && o.data.attributes.name === name,
  )!;
const levelOf = (objects: ModelObject[]) => objects.find((o) => o.type === 'floor')!.id;

describe('EZD-3016 the cabinet run elevation reads the viewer frame', () => {
  it('the refrigerator run on the east wall: elevation x = 24 3/4" + run x', () => {
    const objects = kitchen();
    const layout = cabinetRunLayout(runNamed(objects, 'Refrigerator'), objects);
    expect(layout.elevation).toEqual({
      offset: SAMPLE_KITCHEN_PROTOTYPE_OFFSETS.eastRef36,
      along: 1,
    });
  });

  it('the north run runs with the viewer: elevation x = run x', () => {
    const objects = kitchen();
    expect(cabinetRunLayout(runNamed(objects, 'North wall'), objects).elevation).toEqual({
      offset: 0,
      along: 1,
    });
  });

  it("a run's elevation frame is the face's frame (with or without the run) composed with the run's own x", () => {
    const objects = kitchen();
    const level = levelOf(objects);
    for (const name of ['North wall', 'Refrigerator', 'Pantry']) {
      const run = runNamed(objects, name);
      const layout = cabinetRunLayout(run, objects);
      const face = layout.face!;
      const subject = { letter: 'A', wallId: face.wallId, side: face.side, runId: null };
      const bare = objects.filter((o) => lower(o.id) !== lower(run.id));
      const frame = elevationFrame(subject, bare, level)!;
      for (const xr of [0, 12, 36]) {
        const s = (xr - face.offset) * face.along;
        expect(layout.elevation!.offset + layout.elevation!.along * xr).toBeCloseTo(
          frame.offset + frame.along * s,
          9,
        );
      }
    }
  });

  it('an island run has no elevation frame', () => {
    const objects = kitchen();
    expect(cabinetRunLayout(runNamed(objects, 'Island'), objects).elevation).toBeNull();
  });
});
