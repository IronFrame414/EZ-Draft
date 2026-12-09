// EZD-1108 (AC-EZD-1108-1 "Each of the four directions stores its inputs on the render setup"; AC-EZD-1108-2 "clicking
// the style tiles makes no network request"; S08 Controls "Style preset tiles: Daylight, Golden, Airy, Evening | ...
// sent as a starting instruction | One selected", "Direct: From model | ... | Default method", "Direct: Tap surface",
// "Direct: Type instruction", "Direct: Paint mask | ... brush size and erase", "Selections list", "Approval note";
// S08 Decisions 3, 4; board S08Render; vault/build/assumptions/EZD-1108.md Settled rows). The setup's style and four
// directions (pure), the inputs they give Generate, the 3D pick from an angle's camera, the selections and the panel as
// drawn (static markup: the unit project has no DOM; the clicks and the request count are in
// e2e/render-style.spec.ts).
import { PerspectiveCamera, Vector3 } from 'three';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import type { Objects } from '../../editor/model/patches';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import {
  addStroke,
  addTap,
  BRUSH_MAX,
  BRUSH_MIN,
  clearMask,
  directionInputs,
  directOf,
  removeTap,
  setBrush,
  setBrushMode,
  setInstruction,
  setStyle,
  setTapFinish,
  setTool,
  STYLE_PRESETS,
} from './direct';
import { setupInputs } from './inputs';
import { ndcOf, scenePicker } from './model-pick';
import { selectionsOf } from './selections';
import { StylePanel } from './StylePanel';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const PHOTO: Angle = {
  kind: 'photo',
  sitePhotoId: 'p1',
  name: 'IMG_2041.HEIC',
  displayUrl: 'https://media/p1.jpg',
  createdAt: '2026-10-02T15:00:00Z',
};
const VIEW: Angle = { kind: 'view', cameraViewId: 'v1', name: 'Kitchen, fam rm' };
const FRAME = { width: 4032, height: 3024 };

const onPhoto = (): RenderSetupState => chooseAngle(INITIAL_SETUP, PHOTO);

describe('EZD-1108 style presets', () => {
  it('AC-EZD-1108-2 the four presets in board order, Daylight until one is picked, one selected', () => {
    expect(STYLE_PRESETS).toEqual(['Daylight', 'Golden', 'Airy', 'Evening']);
    expect(directionInputs(onPhoto()).style).toBe('Daylight');
    const s = setStyle(onPhoto(), 'Golden');
    expect(s.style).toBe('Golden');
    expect(directionInputs(s).style).toBe('Golden');
    expect(setStyle(s, 'Golden')).toBe(s);
  });

  it('S08 Decision 4: the preset goes as `style`, the typed text alone as `instructions` (the job puts the preset first)', () => {
    const s = setInstruction(setStyle(onPhoto(), 'Evening'), '  Show the pendants on.  ');
    expect(directionInputs(s).style).toBe('Evening');
    expect(directionInputs(s).instructions).toBe('Show the pendants on.');
    expect(directionInputs(setStyle(onPhoto(), 'Airy')).instructions).toBeNull();
  });
});

describe('EZD-1108 the four ways to direct the render', () => {
  it('AC-EZD-1108-1 From model is the default and always in the inputs', () => {
    expect(directOf(onPhoto()).tool).toBe('model');
    const inputs = directionInputs(onPhoto());
    expect(inputs.direct).toEqual({ fromModel: true, taps: [], instruction: '', mask: null });
  });

  it('AC-EZD-1108-1 Tap surface on a photo stores the pixel point and the picked catalog finish', () => {
    let s = setTool(onPhoto(), 'tap');
    s = addTap(s, { at: [1200, 2100], frame: FRAME, objectId: null, surface: null, point: null });
    // No finish yet: not an input.
    expect(directionInputs(s).direct.taps).toEqual([]);
    s = setTapFinish(s, 0, { catalogItemId: 'c-1', name: 'Calacatta quartz' });
    expect(directionInputs(s).direct.taps).toEqual([
      {
        at: [1200, 2100],
        frame: { width: 4032, height: 3024 },
        objectId: null,
        surface: null,
        point: null,
        finish: { catalogItemId: 'c-1', name: 'Calacatta quartz' },
      },
    ]);
    expect(directOf(removeTap(s, 0)).taps).toEqual([]);
  });

  it('AC-EZD-1108-1 Tap surface on a model angle stores the 3D-picked object id and the point', () => {
    let s = setTool(chooseAngle(INITIAL_SETUP, VIEW), 'tap');
    s = addTap(s, {
      at: [160, 120],
      frame: { width: 320, height: 240 },
      objectId: 'obj-wall',
      surface: 'left',
      point: [72, 0, 48],
    });
    s = setTapFinish(s, 0, { catalogItemId: 'c-2', name: 'Agreeable Gray' });
    const [tap] = directionInputs(s).direct.taps;
    expect(tap).toMatchObject({ objectId: 'obj-wall', surface: 'left', point: [72, 0, 48] });
  });

  it('AC-EZD-1108-1 Type instruction stores the free text', () => {
    const s = setInstruction(setTool(onPhoto(), 'type'), 'warm afternoon light');
    expect(directionInputs(s).direct.instruction).toBe('warm afternoon light');
  });

  it('AC-EZD-1108-1 Paint mask stores painted and erased strokes with their brush size', () => {
    let s = setBrush(setTool(onPhoto(), 'mask'), 40);
    expect(directOf(s).brush).toBe(40);
    s = addStroke(s, FRAME, {
      mode: 'paint',
      size: 40,
      points: [
        [100, 100],
        [300, 120],
      ],
    });
    s = setBrushMode(s, 'erase');
    s = addStroke(s, FRAME, { mode: 'erase', size: 20, points: [[200, 110]] });
    expect(directionInputs(s).direct.mask).toEqual({
      frame: { width: 4032, height: 3024 },
      strokes: [
        {
          mode: 'paint',
          size: 40,
          points: [
            [100, 100],
            [300, 120],
          ],
        },
        { mode: 'erase', size: 20, points: [[200, 110]] },
      ],
    });
    expect(directionInputs(clearMask(s)).direct.mask).toBeNull();
  });

  it('brush size stays between its ends; erase on no mask paints nothing', () => {
    expect(directOf(setBrush(onPhoto(), 1)).brush).toBe(BRUSH_MIN);
    expect(directOf(setBrush(onPhoto(), 999)).brush).toBe(BRUSH_MAX);
    const s = onPhoto();
    expect(addStroke(s, FRAME, { mode: 'erase', size: 10, points: [[1, 1]] })).toBe(s);
  });

  it('AC-EZD-1108-1 all four are kept side by side: switching tools never clears the others', () => {
    let s = setTool(onPhoto(), 'tap');
    s = addTap(s, { at: [10, 20], frame: FRAME, objectId: null, surface: null, point: null });
    s = setTapFinish(s, 0, { catalogItemId: 'c-1', name: 'Calacatta quartz' });
    s = setInstruction(setTool(s, 'type'), 'open shelves');
    s = addStroke(setTool(s, 'mask'), FRAME, { mode: 'paint', size: 30, points: [[5, 5]] });
    for (const tool of ['model', 'tap', 'type', 'mask', 'model'] as const) s = setTool(s, tool);
    const d = directionInputs(s).direct;
    expect(d.fromModel).toBe(true);
    expect(d.taps).toHaveLength(1);
    expect(d.instruction).toBe('open shelves');
    expect(d.mask?.strokes).toHaveLength(1);
    // With the angle's own inputs (EZD-1107) for Generate (EZD-1109).
    expect(setupInputs(s)).toMatchObject({ style: 'Daylight', direct: d });
  });

  it('a new angle drops the taps and the mask (drawn on the old image) and keeps the style and instruction', () => {
    let s = setStyle(onPhoto(), 'Golden');
    s = addTap(s, { at: [10, 20], frame: FRAME, objectId: null, surface: null, point: null });
    s = addStroke(s, FRAME, { mode: 'paint', size: 30, points: [[5, 5]] });
    s = setInstruction(s, 'open shelves');
    const next = chooseAngle(s, VIEW);
    expect(next.style).toBe('Golden');
    expect(directOf(next).taps).toEqual([]);
    expect(directOf(next).mask).toBeNull();
    expect(directOf(next).instruction).toBe('open shelves');
  });
});

describe('EZD-1108 the 3D pick from the angle’s camera', () => {
  it('picks with the angle’s camera and puts the 3D tab’s camera back', () => {
    const cam = new PerspectiveCamera(50, 2, 1, 10000);
    cam.position.set(1, 2, 3);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    const before = {
      p: cam.position.clone(),
      q: cam.quaternion.clone(),
      fov: cam.fov,
      aspect: cam.aspect,
    };
    let seen: { p: Vector3; fov: number; aspect: number } | null = null;
    const scene = {
      camera: cam,
      pickObjects: (ndc: { x: number; y: number }) => {
        seen = { p: cam.position.clone(), fov: cam.fov, aspect: cam.aspect };
        expect(ndc).toEqual({ x: 0, y: 0 });
        return [
          { id: 'obj-1', type: 'wall', surface: 'right' as const, point: new Vector3(10, 20, 30) },
        ];
      },
    };
    const pick = scenePicker(scene as never);
    const hit = pick(
      {
        mode: 'orbit',
        position: [0, -240, 96],
        target: [0, 0, 48],
        up: [0, 0, 1],
        fov: 60,
        halfHeight: null,
        eyeHeight: null,
      },
      ndcOf([160, 120], { width: 320, height: 240 }),
      4 / 3,
    );
    expect(hit).toEqual({ objectId: 'obj-1', surface: 'right', point: [10, 20, 30] });
    expect(seen).toEqual({ p: new Vector3(0, -240, 96), fov: 60, aspect: 4 / 3 });
    expect(cam.position.equals(before.p)).toBe(true);
    expect(cam.quaternion.equals(before.q)).toBe(true);
    expect(cam.fov).toBe(before.fov);
    expect(cam.aspect).toBe(before.aspect);
  });

  it('a tap’s image pixel as ndc: centre 0,0; top left -1,1', () => {
    expect(ndcOf([0, 0], { width: 320, height: 240 })).toEqual({ x: -1, y: 1 });
    expect(ndcOf([320, 240], { width: 320, height: 240 })).toEqual({ x: 1, y: -1 });
  });
});

describe('EZD-1108 selections not visible in the render', () => {
  it('countertop edge, cabinet finish, hardware, grout, each open; cabinet finish from the model', () => {
    const objects: Objects = new Map([
      ['b1', { type: 'cabinet_box', data: { attributes: { finish: 'Shaker, Midnight' } } }],
      ['b2', { type: 'cabinet_box', data: { attributes: { finish: 'Shaker, Midnight' } } }],
      ['w1', { type: 'wall', data: { attributes: {} } }],
    ]) as never;
    expect(selectionsOf(objects)).toEqual([
      { row: 'countertop_edge', value: null, status: 'open' },
      { row: 'cabinet_finish', value: 'Shaker, Midnight', status: 'open' },
      { row: 'hardware', value: null, status: 'open' },
      { row: 'grout', value: null, status: 'open' },
    ]);
    expect(selectionsOf(null).map((s) => s.value)).toEqual([null, null, null, null]);
  });

  it('countertop edge: the picked edge profiles by name from the library; pending until it is read', () => {
    const objects: Objects = new Map([
      [
        't1',
        {
          type: 'countertop_piece',
          data: {
            attributes: {
              edges: [
                { kind: 'exposed', profileId: 'P-HB' },
                { kind: 'wall', profileId: null },
                { kind: 'exposed', profileId: 'P-HB' },
              ],
            },
          },
        },
      ],
    ]) as never;
    expect(selectionsOf(objects)[0]).toEqual({
      row: 'countertop_edge',
      value: null,
      pending: true,
      status: 'open',
    });
    expect(selectionsOf(objects, (id) => (id === 'P-HB' ? 'Half bullnose' : null))[0]).toEqual({
      row: 'countertop_edge',
      value: 'Half bullnose',
      status: 'open',
    });
  });
});

// EZD-1211 (vault/build/assumptions/EZD-1211.md Settled "Pointer owed by EZD-1211: the S08 Selections list": the list
// switches to the selection rows, chosen or open, newest per offer; the model fallback applies only before any send).
describe('EZD-1211 selections from the client sends', () => {
  const objects: Objects = new Map([
    ['b1', { type: 'cabinet_box', data: { attributes: { finish: 'Shaker, Midnight' } } }],
  ]) as never;
  const offers = [
    { offerId: 'o-1', kind: 'edge_profile', label: 'Countertop edge', choice: 'Half bullnose', chosenAt: '2026-10-11T15:30:00+00:00' },
    { offerId: 'o-2', kind: 'finish', label: 'Hardware', choice: null, chosenAt: null },
  ];

  it('after a client send: one row per offer, chosen with the item and its date, or open', () => {
    expect(selectionsOf(objects, () => null, { sent: true, offers })).toEqual([
      {
        row: 'offer',
        offerId: 'o-1',
        label: 'Countertop edge',
        value: 'Half bullnose',
        status: 'chosen',
        chosenAt: '2026-10-11T15:30:00+00:00',
      },
      { row: 'offer', offerId: 'o-2', label: 'Hardware', value: null, status: 'open' },
    ]);
    // A send with no offers shows no model rows either.
    expect(selectionsOf(objects, () => null, { sent: true, offers: [] })).toEqual([]);
  });

  it('before any send the list is the model’s four rows, each open', () => {
    const rows = selectionsOf(objects, () => null, { sent: false, offers: [] });
    expect(rows.map((r) => [r.row, r.value, r.status])).toEqual([
      ['countertop_edge', null, 'open'],
      ['cabinet_finish', 'Shaker, Midnight', 'open'],
      ['hardware', null, 'open'],
      ['grout', null, 'open'],
    ]);
    expect(selectionsOf(objects, () => null, null)).toEqual(rows);
  });
});

describe('EZD-1108 the Step 2 inspector', () => {
  it('draws the board’s title, step line, four tiles (CSS swatches, no image), four ways, selections and note', () => {
    const setup = createValueStore<RenderSetupState>(chooseAngle(INITIAL_SETUP, VIEW));
    const out = html(<StylePanel setup={setup} objects={null} />);
    expect(out).toContain('>Style<');
    expect(out).toContain('Step 2 of 3 · Kitchen, fam rm');
    for (const p of STYLE_PRESETS) expect(out).toContain(`data-testid="render-style-${p}"`);
    const tile = (p: string) =>
      out.match(new RegExp(`<button[^>]*data-testid="render-style-${p}"[^>]*>`))![0];
    expect(tile('Daylight')).toContain('aria-pressed="true"');
    expect(tile('Golden')).toContain('aria-pressed="false"');
    // AC-EZD-1108-2: the tiles carry no image to load.
    expect(out).not.toContain('<img');
    expect(out).toContain('Direct the render');
    for (const label of ['Tap a surface', 'Type an instruction', 'Paint a mask', 'From model'])
      expect(out).toContain(label);
    expect(out).toContain('Not visible in render');
    for (const label of ['Countertop edge', 'Cabinet finish', 'Hardware', 'Grout color'])
      expect(out).toContain(label);
    expect(out).toContain('Two steps before the client page:');
    expect(out).toContain('<b>Approve</b>');
    expect(out).toContain('<b>Mark client-ready</b>');
  });
});
