// EZD-1616 (11 Budgets "editor before its lazy parts 500 KB"): the one window key listener the rail's buttons and the
// catalog feature share, in place of a listener each (Ceiling, Detail and Reference in DrawingRail, Catalog). While
// `run` is given, the company's key for `command` (not typed into a field, not taken already) runs it; `run` returns
// false when the key does nothing now, so the key stays free for the next listener.
import { useEffect } from 'react';
import { commandForKey, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { isTypingTarget } from '../typed-entry/typed-entry';

export function useCommandKey(
  bindings: ShortcutBindings | undefined,
  command: string,
  run: (() => boolean | void) | null | undefined | false,
): void {
  useEffect(() => {
    if (!run || !bindings) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || commandForKey(bindings, e) !== command) return;
      if (run() !== false) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, command, run]);
}
