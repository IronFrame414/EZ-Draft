// EZD-1003 (S07 Controls "Walk": "Movement keys are company settings under Defaults"; vault/build/assumptions/
// EZD-1003.md Settled "Walk keys and U are key-map rows"): the walk camera's movement keys. They run only in 3D Walk,
// where they win over the rail's keys, so W, A, S and D are free there. Kept out of shortcut-keys.ts (the editor
// entry): the key map's checks (shortcuts.ts) and the walk itself (lazy/scene-3d/walk.ts) read them. The arrow keys
// always move as well.
export const WALK_DEFAULT_KEYS = {
  'walk-forward': 'W',
  'walk-back': 'S',
  'walk-left': 'A',
  'walk-right': 'D',
} as const;
export type WalkKeyId = keyof typeof WALK_DEFAULT_KEYS;
