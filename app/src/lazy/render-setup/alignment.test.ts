// EZD-1107 (AC-EZD-1107-1 "An unaligned photo + text render runs with no alignment step"; AC-EZD-1107-2 "Dragging the 4
// corners stores them on the render inputs"; vault/build/assumptions/EZD-1107.md Settled "Align to model", "Numbers for
// tests" ("the camera solve is tested by round trip with a known synthetic camera"), "Preview tint per style preset").
// Expected values come from the synthetic cameras and hand-worked boxes written here, never from the code. The drag
// itself is in e2e/render-preview.spec.ts.
import type { Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { baseObjects, F1, F2, roomValue, uid } from '../../editor/tools/test-utils/fixtures';
import type { ViewCamera } from '../scene-3d/saved-views';
import { alignRoom, fourCorners } from './align-room';
import {
  alignmentFor,
  alignmentOf,
  boxPxOf,
  photoPxAt,
  projectPoint,
  renderInputs,
  solveCamera,
  type AlignCorner,
  type Xyz,
} from './alignment';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { DEFAULT_PRESET, PREVIEW_TINTS, previewTint, STYLE_PRESETS } from './preview-tint';

const IMAGE = { width: 1600, height: 1200 };

const cam = (position: Xyz, target: Xyz, fov: number): ViewCamera => ({
  mode: 'orbit',
  position,
  target,
  up: [0, 0, 1],
  fov,
  halfHeight: null,
  eyeHeight: null,
});

// A 12'-0" x 10'-0" room's floor corners at a level.
const floor = (z: number): Xyz[] => [
  [0, 0, z],
  [144, 0, z],
  [144, 120, z],
  [0, 120, z],
];

const dir = (c: Pick<ViewCamera, 'position' | 'target'>) => {
  const d = [0, 1, 2].map((i) => c.target[i]! - c.position[i]!);
  const n = Math.hypot(...d);
  return d.map((v) => v / n);
};

function roundTrip(truth: ViewCamera, z = 0) {
  const corners: AlignCorner[] = floor(z).map((model) => ({
    model,
    photo: projectPoint(truth, IMAGE, model)!,
  }));
  const solved = solveCamera(corners, IMAGE);
  expect(solved).not.toBeNull();
  for (let i = 0; i < 3; i += 1) {
    expect(solved!.position[i]).toBeCloseTo(truth.position[i]!, 6);
    expect(dir(solved!)[i]).toBeCloseTo(dir(truth)[i]!, 9);
  }
  expect(solved!.fov).toBeCloseTo(truth.fov, 6);
  // The solved camera sees each corner where it was dragged to.
  for (const k of corners) {
    const p = projectPoint(solved!, IMAGE, k.model)!;
    expect(p[0]).toBeCloseTo(k.photo[0], 6);
    expect(p[1]).toBeCloseTo(k.photo[1], 6);
  }
}

describe('EZD-1107 Align to model: the guide camera from four corners', () => {
  it('round trip: a camera standing in the doorway looking across and down (50° lens)', () => {
    roundTrip(cam([30, -150, 62], [110, 80, 30], 50));
  });

  it('round trip: a camera square to the back wall, at eye height (60° lens)', () => {
    // Facing straight along +y: the axes' orthogonality alone gives no focal length; their equal length does.
    roundTrip(cam([72, -90, 66], [72, 60, 40], 60));
  });

  it('round trip: on a second floor at 108" (35° lens)', () => {
    roundTrip(cam([-40, -60, 108 + 70], [100, 90, 108 + 20], 35), 108);
  });

  it('gives no camera for three corners in a line, corners on two levels, or fewer than four', () => {
    const line: AlignCorner[] = [
      { model: [0, 0, 0], photo: [100, 1000] },
      { model: [144, 0, 0], photo: [1500, 1000] },
      { model: [144, 120, 0], photo: [1100, 600] },
      { model: [0, 120, 0], photo: [800, 1000] },
    ];
    expect(solveCamera(line, IMAGE)).toBeNull();
    const two = line.map((k, i) => ({ ...k, model: [k.model[0], k.model[1], i] as Xyz }));
    expect(solveCamera(two, IMAGE)).toBeNull();
    expect(solveCamera(line.slice(0, 3), IMAGE)).toBeNull();
  });
});

describe('EZD-1107 the photo pixel under the pointer (object-fit: contain)', () => {
  // A 1600 x 1200 photo in an 800 x 400 box at (100, 50): scale min(800/1600, 400/1200) = 1/3, drawn 533.33 x 400,
  // left edge at 100 + (800 − 533.33)/2 = 233.33, top at 50.
  const box = { left: 100, top: 50, width: 800, height: 400 };

  it('maps a page point to the photo’s own pixels', () => {
    const [x, y] = photoPxAt({ x: 233 + 1 / 3 + 100, y: 50 + 200 }, box, IMAGE);
    expect(x).toBeCloseTo(300, 9);
    expect(y).toBeCloseTo(600, 9);
    const [x2, y2] = photoPxAt({ x: 766 + 2 / 3, y: 450 }, box, IMAGE);
    expect(x2).toBeCloseTo(1600, 9);
    expect(y2).toBeCloseTo(1200, 9);
  });

  it('keeps a point in the letterbox on the photo’s edge', () => {
    expect(photoPxAt({ x: 120, y: 40 }, box, IMAGE)).toEqual([0, 0]);
    expect(photoPxAt({ x: 890, y: 460 }, box, IMAGE)).toEqual([1600, 1200]);
  });

  it('draws a photo pixel back where it was picked, from the box’s top left', () => {
    const [x, y] = boxPxOf([300, 600], { width: 800, height: 400 }, IMAGE);
    expect(x).toBeCloseTo(233 + 1 / 3, 9);
    expect(y).toBeCloseTo(200, 9);
  });
});

const PHOTO: Extract<Angle, { kind: 'photo' }> = {
  kind: 'photo',
  sitePhotoId: 'sf-1',
  name: 'IMG_2041.HEIC',
  displayUrl: 'https://media/sf-1.jpg',
  createdAt: '2026-10-02T15:00:00Z',
};

// Where a photo taken from the doorway shows the room's floor corners: the handles dragged onto them.
const TAKEN = cam([30, -150, 62], [110, 80, 30], 50);
const DRAGGED: AlignCorner[] = floor(0).map((model) => ({ model, photo: projectPoint(TAKEN, IMAGE, model)! }));

describe('EZD-1107 render inputs', () => {
  it('AC-EZD-1107-1 an unaligned photo gives inputs with no alignment: nothing waits on an alignment step', () => {
    const s = chooseAngle(INITIAL_SETUP, PHOTO);
    expect(s.step).toBe('style');
    expect(alignmentFor(s)).toBeNull();
    expect(renderInputs(s)).toEqual({});
  });

  it('AC-EZD-1107-2 the four dragged corners are on the render inputs as (model xyz, photo px) pairs', () => {
    const s: RenderSetupState = {
      ...chooseAngle(INITIAL_SETUP, PHOTO),
      alignment: alignmentOf('sf-1', IMAGE, DRAGGED),
    };
    const inputs = renderInputs(s) as { alignment: Record<string, unknown> };
    expect(inputs.alignment.image).toEqual({ width: 1600, height: 1200 });
    expect(inputs.alignment.corners).toEqual(
      [
        [0, 0, 0],
        [144, 0, 0],
        [144, 120, 0],
        [0, 120, 0],
      ].map((model, i) => ({ model, photo: [...DRAGGED[i]!.photo] })),
    );
    // The guide camera solved from them is the camera the photo was taken with.
    const camera = inputs.alignment.camera as ViewCamera;
    for (let i = 0; i < 3; i += 1) expect(camera.position[i]).toBeCloseTo(TAKEN.position[i]!, 6);
    expect(camera.fov).toBeCloseTo(50, 6);
    // JSON as the request sends it.
    expect(JSON.parse(JSON.stringify(inputs))).toEqual(inputs);
  });

  it('an alignment belongs to its photo: another angle drops it, and one for another photo is not sent', () => {
    const aligned: RenderSetupState = {
      ...chooseAngle(INITIAL_SETUP, PHOTO),
      alignment: alignmentOf('sf-1', IMAGE, DRAGGED),
    };
    expect(chooseAngle(aligned, { ...PHOTO, sitePhotoId: 'sf-2' }).alignment).toBeNull();
    expect(renderInputs({ ...aligned, angle: { ...PHOTO, sitePhotoId: 'sf-2' } })).toEqual({});
  });

  it('an unsaved camera is on the inputs; a saved view is sent by its id (no inputs here)', () => {
    const camera = cam([0, -240, 96], [0, 0, 48], 60);
    expect(renderInputs(chooseAngle(INITIAL_SETUP, { kind: 'camera', source: 'model', camera }))).toEqual({
      camera,
    });
    expect(renderInputs(chooseAngle(INITIAL_SETUP, { kind: 'view', cameraViewId: 'v1', name: 'Kitchen' }))).toEqual(
      {},
    );
  });
});

describe('EZD-1107 the room the handles stand for', () => {
  const pt = (x: number, y: number): Point => ({ x, y });

  it('takes the four boundary points nearest the corners of an L-shaped room’s box, in boundary order', () => {
    const l = [pt(0, 0), pt(200, 0), pt(200, 80), pt(120, 80), pt(120, 160), pt(0, 160)];
    expect(fourCorners(l)).toEqual([pt(0, 0), pt(200, 0), pt(200, 80), pt(0, 160)]);
  });

  it('is the largest room on the floor shown, its corners on that floor’s level', () => {
    const o = baseObjects();
    o.set(uid(1), roomValue([pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)], 'Bath', null));
    o.set(uid(2), roomValue([pt(100, 0), pt(244, 0), pt(244, 120), pt(100, 120)], 'Kitchen', null));
    o.set(uid(3), roomValue([pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)], 'Upstairs', null, F2));
    const room = alignRoom(o, F1, 0);
    expect(room?.id).toBe(uid(2));
    expect(room?.corners).toEqual([
      [100, 0, 0],
      [244, 0, 0],
      [244, 120, 0],
      [100, 120, 0],
    ]);
    expect(alignRoom(o, F2, 108)?.corners[0]).toEqual([0, 0, 108]);
    expect(alignRoom(baseObjects(), F1, 0)).toBeNull();
  });
});

describe('EZD-1107 preview tint per style preset (Settled)', () => {
  it('Daylight neutral white, Golden warm amber, Airy cool bright, Evening dim warm; Daylight until one is picked', () => {
    expect(STYLE_PRESETS).toEqual(['Daylight', 'Golden', 'Airy', 'Evening']);
    expect(DEFAULT_PRESET).toBe('Daylight');
    expect(previewTint(undefined)).toBe(PREVIEW_TINTS.Daylight);
    const rgb = (c: string) => c.match(/\d+/g)!.map(Number) as [number, number, number];
    const [dr, dg, db] = rgb(PREVIEW_TINTS.Daylight.color);
    expect(dr === dg && dg === db).toBe(true); // neutral
    const [gr, , gb] = rgb(PREVIEW_TINTS.Golden.color);
    expect(gr).toBeGreaterThan(gb); // warm
    const [ar, , ab] = rgb(PREVIEW_TINTS.Airy.color);
    expect(ab).toBeGreaterThan(ar); // cool
    expect(PREVIEW_TINTS.Airy.blend).toBe('screen'); // bright
    const [er, , eb] = rgb(PREVIEW_TINTS.Evening.color);
    expect(er).toBeGreaterThan(eb); // warm
    expect(PREVIEW_TINTS.Evening.blend).toBe('multiply'); // dim
  });
});
