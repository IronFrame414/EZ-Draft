// EZD-3042 (ticket "read the state through one small store both panels can share"): the session store of the ten
// model layers' eyes and opacities.
import { MODEL_LAYERS } from '@ezdraft/geometry/drawing';
import { describe, expect, it, vi } from 'vitest';
import { createModelLayerState, modelLayersFor } from './model-layer-state';

describe('EZD-3042 shared model layer state', () => {
  it('every layer starts shown at 100% unless told otherwise', () => {
    const s = createModelLayerState({ demo: { visible: false } });
    for (const id of MODEL_LAYERS)
      expect(s.get(id)).toEqual({ visible: id !== 'demo', opacity: 1 });
  });

  it('a change is heard by every listener; an unchanged set is not', () => {
    const s = createModelLayerState();
    const a = vi.fn();
    const b = vi.fn();
    const stop = s.subscribe(a);
    s.subscribe(b);
    s.set('wall_cabinets', { visible: false });
    expect(s.get('wall_cabinets')).toEqual({ visible: false, opacity: 1 });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    s.set('wall_cabinets', { visible: false });
    expect(a).toHaveBeenCalledTimes(1);
    stop();
    s.set('walls', { opacity: 0.5 });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    expect(s.get('walls')).toEqual({ visible: true, opacity: 0.5 });
  });

  it('one store per editor session, Demo off at the start', () => {
    const plan = {};
    const s = modelLayersFor(plan);
    expect(modelLayersFor(plan)).toBe(s);
    expect(modelLayersFor({})).not.toBe(s);
    expect(s.get('demo').visible).toBe(false);
    expect(s.get('walls').visible).toBe(true);
  });
});
