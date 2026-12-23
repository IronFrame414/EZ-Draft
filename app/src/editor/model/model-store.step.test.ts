// EZD-3066 (AC-EZD-3066-2 "Changing the receptacle default to 18" is one undo step"; spec "Editing": "Undo and redo
// cover every model change"): a step outside the model sits in the same undo history as the model's edits, in order.
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from './model-store';

const ID = '0e000000-0000-4000-8000-000000000001';
const value = { type: 'text', schemaVersion: 1, data: { level: 'f' } };

describe('EZD-3066 model store pushStep', () => {
  it('Undo and Redo run the step in its place among the edits; a new edit clears what was undone', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: new Map(), onCommit });
    const step = { undo: vi.fn(), redo: vi.fn() };
    store.pushStep(step);
    store.applyEdit([{ id: ID, value }]);
    expect(store.getState().past).toHaveLength(2);
    onCommit.mockClear();

    expect(store.undo()).toEqual([ID]);
    expect(step.undo).not.toHaveBeenCalled();
    expect(store.undo()).toEqual([]);
    expect(step.undo).toHaveBeenCalledTimes(1);
    // The step changes no object, so nothing is queued for the model save.
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(store.getState().future).toHaveLength(2);

    store.redo();
    expect(step.redo).toHaveBeenCalledTimes(1);
    expect(store.getState().objects.has(ID)).toBe(false);
    store.redo();
    expect(store.getState().objects.has(ID)).toBe(true);

    store.undo();
    store.undo();
    store.pushStep({ undo: () => {}, redo: () => {} });
    expect(store.getState().future).toHaveLength(0);
    expect(store.getState().past).toHaveLength(1);
  });
});
