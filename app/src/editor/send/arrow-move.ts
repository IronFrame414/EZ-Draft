// EZD-2134 (A11y audit 2026-12-11 A17; 11 Accessibility "all controls keyboard-operable"): the arrow-key move of a
// row in a list ordered by dragging (the Field tasks list, the Send composer's selections), the same as Settings,
// Task templates (EZD-1408): ArrowUp moves the row one place up, ArrowDown one place down.

/**
 * The place the row at `index` moves to for `key` in a list of `count` rows; null when the key is not ArrowUp or
 * ArrowDown, or the row is already first (ArrowUp) or last (ArrowDown).
 */
export function arrowTarget(key: string, index: number, count: number): number | null {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const to = key === 'ArrowUp' ? index - 1 : index + 1;
  return to < 0 || to >= count || index < 0 || index >= count ? null : to;
}

/** The row handle of `id` under `root` (the handle carries data-handle-for). */
export function handleOf(root: ParentNode | null, id: string): HTMLElement | null {
  if (root === null) return null;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-handle-for]')))
    if (el.dataset.handleFor === id) return el;
  return null;
}
