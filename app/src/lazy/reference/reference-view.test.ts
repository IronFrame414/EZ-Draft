// EZD-904 (S11 Controls, left panel; S11 Permissions "view state only"; S11 Decisions 7; AC-EZD-904-1, -2;
// vault/build/assumptions/EZD-904.md Settled "View state", "Layer list", "Options and opacity"): the reference mode's
// view state. The layers are the fixture architect DXF's (fixtures/synthetic/architect-plan.dxf.expected.json
// `layers`, with A-HIDE standing for a layer the file has turned off).
import { describe, expect, it, vi } from 'vitest';
import {
  REFERENCE_OPACITY_DEFAULT,
  createReferenceView,
  layerCounts,
  opacityStep,
} from './reference-view';

const FILES = [
  { name: 'A-WALL', color: '#ffffff', visible: true, count: 9 },
  { name: 'A-DOOR', color: '#00ff00', visible: true, count: 2 },
  { name: 'A-HIDE', color: '#ff0000', visible: false, count: 4 },
  { name: 'A-FURN', color: '#808080', visible: true, count: 5, converted: true },
];

const names = (v: ReturnType<typeof createReferenceView>) =>
  v
    .get()
    .layers.filter((l) => l.visible)
    .map((l) => l.name);

describe('EZD-904 reference view state', () => {
  it('EZD-904 starts as the file has it: shown or not, own colour, snap on, 60%, the model shown', () => {
    const v = createReferenceView();
    v.setFiles('r1', 'A-101.dxf', FILES);
    const s = v.get();
    expect(s.fileName).toBe('A-101.dxf');
    expect(s.opacity).toBe(REFERENCE_OPACITY_DEFAULT);
    expect(REFERENCE_OPACITY_DEFAULT).toBe(60);
    expect(s.modelEye).toBe(true);
    expect(s.selected).toBeNull();
    expect(s.layers.map((l) => [l.name, l.visible, l.recolor, l.snap, l.converted])).toEqual([
      ['A-WALL', true, null, true, false],
      ['A-DOOR', true, null, true, false],
      ['A-HIDE', false, null, true, false],
      ['A-FURN', true, null, true, true],
    ]);
    expect(layerCounts(s)).toEqual({ total: 4, shown: 3, converted: 1 });
  });

  it('EZD-904 eye, Isolate layer and Show all', () => {
    const v = createReferenceView();
    v.setFiles('r1', null, FILES);
    const heard = vi.fn();
    v.subscribe(heard);
    v.setEye('A-DOOR', false);
    expect(names(v)).toEqual(['A-WALL', 'A-FURN']);
    expect(heard).toHaveBeenCalledTimes(1);
    v.setEye('A-DOOR', false);
    expect(heard).toHaveBeenCalledTimes(1);
    v.isolate('A-HIDE');
    expect(names(v)).toEqual(['A-HIDE']);
    expect(v.get().modelEye).toBe(true);
    v.showAll();
    expect(names(v)).toEqual(['A-WALL', 'A-DOOR', 'A-HIDE', 'A-FURN']);
  });

  it('EZD-904 recolour, Reset color, Snap on/off, opacity in steps of 5 from 10 to 100, the model eye, selection', () => {
    const v = createReferenceView();
    v.setFiles('r1', null, FILES);
    v.setColor('A-DOOR', '--ez-red');
    expect(v.get().layers[1]!.recolor).toBe('--ez-red');
    v.resetColor('A-DOOR');
    expect(v.get().layers[1]!.recolor).toBeNull();
    v.setSnap('A-WALL', false);
    expect(v.get().layers[0]!.snap).toBe(false);
    expect(opacityStep(7)).toBe(10);
    expect(opacityStep(63)).toBe(65);
    expect(opacityStep(120)).toBe(100);
    v.setOpacity(42);
    expect(v.get().opacity).toBe(40);
    v.setModelEye(false);
    expect(v.get().modelEye).toBe(false);
    v.select('A-FURN');
    expect(v.get().selected).toBe('A-FURN');
  });

  it('EZD-904 a new list of the same reference keeps each layer as set; a new reference starts from the file', () => {
    const v = createReferenceView();
    v.setFiles('r1', 'a.dxf', FILES);
    v.setEye('A-WALL', false);
    v.setColor('A-DOOR', '--ez-cobalt');
    v.select('A-DOOR');
    v.setFiles('r1', 'a.dxf', FILES);
    expect(v.get().layers[0]!.visible).toBe(false);
    expect(v.get().layers[1]!.recolor).toBe('--ez-cobalt');
    expect(v.get().selected).toBe('A-DOOR');
    v.setFiles('r2', 'b.dxf', FILES);
    expect(v.get().layers[0]!.visible).toBe(true);
    expect(v.get().layers[1]!.recolor).toBeNull();
    expect(v.get().selected).toBeNull();
  });
});

// EZD-921 (vault/build/assumptions/EZD-921.md Settled "One label"): the view keeps the reference's architect letter and
// received time for the Files tab; a list without them (or a new reference) has none.
describe('EZD-921 reference view keeps the architect letter', () => {
  it('stores the letter and received time with the files, and clears them for a list without', () => {
    const v = createReferenceView();
    expect(v.get().revLabel).toBeNull();
    expect(v.get().receivedAt).toBeNull();
    v.setFiles('r1', 'a.dxf', FILES, { revLabel: 'C', receivedAt: '2026-11-21T15:00:00Z' });
    expect(v.get().revLabel).toBe('C');
    expect(v.get().receivedAt).toBe('2026-11-21T15:00:00Z');
    v.setFiles('r2', 'b.dxf', FILES);
    expect(v.get().revLabel).toBeNull();
    expect(v.get().receivedAt).toBeNull();
  });
});
