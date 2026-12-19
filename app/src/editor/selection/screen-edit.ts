// EZD-2169 (accessibility audit 2026-12-17 N4; AC-EZD-2169-1, -2; vault/build/assumptions/EZD-2169.md): the edit
// commands a screen drawn over the plan (the Countertops screen) hands the tablet edit bar while it is open, so the
// bar shows Undo, Redo and Delete for that screen. Imports only the shared value store: the bar's lazy chunk and the
// screen's both load this one small module, so they share the one store.
import { createValueStore, type ValueStore } from '../shared/value-store';

export type ScreenEdit = {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  // Something is picked that Delete removes.
  readonly canDelete: boolean;
  undo(): void;
  redo(): void;
  delete(): void;
};

const KEYS = ['canUndo', 'canRedo', 'canDelete', 'undo', 'redo', 'delete'] as const;

// The screen's commands, or null when it closes or may not edit. Readers get a new value only when a flag or a
// command changed.
export const screenEdit: ValueStore<ScreenEdit | null> = createValueStore<ScreenEdit | null>(
  null,
  (a, b) => a === b || (a !== null && b !== null && KEYS.every((k) => a[k] === b[k])),
);
